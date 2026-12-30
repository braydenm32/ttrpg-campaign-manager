import { db, keepVersion, type Entity } from './db'

/**
 * Page names and [[links]]: a page answers to its name and its nicknames (aliases), and renaming a
 * page updates the links to it everywhere, so nothing breaks.
 */

/** Every name a page answers to, lower case. */
export const namesOf = (e: Pick<Entity, 'name' | 'aliases'>) =>
  [e.name, ...(e.aliases ?? [])].map((n) => n.trim().toLowerCase()).filter(Boolean)

const indexed = new WeakMap<Entity[], { length: number; byName: Map<string, Entity> }>()

/**
 * Looks pages up by any of their names (an exact name wins over a nickname). Worked out once per list
 * of pages (SPEED-7: every Markdown box on a page asked again, and a page grew slower as the world
 * did), so the map it gives back is shared: never change it.
 */
export function nameIndex(entities: Entity[]): Map<string, Entity> {
  const kept = indexed.get(entities)
  if (kept && kept.length === entities.length) return kept.byName
  const byName = new Map<string, Entity>()
  for (const e of entities) for (const n of (e.aliases ?? []).map((a) => a.trim().toLowerCase())) if (n && !byName.has(n)) byName.set(n, e)
  for (const e of entities) byName.set(e.name.trim().toLowerCase(), e)
  indexed.set(entities, { length: entities.length, byName })
  return byName
}

/**
 * A line of plain text (a summary, a detail) as players read it on paper or the TV: each [[link]]
 * becomes its words, so "[[Mother Hesha|an old woman]]" reads "an old woman" and the name behind
 * a label never shows. The server does the same for players' own copies (public.player_links).
 */
export const linkWordsOnly = (text: string) => text.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, name: string, label?: string) => (label ?? name).trim())

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The names of GM-only pages inside a short piece of plain text players will read at once (the name
 * of an item handed to the party, say), written as a [[link]] or not: "The Masked Duke" in "Letter
 * from the Masked Duke". Whole names only, of three letters or more, by any of a page's names, in
 * any capitals. Nicknames are GM only on every page, so a page players can see counts too when one
 * of its longer nicknames is there ("The Hollow King" for Lord Varric): then the nickname is named.
 * `known`: words players already read where the new text goes (the line it replaces); a name
 * already in them is no news, so only the names the new words bring are given back.
 */
export function secretNamesInPlain(text: string, pages: Entity[], known?: string) {
  const t = text.toLowerCase()
  const k = known?.toLowerCase()
  const found = new Map<string, string>()
  for (const p of pages) {
    if (p.template || found.has(p.id)) continue
    const hidden = p.visibility === 'gm'
    const own = p.name.trim().toLowerCase()
    for (const n of hidden ? [p.name, ...(p.aliases ?? [])] : (p.aliases ?? [])) {
      const name = n.trim().toLowerCase()
      if (name.length < 3) continue
      // On a page players can see, its own name is no secret, and nor is a short nickname that's a
      // link helper ("coin", "the lantern"): like the leak check, only nicknames of two words or
      // more and 12 letters or more count (tests/lib/secrets.ts).
      if (!hidden && (name === own || name.length < 12 || name.split(/\s+/).length < 2)) continue
      // Not \b: it only knows plain English letters, so "Élodie" would never match.
      const whole = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(name)}(?![\\p{L}\\p{N}])`, 'u')
      if (whole.test(t) && !(k && whole.test(k))) {
        found.set(p.id, hidden ? p.name : `${n.trim()} (a nickname of ${p.name})`)
        break
      }
    }
  }
  return [...found.values()]
}

/**
 * Rewrites [[Old]] and [[Old|label]] links (unless links is false), and a character's names in
 * :::for lines, in one piece of text. Only whole names in a :::for list change: "from" becomes
 * "to", and the first name "firstFrom" (when given) becomes "firstTo".
 */
export function renameInText(text: string, from: string, to: string, firstFrom?: string, firstTo?: string, links = true) {
  // A function, not a replacement string, so a "$" in the new name is just a "$" (WORLD-4).
  let out = links ? text.replace(new RegExp(`\\[\\[\\s*${escapeRe(from)}\\s*(\\||\\]\\])`, 'gi'), (_m, end: string) => `[[${to}${end}`) : text
  if (firstFrom !== undefined)
    out = out.replace(/^([ \t]*:::[ \t]*for(?![a-z0-9])[ \t:]*)(.*)$/gim, (_m, head: string, rest: string) => {
      // The names run up to a ":::" (a one-line passage's text, or a closing marker) or the end of the line.
      const cut = rest.indexOf(':::')
      const names = cut < 0 ? rest : rest.slice(0, cut)
      const swapped = names
        .split(/([ \t]*(?:,|&|\band\b)[ \t]*)/i)
        .map((part, i) => {
          if (i % 2) return part
          const n = part.trim().toLowerCase()
          const name = n === from.toLowerCase() ? to : firstFrom && n === firstFrom.toLowerCase() ? firstTo : undefined
          return name === undefined || !n ? part : part.replace(part.trim(), () => name)
        })
        .join('')
      return head + swapped + (cut < 0 ? '' : rest.slice(cut))
    })
  return out
}

/**
 * After a page is renamed: updates links on every page, session and map pin in the world. For a
 * player character, ":::for" passages follow the new name too, so they keep reaching the player.
 * A GM-only page's new name could be a secret (the Hooded Stranger is really Lord Vexis), so text
 * players can read keeps its links to the old name, which becomes one of the page's nicknames.
 * Returns a note for the GM about what was left alone or changed, or ''.
 */
/**
 * A renamed page's map pins that still carry exactly its old name as their label take the new one.
 * Never a token (its label is the name players see at the table), never a pin labelled otherwise, and
 * a GM-only page's new name never goes on a pin players can see. Gives back the pins it changed.
 */
export async function renamePins(worldId: string, before: Pick<Entity, 'name'>, after: Pick<Entity, 'id' | 'name' | 'visibility'>) {
  const from = before.name.trim()
  const to = after.name.trim()
  if (!from || !to || from === to) return []
  const hidden = after.visibility === 'gm'
  return db.transaction('rw', db.pins, async () => {
    const pins = await db.pins
      .where({ entityId: after.id })
      .filter((p) => p.worldId === worldId && !p.token && (p.label ?? '').trim() === from && !(hidden && (p.visibility !== 'gm' || !!p.revealedTo?.length)))
      .toArray()
    for (const p of pins) await db.pins.update(p.id, { label: to })
    return pins.map((p) => p.id)
  })
}

/**
 * `oldIsSecret` (a merge, src/mergePages.ts): the OLD name is the one players must not tie to this
 * page, so words they can read keep it as it is, and it is not added as another name of the page.
 */
export async function renameLinks(worldId: string, before: Entity, after: Entity, opts: { oldIsSecret?: boolean } = {}) {
  const from = before.name.trim()
  const to = after.name.trim()
  if (!from || from.toLowerCase() === to.toLowerCase()) return ''
  // Another page still called that (two "Gate Guard"s): "[[Gate Guard]]" may well mean that one, so
  // no link is rewritten; the GM is told, and links that meant this page can be fixed by hand.
  const twin = await db.entities
    .where({ worldId })
    .filter((e) => !e.template && e.id !== after.id && namesOf(e).includes(from.toLowerCase()))
    .first()
  if (twin) return `Links to “${from}” were left as they are: “${twin.name}” is ${twin.name.trim().toLowerCase() === from.toLowerCase() ? 'also called that' : 'also known by that name'}, so they may mean that page. Change any that meant this one to [[${to}]].`
  const hidden = after.visibility === 'gm' || !!opts.oldIsSecret
  const pc = after.type === 'pc'
  const first = (n: string) => n.split(/\s+/)[0]
  let firstFrom: string | undefined
  let firstTo: string | undefined
  if (pc) {
    // ":::for Kael" also reaches every other character called Kael: leave those alone, and write the
    // whole new name where the new first name is already someone else's.
    const others = await db.entities.where({ worldId }).filter((e) => e.type === 'pc' && !e.template && e.id !== after.id).toArray()
    const shared = (n: string) => others.some((e) => first(e.name.trim()).toLowerCase() === n.toLowerCase())
    firstFrom = first(from).toLowerCase() === first(to).toLowerCase() || shared(first(from)) ? '' : first(from)
    firstTo = shared(first(to)) ? to : first(to)
  }
  let kept = 0
  let forLines = 0
  /** Fixes one piece of text; "open" is true for text players can read. */
  const fix = (t: string | undefined, open = false) => {
    if (!t) return t
    const links = !(hidden && open)
    const out = renameInText(t, from, to, firstFrom, firstTo, links)
    if (!links && renameInText(t, from, to) !== t) kept++
    if (pc) {
      const was = renameInText(t, from, to, undefined, undefined, links).split('\n')
      forLines += out.split('\n').filter((l, i) => l !== was[i]).length
    }
    return out
  }
  // A renamed random table: "{Old name}" rolls in other tables follow it.
  const rolls = new RegExp(`\\{\\s*${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\}`, 'gi')
  const fixRolls = (entries: string[] | undefined) => (after.type === 'table' && entries ? entries.map((x) => x.replace(rolls, () => `{${to}}`)) : entries)
  await db.transaction('rw', [db.entities, db.sessions, db.pins, db.history, db.campaigns, db.worlds], async () => {
    for (const e of await db.entities.where({ worldId }).toArray()) {
      const open = !e.template && (e.visibility !== 'gm' || !!e.revealedTo?.length)
      // A detail that links to the page says its new name (players get such a detail only when they can see the page).
      const fields = e.fields.some((f) => f.to === after.id && f.value !== after.name) ? e.fields.map((f) => (f.to === after.id ? { ...f, value: after.name } : f)) : e.fields
      const next = { ...e, fields, body: fix(e.body, open)!, gmNotes: fix(e.gmNotes)!, summary: fix(e.summary, open)!, playerBody: fix(e.playerBody, open), entries: fixRolls(e.entries) }
      if (fields !== e.fields || next.body !== e.body || next.gmNotes !== e.gmNotes || next.summary !== e.summary || next.playerBody !== e.playerBody || JSON.stringify(next.entries) !== JSON.stringify(e.entries)) {
        await keepVersion(e, 'edit')
        await db.entities.put({ ...next, updatedAt: Date.now() })
      }
    }
    for (const s of await db.sessions.where({ worldId }).toArray()) {
      const next = {
        ...s,
        notes: fix(s.notes)!,
        happened: fix(s.happened),
        recap: fix(s.recap, s.visibility !== 'gm')!,
        // Moments and awards are read with the recap (CODE-3: these, the plan's scenes, clues and fights, and a campaign's words kept the old name).
        highlights: s.highlights?.map((h) => (typeof h?.text === 'string' ? { ...h, text: fix(h.text, s.visibility !== 'gm')! } : h)),
        lectern: s.lectern && { ...s.lectern, sceneText: fix(s.lectern.sceneText)! },
        prep: s.prep && {
          ...s.prep,
          strongStart: fix(s.prep.strongStart)!,
          scenes: s.prep.scenes?.map((x) => ({ ...x, text: fix(x.text)!, ...(x.readAloud ? { readAloud: fix(x.readAloud) } : {}) })),
          clues: s.prep.clues?.map((x) => ({ ...x, text: fix(x.text)! })),
          encounters: s.prep.encounters?.map((x) => ({ ...x, notes: fix(x.notes)! })),
        },
      }
      if (JSON.stringify(next) !== JSON.stringify(s)) await db.sessions.put(next)
    }
    // “The story so far” and a campaign's description are read by players unless the campaign is kept
    // GM only: the same rule as any words they read (a hidden page's new name is never written there).
    for (const c of await db.campaigns.where({ worldId }).toArray()) {
      const open = c.visibility !== 'gm'
      const storySoFar = fix(c.storySoFar, open)
      const description = fix(c.description, open) ?? c.description
      if (storySoFar !== c.storySoFar || description !== c.description) await db.campaigns.update(c.id, { storySoFar, description })
    }
    // The GM's own written summary of each campaign (never sent to anyone).
    await db.worlds
      .where('id')
      .equals(worldId)
      .modify((w) => {
        const all = w.gmScreen?.campaignSummaries
        if (!all || !w.gmScreen) return
        for (const [k, v] of Object.entries(all)) if (v && typeof v.text === 'string') all[k] = { ...v, text: fix(v.text)! }
      })
    for (const p of await db.pins.where({ worldId }).toArray()) {
      const note = fix(p.note, p.visibility !== 'gm')!
      if (note !== p.note) await db.pins.update(p.id, { note })
    }
    // The links left alone still find the page, by its old name.
    const me = kept && !opts.oldIsSecret ? await db.entities.get(after.id) : undefined
    if (me && !namesOf(me).includes(from.toLowerCase())) await db.entities.update(me.id, { aliases: [...(me.aliases ?? []), from], updatedAt: Date.now() })
  })
  const notes: string[] = []
  if (kept && opts.oldIsSecret)
    notes.push(
      `${kept === 1 ? 'One place your players can read still says' : `${kept} places your players can read still say`} “${from}”. Those words were left as they are, so nothing tells players that “${from}” and “${to}” are one. Change them by hand if players may know.`,
    )
  else if (kept)
    notes.push(
      `This page is GM only, so its new name stays secret: ${kept === 1 ? 'one place your players can read still says' : `${kept} places your players can read still say`} “${from}”. “${from}” is now one of this page’s other names, so those links still work.`,
    )
  if (forLines) notes.push(`${forLines === 1 ? 'One secret passage' : `${forLines} secret passages`} for ${from} now ${forLines === 1 ? 'uses' : 'use'} the new name.`)
  return notes.join('\n\n')
}
