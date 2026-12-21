/**
 * The lines a “Still says…” card shows, worked out again from the pages as they are each time it is
 * drawn (the scan itself is kept per list of pages: `linesNaming`), then sorted out by what the GM
 * already did with them (gmScreen.happened). Shared by the box, the cards and the Desk's line.
 */
import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Entity, type HappenedNote, type World } from '../db'
import { formatDate } from '../calendar'
import { nameIndex } from '../links'
import { useVisibleEntities } from '../hooks'
import { linesNaming, needlesOf, stillAs, pinsNaming, proposeFor, saysItAlready, sessionsNaming, tagFor, type Found, type Wording } from './sums'
import { modeOf, notesOf, type LineMode } from './keep'
import { pagePath } from '../paths'

/** The world's pages, pins, maps and sessions, as the GM has them. */
export function useWorldRows(worldId: string) {
  const pages = useVisibleEntities(worldId)
  const pins = useLiveQuery(() => db.pins.where({ worldId }).toArray(), [worldId])
  const maps = useLiveQuery(() => db.maps.where({ worldId }).toArray(), [worldId])
  const sessions = useLiveQuery(() => db.sessions.where({ worldId }).toArray(), [worldId])
  return { pages, pins: pins ?? [], maps: maps ?? [], sessions: sessions ?? [] }
}

/** The event's date in the world's words (“14 Ashfall 3011 AW”), or what was written, or ''. */
export function dateWordsOf(world: Pick<World, 'calendar'> | undefined, event: Entity | undefined) {
  if (!event) return ''
  if (event.eventWhen && world?.calendar) return formatDate(world.calendar, event.eventWhen, false)
  return event.eventDate?.trim() ?? ''
}

/** The new holder's or place's name, as the GM reads it. */
export const nameOfTo = (to: string | undefined, byId: Map<string, Entity>) => (to === 'party' ? 'the party' : to ? byId.get(to)?.name : undefined)

export interface CardLine extends Found {
  proposal?: string
  mode: LineMode
}

export interface Sorted {
  named: CardLine[]
  other: CardLine[]
  history: CardLine[]
  wording: Wording
}

/** The lines still to look at for one note: named, by another name (folded), and history (only counted). */
export function sortLines(subject: Entity, note: HappenedNote, pages: Entity[], world: Pick<World, 'calendar'> | undefined, date?: string): Sorted {
  const byId = new Map(pages.map((e) => [e.id, e]))
  const needles = needlesOf(subject, pages, note.kind, note.from)
  const wording: Wording = {
    kind: note.kind,
    date: date ?? dateWordsOf(world, note.event ? byId.get(note.event) : undefined),
    toName: note.kind === 'renamed' ? (note.name ?? subject.name) : nameOfTo(note.to, byId),
    needles,
  }
  const link = { index: nameIndex(pages), id: subject.id }
  const out: Sorted = { named: [], other: [], history: [], wording }
  for (const f of linesNaming(subject, pages, needles)) {
    if (f.rowId === note.event || note.closed?.includes(f.rowId)) continue
    if (note.dealt?.[f.rowId]?.includes(f.key.slice(f.rowId.length + 1))) continue
    if (saysItAlready(f.piece, wording)) continue
    // A line whose new words already wait beside it is told with Tell players now.
    // (By its own words for this kind: an earlier happening's wording beside it, of the same date, doesn't say this one.)
    if (f.aside !== undefined && (wording.kind === 'renamed' ? saysItAlready(f.aside, wording) : f.aside.includes(tagFor(wording.kind, wording.date, wording.toName)))) continue
    const line: CardLine = { ...f, proposal: proposeFor(f, wording, link), mode: modeOf(f, !!note.told) }
    ;(f.history ? out.history : f.byOther ? out.other : out.named).push(line)
  }
  return out
}

/** Pins and sessions that name the page, listed as links to where they can be changed. */
export function sortElsewhere(subject: Entity, note: HappenedNote, pages: Entity[], rows: Pick<ReturnType<typeof useWorldRows>, 'pins' | 'sessions'>) {
  const needles = needlesOf(subject, pages, note.kind, note.from)
  return { pins: pinsNaming(subject, rows.pins, needles, note.kind), ...sessionsNaming(subject, rows.sessions, needles) }
}

/** How many lines and on how many pages: “22 lines on 15 pages”. */
export function countWords(lines: { rowId: string }[]) {
  const pages = new Set(lines.map((l) => l.rowId)).size
  return `${lines.length} ${lines.length === 1 ? 'line' : 'lines'} on ${pages} ${pages === 1 ? 'page' : 'pages'}`
}

/**
 * The Desk's quiet lines in Needs you (17c): for each thing that happened, how many pages still say
 * otherwise, opening the first of them. Never urgent; gone once the cards are done or put away.
 */
export function useStillSaysNeeds(world: World | undefined, pages: Entity[]) {
  return useMemo(() => {
    if (!world) return []
    const out: { key: string; text: string; to: string }[] = []
    const byId = new Map(pages.map((e) => [e.id, e]))
    for (const [id, note] of Object.entries(notesOf(world))) {
      const subject = byId.get(id)
      if (!subject) continue
      const named = sortLines(subject, note, pages, world).named.filter((l) => !note.closed?.includes(l.rowId))
      const rowsLeft = [...new Set(named.map((l) => l.rowId))]
      if (!rowsLeft.length) continue
      out.push({
        key: `happened:${id}`,
        text: `${rowsLeft.length} ${rowsLeft.length === 1 ? 'page still speaks' : 'pages still speak'} of ${subject.name} ${stillAs(note.kind)}`,
        to: pagePath(world.id, rowsLeft[0]),
      })
    }
    return out
  }, [world, pages])
}

