import { blankEntity, db, saveEntity, type Entity } from '../db'
import { saveFileAsAsset } from '../hooks'
import { outOfRoom } from '../undo'
import { reallyIs, type Gear, type Sheet } from './parse'

/**
 * Putting an imported sheet on a character page. Importing again (after a level-up) updates the same
 * page: the sheet's own section and its numbers change, and nothing else does. GM notes, secrets,
 * GM-only fields and anything written outside the sheet section stay as they were.
 *
 * Gear becomes item pages carried by the character (for the GM), or a list in the sheet section (for
 * a player, who can't make pages).
 *
 * What is only for the GM (Gear.secrets, the passages in a sheet's body) goes in GM-only passages of a
 * page's own text, which every server takes out; never in a summary or a detail.
 */

const HEADING = '## Character sheet'

/** The sheet as a section of a page, with where and when it came from. */
export function sheetSection(sheet: Sheet, gearAsList = false) {
  const when = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
  // Headings inside stay below the section's own, so the next import knows where the section ends.
  const list =
    gearAsList && sheet.gear?.length
      ? `\n\n### Gear\n\n${gearOf(sheet)
          .map((g) => `- ${gearLine(g)}`)
          .join('\n')}\n\n${gearOf(sheet)
          .map((g) => reallyIs(g, false))
          .filter(Boolean)
          .join('\n\n')}`
      : ''
  const body = (sheet.body + list).trim().replace(/^#{1,2} /gm, '### ')
  return `${HEADING}\n\n*Imported from ${sheet.source} on ${when}.*\n\n${body}`.trim()
}

/** Puts the sheet section in a page's text, replacing the one from the last import. */
export function withSheet(text: string, sheet: Sheet, gearAsList = false) {
  const section = sheetSection(sheet, gearAsList)
  const start = text.indexOf(HEADING)
  if (start < 0) return text.trim() ? `${text.trim()}\n\n${section}` : section
  const rest = text.slice(start + HEADING.length)
  const next = rest.search(/\n## /)
  const after = next < 0 ? '' : rest.slice(next).trim()
  return `${text.slice(0, start)}${section}${after ? `\n\n${after}` : ''}`.trim()
}

/** The sheet's fields over a page's: same names get the new value, new ones go on the end, GM-only ones are left alone. */
export function mergeFields(old: Entity['fields'], incoming: Sheet['fields']) {
  const out = old.filter((f) => f.key.trim() || f.value.trim()).map((f) => ({ ...f }))
  for (const f of incoming) {
    const same = out.find((o) => o.key.trim().toLowerCase() === f.key.toLowerCase())
    if (!same) out.push({ key: f.key, value: f.value })
    else if (!same.gm) same.value = f.value
  }
  return out
}

const both = (a: string | undefined, b: string | undefined) => (!b || a?.includes(b) ? a : a ? `${a}\n\n${b}` : b)

/**
 * The sheet's gear with repeats added together ("Dagger" twice is 2 daggers). Two unidentified things of
 * one name may be anything, so both sets of words are kept.
 */
export function gearOf(sheet: Sheet): Gear[] {
  const out = new Map<string, Gear>()
  for (const g of sheet.gear ?? []) {
    const k = g.name.toLowerCase()
    const had = out.get(k)
    out.set(k, had ? { ...had, quantity: had.quantity + g.quantity, equipped: had.equipped || g.equipped, ...((had.secrets || g.secrets) && { description: both(had.description, g.description), secrets: [...(had.secrets ?? []), ...(g.secrets ?? [])] }) } : { ...g })
  }
  return [...out.values()]
}

const WORN = 'Worn or in hand'

/** "Rope (2) ✓" (✓: worn or in hand). */
export const gearLine = (g: Gear) => `${g.name}${g.quantity > 1 ? ` (${g.quantity})` : ''}${g.equipped ? ' ✓' : ''}`

/** An item page's text: what the sheet says of it, and what it really is for the GM. */
const itemText = (g: Gear) => [g.description, reallyIs(g)].filter(Boolean).join('\n\n')

/**
 * Each piece of gear as an item page carried by the character. Items they already carry with the same
 * name are updated (how many, worn or not) rather than made twice; anything they carry that the sheet
 * no longer lists is left alone, since it may have been handed over or written by the GM. New items
 * are as visible as the character: a revealed character's gear is revealed too.
 */
async function applyGear(character: Entity, sheet: Sheet) {
  const gear = gearOf(sheet)
  if (!gear.length) return
  const carried = await db.entities
    .where({ worldId: character.worldId, type: 'item' })
    .filter((i) => i.heldBy === character.id)
    .toArray()
  const now = Date.now()
  const added: Entity[] = []
  for (const [n, g] of gear.entries()) {
    const had = carried.find((i) => i.name.trim().toLowerCase() === g.name.toLowerCase())
    const summary = g.equipped ? WORN : ''
    if (had) {
      // Their own summary stays; only the one the import wrote changes with the sheet.
      const next = { quantity: g.quantity, summary: had.summary && had.summary !== WORN ? had.summary : summary, body: had.body || itemText(g) }
      if (next.quantity !== had.quantity || next.summary !== had.summary || next.body !== had.body) await saveEntity({ ...had, ...next, updatedAt: now })
    } else {
      const item = blankEntity(character.worldId, 'item', g.name)
      added.push({
        ...item,
        summary,
        body: itemText(g),
        heldBy: character.id,
        quantity: g.quantity,
        visibility: character.visibility,
        createdAt: now + n,
        updatedAt: now + n,
      })
    }
  }
  if (added.length) await db.entities.bulkAdd(added)
}

/** Where character sheets keep their portraits (and anywhere under them): the app fetches these without asking. */
const PORTRAIT_HOSTS = ['dndbeyond.com', 'media-waterdeep.cursecdn.com', 'forge-vtt.com']
/** The biggest portrait the app takes. */
const PORTRAIT_MAX = 10 * 1024 * 1024
/** The kinds of picture a portrait can be (not SVG, which is a document more than a picture). */
const PORTRAIT_TYPE = /^image\/(png|jpeg|webp|gif|avif)$/

const knownHost = (host: string) => PORTRAIT_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))
/** An address on this computer or its network (or one written as numbers), which a sheet has no business sending the app to. */
const localHost = (host: string) => !host.includes('.') || /^[\d.]+$|^\[|\.(local|localhost|internal|lan|home|arpa)$/i.test(host)

/**
 * A portrait from the web. The address comes from a file someone else may have made, and fetching
 * it tells that website the GM's internet address, so the app only fetches from the sites sheets
 * come from (the same sites the Content-Security-Policy in public/_headers lets the app reach; any
 * other site would be blocked there anyway). Never from this computer or its network, never more
 * than 10 MB, and only an ordinary picture. A picture written into the file itself needs no fetching.
 */
async function fetchPortrait(worldId: string, url: string, name: string) {
  let target: URL
  try {
    target = new URL(url)
  } catch {
    return undefined
  }
  const embedded = target.protocol === 'data:'
  // ("localhost." is localhost too.)
  const host = target.hostname.replace(/\.+$/, '')
  if (!embedded) {
    if (target.protocol !== 'https:' || localHost(host) || !knownHost(host)) return undefined
  }
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), 20_000)
  try {
    const res = await fetch(target, {
      signal: stop.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      // Only a site sheets come from may send the app on somewhere else.
      redirect: embedded || knownHost(host) ? 'follow' : 'error',
    })
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    if (!res.ok || !PORTRAIT_TYPE.test(type) || Number(res.headers.get('content-length')) > PORTRAIT_MAX) return undefined
    if (res.redirected && !embedded && !knownHost(new URL(res.url).hostname.replace(/\.+$/, ''))) return undefined
    // Read a piece at a time, stopping past the limit (a site can leave out its size, or get it wrong).
    const parts: Uint8Array<ArrayBuffer>[] = []
    let size = 0
    const reader = res.body?.getReader()
    if (!reader) return undefined
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if ((size += value.length) > PORTRAIT_MAX) return void stop.abort()
      parts.push(value)
    }
    return await saveFileAsAsset(worldId, new Blob(parts, { type }), `${name} portrait`, [name])
  } catch (err) {
    // A full device is worth saying; anything else just means no portrait.
    if (outOfRoom(err)) throw err
    return undefined
  } finally {
    clearTimeout(timer)
  }
}

/**
 * The GM's import: a new character page, or an update to one. Returns its id. A new one is as visible as
 * the GM answered (“Can players see it?”, FIRSTRUN-15), and so is its gear; an update never changes who
 * can see the page.
 */
export async function applySheet(worldId: string, sheet: Sheet, intoId?: string, { visible = false }: { visible?: boolean } = {}): Promise<string> {
  const existing = intoId ? await db.entities.get(intoId) : undefined
  const e: Entity = existing ? structuredClone(existing) : blankEntity(worldId, 'pc', sheet.name)
  if (!existing && visible) e.visibility = 'players'
  e.summary = sheet.summary || e.summary
  e.fields = mergeFields(e.fields, sheet.fields)
  e.body = withSheet(e.body, sheet)
  if (!e.imageId && sheet.portraitUrl) e.imageId = await fetchPortrait(worldId, sheet.portraitUrl, sheet.name)
  e.updatedAt = Date.now()
  if (existing) await saveEntity(e)
  else await db.entities.add(e)
  await applyGear(e, sheet)
  return e.id
}

/** A player's import onto the character they play: what goes into their own editor to look over and save. */
export function playerSheet(entity: Entity, sheet: Sheet) {
  return {
    summary: sheet.summary || entity.summary,
    fields: mergeFields(entity.fields, sheet.fields).filter((f) => !f.gm),
    playerBody: withSheet(entity.playerBody ?? '', sheet, true),
  }
}
