import { useEffect, useState } from 'react'
import { newId, type EncounterFoe } from '../db'
import { parseFighters, type FighterLine } from '../encounters'

/**
 * "Your first game" (the owner's answers 11a to 15b, December 2026): what the walk remembers about a
 * world, kept on this device only (localStorage `atlas.firstGame.<world>`), and its plain sums.
 *
 * The walk itself keeps nothing in the world: what it makes is an ordinary campaign, ordinary pages
 * and an ordinary session. Here it notes only which step it is on, which shape it is in, the ids of
 * what it made (so it can show them and take them back), and the rows typed but not yet made, so
 * nothing typed is lost by leaving or by moving between the two shapes.
 */

/**
 * on: the full-screen walk, one step at a time. page: left for now, it is the Desk (the same parts as
 * one page). away: the ordinary Desk, with the walk waiting in Getting started. done: finished or put away.
 */
export type WalkState = 'on' | 'page' | 'away' | 'done'

export const STEP_IDS = ['game', 'party', 'town', 'session', 'players', 'play'] as const
export type StepId = (typeof STEP_IDS)[number]

export interface Walk {
  state: WalkState
  step: number
  campaignId?: string
  townId?: string
  /** Pages made in the town step: its places and its people. */
  placeIds?: string[]
  peopleIds?: string[]
  sessionId?: string
  /** Step 5 answered: some things revealed, or kept as they were ("Not yet"). */
  players?: 'revealed' | 'kept'
  /** The rows typed and not yet made, by step (names typed by the GM, on this device only). */
  drafts?: Partial<Record<StepId, unknown>>
}

const key = (worldId: string) => `atlas.firstGame.${worldId}`
const EVENT = 'atlas-first-game'

export function readWalk(worldId: string): Walk | null {
  try {
    const raw = localStorage.getItem(key(worldId))
    if (!raw) return null
    const w = JSON.parse(raw) as Partial<Walk>
    if (!w || typeof w !== 'object' || !['on', 'page', 'away', 'done'].includes(w.state as string)) return null
    return { ...w, state: w.state as WalkState, step: Math.max(0, Math.min(STEP_IDS.length - 1, Number(w.step) || 0)) }
  } catch {
    return null
  }
}

export function writeWalk(worldId: string, patch: Partial<Walk>) {
  const next: Walk = { state: 'on', step: 0, ...readWalk(worldId), ...patch }
  try {
    localStorage.setItem(key(worldId), JSON.stringify(next))
  } catch {
    // A private window: it lasts until the page closes.
  }
  window.dispatchEvent(new Event(EVENT))
  return next
}

/** A step's typed rows, kept as they are typed. */
export function writeDraft(worldId: string, step: StepId, value: unknown) {
  const w = readWalk(worldId)
  if (!w) return
  writeWalk(worldId, { drafts: { ...w.drafts, [step]: value } })
}

/** Starts the walk (a new game world, or Getting started's "Set it up step by step"). Getting started is marked as begun, so it is there afterwards. */
export function startWalk(worldId: string, state: 'on' | 'page' = 'on', campaignId?: string) {
  const was = readWalk(worldId)
  writeWalk(worldId, { state, step: was?.step ?? 0, ...(campaignId && !was?.campaignId ? { campaignId } : {}) })
  try {
    localStorage.setItem(`gettingStarted.started.${worldId}`, '1')
  } catch {
    // Not remembered: the card still shows while the world is new.
  }
}

/** The walk as this device has it, following every change (this tab's and other tabs'). */
export function useWalk(worldId: string | undefined) {
  const [walk, setWalk] = useState(() => (worldId ? readWalk(worldId) : null))
  useEffect(() => {
    if (!worldId) return
    const again = () => setWalk(readWalk(worldId))
    again()
    window.addEventListener(EVENT, again)
    window.addEventListener('storage', again)
    return () => {
      window.removeEventListener(EVENT, again)
      window.removeEventListener('storage', again)
    }
  }, [worldId])
  return walk
}

/**
 * Whether a world may have the walk at all: a GM's own world with a game in it (or one made "Running a
 * game in it" and not yet given its campaign), never an example, a player's copy or a co-GM's, and
 * only while it has no session but the walk's own. Starter kits arrive with a session, so they never
 * get it.
 */
export function walkAllowed(f: { example: boolean; joined: boolean; coGm: boolean; hideGame: boolean; sessions: { id: string }[]; walk: Pick<Walk, 'sessionId'> | null }) {
  if (f.example || f.joined || f.coGm || f.hideGame) return false
  return f.sessions.every((s) => s.id === f.walk?.sessionId)
}

/** One line of the fight, read as the Lectern's add box reads it ("4 bandits hp 11 ac 12"), as a planned foe. */
export function foeOf(line: string): EncounterFoe | null {
  const f = parseFighters(line)
  if (!f) return null
  return foeFrom(f)
}

export function foeFrom(f: FighterLine): EncounterFoe {
  const dice = !!f.hp && /d/i.test(f.hp)
  return {
    id: newId(),
    name: f.name,
    count: f.count,
    ...(f.hp ? (dice ? { hpDice: f.hp } : { hp: Number(f.hp) }) : {}),
    ...(f.ac ? { ac: f.ac } : {}),
    side: f.side,
  }
}

/** The fight's lines, blanks and lines with no name left out. */
export const foesOf = (lines: string[]) => lines.map(foeOf).filter((f): f is EncounterFoe => !!f)

/** "4 × Bandit, HP 11, AC 12": what a line will put in the fight, in words. */
export function foeWords(f: EncounterFoe) {
  return [`${f.count > 1 ? `${f.count} × ` : ''}${f.name}${f.side === 'ally' ? ' (on your side)' : ''}`, f.hpDice ? `HP ${f.hpDice}${f.count > 1 ? ' each, rolled' : ''}` : f.hp ? `HP ${f.hp}` : '', f.ac && `AC ${f.ac}`].filter(Boolean).join(', ')
}

/** "these 7", "it": what a Make button counts. */
export const makeWords = (n: number) => (n === 1 ? 'Make it' : `Make these ${n}`)

/** How many of the five parts are done, and the next one (none once all five are). */
export function progressOf(done: Record<StepId, boolean>) {
  const parts = STEP_IDS.filter((s) => s !== 'play')
  return { count: parts.filter((s) => done[s]).length, next: STEP_IDS.find((s) => !done[s]) }
}

/** Getting started's steps the walk covers: once it is finished they are no longer listed (the owner's 15b). */
export const WALK_COVERS = ['campaign', 'party', 'session', 'pages', 'reveal']
