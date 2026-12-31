import { db, keepVersion, type Asset, type Campaign, type Entity, type KitCardNames, type Pin, type Session, type World, type WorldMap } from '../db'
import { setPages } from '../paths'
import { partyPages } from '../addParty'
import { freshRow, freshRows, withFresh } from '../keptFiles'
import { setPlayDate } from '../playDate'
import { firstNamePair, swapDeep, swapNames } from './kitNames'

/** What the card asks for in one go. */
export interface KitAnswer {
  /** The pages renamed: the page's id and the name typed (its own name to keep it). */
  names: { id: string; to: string }[]
  /** Player characters to add, one name each. */
  party: string[]
  /** The day session #1 is played, as the date box gives it (YYYY-MM-DD), or ''. */
  date: string
}

/** What one go changed, so its one Undo can put every row back. */
interface Before {
  entities: Entity[]
  sessions: Session[]
  campaigns: Campaign[]
  pins: Pin[]
  maps: WorldMap[]
  assets: { id: string; name: string }[]
  world: Pick<World, 'name' | 'description'> & { kit?: KitCardNames }
  added: string[]
}

/** Reads these files' pictures now, and answers with a way to give a row its fresh picture inside a write. */
async function freshFiles(which: (a: Asset) => boolean) {
  const fresh = new Map((await freshRows(await db.assets.filter(which).toArray())).map((a) => [a.id, a]))
  return (a: Asset) => freshRow(withFresh(a, fresh.get(a.id)))
}

/**
 * Renames a kit world's pages and swaps each whole name everywhere it lives (src/kit/kitNames.ts
 * swapNames): every page's name, text, notes, details, relationships, other names, tables and clocks;
 * every session's title, plan, notes, scenes, read-aloud, clues, fights and the Lectern's scene and
 * fighters; the campaign; the map pins' labels and notes; the maps' and files' names; and the world's
 * own name (the town's, when the world is named after it). A person's first name alone follows too when
 * it is safe (`firstNamePair`). Every [[link]] is a whole name, so links follow by the same swap, and a
 * link detail's words follow its page. Then it adds the party (as “Add player characters” does) and
 * sets session #1's play date, and puts the card away (`gmScreen.kit`), all in one write: the one Undo
 * it gives back puts every row as it was and the card back. Pages changed are kept in History first.
 */
export async function applyKitNames(worldId: string, answer: KitAnswer) {
  const before: Before = { entities: [], sessions: [], campaigns: [], pins: [], maps: [], assets: [], world: { name: '', description: '' }, added: [] }
  let renamed = 0
  // A file's row is saved with its picture made afresh (src/keptFiles.ts), read before the write begins: the
  // files that carry a word of a name about to change.
  const pages = await db.entities.bulkGet(answer.names.map((n) => n.id))
  const words = answer.names.flatMap((n, i) => (pages[i] && n.to.trim() !== pages[i].name.trim() ? pages[i].name.trim().split(/\s+/) : []))
  const files = await freshFiles((a) => a.worldId === worldId && words.some((w) => a.name.includes(w)))
  await db.transaction('rw', [db.worlds, db.entities, db.sessions, db.campaigns, db.pins, db.maps, db.assets, db.history], async () => {
    const world = await db.worlds.get(worldId)
    if (!world) throw new Error('This world is gone.')
    const entities = await db.entities.where({ worldId }).toArray()
    const byId = new Map(entities.map((e) => [e.id, e]))
    // The names as they are now, read in the write itself.
    const rows = answer.names.flatMap((n) => {
      const page = byId.get(n.id)
      const to = n.to.replace(/\s+/g, ' ').trim()
      return page && to && to !== page.name.trim() ? [{ page, from: page.name.trim(), to }] : []
    })
    renamed = rows.length
    const pairs: [string, string][] = rows.map((r) => [r.from, r.to])
    // A person's first name alone follows their new one where nothing else could be meant by it.
    const allText = entities.map((e) => [e.summary, e.body, e.gmNotes, e.playerBody ?? ''].join('\n')).join('\n')
    for (const r of rows) {
      if (r.page.type !== 'npc' && r.page.type !== 'pc') continue
      const others = entities.filter((e) => e.id !== r.page.id).map((e) => e.name)
      const first = firstNamePair(r.from, r.to, others, allText)
      if (first) pairs.push(first)
    }
    const now = Date.now()
    const newName = new Map(rows.map((r) => [r.page.id, r.to]))
    if (pairs.length) {
      for (const e of entities) {
        const name = newName.get(e.id) ?? swapNames(e.name, pairs)
        const next: Entity = {
          ...e,
          name,
          summary: swapNames(e.summary, pairs),
          body: swapNames(e.body, pairs),
          gmNotes: swapNames(e.gmNotes, pairs),
          fields: swapDeep(e.fields, pairs),
          ...(e.aliases ? { aliases: swapDeep(e.aliases, pairs) } : {}),
          ...(e.relations ? { relations: swapDeep(e.relations, pairs) } : {}),
          ...(e.entries ? { entries: swapDeep(e.entries, pairs) } : {}),
          ...(e.clocks ? { clocks: swapDeep(e.clocks, pairs) } : {}),
          ...(e.objectives ? { objectives: swapDeep(e.objectives, pairs) } : {}),
          ...(e.eventDate !== undefined ? { eventDate: swapNames(e.eventDate, pairs) } : {}),
        }
        if (JSON.stringify(next) === JSON.stringify(e)) continue
        before.entities.push(e)
        await keepVersion(e, 'edit')
        await db.entities.put({ ...next, updatedAt: now })
      }
      // A link detail says its page's name: the swap did it, as the page's own name changed the same way.
      for (const s of await db.sessions.where({ worldId }).toArray()) {
        const next: Session = {
          ...s,
          title: swapNames(s.title, pairs),
          notes: swapNames(s.notes, pairs),
          ...(s.happened !== undefined ? { happened: swapNames(s.happened, pairs) } : {}),
          recap: swapNames(s.recap, pairs),
          ...(s.prep ? { prep: swapDeep(s.prep, pairs) } : {}),
          ...(s.lectern ? { lectern: swapDeep(s.lectern, pairs) } : {}),
        }
        if (JSON.stringify(next) === JSON.stringify(s)) continue
        before.sessions.push(s)
        await db.sessions.put(next)
      }
      for (const c of await db.campaigns.where({ worldId }).toArray()) {
        const next = { ...c, name: swapNames(c.name, pairs), description: swapNames(c.description, pairs) }
        if (next.name === c.name && next.description === c.description) continue
        before.campaigns.push(c)
        await db.campaigns.put(next)
      }
      for (const p of await db.pins.where({ worldId }).toArray()) {
        const next = { ...p, label: swapNames(p.label, pairs), note: swapNames(p.note, pairs) }
        if (next.label === p.label && next.note === p.note) continue
        before.pins.push(p)
        await db.pins.put(next)
      }
      for (const m of await db.maps.where({ worldId }).toArray()) {
        const name = swapNames(m.name, pairs)
        if (name === m.name) continue
        before.maps.push(m)
        await db.maps.update(m.id, { name })
      }
      // Files are named for their pages (“Marta Hale.png”): only the name changes, never the file.
      for (const a of await db.assets.where({ worldId }).toArray()) {
        const name = swapNames(a.name, pairs)
        if (name === a.name) continue
        before.assets.push({ id: a.id, name: a.name })
        await db.assets.put({ ...(await files(a)), name })
      }
    }
    // The world takes the town's new name when it is named after it, and the swap in its blurb.
    const town = rows.find((r) => r.from === world.name.trim())
    before.world = { name: world.name, description: world.description, kit: world.gmScreen?.kit }
    await db.worlds.update(worldId, {
      name: town ? town.to : swapNames(world.name, pairs),
      description: swapNames(world.description, pairs),
      updatedAt: now,
      gmScreen: { pages: [], rolls: [], ...world.gmScreen, kit: undefined },
    })
    // The party, in the campaign of the first session, as “Add player characters” makes them (12b: visible).
    const sessions = (await db.sessions.where({ worldId }).toArray()).filter((s) => !s.playedAt).sort((a, b) => a.number - b.number)
    const campaignId = sessions[0]?.campaignId ?? (await db.campaigns.where({ worldId }).first())?.id
    if (answer.party.length && campaignId) {
      const pcs = partyPages(worldId, campaignId, answer.party)
      await db.entities.bulkAdd(pcs)
      before.added = pcs.map((p) => p.id)
    }
    // Session #1's play date, as “Set the play date” sets it.
    if (answer.date && sessions[0]) {
      const s = before.sessions.find((x) => x.id === sessions[0].id) ? undefined : sessions[0]
      if (s) before.sessions.push(s)
      const c = await db.campaigns.get(sessions[0].campaignId)
      if (c && !before.campaigns.some((x) => x.id === c.id)) before.campaigns.push(c)
      await setPlayDate(sessions[0], answer.date)
    }
  })
  setPages(worldId, await db.entities.where({ worldId }).toArray())
  const undo = async () => {
    const names = new Map(before.assets.map((a) => [a.id, a.name]))
    const files = await freshFiles((a) => names.has(a.id))
    await db.transaction('rw', [db.worlds, db.entities, db.sessions, db.campaigns, db.pins, db.maps, db.assets], async () => {
      await db.entities.bulkDelete(before.added)
      await db.entities.bulkPut(before.entities)
      await db.sessions.bulkPut(before.sessions)
      await db.campaigns.bulkPut(before.campaigns)
      await db.pins.bulkPut(before.pins)
      for (const m of before.maps) await db.maps.update(m.id, { name: m.name })
      for (const a of await db.assets.where('id').anyOf([...names.keys()]).toArray()) await db.assets.put({ ...(await files(a)), name: names.get(a.id)! })
      await db.worlds
        .where({ id: worldId })
        .modify((w) => {
          w.name = before.world.name
          w.description = before.world.description
          w.gmScreen = { pages: [], rolls: [], ...w.gmScreen, kit: before.world.kit }
          w.updatedAt = Date.now()
        })
    })
    setPages(worldId, await db.entities.where({ worldId }).toArray())
  }
  return { undo, renamed, added: before.added.length }
}
