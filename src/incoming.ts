import { cleanCalendar } from './calendar'
import { cleanDrawing } from './mapDrawing'
import type { WorldMap } from './db'

/**
 * Worlds and maps that come from outside this device (a backup someone else made, or another
 * device's copy through sync), made safe to keep before they're saved. One odd value must not be
 * able to stop the app or a world from opening, or run anything: the calendar and a map's drawing
 * are cleaned (see cleanCalendar and cleanDrawing), names are text, and the world's lists and
 * settings are lists and settings. What the app itself made comes back the same.
 */

type Loose = Record<string, unknown>
const isLoose = (v: unknown): v is Loose => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
/** The world's lists, and what each holds. */
const LISTS = { customTypes: isLoose, partyFields: (x: unknown) => typeof x === 'string', pcSheet: isLoose, partyCoin: isLoose, ages: isLoose, handouts: isLoose }
const SETTINGS = ['gmScreen', 'safety', 'weather', 'showing', 'spread', 'playerSheets'] as const

export function cleanWorld<T extends object>(world: T): T {
  const w = world as unknown as Loose
  const out: Loose = { ...w, name: text(w.name) }
  for (const k of ['description', 'system'] as const) if (w[k] !== undefined && typeof w[k] !== 'string') out[k] = text(w[k])
  if (w.coverId !== undefined && typeof w.coverId !== 'string') delete out.coverId
  if (w.look !== undefined && typeof w.look !== 'string') delete out.look
  for (const [k, ok] of Object.entries(LISTS)) {
    const v = w[k]
    if (Array.isArray(v)) out[k] = v.filter(ok)
    else if (v !== undefined) delete out[k]
  }
  // The world's own kinds of page: each told apart by its id, and with a name for one and for several (the app reads both).
  if (Array.isArray(out.customTypes))
    out.customTypes = (out.customTypes as Loose[])
      .filter((c) => typeof c.id === 'string' && !!c.id)
      .map((c) => {
        const one = typeof c.one === 'string' ? c.one : text(c.one) || text(c.many) || 'Other'
        return { ...c, one, many: typeof c.many === 'string' ? c.many : text(c.many) || `${one}s`, icon: typeof c.icon === 'string' ? c.icon : '📄' }
      })
  for (const k of SETTINGS) if (w[k] != null && !isLoose(w[k])) delete out[k]
  if (w.calendar !== undefined) out.calendar = cleanCalendar(w.calendar)
  return out as unknown as T
}

export function cleanMap<T extends object>(map: T): T {
  const m = map as Partial<WorldMap>
  if (m.drawing === undefined) return map
  const drawing = cleanDrawing(m.drawing)
  // a drawing on top of the map's own picture would draw over the picture it's drawn on
  if (drawing?.underlay && (drawing.underlay.imageId === m.imageId || drawing.underlay.imageId === m.playerImageId)) delete drawing.underlay
  return { ...map, drawing }
}

const texts = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' || typeof x === 'number').map(text) : undefined)

/**
 * A page from outside this device, made safe to open (SEC-2): its name, summary, text and notes are
 * text; its tags, nicknames and details are lists of the right things. One odd page (a name that's a
 * number, tags that are a word) used to stop its whole world from opening.
 */
export function cleanEntity<T extends object>(entity: T): T {
  const e = entity as unknown as Loose
  const out: Loose = { ...e, name: text(e.name), summary: text(e.summary), body: text(e.body), gmNotes: text(e.gmNotes), tags: texts(e.tags) ?? [] }
  if (e.playerBody !== undefined && typeof e.playerBody !== 'string') out.playerBody = text(e.playerBody)
  for (const k of ['aliases', 'gmTags', 'revealedTo', 'entries'] as const) {
    if (e[k] === undefined) continue
    const list = texts(e[k])
    if (list) out[k] = list
    else delete out[k]
  }
  out.fields = Array.isArray(e.fields) ? e.fields.filter(isLoose).map((f) => ({ ...f, key: text(f.key), value: text(f.value) })) : []
  for (const k of ['relations', 'clocks', 'objectives', 'rewards'] as const) if (e[k] !== undefined && !Array.isArray(e[k])) delete out[k]
  for (const k of ['relations', 'clocks', 'objectives', 'rewards'] as const) if (Array.isArray(out[k])) out[k] = (out[k] as unknown[]).filter(isLoose)
  return out as unknown as T
}
