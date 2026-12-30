import { Eye, Info, MapTrifold, PenNib, Play, Stack } from '@phosphor-icons/react'
import { buildingWorlds, type Session, type World } from './db'
import { Ico } from './icons'
import { folded, rankOf, RANK, type Folded, type Query } from './finder'
import { navPlaces, PLAN_FIRST, type NavFacts, type NavPlace } from './nav'
import { storyPath, worldPath } from './paths'
import { createNextSession } from './sessions'
import { saveFailed } from './undo'
import type { Hit } from './search'

/**
 * Search's acts (the owner's 6a, FRAME-3): “new session”, “new map”, “start session”… DO the thing,
 * as a line plainly named as an act (“Make the next session”, “Start playing #4 …”), so Enter never
 * does something the first line didn't say. An act that changes something says so in its line, and
 * nothing that can't be put back is ever an act: making a session or a story is a new thing with its
 * own delete, Start playing asks first (its own box), Player view is switched back at Viewing as.
 */

export interface ActContext {
  world: World | null | undefined
  facts: NavFacts
  /** The sessions search reads (the viewer's). */
  sessions: Session[]
  /** The session in hand (being played, else the next one). */
  inHandId?: string
  phone: boolean
  navigate: (to: string) => void
  playerView: () => void
  /** Opens the Start playing box for a session (it asks before anything happens). None where the search has no such box: the act then opens the session's Prepare instead. */
  startBox?: (session: Session) => void
}

interface Act {
  key: string
  /** What it is called (first) and the words people type for it. */
  names: string[]
  title: string
  snippet: string
  icon: React.ReactNode
  run?: () => void
  to?: string
}

/** An act's place in the list for each way it matched: named exactly, it comes before any place. */
const SCORE: Record<number, number> = { [RANK.exact]: 110, [RANK.starts]: 88, [RANK.names]: 86, [RANK.word]: 74 }

/** The acts this viewer has now. */
function actsFor(c: ActContext): Act[] {
  const { world, facts } = c
  if (!world || facts.viewer !== 'gm' || world.shared) return []
  const w = worldPath(world.id)
  const building = !!facts.building || buildingWorlds.has(world.id)
  const acts: Act[] = []
  const go = async (what: string, make: () => Promise<string>) => {
    try {
      c.navigate(await make())
    } catch (err) {
      saveFailed(what, err)
    }
  }
  if (!building) {
    const campaign = facts.campaigns?.find((x) => x.id === facts.campaignId)
    const next = Math.max(0, ...c.sessions.filter((s) => s.campaignId === facts.campaignId).map((s) => s.number)) + 1
    acts.push({
      key: 'act:new-session',
      names: ['New session', 'Make the next session', 'Next session', 'Add a session', 'Make a session', 'Create a session', 'Plan a session', 'Plan the next session'],
      title: 'Make the next session',
      icon: <Ico as={Stack} />,
      ...(facts.campaignId
        ? {
            snippet: `Makes session #${next}${campaign ? ` of ${campaign.name}` : ''} and opens it at Prepare`,
            run: () => void go('the new session', async () => `${w}/s/${(await createNextSession(world.id, facts.campaignId!)).id}?tab=prep`),
          }
        : { snippet: 'Opens Session, where the first one is planned', to: `${w}/session` }),
    })
    const inHand = c.sessions.find((s) => s.id === c.inHandId)
    const startNames = ['Start playing', 'Start the session', 'Start session', 'Begin the session', 'Play the session', 'Run the session', 'Start the game']
    if (inHand?.startedAt && !inHand.playedAt)
      acts.push({ key: 'act:start', names: [...startNames, 'Continue playing'], title: `Continue playing #${inHand.number} ${inHand.title}`, snippet: 'Opens Play: the Lectern', icon: <Ico as={Play} />, to: `${w}/s/${inHand.id}/lectern` })
    else if (inHand)
      acts.push({ key: 'act:start', names: startNames, title: `Start playing #${inHand.number} ${inHand.title}`, icon: <Ico as={Play} />, ...(c.startBox ? { snippet: 'Asks first: go live to players, record, then opens the Lectern', run: () => c.startBox!(inHand) } : { snippet: 'Opens its Prepare, where Start playing is', to: `${w}/s/${inHand.id}?tab=prep` }) })
    else acts.push({ key: 'act:start', names: startNames, title: 'Start playing', snippet: PLAN_FIRST, icon: <Ico as={Play} />, to: facts.sessionHome ?? `${w}/session` })
  }
  acts.push({
    key: 'act:new-map',
    names: ['New map', 'Draw a new map', 'Draw a map', 'Make a map', 'Create a map', 'Add a map', 'Map builder', 'Map maker'],
    title: 'Draw a new map',
    snippet: 'Opens Maps with Draw a new map',
    icon: <Ico as={MapTrifold} />,
    to: `${w}/maps?new=draw`,
  })
  acts.push({
    key: 'act:new-story',
    names: ['New story', 'Start a new story', 'Write a story', 'Start a story', 'Make a story'],
    title: 'Start a new story',
    snippet: 'Makes a new story and opens it in the writer',
    icon: <Ico as={PenNib} />,
    run: () =>
      void go('the new story', async () => {
        const { createStory } = await import('./storyActions')
        const { story, first } = await createStory(world.id)
        return `${storyPath(world.id, story.id, first.id)}&new=1`
      }),
  })
  // The Player view switch lives at Viewing as: the line says it switches, and where to switch back (the audit: Enter switched it unsaid).
  const back = c.phone ? 'at the top of More' : 'at the foot of the sidebar'
  acts.push({
    key: 'cmd:player-view',
    names: ['Switch to Player view', 'Player view', 'Players view', 'View as player', 'View as players', 'Preview as players', 'See as players', 'See it as players', 'Preview'],
    title: building ? 'Switch to seeing it as a reader' : 'Switch to Player view',
    snippet: `Changes Viewing as to ${building ? 'A reader' : 'Player'}: switch back ${back}`,
    icon: <Ico as={Eye} />,
    run: c.playerView,
  })
  return acts
}

const foldedNames = new Map<string, Folded>()
const fold = (n: string) => {
  let f = foldedNames.get(n)
  if (!f) foldedNames.set(n, (f = folded(n)))
  return f
}

/** The acts that match what was typed. A slip is forgiven only in a phrase of two words or more (“new sesion”). */
export function actHits(q: Query, c: ActContext): Hit[] {
  if (!q.q) return []
  const hits: Hit[] = []
  for (const a of actsFor(c)) {
    const rank = rankOf(q, a.names.map(fold))
    const score = SCORE[rank] ?? ((rank === RANK.near || rank === RANK.nearName) && q.words.length > 1 ? 84 : 0)
    if (!score) continue
    hits.push({ key: a.key, to: a.to ?? '', icon: '→', node: a.icon, title: a.title, snippet: a.snippet, score, run: a.run })
  }
  return hits
}

/**
 * In a worldbuilding world a game word says why nothing matches and what to do (FRAME-16): the game
 * tool it names, and where game tools are switched on. Only when no place or act matched.
 */
export function gameToolHint(q: Query, facts: NavFacts, places: NavPlace[]): Hit | undefined {
  if (!q.q || facts.viewer !== 'gm' || !facts.building) return undefined
  const have = new Set(places.map((p) => `${p.title}\n${p.to}`))
  let best: { p: NavPlace; rank: number } | undefined
  for (const p of navPlaces({ ...facts, building: false })) {
    if (have.has(`${p.title}\n${p.to}`)) continue
    const rank = rankOf(q, [p.title, ...(p.names ?? [])].map(fold), folded(p.words))
    if (rank > (best?.rank ?? 0)) best = { p, rank }
  }
  if (!best) return undefined
  // With no campaign there is no switch to press: the game tools come in with the first one (FRAME-14).
  const none = !facts.campaigns?.length
  return {
    key: 'hint:game',
    to: none ? `${worldPath(facts.worldId)}?campaign=start` : `${worldPath(facts.worldId)}/settings?tab=features&at=game`,
    icon: 'ℹ',
    node: <Ico as={Info} />,
    title: `${best.p.title} is a game tool`,
    snippet: none ? 'This world has no campaign yet. Start a campaign to use it.' : 'This world has its game tools switched off. Switch them on in World settings › Features to use it.',
    score: 66,
  }
}
