import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { usePlayerSwitch } from './playerSwitch'
import { titleOf } from './text'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { CalendarBlank, CaretDown, CaretLeft, CaretRight, Shield, SlidersHorizontal } from '@phosphor-icons/react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type World } from './db'
import { Help, useTips } from './help'
import { stillReading, useStoryPages, useVisibleEntities } from './hooks'
import { isStory } from './story'
import { Ico } from './icons'
import { oneShotOf } from './oneShot'
import { aiHidden } from './ai/hidden'
import { useBuilding, useReading } from './building'
import { useTableTouch } from './tableTouch'
import { areaHome, areasFor, labelOf, locate, MORE_GROUPS, PHONE_BAR, PHONE_JOINED, phoneTopTabs, PLAYER_MORE_GROUPS, showsTab, topTabs, type AreaId, type BarItem, type LocateHelp, type NavArea, type NavFacts, type NavSpot, type NavTab, type Viewer } from './nav'
import { hasSafety, isOpenQuest, openLeads, partyLoot, tickingClocks, useVisibleHandouts, canSeeMap } from './counts'
import { EMPTY_INBOX, useGmInbox, type GmInbox } from './players/inbox'
import { useCharacterOwners } from './players/owners'
import { nextSessions, useCampaigns, useWorldSessions } from './threads'
import { useViewMode } from './viewMode'
import { isPlayed, sessionFirstTab } from './sessions'
import { usePlayingNow } from './stage'
import { useHasReputation } from './reputation'
import { pagePath, resolvePage, worldPath } from './paths'
import { heldPage } from './pendingPages'
import { AT_TAB, sectionAs, SETTINGS_SECTIONS } from './settingsIndex'
import { cleanCalendar, formatDate, shortDate } from './calendar'
import { syncNow, syncStore, type SyncState } from './cloud/sync'
import { useAuthSession, useSyncSignedOut } from './cloud/auth'
import { XCardButton } from './pages/Safety'
import { SidebarStarred, starredHere } from './toolbox'
import { SidebarBookmarks, SidebarNew, WorldSwitcher } from './sidebarParts'
import { RailToggle, SidebarKept, useRail, useRailOpen } from './sidebarRail'

/**
 * The world's frame: areas in the sidebar (or the bar along the bottom of a phone), the open
 * area's tabs across the top. What's in them comes from src/nav.ts; this file works out the facts
 * they depend on (is a session live, are there handouts…) and draws them.
 */

export interface Frame {
  facts: NavFacts
  /** Where the current address sits: its area and tab. */
  spot?: NavSpot
  help: LocateHelp
  /** The session in hand: being played now, else the next one. */
  inHandId?: string
  /** What's waiting on the GM from players (empty for anyone else). Screens read this copy, so counts agree. */
  inbox: GmInbox
  /** Everything the menus hang on has been read (the pages, at least): until then the sidebar's list is drawn unseen, so it doesn't jump as tabs and stars arrive (POLISH-7). */
  ready: boolean
  /** The name of the page or session an address names (for the browser tab's title). */
  nameOf: (kind: 'page' | 'session' | 'map' | 'campaign', param: string) => string | undefined
}

/** Works out the frame for the current address and viewer. */
export function useFrame(world: World | null | undefined): Frame {
  const worldId = world?.id ?? ''
  const { isGM } = useViewMode()
  const { pathname, search } = useLocation()
  const shared = world?.shared
  // (the owner of a worldbuilding world looking as “A reader” gets the menus its readers get: useReading)
  const reading = useReading(world)
  const viewer: Viewer = reading ? 'wiki' : isGM && !shared ? 'gm' : 'player'
  const entities = useVisibleEntities(worldId)
  const stories = (useStoryPages(worldId) ?? []).filter(isStory).length
  const sessions = useWorldSessions(worldId)
  const campaigns = useCampaigns(worldId)
  const handouts = useVisibleHandouts(world, entities).length
  const inbox = useGmInbox(viewer === 'gm' ? world : undefined)
  const playingNow = usePlayingNow(worldId)
  // Corkboards are retired; their More item shows only while the world has some left.
  const boards = useLiveQuery(() => (viewer === 'gm' && worldId ? db.boards.where({ worldId }).count() : 0), [worldId, viewer]) ?? 0
  const hasReputation = useHasReputation(worldId)
  const building = useBuilding(world)
  const touch = useTableTouch()
  // Private passages are headed in CSS (.secret::before), which can't ask: it reads this mark instead.
  useEffect(() => {
    document.documentElement.toggleAttribute('data-building', building)
    return () => document.documentElement.removeAttribute('data-building')
  }, [building])

  // The session in hand: the one being played (started, live or recording), else the next one to play.
  const first = viewer === 'gm' ? nextSessions(campaigns, sessions, playingNow)[0] : undefined
  const inHand = first?.session
  const openId = pathname.match(/^\/w\/[^/]+\/s\/([^/]+)/)?.[1]
  const focus = sessions.find((s) => s.id === openId) ?? inHand
  // A campaign's own page is open: the “All sessions” tab it lights leads to that campaign, not to the one in hand.
  const openCampaign = pathname.match(/^\/w\/[^/]+\/c\/([^/]+)/)?.[1]
  const w = worldPath(worldId)
  const sessionHome = first?.underWay ? `${w}/s/${first.session.id}/lectern` : inHand && !isPlayed(inHand) ? `${w}/s/${inHand.id}?tab=prep` : `${w}/session`
  const visibleIds = new Set(entities.map((e) => e.id))
  // Players' menus leave out parts of the world with nothing in them yet (the GM's always show);
  // while the pages are still being read, everything shows.
  const mapCount = useLiveQuery(() => (worldId && viewer !== 'gm' ? db.maps.where({ worldId }).filter((m) => canSeeMap(m, false)).count() : 0), [worldId, viewer])
  // The maps' names, for the browser tab's title on an open map (only the ones this viewer may open).
  const mapNames = useLiveQuery(() => (worldId ? db.maps.where({ worldId }).filter((m) => canSeeMap(m, viewer === 'gm')).toArray((ms) => ms.map((m) => ({ id: m.id, name: m.name }))) : []), [worldId, viewer])
  const kinds = new Set(entities.filter((e) => !e.template).map((e) => e.type))
  const any = (...types: string[]) => types.some((t) => kinds.has(t as never))

  const facts: NavFacts = {
    worldId,
    viewer,
    invited: !!shared?.memberOf,
    cloud: !shared && !!world?.cloud?.enabled,
    sessionId: focus?.id,
    anySession: sessions.length > 0,
    campaignId: focus?.campaignId ?? campaigns[0]?.id,
    pageCampaignId: campaigns.find((c) => c.id === openCampaign)?.id,
    sessionHome,
    handouts,
    loot: partyLoot(entities, world, viewer !== 'gm').any,
    reputation: hasReputation,
    clocks: tickingClocks(entities).length,
    links: entities.some((e) => e.relations?.some((r) => visibleIds.has(r.to))),
    safety: viewer !== 'wiki' && (viewer === 'gm' || hasSafety(world)),
    inbox: inbox.total,
    questions: inbox.available,
    threads: entities.filter(isOpenQuest).length,
    leads: openLeads(entities).length,
    boards,
    oneShot: viewer === 'gm' && !!oneShotOf(world),
    example: viewer === 'gm' && !!world?.example,
    noAi: aiHidden(world),
    building: viewer === 'gm' && building,
    // "Usable with a touchscreen" (this device's): the Toolbox's Table screen opens with touch on. Only
    // in the GM's own copy of a world with a game, as the tick itself is only offered there.
    touch: viewer === 'gm' && !shared && !building && touch,
    campaigns: campaigns.map((c) => ({ id: c.id, name: c.name })),
    stories,
    has:
      viewer === 'gm' || stillReading(entities) || mapCount === undefined
        ? undefined
        : {
            maps: mapCount > 0,
            places: any('location', 'shop'),
            people: any('npc', 'pc', 'faction'),
            lore: any('lore', 'deity'),
            timeline: any('event') || sessions.length > 0,
          },
  }
  const help: LocateHelp = {
    viewer,
    building: facts.building,
    pageType: (param) => entities.find((e) => e.id === resolvePage(worldId, param))?.type,
    sessionTab: (id) => {
      const s = sessions.find((x) => x.id === id)
      return s ? sessionFirstTab(s) : 'prep'
    },
  }
  const nameOf: Frame['nameOf'] = (kind, param) => {
    // A new page waits in the editor until it is saved: its name is the one it was given (“New place”).
    if (kind === 'page') return entities.find((e) => e.id === resolvePage(worldId, param))?.name ?? heldPage(param)?.name
    if (kind === 'map') return mapNames?.find((m) => m.id === param)?.name
    if (kind === 'campaign') return campaigns.find((c) => c.id === param)?.name
    const s = sessions.find((x) => x.id === param)
    return s ? `#${s.number} ${titleOf(s)}` : undefined
  }
  const ready = !!world && !stillReading(entities) && mapNames !== undefined && hasReputation !== undefined
  return { facts, help, spot: locate(pathname, search, help), inHandId: inHand?.id, inbox, nameOf, ready }
}

const FrameContext = createContext<Frame | undefined>(undefined)
export const FrameProvider = FrameContext.Provider
/** The frame the world's shell worked out (for the More page and search). */
export const useFrameContext = () => useContext(FrameContext)
/** What's waiting on the GM, as the frame loaded it (the Desk, the Inbox and the banners all read this one copy). */
export const useInbox = () => useContext(FrameContext)?.inbox ?? EMPTY_INBOX

const pathOf = (to: string) => to.split('?')[0]

/** Where each area and bottom-bar item goes, and which is lit. */
export interface FrameLinks {
  areaHref: (a: NavArea) => string | undefined
  barHref: (b: BarItem) => string | undefined
}

/** Areas whose tabs the GM folded away in the sidebar (kept on this device). */
const FOLD_KEY = 'sidebar.folded'
const foldStore = (() => {
  const read = (): string[] => {
    try {
      const v = JSON.parse(localStorage.getItem(FOLD_KEY) ?? '[]')
      return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
    } catch {
      return []
    }
  }
  let now = read()
  const subs = new Set<() => void>()
  return {
    get: () => now,
    subscribe: (fn: () => void) => (subs.add(fn), () => void subs.delete(fn)),
    toggle: (id: string) => {
      now = now.includes(id) ? now.filter((x) => x !== id) : [...now, id]
      try {
        localStorage.setItem(FOLD_KEY, JSON.stringify(now))
      } catch {
        /* private mode: folding lasts until reload */
      }
      subs.forEach((f) => f())
    },
  }
})()

/**
 * The sidebar on a computer (Brayden's 1a, December 2026): New at the top, then each area with its
 * tabs listed under it, so nothing waits behind an area; then the GM's starred tools and bookmarks,
 * and the foot (the Toolbox, World settings, sync, who you're viewing as). An area's tabs can be
 * folded away. On a phone the bottom bar and the row of tabs do this instead.
 *
 * The owner's 2a (18 December 2026): the Toolbox and World settings are fixed lines at the foot,
 * always in view. The list above them fades at an edge where it is cut, the lit line of where you
 * are is scrolled into view, and only when the window is too short for every tab do the areas you
 * are not in fold to one line each (a click on the arrow opens one). On a tall screen every tab
 * stays listed as before, and the arrow folds an area away as it always did (kept on this device).
 */
export function AreaSidebar({ world, frame, links }: { world: World; frame: Frame; links: FrameLinks }) {
  const { facts, spot } = frame
  const { pathname, search } = useLocation()
  const folded = useSyncExternalStore(foldStore.subscribe, foldStore.get)
  const here = pathname + search
  const own = facts.viewer === 'gm' && !world.shared
  // The Toolbox is a line of the foot (2a), not an area in the list.
  const toolbox = own ? areasFor(facts.viewer).find((a) => a.id === 'more') : undefined
  const areas = areasFor(facts.viewer).filter((a) => a !== toolbox && (a.id === spot?.area.id || (a.tabs.some((t) => showsTab(t, facts)) && links.areaHref(a))))
  const scroll = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLElement>(null)
  // What the list's height hangs on: each area's tabs, and the ones folded away by hand.
  const shape = `${areas.map((a) => `${a.id}:${topTabs(a, facts, spot?.area.id === a.id ? spot?.tab : undefined).length}`).join()} ${folded.join()}`
  const short = useShortSidebar(scroll, list, shape)
  // On a short window, the one area opened with a click (forgotten when you move to another area).
  const [openedIn, setOpenedIn] = useState<{ id: string; in?: string }>()
  const opened = openedIn && openedIn.in === spot?.area.id ? openedIn.id : undefined
  const setOpened = (id?: string) => setOpenedIn(id ? { id, in: spot?.area.id } : undefined)
  // Between 801 and 1,100 px wide the sidebar is a rail of icons, opened over the page by its button (8a).
  const side = useRef<HTMLElement>(null)
  const rail = useRail()
  const railOpen = useRailOpen(rail, side, here)
  const tip = rail && !railOpen.open
  useLitInView(scroll, `${here} ${short} ${opened ?? ''} ${railOpen.open}`)

  const inToolbox = !!toolbox && spot?.area.id === toolbox.id
  const open = inToolbox ? spot?.tab : undefined
  // World settings (and its sections reached from the Toolbox) light the foot's own World settings line.
  const settingsOn = !!open && pathOf(open.to(facts) ?? '').endsWith('/settings')
  // A starred tool that's open lights its star line; any other screen of the Toolbox's is listed lit under it.
  const starredOpen = !!open && starredHere(world, facts, open)
  const toolboxPage = !!open && open.id === toolbox?.tabs[0]?.id
  const openItem = open && !toolboxPage && !settingsOn && !starredOpen ? open : undefined
  const rows = areas.map((a) => {
    const on = spot?.area.id === a.id
    // An area of one tab is that tab: nothing to list under it.
    const tabs = topTabs(a, facts, on ? spot?.tab : undefined)
    const list = tabs.length > 1 ? tabs : []
    // Short window: every area but yours folds (the one you opened stays open); tall: as you left them.
    const shut = list.length > 0 && !on && (short ? opened !== a.id : folded.includes(a.id))
    return { a, on, list, shut, label: labelOf(a, facts) }
  })
  const hidden = rows.filter((r) => r.shut)
  return (
    <aside className="sidebar" ref={side} data-settling={frame.ready ? undefined : ''} data-open={railOpen.open || undefined}>
      <RailToggle open={railOpen.open} onToggle={railOpen.toggle} />
      {own && <SidebarNew world={world} facts={facts} />}
      <div className="sidebar-scroll" ref={scroll}>
        <nav className="areas" aria-label="Areas" ref={list}>
          {rows.map(({ a, on, list, shut, label }) => {
            const n = a.count?.(facts)
            const fold = () => (short ? setOpened(opened === a.id ? undefined : a.id) : foldStore.toggle(a.id))
            return (
              <div key={a.id} className={`area-group ${on ? 'on' : ''} ${a.id === 'rules' ? 'apart' : ''}`}>
                <div className="area-row">
                  {/* An area of one tab (Stories) is that tab, so its own line says it is where you are. */}
                  <Link className={`area ${on ? 'on' : ''}`} aria-current={on && (!spot?.tab || !list.length) ? 'page' : undefined} to={links.areaHref(a) ?? worldPath(facts.worldId)} title={tip ? label : undefined}>
                    <Ico as={a.icon} size="1.2em" /> <span className="side-label">{label}</span>
                    {n ? <span className="count alert">{n}</span> : null}
                  </Link>
                  {list.length > 0 && !on && (
                    <button className="area-fold" aria-expanded={!shut} aria-label={shut ? `Show ${label}’s tabs` : `Fold away ${label}’s tabs`} title={shut ? 'Show its tabs' : 'Fold its tabs away'} onClick={fold}>
                      <Ico as={shut ? CaretRight : CaretDown} size=".9em" />
                    </button>
                  )}
                </div>
                {list.length > 0 && !shut && (
                  <nav className="area-subtabs" aria-label={label}>
                    {list.map((t) => (
                      <TabLine key={t.id} tab={t} facts={facts} here={here} lit={on && spot?.tab?.id === t.id} />
                    ))}
                  </nav>
                )}
              </div>
            )
          })}
        </nav>
        {/* What is folded away, for working out whether every tab would fit (useShortSidebar). */}
        <span hidden data-hidden-tabs={hidden.reduce((n, r) => n + r.list.length, 0)} data-hidden-lists={hidden.length} />
        {!own && <MenusHelp />}
      </div>
      {/* Stars and bookmarks fixed above the foot, always in view, folded to one line by their arrow (the owner's 7). */}
      {own && (
        <SidebarKept>
          <SidebarStarred world={world} facts={facts} here={here} open={settingsOn ? undefined : open} />
          <SidebarBookmarks world={world} />
          <MenusHelp />
        </SidebarKept>
      )}
      <ShellFoot
        world={world}
        settingsOn={settingsOn}
        railTip={tip}
        toolbox={
          toolbox && (
            <>
              <Link className={`nav-foot-link ${inToolbox && !openItem && !starredOpen && !settingsOn ? 'on' : ''}`} aria-current={toolboxPage ? 'page' : undefined} to={links.areaHref(toolbox) ?? worldPath(facts.worldId)} title={tip ? labelOf(toolbox, facts) : undefined}>
                <Ico as={toolbox.icon} /> <span className="side-label">{labelOf(toolbox, facts)}</span>
              </Link>
              {openItem && (
                <nav className="area-subtabs foot-subtabs" aria-label={labelOf(toolbox, facts)}>
                  <TabLine tab={openItem} facts={facts} here={here} lit />
                </nav>
              )}
            </>
          )
        }
      />
    </aside>
  )
}

/** The sidebar's own tip, “How the menus work”. */
function MenusHelp() {
  return (
    <p className="areas-help small muted">
      <Help topic="areas" words="How the menus work" keep />
    </p>
  )
}

/** One tab listed under its area in the sidebar. */
function TabLine({ tab, facts, here, lit }: { tab: NavTab; facts: NavFacts; here: string; lit: boolean }) {
  const to = tab.to(facts)!
  const c = tab.count?.(facts)
  return (
    <Link to={to} replace={to === here} className={lit ? 'on' : undefined} aria-current={lit ? 'page' : undefined} {...(tab.external ? { target: '_blank', rel: 'noopener' } : {})}>
      {labelOf(tab, facts)}
      {c ? <span className={`count ${tab.alert ? 'alert' : ''}`}>{c}</span> : null}
    </Link>
  )
}

/** How tall one tab's line is, before one has been drawn (a guess close to the real 25 px). */
const TAB_LINE = 25

/**
 * Whether the sidebar's list is too short for every area's tabs (2a). Worked out from the list as
 * drawn plus the tabs folded away (a mark beside the list counts them), so folding never makes it
 * look tall enough to unfold again; a few pixels of slack keep it from flickering at the edge.
 */
function useShortSidebar(scroll: React.RefObject<HTMLDivElement | null>, list: React.RefObject<HTMLElement | null>, shape: string) {
  const [short, setShort] = useState(false)
  const line = useRef(TAB_LINE)
  // When the tabs change (a tab more or less), and whenever the window changes size.
  useLayoutEffect(() => judgeShort(scroll.current, list.current, line, setShort), [scroll, list, shape])
  useEffect(() => {
    const box = scroll.current
    if (!box || typeof ResizeObserver === 'undefined') return
    const watcher = new ResizeObserver(() => judgeShort(scroll.current, list.current, line, setShort))
    watcher.observe(box)
    return () => watcher.disconnect()
  }, [scroll, list])
  return short
}

/** The sum useShortSidebar makes: every tab's height against the room the list has. */
function judgeShort(box: HTMLElement | null, nav: HTMLElement | null, line: { current: number }, setShort: (f: (was: boolean) => boolean) => void) {
  if (!box || !nav || !box.clientHeight) return
  const drawn = nav.querySelector<HTMLElement>('.area-subtabs a')
  if (drawn) line.current = drawn.getBoundingClientRect().height
  const mark = nav.nextElementSibling as HTMLElement | null
  const tabs = Number(mark?.dataset.hiddenTabs ?? 0)
  const lists = Number(mark?.dataset.hiddenLists ?? 0)
  // Each list of n tabs: n lines, a pixel between them and 5 below (.area-subtabs).
  const every = nav.scrollHeight + tabs * (line.current + 1) - lists + lists * 5
  setShort((was) => (was ? every > box.clientHeight - 6 : every > box.clientHeight))
}

/**
 * The sidebar's list fades at an edge where there is more to scroll to (`data-cut`), and the lit
 * line of where you are is brought into view when the address changes (or the list folds).
 */
function useLitInView(scroll: React.RefObject<HTMLDivElement | null>, key: string) {
  useEffect(() => {
    const box = scroll.current
    if (!box) return
    const cut = () => {
      const above = box.scrollTop > 2
      const below = box.scrollHeight - box.clientHeight - box.scrollTop > 2
      const v = [above && 'above', below && 'below'].filter(Boolean).join(' ')
      if (v) box.setAttribute('data-cut', v)
      else box.removeAttribute('data-cut')
    }
    cut()
    box.addEventListener('scroll', cut, { passive: true })
    // The window's size, and anything in the list coming or going (tabs folding, bookmarks loading).
    const watcher = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(cut) : undefined
    watcher?.observe(box)
    const changes = typeof MutationObserver !== 'undefined' ? new MutationObserver(cut) : undefined
    changes?.observe(box, { childList: true, subtree: true })
    return () => {
      box.removeEventListener('scroll', cut)
      watcher?.disconnect()
      changes?.disconnect()
    }
  }, [scroll])
  useLayoutEffect(() => {
    const box = scroll.current
    const lit = box?.querySelector<HTMLElement>('[aria-current="page"]') ?? box?.querySelector<HTMLElement>('a.on')
    if (!box || !lit) return
    // Clear of the fade at either edge (about 2.5em).
    const room = 40
    const b = box.getBoundingClientRect()
    const r = lit.getBoundingClientRect()
    if (r.top < b.top + room) box.scrollBy({ top: r.top - (b.top + room) })
    else if (r.bottom > b.bottom - room) box.scrollBy({ top: r.bottom - (b.bottom - room) })
  }, [scroll, key])
}

/** An area's name on a phone: for the GM, its name on the bottom bar (Story for Campaign, History and Stories, More for the Toolbox). */
export function phoneAreaLabel(area: NavArea, facts: NavFacts) {
  const item = facts.viewer === 'gm' ? PHONE_BAR.gm.find((b) => !b.tabs && (b.area === area.id || b.also?.includes(area.id))) : undefined
  return item ? labelOf(item, facts) : labelOf(area, facts)
}

/** Where you are, in the laptop's top bar (the sidebar has the tabs there): "Atlas › Places". */
export function WhereYouAre({ frame }: { frame: Frame }) {
  const { spot, facts } = frame
  const { pathname, search } = useLocation()
  if (!spot) return <span className="where-you-are" />
  // World settings has its own line beside the Toolbox in the sidebar: “World settings › Features”, not “Toolbox › World settings” (FRAME-12).
  const settings = /^\/w\/[^/]+\/settings\/?$/.test(pathname)
  const area = settings ? 'World settings' : labelOf(spot.area, facts)
  const tab = settings ? (settingsSectionOf(search, facts) ?? '') : spot.tab && spot.tab.label !== spot.area.label ? labelOf(spot.tab, facts) : ''
  return (
    <span className="where-you-are not-phone" aria-hidden="true">
      {area}
      {tab && (
        <>
          <Ico as={CaretRight} size=".8em" /> <b>{tab}</b>
        </>
      )}
    </span>
  )
}

/** The tabs of the open area, across the top (and on a phone, a row you can scroll sideways). */
export function AreaTabs({ frame, phoneTabs }: { frame: Frame; phoneTabs: Set<string> }) {
  const { facts, spot } = frame
  const { pathname, search } = useLocation()
  const strip = useRef<HTMLElement>(null)
  // On a phone the tabs scroll sideways: the open one is brought into view, and a "›" says when more wait off to the right.
  const [more, setMore] = useState(false)
  const lit = spot?.tab?.id
  useEffect(() => {
    const nav = strip.current
    if (!nav) return
    const measure = () => setMore(nav.scrollWidth - nav.clientWidth - nav.scrollLeft > 4)
    // Brought into view again while the row is still finding its size (its letters and counts arrive
    // after it is drawn: FRAME-1, arriving on Stories by address left the lit tab past the edge),
    // until the person scrolls the row themselves.
    let theirs = false
    const bring = () => {
      const on = nav.querySelector<HTMLElement>('a.on')
      if (theirs || !on || nav.scrollWidth <= nav.clientWidth) return
      const at = on.getBoundingClientRect().left - nav.getBoundingClientRect().left + nav.scrollLeft
      nav.scrollTo({ left: Math.max(0, at - (nav.clientWidth - on.offsetWidth) / 2) })
    }
    const mine = () => void (theirs = true)
    bring()
    measure()
    nav.addEventListener('scroll', measure, { passive: true })
    nav.addEventListener('pointerdown', mine, { passive: true })
    nav.addEventListener('wheel', mine, { passive: true })
    nav.addEventListener('touchstart', mine, { passive: true })
    const watcher = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => (bring(), measure())) : undefined
    watcher?.observe(nav)
    const watchTabs = () => Array.from(nav.children).forEach((tab) => watcher?.observe(tab))
    watchTabs()
    // A tab that comes later (a campaign's name, a count) moves the others too.
    const added = typeof MutationObserver !== 'undefined' ? new MutationObserver(() => (watchTabs(), bring(), measure())) : undefined
    added?.observe(nav, { childList: true, subtree: true, characterData: true })
    void document.fonts?.ready.then(() => (bring(), measure()))
    return () => {
      theirs = true
      nav.removeEventListener('scroll', measure)
      nav.removeEventListener('pointerdown', mine)
      nav.removeEventListener('wheel', mine)
      nav.removeEventListener('touchstart', mine)
      watcher?.disconnect()
      added?.disconnect()
    }
  }, [lit, spot?.area.id, facts.viewer])
  if (!spot) return <nav className="area-tabs" aria-label="Tabs" />
  // Only a phone shows this row now (a laptop has the tabs in its sidebar): Campaign, History and Stories share a row there.
  const tabs = phoneTopTabs(spot.area, facts, spot.tab)
  const here = pathname + search
  return (
    <>
    <nav className="area-tabs" aria-label={phoneAreaLabel(spot.area, facts)} ref={strip} data-more={more || undefined}>
      {tabs.map((t) => {
        const to = t.to(facts)!
        const on = spot.tab?.id === t.id
        const n = t.count?.(facts)
        // Already there: following it again would only add the same step to Back.
        return (
          <Link
            key={t.id}
            to={to}
            replace={to === here}
            className={`${on ? 'on' : ''} ${phoneTabs.has(t.id) ? '' : 'not-phone'}`}
            aria-current={on ? 'page' : undefined}
            {...(t.external ? { target: '_blank', rel: 'noopener' } : {})}
          >
            {labelOf(t, facts)}
            {n ? <span className={`count ${t.alert ? 'alert' : ''}`}>{n}</span> : null}
          </Link>
        )
      })}
    </nav>
    {more && <span className="tabs-more" aria-hidden="true">›</span>}
    </>
  )
}

/** Which tabs show in the phone's row under the top bar: the area's, unless the bottom bar already has them. */
export function phoneTabIds(frame: Frame): Set<string> {
  const { facts, spot } = frame
  if (!spot) return new Set()
  const tabs = phoneTopTabs(spot.area, facts, spot.tab).map((t) => t.id)
  if (facts.viewer !== 'player') return new Set(tabs)
  const item = PHONE_BAR.player.find((b) => b.area === spot.area.id && (!b.tabs || (spot.tab && b.tabs.includes(spot.tab.id))))
  if (!item) return new Set()
  return new Set(item.tabs ? tabs.filter((t) => item.tabs!.includes(t)) : tabs)
}

/** The phone's bar along the bottom: five areas (players: Now, Me, Party, Journal, World) in thumb reach. */
export function BottomBar({ frame, links }: { frame: Frame; links: FrameLinks }) {
  const { facts, spot } = frame
  const sync = useSyncExternalStore(syncStore.subscribe, syncStore.get)
  // On a phone the sync badge lives on More, so a problem puts a dot on More too (the Desk lists it as well).
  const syncTrouble = facts.viewer === 'gm' && !!facts.cloud && syncProblem(sync)
  if (facts.viewer === 'wiki') return null
  // A worldbuilding world has no Session area, so its bar has four things, not five.
  const items = PHONE_BAR[facts.viewer].filter((b) => {
    if (!facts.building || b.tabs) return true
    const all = [b.area, ...(b.also ?? [])].map((id) => areasFor(facts.viewer).find((a) => a.id === id)).filter((a): a is NavArea => !!a)
    return !all.length || all.some((area) => area.id === spot?.area.id || area.tabs.some((t) => showsTab(t, facts)))
  })
  return (
    <nav className="bottom-bar" aria-label="Areas" style={items.length === 5 ? undefined : { gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {items.map((b) => {
        const on = !!spot && (spot.area.id === b.area || !!b.also?.includes(spot.area.id)) && (!b.tabs || (!!spot.tab && b.tabs.includes(spot.tab.id)))
        const area = areasFor(facts.viewer).find((a) => a.id === b.area)
        const n = !b.tabs ? area?.count?.(facts) : undefined
        return (
          <Link key={b.id} className={on ? 'on' : ''} aria-current={on ? 'page' : undefined} to={links.barHref(b) ?? worldPath(facts.worldId)}>
            <span className="bar-icon">
              <Ico as={b.icon} size="1.45em" weight={on ? 'fill' : 'regular'} />
              {n ? <i>{n}</i> : null}
              {!n && b.id === 'more' && syncTrouble ? <i className="bar-dot" title="Sync problem: open More to see it" /> : null}
            </span>
            {b.id === 'more' && syncTrouble && <span className="sr-only">(sync problem)</span>}
            {area && !b.tabs ? labelOf({ label: b.label, buildLabel: b.buildLabel ?? area.buildLabel }, facts) : b.label}
          </Link>
        )
      })}
    </nav>
  )
}

/**
 * The top-left corner: the world's name (to your worlds). On a phone, deeper than a tab's own
 * page, a Back arrow comes first, and the second line says where you are.
 */
export function WorldTile({ world, frame, deep }: { world: World; frame: Frame; deep: boolean }) {
  const navigate = useNavigate()
  const { spot, facts } = frame
  const campaign = facts.campaigns?.find((c) => c.id === facts.campaignId)
  // The tab is named unless it is the area itself; Stories is an area of one tab, but on a phone a tab of Story (PHONE_JOINED).
  const joined = !!spot && PHONE_JOINED.some((g) => g.includes(spot.area.id))
  const where = spot ? [phoneAreaLabel(spot.area, facts), spot.tab && (spot.tab.label !== spot.area.label || joined) ? labelOf(spot.tab, facts) : ''].filter(Boolean).join(' · ') : ''
  const back = () => {
    // Back within the app if there's somewhere to go back to; otherwise up to the area's start.
    if ((window.history.state?.idx ?? 0) > 0) navigate(-1)
    else navigate((spot && areaHome(spot.area, facts)) ?? worldPath(facts.worldId))
  }
  return (
    <>
      {deep && (
        <button className="icon-button back-button phone-only" onClick={back} aria-label="Back" title="Back">
          <Ico as={CaretLeft} size="1.3em" />
        </button>
      )}
      <WorldSwitcher
          deep={deep}
          world={world}
          facts={facts}
          sub={
            <>
              {/* With the game tools hidden the world says nothing of its campaign (JOURNEYS-18). */}
              <small className="not-phone">{facts.viewer === 'gm' && campaign && !facts.building ? campaign.name : 'The Warded Atlas'}</small>
              {where && <small className="phone-only">{where}</small>}
            </>
          }
        />
    </>
  )
}

/**
 * Today's date in the world, if it keeps a calendar (read as cleaned: one in the wrong shape mustn't
 * stop the world opening). Pressing it opens Date and time (date, time of day, weather, the month);
 * a reader of a public wiki link just sees the date.
 */
export function WorldDate({ world }: { world: World }) {
  const cal = cleanCalendar(world.calendar)
  const date = cal?.today && formatDate(cal, cal.today)
  const reading = useReading(world)
  if (!date) return null
  if (reading) return <span className="world-date">{date}</span>
  return (
    <Link className="world-date" to={`${worldPath(world.id)}/date`} title="Date and time: the world’s date, weather and time of day" aria-label={`Date and time: ${date}`}>
      <Ico as={CalendarBlank} /> <span className="world-date-text">{date}</span>
      {/* On a phone the button says the day too (the owner's answer 16h). */}
      <span className="world-date-short" aria-hidden="true" data-short={shortDate(cal!, cal!.today!)} />
    </Link>
  )
}

/** Sync stopped (an error), or finished with a note worth reading (files that didn't upload, say). */
export const syncProblem = (s: SyncState) => s.status === 'error' || (s.status === 'idle' && !!s.message)

export function SyncBadge({ world, building }: { world: World; building: boolean }) {
  const s = useSyncExternalStore(syncStore.subscribe, syncStore.get)
  const { user } = useAuthSession()
  const signedOut = useSyncSignedOut(world)
  // World settings' section is “Readers and sharing” in a world with no game (sync's own notes don't know which world is on screen).
  const section = building ? 'Readers and sharing' : 'Players and sharing'
  const message = building ? s.message?.replaceAll('Players and sharing', section) : s.message
  // Sync is on for this world and nobody is signed in: said, rather than no badge at all (DATASAFE-2).
  if (signedOut)
    return (
      <Link
        className="button sync-badge ghost"
        to={`${worldPath(world.id)}/settings?tab=players`}
        title={`This world syncs, but you’re signed out on this device, so your changes stay here and aren’t reaching the cloud. Open ${section} to sign in; they go up once you do.`}
      >
        ⚠️ Not syncing: sign in
      </Link>
    )
  // Turned on here by another account: this world doesn't sync while this one is signed in, so it never says "Synced".
  if (user && world.cloud?.by && world.cloud.by !== user.id)
    return (
      <Link
        className="button sync-badge ghost"
        to={`${worldPath(world.id)}/settings?tab=players`}
        title={`Sync for this world was turned on by a different account from the one signed in now, so your changes here stay on this device. Open ${section} to see what to do.`}
      >
        ⚠️ Not syncing: another account
      </Link>
    )
  // Waiting its turn behind another tab of this browser: said, so it never looks as if nothing is happening.
  const label = s.waiting
    ? '☁️ Waiting for another tab…'
    : { off: '', idle: s.message ? '⚠️ Synced, with a note' : '☁️ Synced', syncing: '☁️ Syncing…', offline: '☁️ Offline, will sync later', error: '⚠️ Sync problem' }[s.status]
  if (!label) return null
  return (
    <button
      className="sync-badge ghost"
      // What the last sync read to find changes (rows, worlds read whole): for the tests in tests/sync-changes.spec.ts.
      data-looked={s.looked ? `${s.looked.rows} ${s.looked.whole}` : undefined}
      title={s.waiting ? 'Another Warded Atlas tab on this device is syncing. This one goes ahead when it finishes, or by itself in a minute or two if that tab has stopped.' : (message ?? 'Sync now')}
      onClick={() => syncNow()}
    >
      {label}
    </button>
  )
}

/**
 * The foot of the sidebar: the Toolbox (2a), World settings, sync, and the GM / Player switch; for a
 * player who joined, their character, the X-card and leaving. On a phone the GM has these at the top
 * of More (4a) and a player at its foot.
 */
export function ShellFoot({ world, className = '', toolbox, settingsOn, railTip }: { world: World; className?: string; toolbox?: React.ReactNode; settingsOn?: boolean; railTip?: boolean }) {
  const { isGM } = useViewMode()
  const { owners } = useCharacterOwners(world)
  const shared = world.shared
  const memberOf = shared?.memberOf
  const building = useBuilding(world)
  // Only characters the GM has approved: one still waiting isn't "my character" yet.
  const mine = [...owners.entries()].filter(([, o]) => o.mine && !o.pending).map(([id]) => id)
  return (
    <div className={`sidebar-foot ${className}`}>
      {!shared && isGM && toolbox}
      {!shared && isGM && <SettingsLink world={world} on={settingsOn} tip={!!toolbox && !!railTip} />}
      {world.cloud?.enabled && <SyncBadge world={world} building={building} />}
      {memberOf ? (
        <div className="mode-switch">
          {mine.map((id) => (
            <Link key={id} className="button block" to={pagePath(world.id, id)}>
              <Ico as={Shield} /> My character
            </Link>
          ))}
          {world.safety?.xcard && <XCardButton cloudId={memberOf} small />}
          <span>You’re a player in this world. It updates as your GM adds to it.</span>
        </div>
      ) : shared ? (
        <div className="mode-switch">
          <span>A public wiki. Read only, updates automatically.</span>
        </div>
      ) : (
        <ViewingAs world={world} />
      )}
    </div>
  )
}

/** World settings, as a line of the sidebar's foot (lit while it is open) or a button at the top of a phone's More. */
export function SettingsLink({ world, on, className = 'nav-foot-link', tip }: { world: World; on?: boolean; className?: string; tip?: boolean }) {
  return (
    <Link className={`${className} ${on ? 'on' : ''}`} aria-current={on ? 'page' : undefined} to={`${worldPath(world.id)}/settings`} title={tip ? 'World settings' : undefined}>
      <Ico as={SlidersHorizontal} /> <span className="side-label">World settings</span>
    </Link>
  )
}

/** The owner's GM / Player switch (You / A reader in a world with no game). */
export function ViewingAs({ world }: { world: World }) {
  const { HELP, BUILDING_HELP } = useTips()
  const { isGM, setMode } = useViewMode()
  const toPlayer = usePlayerSwitch(world)
  // A world with no game: the switch is “You | A reader” (the owner's 7b); A reader is the plain wiki its public link gives (useReading in src/building.tsx).
  const building = useBuilding(world)
  return (
    <div className="mode-switch">
      <span>
        {/* (said in the world's own words while previewing too, when the tips read as a player's) */}
        Viewing as <Help topic="viewingAs" text={building ? BUILDING_HELP.viewingAs : undefined} keep />
      </span>
      <div className="segmented gm-switch" title={(building && BUILDING_HELP.viewingAs) || HELP.viewingAs}>
        <button className={isGM ? 'on' : ''} aria-pressed={isGM} onClick={() => setMode('gm')}>
          {building ? 'You' : 'GM'}
        </button>
        <button className={!isGM ? 'on' : ''} aria-pressed={!isGM} onClick={() => void toPlayer()}>
          {building ? 'A reader' : 'Player'}
        </button>
      </div>
    </div>
  )
}

/**
 * Remembers the last address open in each area, so going back to an area lands where you were
 * (as the old modes did). Pressing the area you're already in goes to its start.
 */
export function frameLinks(frame: Frame, memory: Partial<Record<AreaId, string>>): FrameLinks {
  const { facts, spot, inHandId } = frame
  const areaHref = (a: NavArea) => {
    const home = areaHome(a, facts)
    if (spot?.area.id === a.id) return home
    const last = memory[a.id]
    // Session goes to the session in hand, unless you were last on something of that session (or no session at all).
    if (a.id === 'session') return last && (!/\/s\/[^/?]+/.test(last) || (!!inHandId && last.includes(`/s/${inHandId}`))) ? last : home
    return last ?? home
  }
  const barHref = (b: BarItem) => {
    const all = [b.area, ...(b.also ?? [])].map((id) => areasFor(facts.viewer).find((a) => a.id === id)).filter((a): a is NavArea => !!a)
    // A place that stands for two areas goes back to the one you were in, else the first with anything in it.
    const area = all.find((a) => spot?.area.id === a.id) ?? all.find((a) => memory[a.id]) ?? all.find((a) => a.tabs.some((t) => showsTab(t, facts)))
    if (!area) return undefined
    if (!b.tabs) return areaHref(area)
    const tab = area.tabs.find((t) => t.id === b.tabs![0]) as NavTab
    return tab.to(facts)
  }
  return { areaHref, barHref }
}

/** Whether the address is deeper than its tab's own page (a page, a map, another session…). */
export function isDeep(frame: Frame, pathname: string) {
  const to = frame.spot?.tab?.to(frame.facts) ?? (frame.spot && areaHome(frame.spot.area, frame.facts))
  return !to || pathOf(to) !== pathname
}

/** The section of World settings an address opens (its `tab=`, or the section holding its `at=`), by the name the world calls it. */
function settingsSectionOf(search: string, facts: NavFacts) {
  const q = new URLSearchParams(search)
  const at = q.get('at')
  const id = q.get('tab') ?? (at ? (AT_TAB[at] ?? 'world') : undefined)
  const found = id ? SETTINGS_SECTIONS.find((x) => x.id === id) : undefined
  return found && sectionAs(found, !!facts.building).label
}

/** The name of the screen at an address, as the browser tab shows it: "Ford Street · Atlas · Vael Ardith". */
export function screenTitle(world: World, frame: Frame, pathname: string, search = '') {
  const { spot, nameOf } = frame
  const parts = pathname.match(/^\/w\/[^/]+(?:\/(.*))?$/)?.[1]?.split('/').filter(Boolean) ?? []
  let name: string | undefined
  if ((parts[0] === 'p' || parts[0] === 'e') && parts[1]) name = nameOf('page', parts[1])
  else if (parts[0] === 's' && parts[1]) name = nameOf('session', parts[1])
  // An open map, a campaign's page and the old Chronicle go by their own names (FRAME-12).
  else if (parts[0] === 'maps' && parts[1]) name = nameOf('map', parts[1])
  else if (parts[0] === 'c' && parts[1]) name = nameOf('campaign', parts[1])
  else if (parts[0] === 'chronicle') name = 'What changed'
  // Each section of World settings by its own name: “Features · World settings”.
  if (parts[0] === 'settings' && parts.length === 1) {
    const section = settingsSectionOf(search, frame.facts)
    return [section, 'World settings', world.name].filter(Boolean).join(' · ')
  }
  // The Lectern goes by the pair, "Play: the Lectern", before the session's name.
  if (parts[0] === 's' && parts[2] === 'lectern') name = [spot?.tab?.searchTitle, name].filter(Boolean).join(' · ')
  // A screen reached from More (players' Handouts, say) lights More, but the tab names the screen itself.
  const moreItem = spot?.tab?.id === 'more' && parts.length && parts[0] !== 'more'
    ? [...MORE_GROUPS, ...PLAYER_MORE_GROUPS].flatMap((g) => g.items).find((t) => t.who.includes(frame.facts.viewer) && pathOf(t.to(frame.facts) ?? '') === pathname)
    : undefined
  // The first tab of an area (Today, Now) is the area itself.
  const tab = moreItem ? moreItem.label : spot?.tab && spot.tab.label !== spot.area.label && !['today', 'now'].includes(spot.tab.id) ? labelOf(spot.tab, frame.facts) : undefined
  const sub = name && tab && name.toLowerCase() !== tab.toLowerCase() ? undefined : tab
  return [name ?? sub, spot && labelOf(spot.area, frame.facts), world.name].filter((x, i, all) => x && all.indexOf(x) === i).join(' · ')
}

/** How many not-found cards are up (NothingHere), so the browser tab says “Not found” and not a screen that isn't there. */
let notFoundCards = 0
const notFoundHeard = new Set<() => void>()
/** Called by the not-found card while it is up; gives back the call that takes it down. */
export function noteNotFound() {
  notFoundCards++
  notFoundHeard.forEach((f) => f())
  return () => {
    notFoundCards--
    notFoundHeard.forEach((f) => f())
  }
}
const hearNotFound = (f: () => void) => (notFoundHeard.add(f), () => void notFoundHeard.delete(f))

/** Keeps the browser tab's title in step with the screen, and puts it back on leaving the world. */
export function useScreenTitle(world: World | null | undefined, frame: Frame) {
  const { pathname, search } = useLocation()
  const missing = useSyncExternalStore(hearNotFound, () => notFoundCards > 0)
  const title = world ? (missing ? `Not found · ${world.name}` : screenTitle(world, frame, pathname, search)) : ''
  useEffect(() => {
    if (!title) return
    const before = document.title
    document.title = title
    return () => {
      document.title = before
    }
  }, [title])
}

/**
 * After moving to another screen (not a tab or menu press, and not while typing), the focus goes to
 * the screen's main heading, so a keyboard or screen-reader user starts at the top of what opened.
 */
export function useRouteFocus() {
  const { pathname } = useLocation()
  const first = useRef(pathname)
  useEffect(() => {
    if (first.current === pathname) return
    first.current = pathname
    let tries = 0
    const timer = setInterval(() => {
      tries++
      const at = document.activeElement as HTMLElement | null
      const typing = !!at && (at.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName))
      // Pressing a tab, an area or a bar item keeps the focus where it is.
      const kept = !!at?.closest('.area-tabs, .sidebar, .bottom-bar, .topbar, [role="dialog"], .modal-backdrop')
      if (typing || kept) return clearInterval(timer)
      const heading = document.querySelector<HTMLElement>('main.content h1')
      if (heading) {
        heading.tabIndex = -1
        heading.focus({ preventScroll: true })
        return clearInterval(timer)
      }
      if (tries > 25) clearInterval(timer)
    }, 60)
    return () => clearInterval(timer)
  }, [pathname])
}
