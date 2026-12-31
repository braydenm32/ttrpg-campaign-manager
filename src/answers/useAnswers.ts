import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Entity, type Pin, type Session, type World, type WorldMap } from '../db'
import { useBuilding } from '../building'
import { useGameSystem } from '../gameSystem'
import { useCampaignFilter } from '../campaignPages'
import { usePlayingSession } from '../playingSession'
import { conditionsFor, gameOf, GAME_NAMES } from '../sheetSetup'
import { partyOf } from '../sessions'
import { askFirst } from '../review'
import type { Roll } from '../dice'
import type { Answer, AnswerFacts, RulesEntry } from './answers'
import type { RunContext } from './run'

/**
 * The sums and the acts (answers.ts, run.ts) and the data they read (the bestiary, a game's rules) are
 * loaded the first time something is typed in a box that answers, never with the first page.
 */
type Engine = Pick<typeof import('./answers'), 'answersFor' | 'prepareAnswers'> & Pick<typeof import('./run'), 'runAnswer' | 'staysOpen'> & Pick<typeof import('./AnswerRow'), 'AnswerRow'>
let engine: Engine | undefined
let loading: Promise<Engine> | undefined
const loadEngine = () =>
  (loading ??= Promise.all([import('./answers'), import('./run'), import('./AnswerRow')]).then(
    ([a, r, row]) => (engine = { answersFor: a.answersFor, prepareAnswers: a.prepareAnswers, runAnswer: r.runAnswer, staysOpen: r.staysOpen, AnswerRow: row.AnswerRow }),
  ))

/** The rules a game brings with the app (Look it up's 'bundled' sources), by the game's name. */
const BUNDLED: [RegExp, string, string][] = [
  [/daggerheart/i, 'daggerheart', 'Daggerheart SRD'],
  [/blades in the dark/i, 'blades', 'Blades in the Dark SRD'],
  [/pathfinder\s*2/i, 'pf2e', 'Pathfinder 2e'],
  [/starfinder\s*2/i, 'sf2e', 'Starfinder 2e'],
  [/pathfinder\s*1/i, 'pf1e', 'Pathfinder 1e'],
  [/starfinder\s*1/i, 'sf1e', 'Starfinder 1e'],
]

/** The rules small enough to ask for as soon as search opens. */
const SMALL = new Set(['daggerheart', 'blades'])

/** Daggerheart's and Blades in the Dark's rules (under 1 MB) are asked for when search first opens in a world of that game; the larger Pathfinder and Starfinder ones only once Look it up has them. */
async function rulesFor(system: string): Promise<AnswerFacts['rules']> {
  const own = BUNDLED.find(([re]) => re.test(system))
  if (!own) return undefined
  const { SOURCES } = await import('../lookup/sources')
  const { rulesFor: load, rulesIfLoaded } = await import('../lookup/fetch')
  const source = SOURCES[own[1]]
  const got = SMALL.has(own[1]) ? load(source) : rulesIfLoaded(source)
  if (!got) return undefined
  const r = await got
  return { name: own[2], source: own[1], entries: r.entries as RulesEntry[] }
}

/**
 * Everything a screen needs to give the answers (src/answers/index.ts): the world's facts, kept up
 * to date and folded once per change, the rolls that stay put while the box does, and Enter.
 */
export function useAnswers({
  world,
  entities,
  maps,
  isGM,
  onText,
  playing: given,
  pins: givenPins,
  idle = false,
}: {
  world: World | null | undefined
  entities: Entity[]
  maps: WorldMap[]
  isGM: boolean
  onText: (text: string) => void
  /** The session a roll made again is noted in, when the screen is that session's own (Tonight at its Lectern); else the one being played (`usePlayingSession`). */
  playing?: Pick<Session, 'id' | 'number' | 'campaignId'>
  /** The pins, when the screen reads them itself (Tonight reads them once, when its bar wakes); else they are watched here. */
  pins?: Pin[]
  /** Nothing is folded while the box sits idle (Tonight's bar with no focus and no words). */
  idle?: boolean
}) {
  const worldId = world?.id ?? ''
  const gm = isGM && !!world && !world.shared
  const building = useBuilding(world)
  const watched = useLiveQuery(() => (gm && !givenPins ? db.pins.where({ worldId }).toArray() : []), [worldId, gm, !givenPins])
  const pins = givenPins ?? watched
  const filter = useCampaignFilter(worldId)
  const playingNow = usePlayingSession(worldId)
  const playing = given ?? playingNow
  // A new item takes the session's campaign in a world with two or more, else the Campaign box's (as LootGive's callers do).
  const campaignId = (filter.campaigns.length > 1 ? playing?.campaignId : undefined) ?? filter.campaignId
  const system = useGameSystem(world, campaignId)
  const [eng, setEng] = useState(engine)
  const [beasts, setBeasts] = useState<RulesEntry[]>()
  const [rules, setRules] = useState<AnswerFacts['rules']>()
  // Something typed: the engine comes, and with it (below) the bestiary and the game's rules.
  const want = useCallback(() => {
    if (!engine) void loadEngine().then(setEng, () => (loading = undefined))
  }, [])
  useEffect(() => {
    if (!gm || !eng) return
    let gone = false
    void import('../lookup/fetch')
      .then(async ({ rulesFor: load }) => {
        const { SOURCES } = await import('../lookup/sources')
        const r = await load(SOURCES.beasts)
        if (!gone) setBeasts(r.entries as RulesEntry[])
      })
      .catch(() => {})
    return () => {
      gone = true
    }
  }, [gm, eng])
  useEffect(() => {
    if (!gm || building || !system || !eng) return
    let gone = false
    void rulesFor(system)
      .then((r) => !gone && setRules(r))
      .catch(() => {})
    return () => {
      gone = true
    }
  }, [gm, building, system, eng])
  // Folded once per change of the pages, maps or pins, never on a key (and only once something was typed; the pages' names once per list of pages).
  const prepared = useMemo(() => (idle ? undefined : eng?.prepareAnswers({ entities, maps, pins: pins ?? [] })), [idle, eng, entities, maps, pins])
  const party = useMemo(() => partyOf(entities, campaignId), [entities, campaignId])
  const facts = useMemo<AnswerFacts | undefined>(
    () =>
      world && prepared
        ? {
            world,
            gm,
            building,
            prepared,
            party,
            beasts,
            rules,
            conditions: gm && !building ? conditionsFor(world, system) : undefined,
            game: GAME_NAMES[gameOf(system)],
          }
        : undefined,
    [world, gm, building, prepared, party, beasts, rules, system],
  )
  // A roll stays the same while the box does; Enter makes a new one (kept under the same key).
  const made = useRef(new Map<string, unknown>())
  const [, redraw] = useState(0)
  const once = useCallback(<T,>(key: string, make: () => T): T => {
    if (!made.current.has(key)) made.current.set(key, make())
    return made.current.get(key) as T
  }, [])
  const list = useCallback(
    (text: string): Answer[] => {
      if (!text.trim()) return []
      if (!eng) {
        want()
        return []
      }
      return facts ? eng.answersFor(text, facts, { once }) : []
    },
    [eng, facts, once, want],
  )
  const ctx: RunContext = {
    worldId,
    ask: askFirst,
    navigate: () => {},
    setText: onText,
    keep: (key: string, value: Roll | string) => {
      made.current.set(key, value)
      redraw((n) => n + 1)
    },
    playing: gm && playing ? { id: playing.id, number: playing.number } : undefined,
    campaignId,
  }
  /** Runs an answer: Enter on its row. `navigate` goes where an answer opens. */
  const run = async (a: Answer, navigate: (to: string) => void) => (await loadEngine()).runAnswer(a, { ...ctx, navigate })
  // A row exists only once the engine is here, so this is never asked before.
  const staysOpen = (a: Answer) => !!engine?.staysOpen(a)
  // The row that draws an answer (src/answers/AnswerRow.tsx), here once the engine is: rows exist only then.
  return { list, run, staysOpen, gm, building, Row: eng?.AnswerRow }
}
