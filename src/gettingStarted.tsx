import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { FirstGameOffer, useFirstGame } from './firstGame/useFirstGame'
import { WALK_COVERS } from './firstGame/walk'
/** Your first game's lead while it waits (src/firstGame/lead.tsx): loaded only then. */
// The importers (Obsidian, Kanka, World Anvil, Foundry, hand-written notes, character sheets) come when “Bring them in” is opened.
const ImportPages = lazy(() => import('./ImportPages').then((m) => ({ default: m.ImportPages })))
const FirstGameLead = lazy(() => import('./firstGame/lead'))
import { PlayersWillSee } from './playersWillSee'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { BookOpenText, CheckCircle, Eye, Flag, Graph, Hourglass, MapTrifold, ShareNetwork, Toolbox, UploadSimple, User, UserPlus, UsersThree, type Icon } from '@phosphor-icons/react'
import { db, kindLabel, newWord, type Campaign, type Entity, type World } from './db'
import { Help } from './help'
import { Ico } from './icons'
import { useCreatePage } from './NewPage'
import { pagePath, worldPath } from './paths'
import { SeeTheExampleButton } from './firstSteps'
import { getInviteToken } from './cloud/players'
import { stillReading } from './hooks'
import { useImported } from './importedMark'
import { toast } from './undo'
import { exampleOf } from './example/load'
import { toolboxName } from './onPhone'
import { markToolboxSeen, toolboxLookedKey, toolboxSeenKey } from './toolboxSeen'
import { AddPartyBox } from './addParty'
import { createNextSession } from './sessions'
import { isRunning } from './threads'
import { countWord, leadStep, NEW_STEPS, OLD_GAME_STEPS } from './firstRun'

/**
 * The Desk's "Getting started" card: the first steps for a new world, each with a button to the
 * place where it's done, each ticking itself once it is. It leads with one step, the next to do
 * (FIRSTRUN-16: `leadStep`), and folds the rest under "All the steps"; in a game world the party and the
 * first session come straight after the campaign (FIRSTRUN-6), and bringing notes in waits at the foot. It stays until every step is ticked or the
 * GM presses Hide, and Toolbox (More on a phone) › Getting started brings it back. All of this is remembered on this
 * device, per world (localStorage), like the Hide it always had.
 *
 * It starts by itself only for a world that was new and nearly empty when the Desk first showed it
 * (fewer than 3 pages, no campaign), so worlds made before it and the example worlds aren't nagged;
 * Toolbox (More on a phone) › Getting started shows it in any world. "New and nearly empty" is only decided once the
 * world's pages and campaigns have been read: while they load, every world looks empty.
 */

const key = (what: 'hidden' | 'started' | 'skipped' | 'grand', worldId: string) => `gettingStarted.${what}.${worldId}`

function read(k: string) {
  try {
    return localStorage.getItem(k)
  } catch {
    return null
  }
}

function write(k: string, v: string | null) {
  try {
    if (v === null) localStorage.removeItem(k)
    else localStorage.setItem(k, v)
  } catch {
    // Private window or storage blocked: it lasts until the page closes.
  }
}

/** The steps, each with whether it's done. Optional steps can be skipped instead. */
interface Step {
  id: string
  icon: Icon
  title: string
  text: string
  action: ReactNode
  done: boolean
  optional?: boolean
  /** The button stays on the row after the step is ticked (the importer is useful more than once). */
  keepAction?: boolean
}

/**
 * The card, for the Desk. `entities` and `campaigns` are what the Desk already has (the GM sees
 * everything). Gives nothing back while it's hidden, finished, or not started for this world.
 */
export function GettingStarted({ world, entities, campaigns, onNewCampaign, building }: { world: World; entities: Entity[]; campaigns: Campaign[]; onNewCampaign: () => void; building?: boolean }) {
  const create = useCreatePage(world)
  const navigate = useNavigate()
  const w = worldPath(world.id)
  const [search, setSearch] = useSearchParams()
  // "Start from an export…" in the New world dialog lands here with ?import=1: the importer open.
  const [importing, setImporting] = useState(() => search.get('import') === '1')
  // "What players will see" opens inside the reveal step (the owner's answer 12b).
  const [checking, setChecking] = useState(false)
  // The party step's box (the campaign page's "Add player characters"), opened in the card.
  const [naming, setNaming] = useState(false)
  // What to bring into view once the card is on screen: the importer (?import=1), or the card itself (?start=1).
  const [want, setWant] = useState<'card' | 'import' | null>(() => (search.get('import') === '1' ? 'import' : null))
  const pages = entities.filter((e) => !e.template)
  const maps = useLiveQuery(() => db.maps.where({ worldId: world.id }).count(), [world.id])
  // Counted here rather than taken from the list, which is empty both while loading and when there are none.
  const campaignCount = useLiveQuery(() => db.campaigns.where({ worldId: world.id }).count(), [world.id])
  const sessionCount = useLiveQuery(() => db.sessions.where({ worldId: world.id }).count(), [world.id])
  // Your first game (src/firstGame/): offered as the lead in a game world with no session yet, and
  // leading while it waits; once finished, the steps it covered are no longer listed (the owner's 15b).
  const firstGame = useFirstGame(building ? null : world, sessionCount === 0)
  const walk = firstGame.walk
  // Begun and left: it leads. Not begun: the ordinary lead offers it beside its own button.
  const walkLead = !building && !!firstGame.allowed && !!walk && walk.state !== 'done' && !firstGame.showing
  const walkOffer = !building && !!firstGame.allowed && !walk && sessionCount === 0
  const walked = !building && walk?.state === 'done'
  // The example the last step points to: Meridew, the setting with no game, in a worldbuilding world (FIRSTRUN-5).
  const example = building ? 'meridew' : 'vael-ardith'
  const hasExample = useLiveQuery(async () => (await db.worlds.toArray()).some((x) => exampleOf(x) === example && !x.shared), [example])
  const imported = useImported(world.id)
  // Everything the steps are judged by has been read. Until then the world only looks new.
  const loaded = !stillReading(entities) && maps !== undefined && campaignCount !== undefined && sessionCount !== undefined && hasExample !== undefined
  const fresh = loaded && pages.length < 3 && campaignCount === 0
  const [hidden, setHidden] = useState(() => read(key('hidden', world.id)) === '1')
  const [started, setStarted] = useState(() => read(key('started', world.id)) === '1')
  const [skipped, setSkipped] = useState<string[]>(() => (read(key('skipped', world.id)) ?? '').split(',').filter(Boolean))
  // Every step, folded under the one to do next; open to begin with when it was asked for (?start=1, ?import=1).
  const [all, setAll] = useState(() => search.get('start') === '1' || search.get('import') === '1')
  // Toolbox (More on a phone) › Getting started (?start=1): back on, whatever it was.
  const bringBack = search.get('start') === '1'
  useEffect(() => {
    if (!bringBack) return
    write(key('hidden', world.id), null)
    write(key('started', world.id), '1')
    // The address asked for it: what's remembered on the device and what's on screen change together.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHidden(false)
    setStarted(true)
    setAll(true)
    setWant('card')
    const next = new URLSearchParams(search)
    next.delete('start')
    setSearch(next, { replace: true })
  }, [bringBack, search, setSearch, world.id])
  // A new world: the card starts, and stays started (remembered) after its first pages and campaign.
  const on = started || fresh
  useEffect(() => {
    if (!fresh || hidden || started) return
    write(key('started', world.id), '1')
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStarted(true)
  }, [fresh, hidden, started, world.id])

  // Invite links live in the cloud: asked only once sync is on (undefined until the answer is in).
  const cloud = !!world.cloud?.enabled
  const [invited, setInvited] = useState<boolean>()
  useEffect(() => {
    if (!cloud) return
    let gone = false
    getInviteToken(world.id).then((t) => !gone && setInvited(!!t), () => !gone && setInvited(false))
    return () => void (gone = true)
  }, [cloud, world.id])

  const newest = [...pages].sort((a, b) => b.updatedAt - a.updatedAt)[0]
  // (a phone calls the Toolbox More)
  const toolbox = toolboxName() === 'More' ? 'More' : 'the Toolbox'
  // The campaign the party and the first session go in: the first one being run, else the first.
  const campaign = campaigns.find(isRunning) ?? campaigns[0]
  // A character brought in from a sheet starts GM only, unlike one named here: said while any still is (JOURNEYS-18).
  const unseen = pages.filter((e) => e.type === 'pc' && e.visibility !== 'players' && !e.revealedTo?.length)
  const partyText =
    unseen.length > 0
      ? `Your players’ characters. ${unseen.length === 1 ? `${unseen[0].name} is` : `${unseen.length} of them are`} still GM only, so ${unseen.length === 1 ? 'no player can find or claim that one' : 'players can’t find or claim them'} yet: open ${unseen.length === 1 ? 'the' : 'each'} page and press Reveal when you’re ready.`
      : 'Your players’ characters, one name a line. The ones you add here start visible, so each player can find and claim their own; one brought in from a character sheet starts GM only.'
  const importStep: Step = {
    id: 'import',
    icon: UploadSimple,
    title: 'Already have notes? Bring them in',
    text: 'Photos of your notebook, Obsidian or a Markdown folder, Kanka, World Anvil or Foundry VTT. Everything comes in GM only.',
    action: (
      <button className="small" aria-expanded={importing} onClick={() => setImporting(!importing)}>
        {importing ? 'Close' : 'Import notes'}
      </button>
    ),
    // Ticked by a real import (pages or hand-written notes), or by Skip: pages typed by hand don't count.
    done: imported,
    optional: true,
    keepAction: true,
  }
  const gameSteps: Step[] = [
    {
      id: 'campaign',
      icon: Flag,
      title: 'Make a campaign',
      text: 'One group’s story in this world.',
      action: <button className="small" onClick={onNewCampaign}>Make a campaign</button>,
      done: campaigns.length > 0 || !!campaignCount,
    },
    {
      id: 'party',
      icon: UsersThree,
      title: 'Add the party',
      text: campaign ? partyText : 'Your players’ characters. Make the campaign first; they join it.',
      action: campaign ? (
        <button className="small" aria-expanded={naming} onClick={() => setNaming(!naming)}>
          {naming ? 'Close' : 'Add player characters'}
        </button>
      ) : null,
      done: pages.some((e) => e.type === 'pc'),
    },
    {
      id: 'session',
      icon: BookOpenText,
      title: 'Plan your first session',
      text: campaign ? 'Its Prepare tab holds the scenes, clues and fights; Play is the Lectern at the table; Wrap up keeps what happened.' : 'Sessions belong to a campaign. Make the campaign first.',
      action: campaign ? (
        <button
          className="small"
          onClick={async () => {
            const s = await createNextSession(world.id, campaign.id)
            navigate(`${w}/s/${s.id}?tab=prep`)
          }}
        >
          Plan session #1
        </button>
      ) : null,
      done: !!sessionCount,
    },
    {
      id: 'pages',
      icon: User,
      title: 'Add a few people and places',
      text: 'Link pages to each other by writing [[Name]].',
      action: (
        <span className="row">
          <button className="small" onClick={() => create('npc')}>+ New {newWord(kindLabel('npc', world.id).one, 'npc')}</button>
          <button className="small" onClick={() => create('location')}>+ New place</button>
        </span>
      ),
      done: pages.some((e) => e.type === 'npc' || e.type === 'pc') && pages.some((e) => e.type === 'location' || e.type === 'shop'),
    },
    {
      id: 'map',
      icon: MapTrifold,
      title: 'Add a map',
      text: 'Upload one or draw it, then pin your places on it.',
      action: <Link className="button small" to={`${w}/maps`}>Maps</Link>,
      done: !!maps,
    },
    {
      id: 'reveal',
      icon: Eye,
      title: 'Keep secrets, reveal the rest',
      text: 'Pages and maps start GM only; the player characters and campaigns you make start visible. Open a page and press Reveal when the players find out, or see what players get now and reveal a starter set.',
      action: (
        <span className="row">
          {newest && <Link className="button small" to={pagePath(world.id, newest.id)}>Open {newest.name}</Link>}
          <button className="small" aria-expanded={checking} onClick={() => setChecking(!checking)}>
            {checking ? 'Close' : 'What players will see'}
          </button>
        </span>
      ),
      done: pages.some((e) => e.visibility === 'players' || !!e.revealedTo?.length),
      keepAction: true,
    },
    {
      id: 'invite',
      icon: UserPlus,
      title: 'Invite your players (optional)',
      text: 'Turn on cloud sync, then make an invite link and send it.',
      action: <Link className="button small" to={`${w}/settings?tab=players`}>Players</Link>,
      done: !!invited,
      optional: true,
    },
    {
      id: 'toolbox',
      icon: Toolbox,
      title: `Look round ${toolbox}`,
      text: 'Every tool in the app on one page, with where each one lives and a box to find one by name. Star the ones you use most.',
      action: <Link className="button small" to={`${w}/more`}>Open {toolbox}</Link>,
      // Ticked by the Toolbox itself when it opens (src/pages/More.tsx), however the GM got there.
      done: read(toolboxSeenKey(world.id)) === '1',
    },
    // Most first-time GMs have no notes to bring in: offered at the foot (FIRSTRUN-16).
    importStep,
  ]
  const step = (id: string) => gameSteps.find((s) => s.id === id)!
  // A worldbuilding world: the same card with the steps for building one. No campaign, secrets or players.
  const events = pages.filter((e) => e.type === 'event').length
  const linked = pages.some((e) => /\[\[[^\]]+\]\]/.test(e.body) || !!e.relations?.length)
  const buildSteps: Step[] = [
    step('pages'),
    step('map'),
    {
      id: 'timeline',
      icon: Hourglass,
      title: 'Put three events on the timeline',
      text: 'A founding, a war, a death: history gives everything else somewhere to stand.',
      action: <Link className="button small" to={`${w}/timeline`}>Timeline</Link>,
      done: events >= 3,
    },
    {
      id: 'link',
      icon: Graph,
      title: 'Link two pages',
      text: 'Write [[Name]] in a description, or add a relationship on a page. Each page then lists what mentions it.',
      action: newest ? <Link className="button small" to={`${pagePath(world.id, newest.id)}?edit=1`}>Edit {newest.name}</Link> : null,
      done: linked,
    },
    {
      id: 'share',
      icon: ShareNetwork,
      title: 'Share it as a wiki (optional)',
      text: 'Turn on cloud sync, mark pages Public, and send the wiki link. Private pages never leave your account.',
      action: <Link className="button small" to={`${w}/settings?tab=players`}>Sharing</Link>,
      done: cloud && pages.some((e) => e.visibility === 'players'),
      optional: true,
    },
    {
      id: 'example',
      icon: BookOpenText,
      title: 'See how a finished world looks',
      text: 'Meridew, a small setting with no game in it, starting at its Start here tour.',
      action: <SeeTheExampleButton example="meridew" />,
      done: !!hasExample || !!world.example,
    },
    step('toolbox'),
    { ...importStep, text: 'Photos of your notebook, Obsidian or a Markdown folder, Kanka, World Anvil or Foundry VTT. Everything comes in Private.' },
  ]
  const steps = building ? buildSteps : gameSteps
  const asked = !cloud || invited !== undefined
  // The party and first-session steps came later (round 3, December 2026). The first time this version
  // looks at a game world whose card had every step of the version before ticked (the example step
  // among them), the new two count as done too, so a finished card stays finished.
  const grand = read(key('grand', world.id))
  const exampleDone = !!hasExample || !!world.example
  const plainTicked = (s: Step) => s.done || (!!s.optional && skipped.includes(s.id)) || (grand === '1' && NEW_STEPS.includes(s.id))
  const oldDone = OLD_GAME_STEPS.every((id) => (id === 'example' ? exampleDone : id === 'toolbox' ? read(toolboxSeenKey(world.id)) === '1' : plainTicked(step(id))))
  useEffect(() => {
    if (building || grand !== null || !loaded || !asked) return
    write(key('grand', world.id), oldDone && on && !hidden ? '1' : '0')
  }, [building, grand, loaded, asked, oldDone, on, hidden, world.id])
  // The Toolbox step came later (December 2026). The first time this version looks at a world, a world
  // whose other steps were all done already gets it ticked too, so a finished card doesn't come back
  // for it; a world still on its way keeps the step to do.
  const looked = read(toolboxLookedKey(world.id)) === '1'
  const othersDone = steps.every((o) => o.id === 'toolbox' || NEW_STEPS.includes(o.id) || plainTicked(o))
  const finishedBefore = !looked && loaded && asked && othersDone
  useEffect(() => {
    if (looked || !loaded || !asked) return
    write(toolboxLookedKey(world.id), '1')
    if (othersDone) markToolboxSeen(world.id)
  }, [looked, loaded, asked, othersDone, world.id])
  const ticked = (s: Step) => plainTicked(s) || (s.id === 'toolbox' && finishedBefore)
  const left = steps.filter((s) => !ticked(s)).length
  const shown = loaded && !hidden && on && left > 0
  // Once the card is really on screen, bring what was asked for into view. Brought back from More
  // with every step done, there's no card to show: say so instead of landing on the Desk in silence.
  useEffect(() => {
    if (!want || !loaded) return
    if (want === 'card') {
      if (!asked) return
      if (left === 0) toast(`All ${countWord(steps.length)} first steps are done in this world, so there’s nothing left to show.`)
      else document.getElementById('getting-started')?.scrollIntoView({ block: 'center' })
    } else document.getElementById('getting-started-import')?.scrollIntoView({ block: 'center' })
    // Done once: scrolled (or said), so later changes to the card don't scroll again.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWant(null)
  }, [want, loaded, asked, left, steps.length])
  if (!shown) return null

  const lead = walkLead ? undefined : leadStep(steps, ticked)
  // Once the walk is finished the card lists only what is left: never a step done, nor one the walk covered (the owner's 15b).
  const listed = steps.filter((s) => s !== lead && !(walked && (ticked(s) || WALK_COVERS.includes(s.id))))
  // What a step opens inside the card: the party's names, what players will see, the importer.
  const extras = (s: Step) => (
    <>
      {s.id === 'party' && naming && campaign && (
        <div className="getting-started-import">
          <AddPartyBox worldId={world.id} campaignId={campaign.id} />
        </div>
      )}
      {s.id === 'reveal' && checking && !building && (
        <div className="getting-started-import">
          <PlayersWillSee world={world} />
        </div>
      )}
      {s.id === 'import' && importing && (
        <div className="getting-started-import" id="getting-started-import">
          <Suspense fallback={null}>
            <ImportPages worldId={world.id} system={world.system} compact />
          </Suspense>
        </div>
      )}
    </>
  )
  const skip = (id: string, on: boolean) => {
    const next = on ? [...new Set([...skipped, id])] : skipped.filter((x) => x !== id)
    write(key('skipped', world.id), next.join(',') || null)
    setSkipped(next)
  }
  return (
    <section className="card getting-started" id="getting-started">
      <div className="card-head">
        <h2>
          Getting started <Help topic="gettingStarted" />
        </h2>
        <span className="small muted">{walked ? `${countWord(left)} left` : `${steps.length - left} of ${steps.length} done`}</span>
        <span className="grow" />
        <button
          className="small ghost"
          title={`Put it away. ${toolboxName()} › Getting started brings it back.`}
          onClick={() => {
            write(key('hidden', world.id), '1')
            setHidden(true)
          }}
        >
          Hide
        </button>
      </div>
      {walkLead && walk && (
        <Suspense fallback={null}>
          <FirstGameLead world={world} walk={walk} />
        </Suspense>
      )}
      {lead && (
        <div className="getting-started-next" data-step={lead.id} data-done="no">
          <p className="getting-started-next-title">
            <span className="muted small">Next:</span> <Ico as={lead.icon} /> <strong>{lead.title}.</strong>
          </p>
          <p className="muted">{lead.text}</p>
          {(lead.action || lead.optional) && (
            <span className="row">
              {lead.action}
              {lead.optional && (
                <button className="small ghost" onClick={() => skip(lead.id, true)}>
                  Skip
                </button>
              )}
            </span>
          )}
          {walkOffer && WALK_COVERS.includes(lead.id) && <FirstGameOffer world={world} campaignId={campaign?.id} />}
          {extras(lead)}
        </div>
      )}
      {!(walked && !listed.length) && <details className="getting-started-all" open={all} onToggle={(ev) => setAll((ev.target as HTMLDetailsElement).open)}>
        <summary>{walked ? `The rest of what is left (${countWord(listed.length)})` : `All the steps${left > 1 && !walkLead ? ` (${countWord(left - 1)} more to do)` : ''}`}</summary>
        <ol>
          {listed.map((s) => {
              const isTicked = ticked(s)
              return (
                <li key={s.id} className={isTicked ? 'done' : undefined} data-step={s.id} data-done={isTicked ? 'yes' : 'no'}>
                  <span>
                    {isTicked ? <><Ico as={CheckCircle} weight="fill" className="icon step-tick" /><span className="sr-only">Done:</span></> : <Ico as={s.icon} />} <strong>{s.title}.</strong>{' '}
                    <span className="muted">{s.done || !isTicked ? s.text : 'Skipped.'}</span>
                  </span>
                  {(!isTicked || s.keepAction) && (
                    <span className="row">
                      {s.action}
                      {!isTicked && s.optional && (
                        <button className="small ghost" onClick={() => skip(s.id, true)}>
                          Skip
                        </button>
                      )}
                    </span>
                  )}
                  {isTicked && !s.done && (
                    <button className="small ghost" onClick={() => skip(s.id, false)}>
                      Undo skip
                    </button>
                  )}
                  {extras(s)}
                </li>
              )
            })}
        </ol>
      </details>}
      <p className="small muted">
        Each step ticks itself when it’s done. Every ? button explains the thing next to it; <Link to={`${w}/settings?tab=device`}>World settings › This device</Link> can turn them off.
      </p>
    </section>
  )
}
