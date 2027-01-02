import { useCallback, useState } from 'react'
import { isOver, stageOf, type CalDate, type Campaign, type CampaignSummaryWords, type Entity, type LifeStatus, type Session, type World, type WorldCalendar } from './db'
import { formatDate, toDays } from './calendar'
import { stripForTable } from './Markdown'
import { notesFromPlay, pagesPlayersRead, partyOf, sessionStage } from './sessions'
import { plainLinks, showDay } from './text'

/**
 * The whole campaign in one place (History › Summary, src/pages/CampaignSummary.tsx; the owner's
 * picks of December 2026: 1b two versions, 3 every part with ticks, 4a a written summary with arcs,
 * 5b in the one-file export too).
 *
 * Two versions of the same sums: the GM's (everything, secrets and the "What happened" notes
 * included) and the players' (only what players can see, worked out from the pages and sessions
 * the viewer is given, as any player copy is). The GM's written summary is the GM's own
 * (gmScreen.campaignSummaries, never sent); the players' written part is the campaign's storySoFar,
 * which players already get. Nothing new is kept on a campaign, session or page.
 */

export type SummaryPart = 'written' | 'glance' | 'sessions' | 'loose' | 'cast' | 'best'

export const SUMMARY_PARTS: { id: SummaryPart; label: string }[] = [
  { id: 'written', label: 'The summary' },
  { id: 'glance', label: 'At a glance' },
  { id: 'sessions', label: 'Session by session' },
  { id: 'loose', label: 'Loose ends' },
  { id: 'cast', label: 'The cast' },
  { id: 'best', label: 'The best bits' },
]

/** A part's name in the GM's version or the players' (they read “Still open”, and their own story so far). */
export const partLabel = (p: { id: SummaryPart; label: string }, gm: boolean) => (gm ? p.label : p.id === 'written' ? 'The story so far' : p.id === 'loose' ? 'Still open' : p.label)

const PARTS_KEY = 'summary.parts.off'

function readOff(): SummaryPart[] {
  try {
    const v = JSON.parse(localStorage.getItem(PARTS_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is SummaryPart => SUMMARY_PARTS.some((p) => p.id === x)) : []
  } catch {
    return []
  }
}

/** Which parts are ticked, kept on this device (all of them to start with): the page, the print and Copy follow them. */
export function useSummaryParts() {
  const [off, setOff] = useState<SummaryPart[]>(readOff)
  const toggle = useCallback((part: SummaryPart, on: boolean) => {
    setOff((was) => {
      const next = on ? was.filter((p) => p !== part) : [...new Set([...was, part])]
      try {
        localStorage.setItem(PARTS_KEY, JSON.stringify(next))
      } catch {
        // Not remembered this time.
      }
      return next
    })
  }, [])
  const has = useCallback((part: SummaryPart) => !off.includes(part), [off])
  return { has, toggle }
}

export interface SummarySessionLine {
  id: string
  number: number
  title: string
  date?: string
  worldDate?: CalDate
  /** One line of what happened: the GM's "In short" from Wrap up, else the start of the recap. */
  line: string
}

export interface SummaryFacts {
  played: Session[]
  glance: {
    sessions: number
    firstDay?: string
    lastDay?: string
    worldFrom?: CalDate
    worldTo?: CalDate
    /** Days in the world from the first session to the last, when the calendar can count them. */
    worldDays?: number
    party: { id: string; name: string; status?: LifeStatus | null }[]
    people: number
    places: number
    questsDone: number
    questsOpen: number
    questsFailed: number
  }
  sessions: SummarySessionLine[]
  loose: {
    quests: { id: string; name: string; active: boolean; progress: string }[]
    clocks: { id: string; ownerId: string; owner: string; name: string; filled: number; segments: number }[]
    /** The GM's only: what is still waiting in the plan of the session in hand. */
    waiting?: { session: number; clues: string[]; scenes: string[] }
  }
  cast: {
    /** Faces met in the most sessions, most first. */
    most: { id: string; name: string; type: Entity['type']; sessions: number; status?: LifeStatus | null }[]
    /** Who died, went missing or was captured: met in the campaign, or one of the party. */
    fates: { id: string; name: string; status: LifeStatus }[]
  }
  best: {
    quotes: { text: string; who?: string; session: number }[]
    moments: { text: string; session: number }[]
    awards: [string, { text: string; session: number }[]][]
  }
}

/** Plain words of a stretch of Markdown, on one line: links as names, no pictures, no formatting marks. */
export const plainLine = (text: string) =>
  plainLinks(text)
    .replace(/^#+\s*/gm, '')
    .replace(/[*_`>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/** The first sentence or two of some words, up to about a line and a half. */
export function shortLine(text: string, max = 220) {
  const t = plainLine(text)
  if (t.length <= max) return t
  const cut = t.slice(0, max)
  const stop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '))
  return stop > 60 ? cut.slice(0, stop + 1) : `${cut.replace(/\s+\S*$/, '')}…`
}

const IN_SHORT = /^\s*[-*]\s*In short:\s*(.+)$/m

/** The GM's own text with its GM-only and for-one-player passages in plain words, for a line with no boxes to draw them in (CAMPAIGN-8). */
const secretsInWords = (text: string) =>
  text.replace(/^[ \t]*:::[ \t]*(gm\b|for\b[^\n]*)[^\n]*\n([\s\S]*?)(?:^[ \t]*:::[ \t]*$|$(?![\s\S]))/gim, (_all, who: string, inside: string) => {
    const words = inside.replace(/\s+/g, ' ').trim()
    return words ? `(${/^gm/i.test(who) ? 'GM only' : who.trim().replace(/^for/i, 'For')}: ${words})\n` : ''
  })

/** The one line for a session: the GM reads their own "In short" first, players the recap. */
export function sessionLine(s: Session, gm: boolean) {
  if (gm) {
    const short = notesFromPlay(s).match(IN_SHORT)?.[1]
    if (short?.trim()) return shortLine(short)
  }
  const recap = gm ? secretsInWords(s.recap) : stripForTable(s.recap)
  if (recap.trim()) return shortLine(recap)
  if (gm) {
    const first = notesFromPlay(s)
      .split('\n')
      .map((l) => l.replace(/^\s*[-*]\s*(\d{1,2}:\d{2}\s*)?/, '').trim())
      .find(Boolean)
    if (first) return shortLine(first)
  }
  return ''
}

const named = (who?: string) => who?.trim().replace(/\s*:.*$/, '') ?? ''

/** Whether a page counts for this campaign: one of its own, or the shared world's. */
const ofCampaign = (e: Entity, campaignId: string) => !e.campaignId || e.campaignId === campaignId

/**
 * The sums for one campaign. `sessions` and `entities` are what the viewer may see (the GM's whole
 * lists, or a player's); `gm` says which version, so the GM's own notes are read only for the GM's.
 */
export function summaryFacts({ campaign, sessions, entities, calendar, gm }: { campaign: Pick<Campaign, 'id'>; sessions: Session[]; entities: Entity[]; calendar?: WorldCalendar; gm: boolean }): SummaryFacts {
  const mine = sessions.filter((s) => s.campaignId === campaign.id).sort((a, b) => a.number - b.number)
  const played = mine.filter((s) => sessionStage(s) === 'played')
  const byId = new Map(entities.map((e) => [e.id, e]))
  const party = partyOf(entities, campaign.id)

  // Who and where came up, by how many sessions: what happened in play, not everything the plan linked
  // (CAMPAIGN-16), by the same sum players' copies come with (src/sessions.ts), so the two versions agree.
  const met = new Map<string, number>()
  for (const s of played) for (const id of new Set(gm ? pagesPlayersRead(s) : (s.entityIds ?? []))) met.set(id, (met.get(id) ?? 0) + 1)
  const metPages = [...met.keys()].map((id) => byId.get(id)).filter((e): e is Entity => !!e && !e.template)
  const people = metPages.filter((e) => e.type === 'npc')
  const quests = entities.filter((e) => e.type === 'quest' && !e.template && ofCampaign(e, campaign.id))

  const days = played.map((s) => s.date).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort()
  const dated = played.filter((s) => s.worldDate)
  const worldFrom = dated[0]?.worldDate
  const worldTo = dated[dated.length - 1]?.worldDate
  let worldDays: number | undefined
  if (calendar && worldFrom && worldTo) {
    try {
      const n = toDays(calendar, worldTo) - toDays(calendar, worldFrom)
      worldDays = Number.isFinite(n) && n >= 0 ? n : undefined
    } catch {
      worldDays = undefined
    }
  }

  // What is still waiting: the session in hand is the first one not played after the last one played.
  let waiting: SummaryFacts['loose']['waiting']
  if (gm) {
    const last = played[played.length - 1]
    const inHand = mine.find((s) => sessionStage(s) !== 'played' && (!last || s.number > last.number)) ?? last
    const clues = (inHand?.prep?.clues ?? []).filter((c) => !c.done && c.text.trim()).map((c) => plainLine(c.text))
    const scenes = (inHand?.prep?.scenes ?? []).filter((c) => !c.done && c.text.trim()).map((c) => plainLine(c.text))
    if (inHand && (clues.length || scenes.length)) waiting = { session: inHand.number, clues, scenes }
  }

  // (for players without GM-only passages, and with a link's own words instead of the page behind it, awards too)
  const forThem = (t: string) => plainLinks(stripForTable(t)).trim()
  const lights = played.flatMap((s) => (s.highlights ?? []).map((h) => ({ ...h, ...(gm ? {} : { text: forThem(h.text), who: h.who && forThem(h.who) }), session: s.number })))
  const awards = new Map<string, { text: string; session: number }[]>()
  for (const h of lights)
    if (h.kind === 'award' && h.text.trim()) {
      const who = named(h.who) || 'The table'
      awards.set(who, [...(awards.get(who) ?? []), { text: h.text.trim(), session: h.session }])
    }

  const fates = new Map<string, { id: string; name: string; status: LifeStatus }>()
  for (const e of [...party, ...people]) if (e.status && e.status !== 'alive') fates.set(e.id, { id: e.id, name: e.name, status: e.status })

  return {
    played,
    glance: {
      sessions: played.length,
      firstDay: days[0],
      lastDay: days[days.length - 1],
      worldFrom,
      worldTo,
      worldDays,
      party: party.map((e) => ({ id: e.id, name: e.name, status: e.status })),
      people: people.length,
      places: metPages.filter((e) => e.type === 'location' || e.type === 'shop').length,
      questsDone: quests.filter((e) => stageOf(e) === 'done').length,
      questsOpen: quests.filter((e) => !isOver(e)).length,
      questsFailed: quests.filter((e) => stageOf(e) === 'failed').length,
    },
    sessions: played.map((s) => ({ id: s.id, number: s.number, title: s.title, date: s.date || undefined, worldDate: s.worldDate, line: sessionLine(s, gm) })),
    loose: {
      quests: quests
        .filter((e) => !isOver(e))
        .sort((a, b) => Number(stageOf(b) === 'active') - Number(stageOf(a) === 'active') || a.name.localeCompare(b.name))
        .map((e) => {
          const list = e.objectives ?? []
          return { id: e.id, name: e.name, active: stageOf(e) === 'active', progress: list.length ? `${list.filter((o) => o.done).length} of ${list.length} done` : '' }
        }),
      clocks: entities
        .filter((e) => !e.template && ofCampaign(e, campaign.id))
        .flatMap((e) => (e.clocks ?? []).filter((c) => (gm || c.known) && c.filled < c.segments).map((c) => ({ id: c.id, ownerId: e.id, owner: e.name, name: c.name, filled: c.filled, segments: c.segments }))),
      ...(waiting ? { waiting } : {}),
    },
    cast: {
      most: metPages
        .filter((e) => e.type === 'npc' || e.type === 'faction')
        .map((e) => ({ id: e.id, name: e.name, type: e.type, sessions: met.get(e.id) ?? 0, status: e.status }))
        .sort((a, b) => b.sessions - a.sessions || a.name.localeCompare(b.name))
        .slice(0, 12),
      fates: [...fates.values()],
    },
    best: {
      quotes: lights.filter((h) => h.kind === 'quote' && h.text.trim()).map((h) => ({ text: plainLine(h.text), who: h.who ? plainLine(h.who) : undefined, session: h.session })),
      moments: lights.filter((h) => h.kind === 'moment' && h.text.trim()).map((h) => ({ text: plainLine(h.text), session: h.session })),
      awards: [...awards].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])),
    },
  }
}

export const STATUS_WORD: Record<LifeStatus, string> = { alive: 'alive', dead: 'fell', missing: 'went missing', captured: 'was captured' }

export const inWords = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : (names[0] ?? ''))

/** The real days and the days in the world the campaign covers, in words. */
export function spanWords(g: SummaryFacts['glance'], calendar?: WorldCalendar) {
  const real = g.firstDay ? (g.firstDay === g.lastDay ? showDay(g.firstDay) : `${showDay(g.firstDay)} to ${showDay(g.lastDay!)}`) : ''
  const from = formatDate(calendar, g.worldFrom, false)
  const to = formatDate(calendar, g.worldTo, false)
  const world = from ? (from === to ? from : `${from} to ${to}`) + (g.worldDays ? ` (${g.worldDays} ${g.worldDays === 1 ? 'day' : 'days'})` : '') : ''
  return { real, world }
}

/** The GM's written summary of a campaign, as kept on the world. */
export const writtenOf = (world: Pick<World, 'gmScreen'> | undefined, campaignId: string): CampaignSummaryWords | undefined => world?.gmScreen?.campaignSummaries?.[campaignId]

/**
 * The summary as plain text with Markdown headings, for Copy: only the ticked parts, in the page's
 * order. `written` is the written part this version shows (the GM's summary, or the story so far).
 */
export function summaryText({ name, facts, has, written, calendar, gm }: { name: string; facts: SummaryFacts; has: (p: SummaryPart) => boolean; written?: string; calendar?: WorldCalendar; gm: boolean }) {
  const out: string[] = [`# ${name}`]
  const g = facts.glance
  if (has('written') && written?.trim()) out.push(gm ? '## The summary' : '## The story so far', plainLinks(written).trim())
  if (has('glance')) {
    const { real, world } = spanWords(g, calendar)
    const lines = [
      `- ${g.sessions} ${g.sessions === 1 ? 'session' : 'sessions'} played${real ? `, ${real}` : ''}`,
      world && `- In the world: ${world}`,
      g.party.length && `- The party: ${inWords(g.party.map((p) => (p.status && p.status !== 'alive' ? `${p.name} (${STATUS_WORD[p.status]})` : p.name)))}`,
      `- ${g.people} ${g.people === 1 ? 'person' : 'people'} met, ${g.places} ${g.places === 1 ? 'place' : 'places'} visited`,
      `- ${gm ? 'Quests' : 'Leads'}: ${g.questsDone} done, ${g.questsOpen} still open${g.questsFailed ? `, ${g.questsFailed} failed` : ''}`,
    ].filter(Boolean)
    out.push('## At a glance', lines.join('\n'))
  }
  if (has('sessions') && facts.sessions.length)
    out.push(
      '## Session by session',
      facts.sessions
        .map((s) => {
          const when = [s.date ? showDay(s.date) : '', formatDate(calendar, s.worldDate, false)].filter(Boolean).join(' · ')
          return `- #${s.number} ${s.title}${when ? ` (${when})` : ''}${s.line ? `: ${s.line}` : ''}`
        })
        .join('\n'),
    )
  if (has('loose')) {
    const l = facts.loose
    const lines = [
      ...l.quests.map((q) => `- ${gm ? 'Quest' : 'Lead'}: ${q.name}${q.active ? ' (in play)' : ''}${q.progress ? `, ${q.progress}` : ''}`),
      ...l.clocks.map((c) => `- Clock: ${c.name} (${c.owner}), ${c.filled} of ${c.segments}`),
      ...(l.waiting?.clues ?? []).map((t) => `- Clue not found yet: ${t}`),
      ...(l.waiting?.scenes ?? []).map((t) => `- Scene not played yet: ${t}`),
    ]
    if (lines.length) out.push(gm ? '## Loose ends' : '## Still open', lines.join('\n'))
  }
  if (has('cast') && (facts.cast.most.length || facts.cast.fates.length)) {
    const lines = [...facts.cast.most.map((c) => `- ${c.name}: ${c.sessions} ${c.sessions === 1 ? 'session' : 'sessions'}`), ...facts.cast.fates.map((f) => `- ${f.name} ${STATUS_WORD[f.status]}`)]
    out.push('## The cast', lines.join('\n'))
  }
  if (has('best')) {
    const b = facts.best
    const lines = [
      ...b.quotes.map((q) => `- “${q.text}”${q.who ? ` (${q.who})` : ''}, session ${q.session}`),
      ...b.moments.map((m) => `- ${m.text} (session ${m.session})`),
      ...b.awards.flatMap(([who, list]) => list.map((a) => `- Award to ${who}: ${a.text} (session ${a.session})`)),
    ]
    if (lines.length) out.push('## The best bits', lines.join('\n'))
  }
  return out.join('\n\n') + '\n'
}

/** How Claude is asked to lay the summary out: the whole campaign in one go, or arc by arc. */
export type SummaryShape = 'whole' | 'arcs'

export const shapeWords = (shape: SummaryShape, length: string) =>
  shape === 'arcs'
    ? `Split the campaign into its story arcs (two to six of them, each a run of sessions that belongs together). For each arc write a "## " heading naming it with the sessions it covers, like "## The Drowned Bell (sessions 1 to 4)", then ${length}.`
    : `Write it as one piece, ${length}.`

/** What to send Claude for the GM's own summary: every session played, the GM's notes and secrets included. */
export function gmSummaryAsk({ campaign, facts, entities, system, shape }: { campaign: Pick<Campaign, 'name' | 'description'>; facts: SummaryFacts; entities: Entity[]; system?: string; shape: SummaryShape }) {
  const byId = new Map(entities.map((e) => [e.id, e]))
  const sessions = facts.played
    .map((s) => {
      const happened = notesFromPlay(s).trim()
      const lights = (s.highlights ?? []).map((h) => `- ${h.kind}: ${h.text}${h.who ? ` (${h.who})` : ''}`).join('\n')
      const met = [...new Set(s.entityIds ?? [])].map((id) => byId.get(id)?.name).filter(Boolean)
      return `<session number="${s.number}" title="${s.title.replace(/"/g, "'")}"${s.date ? ` played="${s.date}"` : ''}>
${s.recap.trim() ? `<recap>\n${s.recap.trim()}\n</recap>\n` : ''}${happened ? `<what_happened>\n${happened}\n</what_happened>\n` : ''}${lights ? `<highlights>\n${lights}\n</highlights>\n` : ''}${met.length ? `<pages_linked>${met.join(', ')}</pages_linked>\n` : ''}</session>`
    })
    .join('\n\n')
  const loose = facts.loose.quests.map((q) => `- ${q.name}${q.active ? ' (in play)' : ''}`).join('\n')
  const party = facts.glance.party.map((p) => `${p.name}${p.status && p.status !== 'alive' ? ` (${p.status})` : ''}`).join(', ')
  return {
    system: `You write a summary of a whole tabletop roleplaying campaign for its game master, to read before the next session or to come back to after a break. It is for the GM alone, so use everything given: the GM's own notes of what happened, secrets, what the players don't know yet. Say plainly what the players found out and what is still hidden from them. Past tense. ${shapeWords(shape, 'a few short paragraphs of what happened, who mattered, what was won or lost, and what changed in the world')} End with a short "## Still hanging" list of the threads left open and the secrets not yet found. Keep [[Name]] links as they are written, and add no others. Answer with the summary only: no title, no preamble.`,
    prompt: `Campaign: ${campaign.name}${system ? ` (${system})` : ''}${campaign.description.trim() ? `\n${campaign.description.trim()}` : ''}${party ? `\nThe party: ${party}` : ''}

${sessions || '(No sessions played yet.)'}${loose ? `\n\nQuests still open:\n${loose}` : ''}`,
    expectOut: shape === 'arcs' ? 1800 : 1200,
  }
}

/** The last session number a summary covers, for the "written up to" note. */
export const latestPlayed = (facts: SummaryFacts) => facts.played[facts.played.length - 1]?.number
