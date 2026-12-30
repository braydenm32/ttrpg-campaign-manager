/**
 * Merging two pages (the owner's 15f, JOURNEYS-16): a page folds into another. The kept page takes
 * its text (under a heading), details, relationships, tags and other names; its pins, the pages
 * filed inside it, what it carried, its maps, sessions that name it, details and relationships on
 * other pages that point at it and [[links]] to it by name all point at the kept page; the merged
 * page goes to Recently deleted (`deleteEntity`), so it can be brought back. One Undo puts every row
 * the merge changed back as it was.
 *
 * The kept page's visibility never widens: when the merged page was GM only and the kept one isn't,
 * its words go into the kept page's GM notes, its details are locked, its tags become GM-only tags,
 * its relationships stay unknown to players, its name isn't added as another name players would
 * read, a detail or a relationship on another page that pointed at it is locked or kept from
 * players, and a pin, page, map, session or sentence players can read is never pointed at the kept
 * page (see mergeInto), so nothing players couldn't see before reaches them through the merge. The
 * same holds for a page of one campaign folded into a page other campaigns' players read (mergeWhy).
 */
import { db, deleteEntity, keepVersion, type Campaign, type Entity, type Pin, type Session, type WorldMap } from './db'
import { renameLinks } from './links'
import type { Table } from 'dexie'

type Reach = Pick<Entity, 'visibility' | 'revealedTo' | 'campaignId' | 'type'>

/**
 * Why merging `gone` into `keep` must keep `gone`'s things from players, or undefined when it needn't:
 * someone who can read the kept page could not read the merged one.
 * - `hidden`: a GM-only page folded into one players see, or into a GM-only page shown by name to a
 *   player the merged page was not shown to.
 * - `campaign`: a page of one campaign (which only that campaign's players may get: src/campaignRule.ts)
 *   folded into a page of another campaign, of none, or a player character, which others read too.
 */
export function mergeWhy(gone: Reach, keep: Reach): 'hidden' | 'campaign' | undefined {
  if (gone.visibility === 'gm') {
    if (keep.visibility !== 'gm') return 'hidden'
    const could = new Set(gone.revealedTo ?? [])
    return (keep.revealedTo ?? []).some((u) => !could.has(u)) ? 'hidden' : undefined
  }
  const narrower = !!gone.campaignId && gone.type !== 'pc' && (keep.type === 'pc' || keep.campaignId !== gone.campaignId)
  return narrower && (keep.visibility !== 'gm' || !!keep.revealedTo?.length) ? 'campaign' : undefined
}

/** Whether merging `gone` into `keep` must keep `gone`'s things from players (see mergeWhy). */
export const mergeHides = (gone: Reach, keep: Reach) => !!mergeWhy(gone, keep)

const append = (text: string | undefined, heading: string, more: string) => {
  const t = (text ?? '').replace(/\s+$/, '')
  return `${t ? `${t}\n\n` : ''}### ${heading}\n\n${more.trim()}\n`
}

/**
 * The kept page with the merged one folded in (a plain sum, so it can be checked without a database).
 * `below`: the kept page sits somewhere under the merged one, so it takes the merged page's place
 * (else the pages between them would end up inside each other).
 */
export function mergedPage(keep: Entity, gone: Entity, below = false): Entity {
  const hide = mergeHides(gone, keep)
  const heading = `From “${gone.name.trim() || 'the merged page'}”`
  const words = [gone.summary?.trim(), gone.body?.trim()].filter(Boolean).join('\n\n')
  let body = keep.body ?? ''
  let gmNotes = keep.gmNotes ?? ''
  if (words) {
    if (hide) gmNotes = append(gmNotes, heading, words)
    else body = append(body, heading, words)
  }
  if (gone.gmNotes?.trim()) gmNotes = append(gmNotes, hide && words ? `${heading}: its GM notes` : heading, gone.gmNotes)
  // Details: one the kept page lacks comes over; one it has with other words comes as “Key (from Name)”.
  const fields = [...(keep.fields ?? [])]
  for (const f of gone.fields ?? []) {
    if (!f.value.trim() && !f.to) continue
    const same = fields.find((x) => x.key.trim().toLowerCase() === f.key.trim().toLowerCase())
    if (same && same.value.trim() === f.value.trim()) continue
    if (same && !same.value.trim() && !same.to) {
      Object.assign(same, { ...f, key: same.key, ...(hide || same.gm ? { gm: true } : {}) })
      continue
    }
    if (f.to === keep.id) continue
    fields.push({ ...f, key: same ? `${f.key} (from ${gone.name})` : f.key, ...(hide ? { gm: true } : {}) })
  }
  const tags = hide ? keep.tags : [...new Set([...keep.tags, ...gone.tags])]
  const gmTags = [...new Set([...(keep.gmTags ?? []), ...(gone.gmTags ?? []), ...(hide ? gone.tags.filter((t) => !keep.tags.includes(t)) : [])])]
  const relations = [...(keep.relations ?? [])]
  for (const r of gone.relations ?? []) {
    if (r.to === keep.id || r.to === gone.id) continue
    if (relations.some((x) => x.to === r.to && x.kind.trim().toLowerCase() === r.kind.trim().toLowerCase())) continue
    relations.push(hide ? { ...r, known: undefined } : r)
  }
  const names = new Set([keep.name, ...(keep.aliases ?? [])].map((n) => n.trim().toLowerCase()))
  const aliases = [...(keep.aliases ?? [])]
  if (!hide)
    for (const n of [gone.name, ...(gone.aliases ?? [])])
      if (n.trim() && !names.has(n.trim().toLowerCase())) {
        names.add(n.trim().toLowerCase())
        aliases.push(n.trim())
      }
  return {
    ...keep,
    body,
    gmNotes,
    fields,
    tags,
    gmTags: gmTags.length ? gmTags : undefined,
    relations: relations.length ? relations : undefined,
    aliases: aliases.length ? aliases : undefined,
    parentId: below || keep.parentId === gone.id ? gone.parentId : keep.parentId,
    updatedAt: Date.now(),
  }
}

interface Rows {
  entities: Entity[]
  sessions: Session[]
  pins: Pin[]
  maps: WorldMap[]
  /** The merged page's name is followed in a campaign's words too (renameLinks, CODE-3), so the Undo puts those back as well. */
  campaigns: Campaign[]
  /** …and in the GM's written summaries of the campaigns (World.gmScreen.campaignSummaries), as JSON. */
  summaries: string
}

const rowsOf = async (worldId: string): Promise<Rows> => ({
  entities: await db.entities.where({ worldId }).toArray(),
  sessions: await db.sessions.where({ worldId }).toArray(),
  pins: await db.pins.where({ worldId }).toArray(),
  maps: await db.maps.where({ worldId }).toArray(),
  campaigns: await db.campaigns.where({ worldId }).toArray(),
  summaries: JSON.stringify((await db.worlds.get(worldId))?.gmScreen?.campaignSummaries ?? null),
})

/** The rows of `before` that the merge changed or took away: the only ones its Undo touches. */
function changedIn<T extends { id: string }>(before: T[], after: T[]) {
  const now = new Map(after.map((r) => [r.id, JSON.stringify(r)]))
  return before.filter((r) => now.get(r.id) !== JSON.stringify(r))
}

/** Puts rows back as they were, as a new change (so sync sends it). */
async function putBack<T extends { id: string }>(table: Table<T, string, any>, rows: T[]) {
  if (rows.length) await table.bulkPut(rows.map((r) => ('updatedAt' in r ? ({ ...r, updatedAt: Date.now() } as T) : r)))
}

/** A row players can read (or one player can, by name). */
const open = (x: { visibility?: Entity['visibility']; revealedTo?: string[] }) => x.visibility !== 'gm' || !!x.revealedTo?.length

/**
 * Merges `goneId` into `keepId`. Gives back the Undo (every row the merge changed as it was before,
 * and no other), or a reason it couldn't: the note renaming links may have, in `note`.
 *
 * When the merged page's things must stay from players (mergeHides), nothing players can read is
 * pointed at the kept page: a pin, a page filed inside it, a thing it carried, a map or a session
 * they can see would tell them the two are one. Those lose their link as they would if the page were
 * deleted (`deleteEntity` clears it and remembers it, should the page be brought back), and words
 * players read keep the old name; only GM-only rows follow to the kept page.
 */
export async function mergeInto(goneId: string, keepId: string): Promise<{ undo: () => Promise<void>; note: string } | { why: string }> {
  const gone = await db.entities.get(goneId)
  const keep = await db.entities.get(keepId)
  if (!gone || !keep || gone.id === keep.id || gone.worldId !== keep.worldId) return { why: 'One of the two pages is gone.' }
  const worldId = keep.worldId
  const hide = mergeHides(gone, keep)
  const follows = (x: { visibility?: Entity['visibility']; revealedTo?: string[] }) => !hide || !open(x)
  const before = await rowsOf(worldId)
  const byId = new Map(before.entities.map((e) => [e.id, e]))
  let below = false
  for (let p = keep.parentId, n = 0; p && n < 200 && !below; p = byId.get(p)?.parentId, n++) below = p === gone.id
  await db.transaction('rw', [db.entities, db.pins, db.maps, db.sessions, db.history], async () => {
    const now = Date.now()
    const kept = mergedPage(keep, gone, below)
    await keepVersion(keep, 'edit')
    await db.entities.put(kept)
    // Everything that pointed at the merged page points at the kept one.
    for (const e of await db.entities.where({ worldId }).toArray()) {
      if (e.id === gone.id || e.id === keep.id) continue
      let changed = false
      const next: Entity = { ...e }
      if (e.parentId === gone.id && follows(e)) {
        next.parentId = keep.id
        changed = true
      }
      if (e.heldBy === gone.id && follows(e)) {
        next.heldBy = keep.id
        changed = true
      }
      if (e.fields?.some((f) => f.to === gone.id)) {
        changed = true
        next.fields = e.fields.map((f) => (f.to === gone.id ? { ...f, to: keep.id, value: f.value === gone.name ? keep.name : f.value, ...(hide ? { gm: true } : {}) } : f))
      }
      if (e.relations?.some((r) => r.to === gone.id)) {
        changed = true
        const out = []
        for (const r of e.relations) {
          if (r.to !== gone.id) out.push(r)
          else if (!e.relations.some((x) => x.to === keep.id && x.kind.trim().toLowerCase() === r.kind.trim().toLowerCase())) out.push({ ...r, to: keep.id, ...(hide ? { known: undefined } : {}) })
        }
        next.relations = out
      }
      if (changed) {
        await keepVersion(e, 'edit')
        await db.entities.put({ ...next, updatedAt: now })
      }
    }
    await db.pins.where({ entityId: gone.id }).filter(follows).modify({ entityId: keep.id })
    await db.maps.where({ locationId: gone.id }).filter(follows).modify({ locationId: keep.id })
    for (const s of await db.sessions.where({ worldId }).toArray())
      if (s.entityIds?.includes(gone.id) && follows(s)) await db.sessions.update(s.id, { entityIds: [...new Set(s.entityIds.map((id) => (id === gone.id ? keep.id : id)))] })
  })
  // What still points at it is what players can read: deleting it clears those links and puts it in Recently deleted.
  const deleted = await deleteEntity(gone.id)
  // [[Links]] that named the merged page name the kept one (never in words players read, when its name is a secret).
  const kept = (await db.entities.get(keep.id)) ?? keep
  const note = await renameLinks(worldId, gone, kept, { oldIsSecret: hide })
  const after = await rowsOf(worldId)
  const back: Omit<Rows, 'summaries'> = {
    entities: changedIn(before.entities, after.entities),
    sessions: changedIn(before.sessions, after.sessions),
    pins: changedIn(before.pins, after.pins),
    maps: changedIn(before.maps, after.maps),
    campaigns: changedIn(before.campaigns, after.campaigns),
  }
  const undo = async () => {
    await db.transaction('rw', [db.entities, db.sessions, db.pins, db.maps, db.history, db.campaigns, db.worlds], async () => {
      await putBack(db.entities, back.entities)
      await putBack(db.campaigns, back.campaigns)
      await putBack(db.sessions, back.sessions)
      await putBack(db.pins, back.pins)
      await putBack(db.maps, back.maps)
      // The written summaries only while they are still as the merge left them: one written since stays.
      const world = before.summaries === after.summaries ? undefined : await db.worlds.get(worldId)
      if (world?.gmScreen && JSON.stringify(world.gmScreen.campaignSummaries ?? null) === after.summaries)
        await db.worlds.update(worldId, { gmScreen: { ...world.gmScreen, campaignSummaries: JSON.parse(before.summaries) ?? undefined }, updatedAt: Date.now() })
      // The page is back, so it no longer waits in Recently deleted.
      if (deleted) await db.history.delete(deleted.id)
    })
  }
  return { undo, note }
}
