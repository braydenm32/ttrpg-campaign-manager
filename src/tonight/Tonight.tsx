import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { titleOf } from '../text'
import { Link, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { CalendarBlank, CastleTurret, Coins, DiceFive, DotsThree, FlagCheckered, MapTrifold, Microphone, MusicNotes, Presentation, Prohibit, CloudFog, Shield, SkipForward, Sword, X } from '@phosphor-icons/react'
import type { LecternKit } from '../pages/Lectern'
import { db, type Entity, type LecternState, type Session, type World } from '../db'
import type { Edit } from '../playing'
import { lastNoteLines } from '../playing'
import { Ico } from '../icons'
import { Help } from '../help'
import { DraftText } from '../components'
import { ShowPanel } from '../showing'
import { TvControls } from '../tvScreen'
import { SceneFaces } from '../speaking'
import { Soundboard } from '../sound/Soundboard'
import MusicStop from '../sound/MusicStop'
import { DateTimePanel } from '../gameClock'
import { JourneyBody } from '../journey'
import { CallForRoll } from '../rollCallPanel'
import { ClocksPanel } from '../clocks'
import { GeneratorsPanel } from '../lecternGenerators'
import { BookmarksPanel } from '../gmScreen'
import { LecternPanel } from '../lecternPanel'
import { Recorder } from '../pages/SessionPage'
import { GoLive } from '../atTheTable'
import { StageChip } from '../stage'
import { changePlace, goToScene, plannedScenes } from '../sceneCards'
import { useReview } from '../reveal'
import { editPrep, LecternPrep, runEncounter } from '../prep'
import { wasFought, type SessionStage } from '../sessions'
import { foeCount } from '../encounters'
import { WhoWasThere } from '../attendance'
import { PreviouslyOn } from '../ai/ReadAloud'
import { StartPlayingButton } from '../startPlaying'
import { pagePath, worldPath } from '../paths'
import { toast } from '../undo'
import { forDevice, onPhone } from '../onPhone'
import { TONIGHT_BUTTONS, TONIGHT_MORE, tonightPanel } from './panels'
import { TonightBar } from './TonightBar'
import { WrapUpBox } from './WrapUpBox'
import './tonight.css'

/**
 * Tonight (the owner's 23a; answers 1a, 2c, 3c, 4b, 5b): what the Lectern opens on. One screen for
 * the night: the scene (its read-aloud, who is here, the scenes as a row, Next scene), beside it on a
 * laptop the night so far, the fights ready and the clues still to drop, or, once a fight starts, the
 * turn order with the turn bar at the top. Above the scene one bar (Find, roll or ask), the quick
 * note, and seven buttons that open the Lectern's own panels in a drawer, one at a time. Wrapping up
 * is a two-minute box. Every panel is the Lectern's own component (`kit`), so a fix to a panel fixes
 * both Tonight and Every panel (the four layouts, behind More…). Nothing here is new to players or
 * the server; the only thing kept is the device's choice of Tonight or Every panel (`lectern.view`).
 */

const ICONS: Record<string, typeof Presentation> = { show: Presentation, dice: DiceFive, party: Shield, loot: Coins, sound: MusicNotes, datetime: CalendarBlank }

const shorten = (text: string, n: number) => (text.length > n ? `${text.slice(0, n).trimEnd()}…` : text)

export interface TonightProps {
  kit: LecternKit
  session: Session
  world: World
  lectern: LecternState
  edit: Edit
  entities: Entity[]
  system: string
  live: boolean
  shareTo?: string
  /** The characters at the table tonight. */
  party: Entity[]
  stage?: SessionStage
  /** Opens the Wrap up tab's whole checklist. */
  wholeChecklist: () => void
  /** To the four layouts as they were. */
  everyPanel: () => void
  /** The panel the address asks for (`?at=lectern-dice`, search's “Go to”), opened in the drawer. */
  arriveAt?: string | null
}

export function Tonight(props: TonightProps) {
  const { kit, session, world, lectern, edit, entities, system, live, shareTo, party, stage, wholeChecklist, everyPanel, arriveAt } = props
  const cloud = !!world.cloud?.enabled
  const fighting = lectern.combat.combatants.length > 0
  const [wrapping, setWrapping] = useState(false)
  const drawer = useDrawer()
  const { close, show, forget } = drawer
  // A fight beside the scene is the turn order itself: no second one in the drawer.
  const which = drawer.id === 'initiative' && fighting ? undefined : drawer.id
  // Asking for Initiative while the fight is beside the scene goes to that turn order, its add box ready.
  const open = useCallback(
    (id: string, from?: { currentTarget: EventTarget | null }) => {
      if (id === 'initiative' && fighting) return toTurnOrder()
      drawer.open(id, from)
    },
    [fighting, drawer],
  )
  // A fight started from the drawer's Initiative: the GM goes with it to the turn order beside the scene,
  // with whatever was typed in the drawer's add box carried over (the drawer's own copy goes).
  useEffect(() => {
    if (!fighting || !drawer.mounted.includes('initiative')) return
    const typed = drawer.id === 'initiative' ? (document.querySelector<HTMLInputElement>(`.tonight-drawer [data-panel="initiative"] ${ADD_BOX}`)?.value ?? '') : undefined
    forget('initiative')
    if (typed === undefined) return
    close(false)
    toTurnOrder(typed)
  }, [fighting, drawer.mounted, drawer.id, forget, close])
  // Arriving at a panel (search's “Go to”, a bookmark): the scene is the screen itself, the turn order is beside it in a fight, the rest opens in the drawer.
  // It opens (never closes what is open), and is used once: the address forgets it, so coming back from Every panel
  // doesn't open again a drawer the GM has closed.
  const [, setParams] = useSearchParams()
  const [journey, setJourney] = useState(arriveAt === 'lectern-journey')
  useEffect(() => {
    if (!arriveAt?.startsWith('lectern-')) return
    const id = arriveAt.slice('lectern-'.length)
    if (id === 'journey') setJourney(true)
    if (id === 'scene') requestAnimationFrame(() => document.getElementById(arriveAt)?.scrollIntoView({ block: 'start' }))
    else if (id === 'initiative' && fighting) toTurnOrder()
    else if (tonightPanel(id)) show(id === 'journey' ? 'datetime' : id)
    setParams(
      (now) => {
        const next = new URLSearchParams(now)
        next.delete('at')
        return next
      },
      { replace: true },
    )
    // Only when the address's panel changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arriveAt])
  const present = lectern.presentIds.map((id) => entities.find((e) => e.id === id)).filter((e): e is Entity => !!e)
  const playing = stage === 'playing'
  const notStarted = stage !== 'playing' && stage !== 'played'

  const panel = (id: string): ReactNode => {
    switch (id) {
      case 'show':
        return <ShowPanel world={world} sceneText={lectern.sceneText} sceneIds={[...(lectern.sceneId ? [lectern.sceneId] : []), ...lectern.presentIds]} tv={(show) => <TvControls world={world} show={show} />} faces={<SceneFaces people={present} lectern={lectern} edit={edit} worldId={world.id} />} />
      case 'dice':
        return <kit.Dice lectern={lectern} edit={edit} shareTo={shareTo} world={world} campaignId={session.campaignId} />
      case 'party':
        return (
          <>
            <WhoWasThere session={session} entities={entities} compact />
            <kit.Party world={world} entities={entities} campaignId={session.campaignId} tonight={party} />
          </>
        )
      case 'loot':
        return <kit.LootPanel world={world} sessionId={session.id} entities={entities} campaignId={session.campaignId} />
      case 'sound':
        return <Soundboard worldId={world.id} compact />
      case 'datetime':
        return <DateTimePanel world={world} travelOpen={journey || !!lectern.journey} travel={<JourneyBody world={world} session={session} lectern={lectern} edit={edit} entities={entities} partySize={party.length} />} />
      case 'present':
        return <kit.Present lectern={lectern} edit={edit} entities={entities} worldId={world.id} />
      case 'initiative':
        return <kit.Initiative lectern={lectern} edit={edit} entities={entities} tonight={party} live={live && cloud} world={world} campaignId={session.campaignId} session={session} />
      case 'prep':
        return <LecternPrep session={session} world={world} entities={entities} />
      case 'notes':
        return <kit.SessionNotes session={session} entities={entities} worldId={world.id} />
      case 'threads':
        return <kit.LecternThreads lectern={lectern} entities={entities} worldId={world.id} sessionId={session.id} />
      case 'callroll':
        return <CallForRoll lectern={lectern} edit={edit} party={party} live={live} system={system} />
      case 'clocks':
        return <ClocksPanel worldId={world.id} entities={entities} />
      case 'timers':
        return <kit.Timers lectern={lectern} edit={edit} shared={cloud} />
      case 'commonroom':
        return cloud ? <kit.CommonRoomPanel world={world} lectern={lectern} edit={edit} live={live} /> : <p className="muted">This world isn’t shared, so players have no Common Room yet.</p>
      case 'recording':
        return (
          <LecternPanel id="recording" name="Recording" title={<><Ico as={Microphone} /> Recording <Help topic="recording" /></>}>
            <Recorder session={session} inPanel />
          </LecternPanel>
        )
      case 'gmscreen':
        return <BookmarksPanel world={world} entities={entities} />
      case 'tables':
        return <GeneratorsPanel edit={edit} world={world} entities={entities} parentId={lectern.sceneId} sessionId={session.id} />
      default:
        return null
    }
  }
  const drawerLabel = which ? tonightPanel(which)?.label ?? '' : ''

  return (
    <div className={`page wide lectern-page tonight-page ${fighting ? 'tonight-fighting' : ''} ${which ? 'tonight-drawer-open' : ''}`}>
      <div className="lectern-stick">
        <kit.FightBar lectern={lectern} edit={edit} system={system} />
      </div>
      <kit.TakeAnswers lectern={lectern} edit={edit} cloudId={cloud ? world.id : undefined} />
      <kit.OneHp sessionId={session.id} lectern={lectern} entities={entities} />
      <kit.LecternKeys lectern={lectern} edit={edit} shareTo={shareTo} system={system} />
      <header className="tonight-head">
        {stage && <StageChip stage={stage} help />}
        <h1>
          Tonight <span className="muted">· #{session.number} {titleOf(session)}</span> <Help topic="tonight" />
        </h1>
        <span className="grow" />
        <span className="row play-status" role="group" aria-label="What’s running">
          <GoLive world={world} session={session} />
          {cloud && <Help topic="goLive" />}
          <kit.RecordChip onOpen={() => open('recording')} />
          <MusicStop />
        </span>
        {notStarted ? (
          <StartPlayingButton session={session} onStarted={(c) => c.record && open('recording')} />
        ) : (
          <button className={`wrap-up-top ${playing ? 'primary' : ''}`} onClick={() => (playing ? setWrapping(true) : wholeChecklist())}>
            <Ico as={FlagCheckered} /> Wrap up
          </button>
        )}
      </header>
      <TonightBar world={world} session={session} entities={entities} cloud={cloud} open={(id) => open(id)} found={(pages, said) => <kit.FoundPages query="" found={pages} said={said} entities={entities} worldId={world.id} lectern={lectern} edit={edit} />} />
      <div className="lectern-top tonight-note">
        <kit.QuickNote session={session} />
      </div>
      <PanelRow current={which} open={open} cloud={cloud} everyPanel={everyPanel} />
      <div className="tonight-main">
        <SceneCard {...props} present={present} open={open} />
        <div className="tonight-side">
          {fighting ? <kit.Initiative lectern={lectern} edit={edit} entities={entities} tonight={party} live={live && cloud} world={world} campaignId={session.campaignId} session={session} /> : <SoFar session={session} world={world} lectern={lectern} open={open} />}
        </div>
      </div>
      {!notStarted && (
        <div className="wrap-up-foot">
          <button className={playing ? 'primary' : ''} onClick={() => (playing ? setWrapping(true) : wholeChecklist())}>
            <Ico as={FlagCheckered} /> Wrap up
          </button>
          <span className="muted small">{playing ? 'Two minutes, when the night is over.' : 'The whole checklist.'}</span>
        </div>
      )}
      {drawer.mounted.length > 0 && (
        <Drawer open={!!which} label={drawerLabel} onClose={close}>
          {/* A panel once opened stays, hidden, when the drawer closes or shows another: nothing typed in it is lost. */}
          {drawer.mounted.map((id) => (
            <KeptPanel key={id} id={id} shown={id === which}>
              {panel(id)}
            </KeptPanel>
          ))}
        </Drawer>
      )}
      {wrapping && <WrapUpBox session={session} world={world} party={party} onClose={() => setWrapping(false)} wholeChecklist={wholeChecklist} />}
    </div>
  )
}

/** The turn order's add box (Initiative's own). */
const ADD_BOX = 'input[aria-label^="Add combatants"]'

/**
 * To the turn order beside the scene, in view, with the focus in its add box (and `typed` put in it,
 * the words a drawer's add box held when the fight began there).
 */
function toTurnOrder(typed?: string) {
  requestAnimationFrame(() => {
    const side = document.querySelector<HTMLElement>('.tonight-side #lectern-initiative')
    if (!side) return
    side.scrollIntoView({ block: 'nearest' })
    const box = side.querySelector<HTMLInputElement>(ADD_BOX)
    if (!box) return
    if (typed) {
      // As if typed: React hears the change.
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(box, typed)
      box.dispatchEvent(new Event('input', { bubbles: true }))
    }
    box.focus({ preventScroll: true })
  })
}

/** To the top of the turn order once it is drawn: a fight just started takes a moment to come in. */
function bringTurnOrderUp(tries = 60) {
  requestAnimationFrame(() => {
    const side = document.querySelector('.tonight-side #lectern-initiative')
    if (side) side.scrollIntoView({ block: 'start' })
    else if (tries) bringTurnOrderUp(tries - 1)
  })
}

/**
 * Which panel is in the drawer, one at a time (the owner's 4b): its button opens it and closes it
 * again, and closing puts the page back where it was, scroll and focus, as it was when it opened.
 * Every panel opened once stays mounted (`mounted`), hidden while another shows or the drawer is
 * closed, so nothing typed in one is lost (they were all mounted at once in the All layout).
 */
function useDrawer() {
  const [id, setId] = useState<string>()
  const [mounted, setMounted] = useState<string[]>([])
  const now = useRef<string>(undefined)
  const back = useRef<{ y: number; focus: HTMLElement | null }>(undefined)
  /** Closes it; `restore` false leaves the scroll and focus where they are (the GM is being taken somewhere). */
  const close = useCallback((restore = true) => {
    now.current = undefined
    setId(undefined)
    const b = back.current
    back.current = undefined
    if (!b || !restore) return
    requestAnimationFrame(() => {
      if (b.focus?.isConnected) b.focus.focus({ preventScroll: true })
      window.scrollTo({ top: b.y, behavior: 'instant' as ScrollBehavior })
    })
  }, [])
  /** Opens a panel (one already open stays open). */
  const show = useCallback((next: string, from?: { currentTarget: EventTarget | null }) => {
    if (now.current === next) return
    if (!now.current) back.current = { y: window.scrollY, focus: ((from?.currentTarget as HTMLElement | null) ?? (document.activeElement as HTMLElement | null)) || null }
    now.current = next
    setId(next)
    setMounted((m) => (m.includes(next) ? m : [...m, next]))
  }, [])
  /** Its button: opens it, or closes it again. */
  const open = useCallback((next: string, from?: { currentTarget: EventTarget | null }) => (now.current === next ? close() : show(next, from)), [close, show])
  /** Lets a kept panel go (Initiative, once the fight is beside the scene). */
  const forget = useCallback((gone: string) => setMounted((m) => m.filter((x) => x !== gone)), [])
  return { id, mounted, open, show, close, forget }
}

/** Escape in a box that holds words is that box's: the drawer stays open, so a slip of the key loses nothing. */
function holdsWords(el: EventTarget | null) {
  if (el instanceof HTMLTextAreaElement) return !!el.value.trim()
  if (el instanceof HTMLInputElement) return ['text', 'search', 'number', 'url', 'email', 'tel', ''].includes(el.type) && !!el.value.trim()
  return el instanceof HTMLElement && el.isContentEditable && !!el.textContent?.trim()
}

/** One kept panel: hidden and inert while it isn't the one showing (no focus, no screen reader), and anything it plays is paused then. */
function KeptPanel({ id, shown, children }: { id: string; shown: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!shown) ref.current?.querySelectorAll('audio, video').forEach((m) => (m as HTMLMediaElement).pause())
  }, [shown])
  return (
    <div ref={ref} className="tonight-drawer-panel" data-panel={id} hidden={!shown} inert={!shown}>
      {children}
    </div>
  )
}

/** The drawer itself: at the side on a laptop, up from the foot on a phone (above the quick note's bar), the scene in view beside or above it. Closed, it is hidden with its panels kept inside. */
function Drawer({ open, label, onClose, children }: { open: boolean; label: string; onClose: (restore?: boolean) => void; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      // A box's own Escape (the bar clearing its words, a picker closing) comes first, and Escape in a box holding words keeps the drawer open.
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if ((e.target as HTMLElement)?.closest?.('.modal, [role="listbox"]') || holdsWords(e.target)) return
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  // A new panel in the drawer starts at its top, with the focus on the drawer.
  useEffect(() => {
    if (!open) return
    ref.current?.querySelector('.tonight-drawer-body')?.scrollTo({ top: 0 })
    ref.current?.focus({ preventScroll: true })
  }, [open, label])
  // On a phone the drawer stands on the quick note's bar, however tall that is.
  useLayoutEffect(() => {
    const note = document.querySelector<HTMLElement>('.tonight-note .quick-note')
    if (!note || !ref.current) return
    const set = () => ref.current?.style.setProperty('--tonight-note-h', `${note.offsetHeight}px`)
    set()
    const watch = new ResizeObserver(set)
    watch.observe(note)
    return () => watch.disconnect()
  }, [])
  return (
    <aside className="tonight-drawer" role="dialog" aria-modal="false" aria-label={label} ref={ref} tabIndex={-1} hidden={!open} inert={!open}>
      <button className="ghost tonight-drawer-close" aria-label={`Close ${label}`} title="Close (Esc)" onClick={() => onClose()}>
        <Ico as={X} />
      </button>
      <div className="tonight-drawer-body">{children}</div>
    </aside>
  )
}

/** The six buttons and More…: each opens its panel in the drawer, and closes it again. */
function PanelRow({ current, open, cloud, everyPanel }: { current?: string; open: (id: string, from?: { currentTarget: EventTarget | null }) => void; cloud: boolean; everyPanel: () => void }) {
  const more = useRef<HTMLDetailsElement>(null)
  const inMore = !!current && TONIGHT_MORE.some((p) => p.id === current)
  // More… closes on a tap outside it and on Escape (the focus back on More…), as a menu does.
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (more.current?.open && !more.current.contains(e.target as Node)) more.current.open = false
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !more.current?.open) return
      // Its own: the drawer behind it stays as it is.
      e.preventDefault()
      more.current.open = false
      more.current.querySelector('summary')?.focus()
    }
    document.addEventListener('pointerdown', onDown)
    // Heard first (capture), so nothing else takes this Escape.
    window.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [])
  return (
    <nav className="tonight-panels" aria-label="Open a panel beside the scene">
      {TONIGHT_BUTTONS.map((p) => (
        <button key={p.id} className={current === p.id ? 'on' : ''} aria-expanded={current === p.id} onClick={(e) => open(p.id, e)}>
          <Ico as={ICONS[p.id]} /> {p.label}
        </button>
      ))}
      <details ref={more} className="tonight-more">
        <summary className={`button ${inMore ? 'on' : ''}`} aria-label={inMore ? `More… (${tonightPanel(current!)?.label} is open)` : undefined}>
          <Ico as={DotsThree} /> More…
        </summary>
        <div className="tonight-more-list card" role="group" aria-label="More panels">
          {TONIGHT_MORE.filter((p) => cloud || p.id !== 'commonroom').map((p) => (
            <button
              key={p.id}
              className={`ghost ${current === p.id ? 'on' : ''}`}
              aria-expanded={current === p.id}
              onClick={() => {
                if (more.current) more.current.open = false
                open(p.id, { currentTarget: more.current?.querySelector('summary') ?? null })
              }}
            >
              {p.label}
            </button>
          ))}
          <hr />
          <button
            className="ghost"
            onClick={() => {
              if (more.current) more.current.open = false
              everyPanel()
            }}
          >
            Every panel <span className="muted small">Talk, Fight, Travel and All</span>
          </button>
          <Help topic="everyPanel" />
        </div>
      </details>
    </nav>
  )
}

/** The scene: which of the night's scenes, the read-aloud, who's here, the scenes as a row, and the next one. */
function SceneCard({ session, world, lectern, edit, entities, present, open }: TonightProps & { present: Entity[]; open: (id: string) => void }) {
  const { scenes, current, at, next } = plannedScenes(session)
  // Starting a scene that reveals pages asks first, with the same review as the page itself.
  const { ask, dialog } = useReview()
  const place = entities.find((e) => e.id === lectern.sceneId)
  const places = useMemo(() => entities.filter((e) => e.type === 'location' || e.type === 'shop'), [entities])
  // The place's own map, by its id alone (the old Scene panel's Open map).
  const mapId = useLiveQuery(async () => (place ? ((await db.maps.where({ locationId: place.id }).primaryKeys())[0] as string | undefined) : undefined), [place?.id])
  const strong = session.prep?.strongStart?.trim()
  return (
    <section className="card tonight-scene" id="lectern-scene" aria-label="The scene">
      <div className="tonight-scene-head">
        <h2>
          <Ico as={CastleTurret} /> {current ? `Scene ${at + 1} of ${scenes.length}` : 'The scene'} <Help topic="sceneChange" />
        </h2>
        {/* In the heading, so it is in reach without scrolling whatever the scene holds (SESSION-24). */}
        {next && (
          <button className="primary tonight-next" onClick={() => goToScene(world, session, next, ask)}>
            <Ico as={SkipForward} /> {current ? 'Next scene' : 'First scene'}
          </button>
        )}
        <label className="tonight-where small muted">
          Where
          <select
            value={lectern.sceneId ?? ''}
            onChange={(e) => {
              const v = e.target.value || undefined
              void changePlace(session, v, entities.find((x) => x.id === v)?.name)
            }}
          >
            <option value="">Nowhere set</option>
            {places.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {next && (
        <p className="small muted tonight-next-name">
          {current ? 'Next' : 'First'}: {shorten(next.text, 90)} <Help topic="nextScene" keep />
        </p>
      )}
      {current ? <p className="tonight-scene-name">{current.text}</p> : place && <p className="tonight-scene-name">{place.name}</p>}
      {place && (
        <p className="small tonight-place">
          <Link to={pagePath(world.id, place.id)}>{place.name}’s page</Link>
          {mapId && (
            <>
              {' · '}
              <Link to={`${worldPath(world.id)}/maps/${mapId}`}>
                <Ico as={MapTrifold} /> Open map
              </Link>
            </>
          )}
          {place.summary && <span className="muted"> · {shorten(place.summary, 120)}</span>}
        </p>
      )}
      {strong &&
        strong !== lectern.sceneText.trim() &&
        (!current ? (
          <div className="strong-start">
            <span className="muted small">Strong start</span>
            <div className="read-text">{strong}</div>
          </div>
        ) : (
          // Still there, folded, through the first scene (and gone once you reach scene 2), as the Scene panel keeps it.
          at === 0 && (
            <details className="strong-start">
              <summary className="small muted">Strong start</summary>
              <div className="read-text">{strong}</div>
            </details>
          )
        ))}
      <div className="tonight-read-label small muted">Read aloud</div>
      <DraftText
        key={`${lectern.planSceneId ?? ''}/${lectern.sceneId ?? ''}`}
        multiline
        grow
        className="read-text scene-text"
        aria-label="Read-aloud text"
        value={lectern.sceneText}
        placeholder="Read-aloud text, what’s in the room, what happens next…"
        onCommit={(v) => edit((l) => void (l.sceneText = v))}
      />
      <div className="tonight-here">
        <SceneFaces people={present} lectern={lectern} edit={edit} worldId={world.id} />
        <button className="ghost small" onClick={() => open('present')}>
          {present.length ? 'Their notes' : '+ Someone in this scene'}
        </button>
      </div>
      {scenes.length > 0 && (
        <ol className="tonight-steps" aria-label="Tonight’s scenes">
          {scenes.map((x, i) => (
            <li key={x.id} className={x.id === current?.id ? 'now' : x.done ? 'done' : ''}>
              <button className="ghost small" aria-current={x.id === current?.id ? 'step' : undefined} title={`Start this scene: ${x.text}`} aria-label={`Scene ${i + 1}${x.done && x.id !== current?.id ? ', done' : ''}: ${x.text}`} onClick={() => goToScene(world, session, x, ask)}>
                <span className="tonight-step-n" aria-hidden>
                  {x.done && x.id !== current?.id ? '✓' : i + 1}
                </span>{' '}
                <span className="tonight-step-name">{x.text.replace(/\s*\(.*\)$/, '')}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
      {!scenes.length && (
        <p className="muted small">
          No scenes planned. Write the read-aloud here as you go, or plan scenes on <Link to={`${worldPath(world.id)}/s/${session.id}?tab=prep`}>Prepare</Link>.
        </p>
      )}
      {dialog}
    </section>
  )
}

/** Beside the scene when there's no fight: the night so far, the fights ready to start, the clues still to drop. */
function SoFar({ session, world, lectern, open }: { session: Session; world: World; lectern: LecternState; open: (id: string) => void }) {
  // Newest last, as they were written.
  const notes = lastNoteLines(session.happened, 5).reverse()
  const fights = (session.prep?.encounters ?? []).filter((enc) => enc.foes.length && !wasFought({ prep: session.prep, lectern }, enc))
  const clues = (session.prep?.clues ?? []).filter((c) => c.text.trim())
  const safety = world.safety
  const start = async (id: string) => {
    const enc = session.prep?.encounters.find((x) => x.id === id)
    if (!enc) return
    // The Lectern's own start, with an Undo that takes out only the fighters it put in.
    const before = new Set(((await db.sessions.get(session.id))?.lectern?.combat.combatants ?? []).map((c) => c.id))
    await runEncounter(session.id, enc)
    const added = ((await db.sessions.get(session.id))?.lectern?.combat.combatants ?? []).map((c) => c.id).filter((x) => !before.has(x))
    // On a phone the turn order comes in above the scene, out of sight from down here: go to it, as from the drawer.
    if (onPhone()) bringTurnOrderUp()
    toast(`“${enc.name}” is in the turn order, ${onPhone() ? 'above' : 'beside'} the scene.`, () =>
      db.sessions
        .where('id')
        .equals(session.id)
        .modify((s) => {
          if (s.lectern) s.lectern.combat.combatants = s.lectern.combat.combatants.filter((c) => !added.includes(c.id))
          if (s.lectern && !s.lectern.combat.combatants.length) s.lectern.combat = { round: 0, combatants: [] }
          const mine = s.prep?.encounters.find((x) => x.id === enc.id)
          if (mine && !enc.fought) mine.fought = undefined
        }),
    )
  }
  return (
    <section className="card tonight-sofar" aria-label="So far tonight">
      <div className="row wrap tonight-extras">
        <PreviouslyOn session={session} />
        {!!(safety?.lines.length || safety?.veils.length) && (
          <details className="small safety-reminder">
            <summary>
              <Ico as={Shield} /> Table rules
            </summary>
            {safety!.lines.length > 0 && (
              <div>
                <Ico as={Prohibit} /> Lines: {safety!.lines.join(' · ')}
              </div>
            )}
            {safety!.veils.length > 0 && (
              <div>
                <Ico as={CloudFog} /> Veils: {safety!.veils.join(' · ')}
              </div>
            )}
          </details>
        )}
      </div>
      <h2 className="small">
        So far tonight <Help topic="tonightSoFar" />
      </h2>
      {notes.length ? (
        <ul className="tonight-notes">
          {notes.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      ) : (
        <p className="muted small">{forDevice('Notes you add with the quick note at the top land here, with the time.')}</p>
      )}
      <button className="link small" onClick={() => open('notes')}>
        All of What happened
      </button>
      {fights.length > 0 && (
        <>
          <h2 className="small">Fights ready</h2>
          <div className="tonight-fights">
            {fights.map((enc) => (
              <button key={enc.id} title={enc.notes || `Into the turn order, ${onPhone() ? 'above' : 'beside'} the scene`} onClick={() => void start(enc.id)}>
                <Ico as={Sword} /> {enc.name} <span className="muted">({foeCount(enc)})</span>
              </button>
            ))}
          </div>
          <p className="muted small">Starting one puts the turn order {onPhone() ? 'above' : 'beside'} the scene, with the turn bar at the top.</p>
        </>
      )}
      {clues.length > 0 && (
        <>
          <h2 className="small">Clues to drop</h2>
          {clues.map((c) => (
            <label key={c.id} className="row small tonight-clue">
              <input
                type="checkbox"
                checked={!!c.done}
                onChange={(e) => {
                  const v = e.target.checked
                  void editPrep(session.id, (p) => {
                    const y = p.clues.find((x) => x.id === c.id)
                    if (y) y.done = v
                  })
                }}
              />{' '}
              <span className={c.done ? 'muted' : ''}>{c.text}</span>
            </label>
          ))}
        </>
      )}
    </section>
  )
}
