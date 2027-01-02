import { sectionAs, SETTINGS_INDEX, SETTINGS_SECTIONS } from './settingsIndex'
import {
  Archive,
  Armchair,
  ArrowsCounterClockwise,
  ArrowsMerge,
  Article,
  Backpack,
  Bank,
  BeerStein,
  Binoculars,
  Blueprint,
  BookBookmark,
  BookmarkSimple,
  BookOpenText,
  Books,
  Broadcast,
  CalendarBlank,
  CalendarDots,
  Cards,
  CastleTurret,
  ChartPieSlice,
  ChatText,
  Clock,
  ClockCounterClockwise,
  CloudFog,
  CoatHanger,
  Coins,
  Compass,
  Copy,
  Desk,
  DeviceMobile,
  DiceFive,
  DoorOpen,
  DotsThreeOutline,
  DownloadSimple,
  Dress,
  Eye,
  Feather,
  FileArrowUp,
  FilmStrip,
  Flag,
  FlagBanner,
  FlagCheckered,
  FlagPennant,
  Flashlight,
  Folder,
  GlobeHemisphereWest,
  GlobeSimple,
  Graph,
  GridNine,
  HandPalm,
  Heartbeat,
  Hexagon,
  Hourglass,
  House,
  type Icon,
  IdentificationCard,
  Image,
  ImageSquare,
  Keyboard,
  Lamp,
  Lightning,
  LineSegments,
  ListChecks,
  ListDashes,
  ListNumbers,
  LockKey,
  MapPin,
  MapTrifold,
  MegaphoneSimple,
  Microphone,
  MusicNotes,
  Newspaper,
  Notebook,
  Notepad,
  Package,
  Path,
  PawPrint,
  PencilLine,
  PencilSimple,
  PenNib,
  Play,
  Printer,
  ProjectorScreen,
  PushPin,
  Robot,
  Ruler,
  Scroll,
  Shapes,
  ShieldChevron,
  SlidersHorizontal,
  Sparkle,
  SquaresFour,
  Stack,
  Sun,
  Sword,
  Table,
  Tag,
  Target,
  Television,
  Timer,
  Toolbox,
  Trash,
  Tray,
  TreeStructure,
  User,
  UserCircle,
  UserSound,
  UsersThree,
  Wrench,
} from '@phosphor-icons/react'
import type { EntityType } from './db'
import { canPrint, importsNamed, PRINT_ELSEWHERE, readsBeyond, tableScreenOpens } from './appKind'
import { onPhone } from './onPhone'
import { inApp } from './saveFile'
import { masterPath, screenPath, sectionType, worldPath } from './paths'

/**
 * The world's menus, in one place. Every way around a world is listed here: the areas (the
 * sidebar on a computer, the bar along the bottom on a phone), each area's tabs (the bar across
 * the top), the More page, and the addresses that are on purpose in no menu at all. The sidebar,
 * the tabs, the phone's bottom bar, the More page and the search's "Go to" places are all made
 * from this file, and a test (tests/nav.spec.ts) fails if any screen in App.tsx has no home here.
 *
 * Addresses are written as they come after /w/<world>/: '' is the world's front page, ':x' stands
 * for any one part (a map, a session…), and '?tab=me' means that part of the address must match too.
 */

/** Who is looking: the GM in their own world, a player (joined, or the GM previewing as one), or a reader of a public wiki link. */
export type Viewer = 'gm' | 'player' | 'wiki'

/** What the menus need to know about the world right now, to fill in addresses and leave out what doesn't apply. */
export interface NavFacts {
  worldId: string
  viewer: Viewer
  /** A player who joined with an invite (not the GM previewing). */
  invited?: boolean
  /** Cloud sync on for the GM's own world. */
  cloud?: boolean
  /** The session the Session tabs work on: the one open now, or else the one in hand. */
  sessionId?: string
  /** The world has a session at all (one in a paused or finished campaign counts too). */
  anySession?: boolean
  /** Its campaign (or the first one, before any session). */
  campaignId?: string
  /** The campaign whose own page is open, if one is: the “All sessions” tab it lights is that page's. */
  pageCampaignId?: string
  /** Where pressing Session goes: the session being played, the next one, or "plan the first one". */
  sessionHome?: string
  /** Handouts the viewer can see. */
  handouts?: number
  /** Anything carried by the party, or any coin. */
  loot?: boolean
  /** The party's reputation (or a character's) has been written down. */
  reputation?: boolean
  /** Clocks still ticking that the viewer can see. */
  clocks?: number
  /** Links between pages the viewer can see (the relationship web). */
  links?: boolean
  /** Lines, veils, notes or the X-card set up for the table. */
  safety?: boolean
  /** Questions, downtime and character claims waiting on the GM. */
  inbox?: number
  /** Whether players' questions can arrive at all (cloud sync on and signed in). */
  questions?: boolean
  /** Open quests: hooks and ones in play (the GM's own count). */
  threads?: number
  leads?: number
  /** Old corkboards the world still has (corkboards are retired; More lists them only while some are left). */
  boards?: number
  /** The world is run as a one-shot (More then lists One-shot reset). */
  oneShot?: boolean
  /** A copy of an example world (search then offers “Reset the example world”, which only such a world has). */
  example?: boolean
  /** "Hide AI tools" is on for this world: the Archivist leaves the menus and search. */
  noAi?: boolean
  /**
   * A worldbuilding world: it has no campaign yet, or its GM switched the game tools off. The
   * things for running a game (marked `game`) leave the menus and search; nothing is deleted.
   */
  building?: boolean
  /** "Usable with a touchscreen" is ticked on this device (src/tableTouch.ts): the Table screen opens with touch on. */
  touch?: boolean
  /** Campaigns the viewer can see. */
  campaigns?: { id: string; name: string }[]
  /** Stories the viewer can see (the story writer; readers get the tab once there is one to read). */
  stories?: number
  /**
   * For players and wiki readers: which parts of the world have anything in them yet. A part with
   * nothing to read leaves their menus (false); unset means "show it" (the GM, or not worked out).
   */
  has?: Partial<Record<'maps' | 'places' | 'people' | 'lore' | 'timeline', boolean>>
}

export interface NavTab {
  id: string
  label: string
  /** Its name in a worldbuilding world, where that differs (Date and time is the Calendar). */
  buildLabel?: string
  /** Its name in this world, where that comes from the world (the campaign's own name for its page). */
  labelFor?: (f: NavFacts) => string | undefined
  /** For running a game: left out of a worldbuilding world's menus and search. */
  game?: boolean
  /** The name in search, where the label alone is vague ("Play" is "Play: the Lectern"). */
  searchTitle?: string
  /** More names search finds it by, ranked as its own name (a name it had before, “All sessions”, or the everyday word for it). */
  searchNames?: string[]
  /** What search says under it, in place of “Open” (a note rather than a place: Undo, Bookmarks). */
  searchNote?: string
  /** The same on a phone, which has no sidebar (FRAME-17). */
  searchNotePhone?: string
  icon: Icon
  /** Where it goes. Nothing means it's left out of the menus for now. */
  to: (f: NavFacts) => string | undefined
  /** Addresses that light it (see the top of the file). */
  paths?: string[]
  /** Lists and pages of these types light it too. */
  types?: EntityType[]
  /** Who it's for. GM-only things never get 'player' or 'wiki'. */
  who: Viewer[]
  /** Shown only when this holds (there are handouts, cloud sync is on…). Search follows it too. */
  when?: (f: NavFacts) => boolean
  /** A count beside it; `alert` when it's something waiting on you. */
  count?: (f: NavFacts) => number | undefined
  alert?: boolean
  /** Other words search finds it by, including names it had before the areas (Home, Loose threads…). */
  keywords?: string
  /** One line about it, for the More page. */
  blurb?: string
  /** Opens in a new tab, or the desktop app's second window (the table screen for a TV). */
  external?: boolean
  /** Opens the list of keyboard shortcuts over the screen you're on, in place of going anywhere (search only: src/shortcuts.ts). */
  shortcuts?: boolean
  /**
   * Left off the More page (true, or while this holds) but still a "Go to" place in search: things
   * that live inside another screen (Import is in Data and backups) or a note rather than a place.
   */
  searchOnly?: boolean | ((f: NavFacts) => boolean)
}

export type AreaId = 'desk' | 'session' | 'atlas' | 'campaign' | 'history' | 'stories' | 'more' | 'room' | 'world' | 'rules'

export interface NavArea {
  id: AreaId
  label: string
  /** Its name in a worldbuilding world (Story is Lore there). */
  buildLabel?: string
  /** The label in the phone's bottom bar, if shorter. */
  short?: string
  icon: Icon
  who: Viewer[]
  tabs: NavTab[]
  /** Addresses that belong to the area without lighting any one tab. */
  paths?: string[]
  /** Where it goes when it has no tabs of its own to pick from. */
  to?: (f: NavFacts) => string | undefined
  count?: (f: NavFacts) => number | undefined
  keywords?: string
}

const w = (f: NavFacts, rest = '') => `${worldPath(f.worldId)}${rest ? `/${rest}` : ''}`
const own: Viewer[] = ['gm']
const readers: Viewer[] = ['player', 'wiki']
const players: Viewer[] = ['player']

/** The World, as players and wiki readers read it. Shared by both, so it's written once. */
const worldTabs: NavTab[] = [
  { id: 'front', label: 'Front page', icon: House, to: (f) => w(f), paths: [''], who: ['wiki'], keywords: 'home overview front page' },
  { id: 'maps', label: 'Maps', icon: MapTrifold, to: (f) => w(f, 'maps'), paths: ['maps', 'maps/:mapId'], who: readers, when: (f) => f.has?.maps !== false, keywords: 'map atlas' },
  { id: 'places', label: 'Places', icon: CastleTurret, to: (f) => w(f, 'locations'), types: ['location', 'shop'], who: readers, when: (f) => f.has?.places !== false, keywords: 'locations shops towns' },
  // Relationships (who knows whom) and Date and time live under People and Timeline for readers (18h).
  { id: 'people', label: 'People', icon: User, to: (f) => w(f, 'npcs'), paths: ['web'], types: ['npc', 'pc', 'faction'], who: readers, when: (f) => f.has?.people !== false, keywords: 'npcs characters factions' },
  { id: 'lore', label: 'Legends', icon: Books, to: (f) => w(f, 'lore'), types: ['lore', 'deity'], who: readers, when: (f) => f.has?.lore !== false, keywords: 'lore history gods deities' },
  {
    id: 'timeline',
    label: 'Timeline',
    icon: Hourglass,
    to: (f) => w(f, 'timeline'),
    paths: ['timeline', 'c/:campaignId', 's/:sessionId', 'date', 'summary'],
    // (an event's page sits under the Timeline, so the way back to it is in plain sight: HISTORY-29)
    types: ['event'],
    who: readers,
    when: (f) => f.has?.timeline !== false,
    keywords: 'history events sessions recaps campaigns',
  },
  { id: 'everything', label: 'Everything', icon: SquaresFour, to: (f) => w(f, 'everything'), paths: ['everything', 'other/:kind'], types: ['item', 'custom', 'table'], who: readers, keywords: 'all types codex items events' },
  {
    id: 'stories',
    label: 'Stories',
    icon: PenNib,
    to: (f) => w(f, 'stories'),
    paths: ['stories', 'stories/:storyId'],
    who: readers,
    when: (f) => !!f.stories,
    keywords: 'story book chapters novel read fiction tales',
  },
  // A reader's Handouts or Reputation, and only while there is one (18h, PLAYERS-9). A player has no More: its tiles moved where they look.
  { id: 'more', label: 'More', icon: DotsThreeOutline, to: (f) => w(f, 'more'), paths: ['more', 'handouts'], who: ['wiki'], when: (f) => moreFor(f).length > 0, keywords: 'campaigns' },
]

export const AREAS: NavArea[] = [
  // ——— The GM ———
  {
    id: 'desk',
    label: 'Desk',
    icon: Desk,
    who: own,
    count: (f) => f.inbox || undefined,
    keywords: 'home overview front page dashboard',
    tabs: [
      { id: 'today', label: 'Today', searchTitle: 'Desk', icon: Sun, to: (f) => w(f), paths: [''], who: own, keywords: 'home overview front page dashboard needs you' },
      {
        id: 'inbox',
        // A worldbuilding world has no players to hear from; if some have joined anyway, what they send still shows.
        when: (f) => !f.building || !!f.inbox,
        label: 'Inbox',
        icon: Tray,
        to: (f) => w(f, 'questions'),
        paths: ['questions'],
        who: own,
        count: (f) => f.inbox || undefined,
        alert: true,
        keywords: 'questions downtime players claims answers',
      },
    ],
  },
  {
    id: 'session',
    label: 'Session',
    icon: BookOpenText,
    who: own,
    paths: ['session'],
    to: (f) => f.sessionHome,
    keywords: 'next session run prep',
    tabs: [
      {
        id: 'prepare',
        game: true,
        label: 'Prepare',
        searchTitle: 'Prepare the session',
        icon: ListChecks,
        to: (f) => (f.sessionId ? w(f, `s/${f.sessionId}?tab=prep`) : undefined),
        paths: ['s/:sessionId?tab=prep'],
        who: own,
        keywords: 'prep scenes clues fights encounters next session',
      },
      {
        id: 'play',
        game: true,
        label: 'Play',
        searchTitle: 'Play: the Lectern',
        icon: Play,
        to: (f) => (f.sessionId ? w(f, `s/${f.sessionId}/lectern`) : undefined),
        paths: ['s/:sessionId/lectern'],
        who: own,
        keywords: 'lectern play run the session table next session',
      },
      {
        id: 'wrap',
        game: true,
        label: 'Wrap up',
        searchTitle: 'Wrap up the session',
        icon: FlagCheckered,
        to: (f) => (f.sessionId ? w(f, `s/${f.sessionId}?tab=notes&box=1`) : undefined),
        paths: ['s/:sessionId?tab=notes', 's/:sessionId?tab=recap', 's/:sessionId?end=1'],
        who: own,
        keywords: 'gm notes recap end of session recording transcript chronicle what changed journal session notes session log',
      },
      {
        id: 'sessions',
        game: true,
        // Called by the campaign's own name (the owner's 16a): it is that campaign's page. Search still
        // finds it as All sessions and Campaign, and answers “campaign” with it first.
        label: 'All sessions',
        labelFor: (f) => tabCampaign(f)?.name.trim() || undefined,
        searchNames: ['All sessions', 'Campaign'],
        icon: Stack,
        // With two campaigns, the one whose page is open; else the campaign of the session in hand.
        to: (f) => (f.pageCampaignId || f.campaignId ? w(f, `c/${f.pageCampaignId ?? f.campaignId}`) : undefined),
        paths: ['c/:campaignId'],
        who: own,
        keywords: 'campaigns campaign sessions schedule party',
      },
    ],
  },
  {
    id: 'atlas',
    label: 'Atlas',
    icon: MapTrifold,
    who: own,
    keywords: 'world codex',
    tabs: [
      { id: 'maps', label: 'Maps', icon: MapTrifold, to: (f) => w(f, 'maps'), paths: ['maps', 'maps/:mapId', 'maps/:mapId/draw'], who: own, searchNames: ['Upload a map'], keywords: 'map atlas draw upload map image picture map builder map maker walls wall pieces' },
      { id: 'places', label: 'Places', icon: CastleTurret, to: (f) => w(f, 'locations'), types: ['location', 'shop'], who: own, keywords: 'locations shops towns' },
      { id: 'people', label: 'People', icon: User, to: (f) => w(f, 'npcs'), types: ['npc', 'pc'], who: own, keywords: 'npcs player characters' },
      { id: 'factions', label: 'Factions', icon: FlagBanner, to: (f) => w(f, 'factions'), types: ['faction'], who: own, keywords: 'guilds groups' },
      { id: 'lore', label: 'Legends', icon: Books, to: (f) => w(f, 'lore'), types: ['lore', 'deity'], who: own, keywords: 'lore history gods deities' },
      {
        id: 'everything',
        label: 'Everything',
        icon: SquaresFour,
        to: (f) => w(f, 'everything'),
        paths: ['everything', 'other/:kind'],
        types: ['item', 'custom'],
        who: own,
        keywords: 'all types codex items events other pages',
      },
    ],
  },
  // Story was one drawer of seven tabs (December 2026, Brayden's 2b): what the party is doing now is
  // Campaign, how the world got here is History, and what people wrote is Stories (22a). A worldbuilding
  // world has no Campaign (its tabs are all for running a game), so its History and Stories stand alone.
  {
    id: 'campaign',
    label: 'Campaign',
    icon: Flag,
    who: own,
    keywords: 'story quests clocks party',
    tabs: [
      {
        id: 'quests',
        game: true,
        label: 'Quests',
        icon: Compass,
        to: (f) => w(f, 'quests'),
        // The loose threads board was folded into Quests: its old address lands here.
        paths: ['threads', 'loose-threads'],
        types: ['quest'],
        who: own,
        count: (f) => f.threads || undefined,
        keywords: 'loose threads leads hooks objectives rewards board stages hook in play done failed dropped',
      },
      { id: 'clocks', label: 'Progress clocks', icon: ChartPieSlice, to: (f) => w(f, 'clocks'), paths: ['clocks'], who: own, game: true, count: (f) => f.clocks || undefined, keywords: 'clocks countdown progress' },
      {
        id: 'reputation',
        game: true,
        label: 'Reputation',
        icon: MegaphoneSimple,
        to: (f) => w(f, 'reputation'),
        paths: ['reputation'],
        who: own,
        keywords: 'fame infamy notoriety renown known well known heroes villains party standing',
      },
      { id: 'loot', label: 'Party loot', icon: Backpack, to: (f) => w(f, 'loot'), paths: ['loot'], who: own, game: true, keywords: 'treasure coin inventory items' },
    ],
  },
  {
    id: 'history',
    label: 'History',
    icon: Scroll,
    who: own,
    keywords: 'story lore past history',
    tabs: [
      { id: 'timeline', label: 'Timeline', icon: Hourglass, to: (f) => w(f, 'timeline'), paths: ['timeline'], types: ['event'], who: own, keywords: 'history events calendar' },
      // The whole campaign in one place (src/campaignSummary.ts): a game tool, so a worldbuilding world has none.
      {
        id: 'summary',
        game: true,
        label: 'Summary',
        searchTitle: 'Campaign summary',
        icon: Notebook,
        to: (f) => w(f, 'summary'),
        paths: ['summary'],
        who: own,
        keywords: 'campaign summary whole campaign so far recap overview arcs story so far catch up loose ends cast best bits',
      },
      {
        id: 'date',
        label: 'Date and time',
        buildLabel: 'Calendar',
        icon: CalendarBlank,
        to: (f) => w(f, 'date'),
        paths: ['date'],
        who: own,
        keywords: 'date today world date in-game time time of day game clock hour weather calendar move the date on',
      },
      { id: 'web', label: 'Relationships', icon: Graph, to: (f) => w(f, 'web'), paths: ['web'], who: own, keywords: 'web family tree who knows' },
    ],
  },
  // Stories were History's last tab; the owner's 22a (December 2026) keeps what people write apart from
  // what happened in the world, as an area of its own under History. Its one tab is the area itself, so
  // the sidebar lists no tabs under it; on a phone it is the last tab in Story's row (PHONE_JOINED).
  {
    id: 'stories',
    label: 'Stories',
    icon: PenNib,
    who: own,
    keywords: 'story stories books writing',
    tabs: [
      {
        id: 'stories',
        label: 'Stories',
        searchTitle: 'Stories: the story writer',
        icon: PenNib,
        to: (f) => w(f, 'stories'),
        paths: ['stories', 'stories/:storyId'],
        who: own,
        keywords: 'story writer book chapters novel manuscript write fiction prose tales export word pdf ebook epub',
      },
    ],
  },
  {
    id: 'more',
    // The Toolbox (December 2026, was More): every tool, with stars that keep a few in the sidebar.
    // The phone's bar still calls it More (PHONE_BAR).
    label: 'Toolbox',
    icon: Toolbox,
    who: own,
    keywords: 'more tools',
    // The Toolbox itself; each item on it lights its own name in the top bar (see moreTabs).
    // On a phone the bar's button says More, so the tab under it says what it is instead (WORDS-17).
    tabs: [{ id: 'more', get label() { return onPhone() ? 'All tools' : 'Toolbox' }, icon: Toolbox, to: (f) => w(f, 'more'), paths: ['more'], who: own, keywords: 'more tools settings workshop worldbuilding kit every tool all tools' }],
  },

  // ——— Players (and the GM previewing as one) ———
  {
    id: 'room',
    label: 'Common Room',
    icon: Armchair,
    who: players,
    keywords: 'home overview front page',
    tabs: [
      { id: 'now', label: 'Now', searchTitle: 'Common Room', icon: Armchair, to: (f) => w(f), paths: ['?tab=overview', '?tab=scene'], who: players, keywords: 'home common room overview next session the scene' },
      { id: 'me', label: 'Me', searchTitle: 'My character', icon: UserCircle, to: (f) => `${w(f)}?tab=me`, paths: ['?tab=me'], who: players, keywords: 'my character sheet' },
      { id: 'party', label: 'Party', icon: UsersThree, to: (f) => `${w(f)}?tab=party`, paths: ['?tab=party', 'loot', 'reputation'], who: players, keywords: 'the party loot treasure coin inventory items reputation fame infamy' },
      {
        id: 'journal',
        label: 'Journal',
        icon: BookBookmark,
        to: (f) => `${w(f)}?tab=journal`,
        // Its parts had their own tabs and pages before; those addresses still open them, and light the Journal.
        paths: ['?tab=journal', '?tab=leads', '?tab=notes', 'threads', 'clocks', 'questions', 'scratchpad', 'handouts'],
        types: ['quest'],
        who: players,
        // No number beside it: a count of every open lead never goes away, so it read as twelve new things (PLAYERS-10).
        keywords: 'leads loose threads quests rumours clocks notes scratchpad group notes my notes handouts questions for the gm ask your gm downtime',
      },
    ],
  },
  { id: 'world', label: 'The World', short: 'World', icon: GlobeHemisphereWest, who: readers, tabs: worldTabs, keywords: 'atlas codex' },
  {
    id: 'rules',
    label: 'Table rules',
    icon: HandPalm,
    who: players,
    tabs: [
      {
        id: 'rules',
        label: 'Table rules',
        icon: HandPalm,
        to: (f) => w(f, 'safety'),
        paths: ['safety'],
        who: players,
        when: (f) => !!f.safety,
        keywords: 'safety tools lines veils x-card',
      },
    ],
  },
]

export interface MoreGroup {
  id: string
  label: string
  blurb: string
  /** Its line in a world with no game, where it differs (the owner's 6a). */
  buildBlurb?: string
  items: NavTab[]
}

/** A More group's line as this world says it. */
export const blurbFor = (g: Pick<MoreGroup, 'blurb' | 'buildBlurb'>, f: NavFacts) => (f.building && g.buildBlurb) || g.blurb

/** The list of keyboard shortcuts, for everyone (FRAME-34). */
const keyboardList: NavTab = {
  id: 'shortcuts',
  label: 'Keyboard shortcuts',
  icon: Keyboard,
  to: (f) => w(f),
  who: ['gm', 'player', 'wiki'],
  shortcuts: true,
  searchOnly: true,
  searchNames: ['Shortcuts', 'Hotkeys', 'Keys'],
  searchNote: 'Every key the app answers to, in one list. Press ? to open it.',
  searchNotePhone: 'Every key the app answers to, for a keyboard plugged into this device.',
  keywords: 'keyboard shortcuts keys hotkeys ctrl command key bindings',
}

/** The GM's More page: everything used now and then, by theme. Each item lights its own name when open. */
export const MORE_GROUPS: MoreGroup[] = [
  {
    id: 'table',
    label: 'At the table',
    blurb: 'Things you reach for while you play.',
    items: [
      // The GM's Show players screen (the owner's 23b): the Lectern's panel laid out wide, with Handouts, the list of
      // what you've shown, under it (players' own Handouts is the same address, in their Journal). Its id and address stay.
      { id: 'handouts', label: 'Show players', icon: Television, to: (f) => w(f, 'handouts'), paths: ['handouts'], who: own, game: true, blurb: 'Put pictures, pages and notes on players’ screens, and Handouts: everything you’ve shown them.', keywords: 'handouts shown show players table screen tv' },
      { id: 'sounds', label: 'Music', icon: MusicNotes, to: (f) => w(f, 'sounds'), paths: ['sounds'], who: own, game: true, blurb: 'Music and ambience for the table.', keywords: 'soundboard music ambience sounds sound effects' },
      { id: 'safety', label: 'Table rules', icon: HandPalm, to: (f) => w(f, 'safety'), paths: ['safety'], who: own, game: true, blurb: 'Safety tools: lines, veils and the X-card.', keywords: 'safety tools lines veils x-card' },
      {
        // One table screen (13c): "Usable with a touchscreen", ticked beside the Table screen button at Show
        // players (this device's own, f.touch), opens it with touch on (the master screen's address).
        id: 'screen',
        game: true,
        label: 'Table screen',
        icon: ProjectorScreen,
        to: (f) => (f.touch ? masterPath(f.worldId) : screenPath(f.worldId)),
        who: own,
        external: true,
        blurb: `Opens ${tableScreenOpens()}: put it on a second screen and show the players pictures and pages. With “Usable with a touchscreen” ticked beside its button at Show players, everyone at the table can move tokens on it.`,
        keywords: 'tv second screen show players players’ screen players screen master screen touchscreen touch screen usable with a touchscreen tabletop middle of the table move tokens gm corner pin',
      },
      {
        id: 'scratchpad',
        game: true,
        label: 'Group notes',
        icon: Notepad,
        to: (f) => w(f, 'scratchpad'),
        paths: ['scratchpad'],
        who: own,
        when: (f) => !!f.cloud,
        blurb: 'The notes your players keep together.',
        keywords: 'scratchpad players notes party notebook',
      },
    ],
  },
  {
    // The owner's 24a (18 December 2026): Workshop is called the Worldbuilding kit. In the Toolbox its
    // making tools are one card of that name (src/toolScreens.ts); its id stays.
    id: 'workshop',
    label: 'Worldbuilding kit',
    blurb: 'Making things between sessions.',
    buildBlurb: 'Making things for your world.',
    items: [
      // One door to one room: the GM's own tables live on the Generators page (/tables lands there too).
      {
        id: 'generators',
        label: 'Generators and tables',
        icon: DiceFive,
        to: (f) => w(f, 'generators'),
        paths: ['generators'],
        types: ['table'],
        who: own,
        blurb: 'Your own random tables, and names, taverns, shops, people and treasure on the spot.',
        keywords: 'generators and random tables roll d20 d100 names tavern npc shop treasure',
      },
      {
        id: 'boards',
        label: 'Old corkboards',
        icon: PushPin,
        to: (f) => w(f, 'boards'),
        paths: ['boards', 'boards/:boardId'],
        who: own,
        // Corkboards are retired: listed only while the world still has some, to copy them into pages.
        when: (f) => !!f.boards,
        blurb: 'Corkboards are retired. Copy each one into a page so nothing on it is lost.',
        keywords: 'corkboards board pins strings',
      },
      {
        id: 'lookup',
        label: 'Look it up',
        icon: Article,
        to: (f) => w(f, 'lookup'),
        paths: ['lookup'],
        who: own,
        blurb: 'Search the rules and wikis for a game (D&D, Daggerheart and Blades in the Dark SRDs, Pathfinder, Starfinder, Forgotten Realms, PathfinderWiki…) or the real world (Wikipedia, bestiaries, dress, heraldry, cookery), and keep what you find as a page.',
        keywords: 'lookup wiki srd rules compendium spell monster creature item search open5e d&d beyond forgotten realms pathfinder archives of nethys lore wikipedia references',
      },
      { id: 'assets', label: 'Files', icon: Folder, to: (f) => w(f, 'assets'), paths: ['assets'], who: own, blurb: 'Pictures, maps and sounds you’ve uploaded.', keywords: 'assets images uploads pictures' },
      { id: 'packs', label: 'Map packs', icon: Package, to: (f) => w(f, 'packs'), paths: ['packs'], who: own, blurb: 'Your own pictures as map pieces, for any of your worlds.', keywords: 'map pieces assets pack tokens props stamps pictures upload zip' },
      { id: 'archivist', label: 'The Archivist', icon: Archive, to: (f) => w(f, 'archivist'), paths: ['archivist'], who: own, when: (f) => !f.noAi, blurb: 'Ask your world a question, or check it for contradictions.', keywords: 'ai claude ask question answer contradictions continuity check' },
      { id: 'templates', label: 'Templates', icon: Blueprint, to: (f) => w(f, 'settings?at=templates'), who: own, searchOnly: true, blurb: 'Starting points for new pages (in World settings › Sheets and pages).', keywords: 'template starting point kinds of page' },
    ],
  },
  {
    id: 'keeping',
    label: 'Keeping the world',
    blurb: 'Settings, backups and Recently deleted.',
    items: [
      { id: 'settings', label: 'World settings', icon: SlidersHorizontal, to: (f) => w(f, 'settings'), paths: ['settings'], who: own, blurb: 'The world, sheets and pages, sharing, this device, backups.', keywords: 'options sync theme look sheets advanced' },
      {
        id: 'players',
        label: 'Players and sharing',
        // The section's own name in a world with no game (sectionAs in World settings).
        buildLabel: 'Readers and sharing',
        icon: UsersThree,
        to: (f) => w(f, 'settings?tab=players'),
        paths: ['settings?tab=players'],
        who: own,
        // One way into settings on the More page (World settings); search still finds this by name.
        searchOnly: true,
        blurb: 'Cloud sync, invites, the wiki link and who plays whom.',
        keywords: 'invite players readers sync share wiki link co-gm claims',
      },
      {
        id: 'backups',
        label: 'Data and backups',
        icon: DownloadSimple,
        to: (f) => w(f, 'settings?tab=data'),
        paths: ['settings?tab=data'],
        who: own,
        searchOnly: true,
        blurb: 'Download the whole world as a backup, save it as one web page, import pages and character sheets, and Recently deleted.',
        keywords: 'backup download export markdown obsidian json copy save import recently deleted',
      },
      { id: 'one-file', label: 'Save the world as one web page', icon: DownloadSimple, to: (f) => w(f, 'settings?tab=data&at=one-file'), who: own, searchOnly: true, searchNames: ['Export'], blurb: 'One file anyone can open in a browser: a wiki of the world, public or whole.', keywords: 'export html wiki static site share file web page publish offline one file single public copy' },
      { id: 'make-kit', game: true, label: 'Save as a starter world', icon: DownloadSimple, to: (f) => w(f, 'settings?tab=data&at=make-kit'), who: own, searchOnly: true, searchNames: ['Starter world', 'Starter world file', 'Starter kit'], blurb: 'Save this world as a starter world: a file a new world can start from, with its names to make your own.', keywords: 'starter world starter kit kit file make a kit share adventure template start from a kit make it yours' },
      { id: 'import', label: 'Import pages and character sheets', icon: FileArrowUp, to: (f) => w(f, 'settings?tab=data&at=import'), who: own, searchOnly: true, blurb: importsNamed('Bring in pages, or a character from D&D Beyond, Foundry and others.'), keywords: `import character sheet ${readsBeyond() ? 'dndbeyond d&d beyond ' : ''}foundry pathbuilder obsidian kanka markdown world anvil` },
      { id: 'update-notes', label: 'Update from Obsidian', icon: FileArrowUp, to: (f) => w(f, 'settings?tab=data&at=update-notes'), who: own, searchOnly: true, blurb: 'Pick your vault again: changed notes update their pages.', keywords: 'obsidian vault update refresh sync notes markdown re-import reimport' },
      {
        id: 'oneshot',
        game: true,
        label: 'One-shot reset',
        icon: ArrowsCounterClockwise,
        to: (f) => w(f, 'settings?at=oneshot'),
        who: own,
        // On the More page only for a world run as a one-shot; search finds it always (that's how to switch it on).
        searchOnly: (f) => !f.oneShot,
        blurb: 'Run the world again: put it back to its starting point after a game.',
        keywords: 'one-shot oneshot one shot reset restart replay run again convention starting point fresh table',
      },
      // Search only (the owner's 6a): the everyday words for things that are a note rather than a screen.
      {
        id: 'undo',
        label: 'Undo a change',
        icon: ArrowsCounterClockwise,
        to: (f) => w(f, 'settings?tab=data&at=deleted'),
        who: own,
        searchOnly: true,
        searchNames: ['Undo'],
        searchNote: 'Every change has an Undo in the note at the foot of the screen. A page’s older versions are in its History; what you deleted waits in Recently deleted.',
        keywords: 'undo take back mistake revert put back',
      },
      {
        id: 'stars',
        label: 'Starred tools',
        icon: Toolbox,
        to: (f) => w(f, 'more'),
        who: own,
        searchOnly: true,
        searchNames: ['Stars'],
        searchNote: 'Star a tool on the Toolbox and it stays in the sidebar, above its foot.',
        searchNotePhone: 'Star a tool on More and it stays at the top of More, under Starred.',
        keywords: 'star starred favourite favourites favorite sidebar shortcuts',
      },
      {
        id: 'bookmarks',
        label: 'Bookmarked pages',
        icon: BookBookmark,
        to: (f) => w(f, 'everything'),
        who: own,
        searchOnly: true,
        searchNames: ['Bookmarks'],
        searchNote: 'Bookmark a page from its More menu and it stays in the sidebar, under Starred tools.',
        searchNotePhone: 'Bookmark a page from its More menu and it is kept in the Lectern’s Bookmarks.',
        keywords: 'bookmark bookmarks kept pages sidebar',
      },
      keyboardList,
      // The party, from search (the owner's 16e): the list of player characters, before the NPCs.
      {
        id: 'characters',
        game: true,
        label: 'Player characters',
        icon: UsersThree,
        to: (f) => w(f, 'characters'),
        who: own,
        searchOnly: true,
        searchNames: ['Party', 'The party', 'PCs', 'PC', 'Characters', 'Player character'],
        keywords: 'party heroes adventurers players characters pcs',
      },
      { id: 'deleted', label: 'Recently deleted', icon: Trash, to: (f) => w(f, 'settings?tab=data&at=deleted'), who: own, searchOnly: true, blurb: 'Bring back what you deleted in the last month.', keywords: 'bin trash restore undelete' },
      {
        id: 'start',
        label: 'Getting started',
        icon: ListChecks,
        to: (f) => `${w(f)}?start=1`,
        who: own,
        blurb: 'The first steps for a new world, on the Desk again if you hid them.',
        keywords: 'getting started first steps new world checklist tutorial how to begin onboarding',
      },
      { id: 'print', label: 'Print', icon: Printer, to: () => undefined, who: own, searchOnly: true, blurb: canPrint() ? 'Every page, session and map has a Print button, for the players’ copy or your own.' : PRINT_ELSEWHERE, keywords: 'pdf paper player copy gm copy players’ copy your copy' },
    ],
  },
]

/** What players and readers have beside their tabs: found by search, and for a reader what is on More (a tab of The World). */
export const PLAYER_MORE_GROUPS: MoreGroup[] = [
  {
    id: 'table',
    label: 'At the table',
    blurb: 'What was shown at the table.',
    items: [
      // 34a/b/c (Brayden, December 2026): Table rules is in the sidebar and at the foot of Now, the table
      // screen on Now, Look it up on Me, and Everything and Timeline are World tabs, so on More they would
      // only repeat; they stay here for "Go to" search.
      { id: 'rules', label: 'Table rules', icon: HandPalm, to: (f) => w(f, 'safety'), who: players, when: (f) => !!f.safety, searchOnly: true, blurb: 'Safety tools: lines, veils and the X-card your table agreed on.', keywords: 'safety tools lines veils x-card' },
      // Players find handouts in the Journal; a wiki reader has no Journal.
      { id: 'handouts', label: 'Handouts', icon: Newspaper, to: (f) => w(f, 'handouts'), who: ['wiki'], when: (f) => !!f.handouts, blurb: 'What your GM has shown you.', keywords: 'shown' },
      {
        id: 'screen',
        game: true,
        label: 'Table screen',
        icon: ProjectorScreen,
        to: (f) => screenPath(f.worldId),
        who: players,
        // Not on a phone (the owner's question 29): it is for a TV or a laptop.
        when: () => !onPhone(),
        external: true,
        searchOnly: true,
        blurb: `Opens ${tableScreenOpens()}: what your GM shows the table, full size, for a laptop or TV of your own.`,
        keywords: 'tv second screen big screen cast players screen table screen',
      },
      {
        id: 'lookup',
        label: 'Look it up',
        icon: Article,
        to: (f) => w(f, 'lookup'),
        paths: ['lookup'],
        who: players,
        searchOnly: true,
        blurb: 'Search the rules and wikis for your game (spells, monsters, cards, conditions, lore), or the real world this one borrows from.',
        keywords: 'wiki srd rules compendium spell monster item search lore look it up wikipedia references bestiary dress heraldry cookery',
      },
    ],
  },
  {
    id: 'world',
    label: 'The world',
    blurb: 'What the party knows.',
    items: [
      { id: 'everything', label: 'Everything', icon: SquaresFour, to: (f) => w(f, 'everything'), who: readers, searchOnly: true, blurb: 'Every kind of page, with how many there are.' },
      keyboardList,
      {
        id: 'install',
        label: 'Keep the app on this phone',
        icon: DeviceMobile,
        to: (f) => w(f),
        who: players,
        when: () => !inApp(),
        searchOnly: true,
        searchNames: ['Install', 'Install the app', 'Add to home screen', 'Get the app'],
        // (the steps themselves: the card in the Common Room may have been put away)
        searchNote: 'On an iPhone or iPad, open this site in Safari, tap Share, then Add to Home Screen. On Android, open it in Chrome, tap the ⋮ menu, then Add to home screen.',
        keywords: 'install app download home screen phone icon',
      },
      // On the People list (“Also: Relationships”); here for search.
      { id: 'web', label: 'Relationships', icon: Graph, to: (f) => w(f, 'web'), who: readers, when: (f) => !!f.links, searchOnly: true, blurb: 'Who knows whom.', keywords: 'web family tree who knows' },
      { id: 'timeline', label: 'Timeline', icon: Hourglass, to: (f) => w(f, 'timeline'), who: readers, when: (f) => f.has?.timeline !== false, searchOnly: true, blurb: 'Dates, history and past sessions.' },
      // On each campaign's page (Summary); here for search.
      {
        id: 'summary',
        game: true,
        label: 'Campaign summary',
        icon: Notebook,
        to: (f) => w(f, 'summary'),
        who: readers,
        searchOnly: true,
        blurb: 'The whole campaign so far: every session in a line, who you met, what’s still open and the best bits.',
        keywords: 'summary whole campaign so far recap overview catch up',
      },
      {
        id: 'date',
        label: 'Date and time',
        buildLabel: 'Calendar',
        icon: CalendarBlank,
        to: (f) => w(f, 'date'),
        who: players,
        // The date in the top bar opens it, and so does the Timeline's line under its heading; here for search.
        searchOnly: true,
        blurb: 'Today in the world, its weather, and the time of day when your GM shows it.',
        keywords: 'date today in-game time time of day weather calendar',
      },
      // Players have it on their Party tab; a wiki reader has no Common Room, so it's here.
      {
        id: 'reputation',
        game: true,
        label: 'Reputation',
        icon: MegaphoneSimple,
        to: (f) => w(f, 'reputation'),
        who: ['wiki'],
        when: (f) => !!f.reputation,
        blurb: 'How far the party’s name has spread.',
        keywords: 'fame infamy notoriety renown',
      },
      // Buttons rather than a screen: at the foot of Me, and of a wiki's front page.
      {
        id: 'report',
        label: 'Report a problem',
        icon: Flag,
        to: (f) => (f.viewer === 'wiki' ? w(f) : `${w(f)}?tab=me`),
        who: readers,
        searchOnly: true,
        searchNames: ['Report this world'],
        searchNote: 'At the foot of this screen: something that doesn’t work, or a world that shouldn’t be up. A page has “Report this page” in its More menu.',
        keywords: 'report problem bug broken abuse complaint contact support help email rude safe',
      },
    ],
  },
]

/**
 * Addresses that are in no menu on purpose, and where they're reached from instead. With the
 * areas and the More page, this covers every <Route> in App.tsx (tests/nav.spec.ts checks).
 */
export const CONTEXTUAL: { path: string; from: string }[] = [
  { path: '/', from: 'the world’s name in the top bar (your worlds)' },
  { path: '/join/:token', from: 'an invite link' },
  { path: '/shared/:token', from: 'a public wiki link' },
  { path: '/screen/:worldId', from: 'More › Table screen (GM and players), “Table screen” while showing something, and on players’ Now on a computer while the GM is live' },
  { path: '/master/:worldId', from: 'the table screen with touch on: “Table screen” with “Usable with a touchscreen” ticked (Show players, while showing something, the Toolbox), the GM corner’s line in the Toolbox, and old bookmarks' },
  { path: '/w/:worldId/print/:kind/:id', from: 'Print on a page or a session' },
  { path: '/w/:worldId/p/:entityId', from: 'every link to a page; it lights the tab for its type (?edit=1 and ?new=1 from Edit and New)' },
  { path: '/w/:worldId/chronicle', from: 'old links to the Chronicle: it’s now “What changed” in each session’s Wrap up, so this opens the latest one' },
  { path: '/w/:worldId/e/:entityId', from: 'old links: moved to /p/ on arrival' },
  { path: '/w/:worldId/type/:type', from: 'old links: moved to the list’s own address on arrival' },
  { path: '/w/:worldId/type/:type/:kind', from: 'old links: moved to /other/ on arrival' },
  { path: '/w/:worldId/:section', from: 'the type tabs (Places, People…), Everything, and old type words like /npc' },
  { path: '/w/:worldId/*', from: 'a mistyped address: “nothing here”, with a way home' },
  { path: '*', from: 'any other address: your worlds' },
]

/** Areas for a viewer, in order. */
export const areasFor = (viewer: Viewer) => AREAS.filter((a) => a.who.includes(viewer))

/** Whether a tab shows in the menus right now. */
export const showsTab = (t: NavTab, f: NavFacts) => allowed(t, f) && !!t.to(f)

/** Whether a tab or More item is the viewer's to see at all right now (before asking where it goes). */
export const allowed = (t: NavTab, f: NavFacts) => t.who.includes(f.viewer) && (!t.when || t.when(f)) && !(t.game && f.building && f.viewer === 'gm')

/** What an area or tab is called in this world: its own name here (a campaign's), or its worldbuilding name there, if it has one. */
export const labelOf = (x: { label: string; buildLabel?: string; labelFor?: (f: NavFacts) => string | undefined }, f: NavFacts) =>
  x.labelFor?.(f) || (f.building && f.viewer === 'gm' && x.buildLabel) || x.label

/** The campaign whose page the Session area's campaign tab goes to (the one open, else the one in hand). */
const tabCampaign = (f: NavFacts) => f.campaigns?.find((c) => c.id === (f.pageCampaignId ?? f.campaignId))

/** The tabs of an area a viewer has right now. */
export const tabsOf = (area: NavArea, f: NavFacts) => area.tabs.filter((t) => showsTab(t, f))

/** The More page's groups for a viewer, each with only what they can open now. */
export function moreFor(f: NavFacts) {
  const groups = f.viewer === 'gm' ? MORE_GROUPS : PLAYER_MORE_GROUPS
  const onPage = (t: NavTab) => !(typeof t.searchOnly === 'function' ? t.searchOnly(f) : t.searchOnly)
  return groups.map((g) => ({ ...g, blurb: blurbFor(g, f), items: g.items.filter((t) => allowed(t, f) && onPage(t)) })).filter((g) => g.items.length)
}

/** Where an area goes when chosen without a remembered page: its own address, else its first tab. */
export function areaHome(area: NavArea, f: NavFacts) {
  return area.to?.(f) ?? tabsOf(area, f)[0]?.to(f)
}

/** The phone's bottom bar: five things in thumb reach. */
export interface BarItem {
  id: string
  label: string
  icon: Icon
  area: AreaId
  /** Other areas it stands for as well (the phone's Story is Campaign, History and Stories together). */
  also?: AreaId[]
  /** Its name in a worldbuilding world, where that differs. */
  buildLabel?: string
  /** The tabs it stands for; none means the whole area. */
  tabs?: string[]
}
/**
 * The phone keeps its five GM places (Brayden, December 2026: the phone was fine as it was). Campaign,
 * History and Stories, three areas in the laptop's sidebar, are one "Story" place there, with the tabs
 * of all three in the row under the top bar (Stories last, as before 22a); a worldbuilding world has
 * no Campaign, so it's History there.
 */
export const PHONE_BAR: Record<'gm' | 'player', BarItem[]> = {
  gm: [
    { id: 'desk', label: 'Desk', icon: Desk, area: 'desk' },
    { id: 'session', label: 'Session', icon: BookOpenText, area: 'session' },
    { id: 'atlas', label: 'Atlas', icon: MapTrifold, area: 'atlas' },
    { id: 'story', label: 'Story', buildLabel: 'History', icon: Feather, area: 'campaign', also: ['history', 'stories'] },
    { id: 'more', label: 'More', icon: DotsThreeOutline, area: 'more' },
  ],
  player: [
    { id: 'now', label: 'Now', icon: Armchair, area: 'room', tabs: ['now'] },
    { id: 'me', label: 'Me', icon: UserCircle, area: 'room', tabs: ['me'] },
    { id: 'party', label: 'Party', icon: UsersThree, area: 'room', tabs: ['party'] },
    { id: 'journal', label: 'Journal', icon: BookBookmark, area: 'room', tabs: ['journal'] },
    { id: 'world', label: 'World', icon: GlobeHemisphereWest, area: 'world' },
  ],
}

/** Where an address is: its area and the tab it lights (if any). */
export interface NavSpot {
  area: NavArea
  tab?: NavTab
}

/** What locate() needs besides the address: the type of a page, and which part of a session opens by default. */
export interface LocateHelp {
  viewer: Viewer
  /** A worldbuilding world: its game tabs light nothing, as its menus have none (an old bookmark to Quests). */
  building?: boolean
  /** The type of the page a /p/ address names. */
  pageType?: (param: string) => EntityType | undefined
  /** The tab a session opens on when the address names none (prep before it's played, notes after). */
  sessionTab?: (sessionId: string) => string
}

/** Every tab and More item a viewer has, with its area. */
function candidates(viewer: Viewer): NavSpot[] {
  const out: NavSpot[] = []
  for (const area of areasFor(viewer)) {
    for (const tab of area.tabs) if (tab.who.includes(viewer)) out.push({ area, tab })
    if (area.id === 'more') for (const g of MORE_GROUPS) for (const tab of g.items) if (tab.who.includes(viewer)) out.push({ area, tab })
  }
  return out
}

/** How well a pattern fits an address: undefined if not at all, more for more exact matches. */
function fit(pattern: string, parts: string[], query: URLSearchParams) {
  const [path, q] = pattern.split('?')
  const want = path ? path.split('/') : []
  if (want.length !== parts.length) return
  let score = 10
  for (let i = 0; i < want.length; i++) {
    if (want[i].startsWith(':')) continue
    if (want[i] !== parts[i]) return
    score += 2
  }
  for (const [k, v] of new URLSearchParams(q ?? '')) {
    if (query.get(k) !== v) return
    score += 5
  }
  return score
}

/**
 * Which area and tab an address belongs to, for a viewer: what lights up in the sidebar and the top
 * bar. Pages (/p/…) and lists go by their type. Undefined for addresses outside a world, and for
 * ones the viewer has no menu for (a GM tool in the player view).
 */
export function locate(pathname: string, search: string, help: LocateHelp): NavSpot | undefined {
  const m = pathname.match(/^\/w\/[^/]+(?:\/(.*))?$/)
  if (!m) return
  const parts = (m[1] ?? '').replace(/\/+$/, '').split('/').filter(Boolean)
  const query = new URLSearchParams(search)
  // An address with no tab named is on the tab it opens on.
  if (!parts.length && !query.get('tab')) query.set('tab', 'overview')
  if (parts[0] === 's' && parts.length === 2 && !query.get('tab') && !query.get('end')) query.set('tab', help.sessionTab?.(parts[1]) ?? 'prep')
  let type: EntityType | undefined
  if ((parts[0] === 'p' || parts[0] === 'e') && parts.length === 2) type = help.pageType?.(parts[1])
  else if (parts[0] === 'type' && parts[1]) type = parts[2] ? 'custom' : sectionType(parts[1])
  else if (parts[0] === 'other') type = 'custom'
  else if (parts.length === 1) type = sectionType(parts[0])

  let best: NavSpot | undefined
  let bestScore = 0
  for (const spot of candidates(help.viewer)) {
    if (spot.tab!.game && help.building && help.viewer === 'gm') continue
    let score = 0
    for (const p of spot.tab!.paths ?? []) score = Math.max(score, fit(p, parts, query) ?? 0)
    if (type && spot.tab!.types?.includes(type)) score = Math.max(score, 9)
    if (score > bestScore) {
      best = spot
      bestScore = score
    }
  }
  if (best) return best
  for (const area of areasFor(help.viewer)) if (area.paths?.some((p) => fit(p, parts, query) !== undefined)) return { area }
  // A wiki reader has one area; anything of theirs that lights no tab still sits in it.
  if (help.viewer === 'wiki') return { area: AREAS.find((a) => a.id === 'world')! }
}

/** Areas the phone shows as one place, and so as one row of tabs (Campaign, History and Stories are its Story). */
export const PHONE_JOINED: AreaId[][] = [['campaign', 'history', 'stories']]

/** The tabs across the top for an area: its own, or for More the page itself and the item that's open. */
export function topTabs(area: NavArea, f: NavFacts, lit?: NavTab) {
  const tabs = tabsOf(area, f)
  if (lit && !tabs.includes(lit) && lit.to(f)) tabs.push(lit)
  return tabs
}

/** The tabs in the phone's row: an area's own, or the tabs of the areas it shares a place with. */
export function phoneTopTabs(area: NavArea, f: NavFacts, lit?: NavTab) {
  const joined = PHONE_JOINED.find((g) => g.includes(area.id))
  if (!joined) return topTabs(area, f, lit)
  return joined.flatMap((id) => tabsOf(AREAS.find((a) => a.id === id)!, f))
}

/**
 * Tools that live inside a screen rather than having a menu place of their own (the Lectern's
 * initiative, dice and timers, a map's fog of war, the calendar in World settings). Search offers
 * each as a "Go to" place that opens the screen holding it, at the tool where the screen can jump
 * to it (the Lectern opens the panel, World settings scrolls to the part). `where` names the
 * screen in the search result ("Go to the Lectern").
 */
export interface NavTool extends NavTab {
  where: string
  /** Where it is on a phone, when the way there differs (a map's tools wait behind “All tools” there). */
  wherePhone?: string
  /** Its name away from its own card (the Starred row, the sidebar), where its own name alone is another tool's too (FRAME-24). */
  starLabel?: string
  /**
   * Needs a session to open. Before the world has one it is still listed, in the Toolbox and in
   * search, saying “Plan a session first” and going to where a session is planned (toolPlace).
   */
  session?: boolean
  /**
   * Filed in the Toolbox's Worldbuilding kit (the owner's 24a) though it lives on another screen
   * (a page's Dress and coat of arms, the Family kind in World settings). The tools of Generators
   * and Look it up are in the kit by where they live (`screenOf`).
   */
  kit?: boolean
}

/** What a tool that needs a session says before the world has one, in the Toolbox and in search. */
export const PLAN_FIRST = 'Plan a session first'

/**
 * Where a tool inside a screen goes right now, if the viewer has it at all. One that needs a
 * session is listed before the first one is planned too (a new GM asking “can it do initiative?”
 * must find it): it goes to where a session is planned, and `planFirst` says so. Not in a
 * worldbuilding world, whose game tools stay out of the menus.
 */
export function toolPlace(t: NavTool, f: NavFacts): { to?: string; planFirst?: boolean } {
  if (!allowed(t, f)) return {}
  const to = t.to(f)
  if (to || !t.session || f.sessionId || f.anySession || f.building || f.viewer !== 'gm' || !f.sessionHome) return { to }
  return { to: f.sessionHome, planFirst: true }
}

/** The Lectern of the session in hand, opened at one of its panels (its id in src/lecternPanel.tsx). */
const lectern = (panel?: string) => (f: NavFacts) => (f.sessionId ? w(f, `s/${f.sessionId}/lectern${panel ? `?at=lectern-${panel}` : ''}`) : undefined)

/**
 * A tool among a map's own tools. On a laptop each is a button along the top of the map; a phone
 * keeps five on a bar at the foot of the map and the rest behind “All tools”.
 */
/**
 * Where a map's tool is: on a laptop the GM's toolbar shows one side at a time (Build | Play, the
 * owner's 11c; `side`, which `whereFor` leaves out in a worldbuilding world, where there is no
 * switch), on a phone the tool is in All tools.
 */
const onMap = (way: string, open = 'open a map', side?: 'Build' | 'Play') => ({ where: `Maps (${open} › ${side ? `${side} › ` : ''}${way})`, wherePhone: `Maps (${open} › All tools › ${way})` })

/** A tool's `where` as the viewer's world has it: a worldbuilding world's map toolbar has no Build | Play, its Date and time is the Calendar, and it has no sessions. */
export const whereFor = (where: string, f: Pick<NavFacts, 'building'>) => (f.building ? where.replace(/ › (Build|Play) › /, ' › ').replace('Date and time', 'Calendar').replace('page or session', 'page') : where)

export const TOOLS: NavTool[] = [
  // ——— The GM's Lectern ———
  { id: 'initiative', label: 'Initiative', icon: Sword, to: lectern('initiative'), who: own, session: true, game: true, where: 'the Lectern › More… › Initiative (beside the scene in a fight; in Every panel, its own panel)', searchNames: ['Fight', 'Combat', 'Encounter', 'Battle'], keywords: 'initiative turn order combat tracker fight battle round hp conditions encounter' },
  { id: 'dice', label: 'Dice', icon: DiceFive, to: lectern('dice'), who: own, session: true, game: true, where: 'the Lectern › Dice', keywords: 'dice roll roller d20 d6 advantage saved rolls my rolls macros real dice typed in hope fear pool' },
  { id: 'callroll', label: 'Call for a roll', icon: DeviceMobile, to: lectern('callroll'), who: own, session: true, game: true, where: 'the Lectern › More… › Call for a roll (in Every panel, its own panel)', keywords: 'roll call ask for a roll check saving throw save perception' },
  { id: 'timers', label: 'Timers', icon: Timer, to: lectern('timers'), who: own, session: true, game: true, where: 'the Lectern › More… › Timers (in Every panel, its own panel)', keywords: 'timer timers countdown stopwatch minutes' },
  { id: 'gametime', label: 'Time of day', icon: Clock, to: lectern('datetime'), who: own, session: true, game: true, where: 'the Lectern › Date and time', keywords: 'in-game time time of day hour day night game time next morning skip ahead date weather' },
  { id: 'journey', label: 'Journey', icon: Path, to: lectern('journey'), who: own, session: true, game: true, where: 'the Lectern › Date and time › Travel', keywords: 'journey travel road trip overland weather pace rations' },
  { id: 'show', label: 'Show players', starLabel: 'Show players (Lectern)', icon: Television, to: lectern('show'), who: own, session: true, game: true, where: 'the Lectern › Show players', keywords: 'show players handout picture reveal screen' },
  { id: 'showhandouts', label: 'Show players and arrange the table screen', icon: Television, to: (f) => w(f, 'handouts'), who: own, game: true, where: 'Show players', keywords: 'show players table screen tv curtain arrange layout peek handouts between sessions' },
  { id: 'gmscreen', label: 'Bookmarks', icon: BookmarkSimple, to: lectern('gmscreen'), who: own, session: true, game: true, where: 'the Lectern › More… › Bookmarks (in Every panel, its own panel)', keywords: 'bookmarks gm screen reference pinned pages rules' },
  { id: 'improvise', label: 'Roll on a table', icon: Table, to: lectern('tables'), who: own, session: true, game: true, where: 'the Lectern › More… › Generators and tables (in Every panel, its own panel)', keywords: 'improvise random tables roll name npc tavern shop treasure generate' },
  { id: 'recording', label: 'Recording', icon: Microphone, to: lectern('recording'), who: own, session: true, game: true, where: 'the Lectern › Record, at the top', keywords: 'record recording microphone audio transcript' },
  { id: 'golive', label: 'Go live to players', icon: Broadcast, to: lectern(), who: own, session: true, game: true, when: (f) => !!f.cloud, where: 'the Lectern › Go live, at the top', keywords: 'go live live players common room share rolls' },
  // ——— Elsewhere for the GM ———
  { id: 'fog', label: 'Fog of war', icon: CloudFog, to: (f) => w(f, 'maps?for=fog'), who: own, game: true, ...onMap('What players see'), keywords: 'fog fog of war hide reveal uncover cover region regions room' },
  { id: 'gmcorner', label: 'GM corner (table screen with touch on)', icon: LockKey, to: (f) => masterPath(f.worldId), who: own, game: true, external: true, where: 'the table screen usable with a touchscreen (its GM button, with your PIN)', keywords: 'gm corner master screen pin lock uncover cover reveal hidden hold still next turn touchscreen usable with a touchscreen table screen' },
  { id: 'showmap', label: 'Show a map to players', icon: Television, to: (f) => w(f, 'maps?for=showmap'), who: own, game: true, ...onMap('Show this map (live)', 'open a map', 'Play'), keywords: 'show map players live map battle map tv screen fog vtt virtual tabletop' },
  { id: 'printmap', label: 'Print a map', icon: Printer, to: (f) => w(f, 'maps?for=printmap'), who: own, when: canPrint, ...onMap('Export or print', 'open a map', 'Build'), keywords: 'print map pdf paper handout players copy' },
  { id: 'ruler', label: 'Ruler', icon: Ruler, to: (f) => w(f, 'maps?for=ruler'), who: own, ...onMap('Ruler', 'open a map', 'Play'), keywords: 'ruler measure distance scale shared ruler everyone sees it' },
  { id: 'hideai', label: 'AI tools on or off', icon: Robot, to: (f) => w(f, 'settings?at=ai'), who: own, where: 'World settings › Features', keywords: 'ai artificial intelligence claude chatgpt archivist transcription recap hide turn off no ai' },
  { id: 'calendar', label: 'Calendar', buildLabel: 'Edit the calendar', icon: CalendarDots, to: (f) => w(f, 'date?calendar=edit'), who: own, where: 'Date and time (Edit calendar)', keywords: 'calendar date dates months weeks seasons weather climate' },
  { id: 'sheets', label: 'Sheet setup', icon: ListDashes, to: (f) => w(f, 'settings?at=sheets'), who: own, where: 'World settings › Sheets and pages', keywords: 'sheet setup character sheet stats fields details party card columns tiles phone tick boxes hope stress sanity custom game' },
  { id: 'conditions', label: 'Conditions', icon: Heartbeat, to: (f) => w(f, 'settings?at=conditions'), who: own, game: true, where: 'World settings › Sheets and pages', keywords: 'conditions status effects poisoned prone stunned vulnerable fight combat game' },
  { id: 'kinds', label: 'Kinds of page', icon: Shapes, to: (f) => w(f, 'settings?at=kinds'), who: own, where: 'World settings › Sheets and pages', keywords: 'kinds of page page types custom types sheets templates conditions' },
  // ——— Features that live inside a screen (December 2026: search finds them by name) ———
  { id: 'cards', label: 'Cards and omens', icon: Cards, to: lectern('show'), who: own, session: true, game: true, where: 'the Lectern › Show players › Show something… › Cards', keywords: 'cards omens tarot deck face down turn over draw a card fortune' },
  { id: 'sceneart', label: 'Scene art', icon: Image, to: lectern('show'), who: own, session: true, game: true, where: 'the Lectern › Show players › Show something… › Scene art', keywords: 'scene art backdrop picture mood background behind players screen' },
  { id: 'speaking', label: 'Who’s speaking', icon: UserSound, to: lectern('show'), who: own, session: true, game: true, where: 'the Lectern › Show players (tap a face of the scene)', keywords: 'who is speaking whos speaking speaker npc voice talking portrait name in this scene face show players' },
  { id: 'sound', label: 'Music and sound', icon: MusicNotes, to: lectern('sound'), who: own, session: true, game: true, where: 'the Lectern › Music', keywords: 'music sound soundboard syrinscape ambience mood audio playlist' },
  { id: 'prephelper', label: 'Prep with Claude', icon: Sparkle, to: (f) => (f.sessionId ? w(f, `s/${f.sessionId}?tab=prep&at=gm-notes`) : undefined), who: own, session: true, game: true, when: (f) => !f.noAi, where: 'Session › Prepare', keywords: 'prep with claude ai ideas plan session prep helper chatgpt' },
  { id: 'transcripts', label: 'Transcripts', icon: Scroll, to: (f) => (f.sessionId ? w(f, `s/${f.sessionId}?tab=notes&at=recording`) : undefined), who: own, session: true, game: true, where: 'Session › Wrap up (Recording)', keywords: 'transcribe transcript transcription recording audio whisper assemblyai tell voices apart speakers' },
  { id: 'spotlight', label: 'Spotlight', icon: Flashlight, to: (f) => (f.sessionId ? w(f, `s/${f.sessionId}?tab=notes&at=highlights`) : undefined), who: own, session: true, game: true, where: 'Session › Wrap up (Highlights)', keywords: 'spotlight who got time balance players attention screen time' },
  { id: 'sessioncard', label: 'Session card', icon: ImageSquare, to: (f) => (f.sessionId ? w(f, `s/${f.sessionId}?tab=notes&at=recap`) : undefined), who: own, session: true, game: true, where: 'Session › Wrap up (Recap, once there is one)', keywords: 'session card recap card share picture image post' },
  { id: 'keepsake', label: 'Campaign keepsake', icon: BookBookmark, to: (f) => (f.campaignId ? w(f, `c/${f.campaignId}`) : undefined), who: own, game: true, where: 'the campaign’s page (once the campaign is Finished)', keywords: 'keepsake epilogue epilogues end of campaign finished memento book' },
  { id: 'playingbar', label: 'Playing bar and table kit', icon: Wrench, to: lectern(), who: own, session: true, game: true, where: 'every screen while a session is being played', keywords: 'playing bar table kit fold away dock quick note next turn' },
  { id: 'tavernmenu', label: 'Tavern menus', icon: BeerStein, to: (f) => w(f, 'generators?at=menu'), who: own, where: 'Generators', keywords: 'tavern inn alehouse menu food drink dishes ale price pottage bill of fare what do they serve medieval cookery' },
  { id: 'names', label: 'Random names', icon: IdentificationCard, to: (f) => w(f, 'generators?at=names'), who: own, where: 'Generators', keywords: 'names name generator people places taverns what is she called random name' },
  { id: 'treasure', label: 'Random treasure', icon: Coins, to: (f) => w(f, 'generators?at=treasure'), who: own, where: 'Generators', keywords: 'treasure hoard loot generator coins gems magic items reward random treasure' },
  { id: 'dungeon', label: 'Dungeon and village generator', icon: CastleTurret, to: (f) => w(f, 'generators?at=sites'), who: own, where: 'Generators', keywords: 'dungeon village town generator random map rooms make a dungeon site' },
  { id: 'hexcrawl', label: 'Hexcrawl', icon: Hexagon, to: (f) => w(f, 'maps?for=hexcrawl'), who: own, game: true, ...onMap('Map settings › Hexes', 'open a map', 'Build'), keywords: 'hexcrawl hex hexes hex map explore travel encounter ground terrain' },
  { id: 'layers', label: 'Map layers', icon: Stack, to: (f) => w(f, 'maps?for=layers'), who: own, where: 'Maps (open a map › Build › Layers)', wherePhone: 'Maps (open a map › Layers)', keywords: 'layers layer show hide map categories' },
  { id: 'picturelayers', label: 'Pictures over an uploaded map', icon: ImageSquare, to: (f) => w(f, 'maps?for=picturelayers'), who: own, where: 'Maps (open an uploaded map › Build › Layers)', wherePhone: 'Maps (open an uploaded map › Layers)', keywords: 'picture layers layer overlay over uploaded map roof floor above upstairs storey secret doors key snow season weather players version' },
  { id: 'roads', label: 'Roads, rivers and realms', icon: LineSegments, to: (f) => w(f, 'maps?for=roads'), who: own, ...onMap('Line', 'open a map', 'Build'), keywords: 'road roads river rivers border borders realm realms kingdom line lines' },
  { id: 'roomnumbers', label: 'Number the rooms', icon: ListNumbers, to: (f) => w(f, 'maps?for=roomnumbers'), who: own, ...onMap('Pin › Number rooms', 'open a map', 'Build'), keywords: 'number rooms room numbers dungeon key numbered key map key 1 2 3 adventure keyed locations' },
  { id: 'maptime', label: 'Maps through time', icon: FilmStrip, to: (f) => w(f, 'maps?for=maptime'), who: own, ...onMap('Time', 'open a map', 'Build'), keywords: 'maps through time history time bar then and now date pins since until' },
  { id: 'light', label: 'Light and dark on maps', icon: Lamp, to: (f) => w(f, 'maps?for=light'), who: own, game: true, ...onMap('What players see › Light'), keywords: 'light dark dim torch torches lighting vision darkness daylight carries carried lantern candle token carries a light coloured colored light colour color flicker flickering flame fire warm moonlight arcane blue forge red green' },
  { id: 'tokens', label: 'Tokens on a map', icon: UserCircle, to: (f) => w(f, 'maps?for=tokens'), who: own, game: true, ...onMap('Tokens', 'open a map', 'Play'), keywords: 'tokens token party combatants fight battle map move initiative turn ring portrait foes enemies vtt virtual tabletop roll20 foundry' },
  { id: 'tokenfight', label: 'Start a fight with the tokens on a map', icon: Sword, to: (f) => w(f, 'maps?for=tokenfight'), who: own, game: true, ...onMap('Tokens › Start a fight with the tokens here', 'open a map', 'Play'), keywords: 'start a fight tokens combatants initiative battle map add to the fight encounter from the map' },
  { id: 'asplayers', label: 'See a map as players see it', icon: Eye, to: (f) => w(f, 'maps?for=asplayers'), who: own, game: true, ...onMap('What players see › As players see it'), keywords: 'as players see it players eyes what the table sees preview player view check fog dark tokens hidden' },
  { id: 'doors', label: 'Open and shut doors on a map', icon: DoorOpen, to: (f) => w(f, 'maps?for=doors'), who: own, game: true, where: 'Maps (open a map, press a door’s badge)', keywords: 'door doors open shut close secret door portal dd2vtt dungeondraft light tokens walls' },
  { id: 'partyview', label: 'Party’s view: the map uncovers itself', icon: Binoculars, to: (f) => w(f, 'maps?for=partyview'), who: own, game: true, ...onMap('What players see › How it lifts'), keywords: 'party view party’s view uncover as they move line of sight vision sight darkvision dark vision sees in the dark low light infravision fog of war dynamic fog walls auto reveal explore foes out of sight each their own own view split party separate rooms what my character saw per player fog they see how far sight range distance no walls open field lent token borrowed eyes' },
  { id: 'drawing', label: 'Drawing on a shown map', icon: PencilLine, to: (f) => w(f, 'maps?for=drawing'), who: own, game: true, ...onMap('Draw', 'open the map you’re showing players', 'Play'), keywords: 'draw drawing pen pointer marker arrow line annotate scribble wipe drawings can draw players draw on the map table' },
  { id: 'partymarker', label: 'Party marker', icon: FlagPennant, to: (f) => w(f, 'maps?for=partymarker'), who: own, game: true, ...onMap('Party', 'open a map', 'Build'), keywords: 'party marker token where is the party move party' },
  { id: 'drawon', label: 'Draw on an uploaded map', icon: PencilSimple, to: (f) => w(f, 'maps?for=drawon'), who: own, ...onMap('Draw on it', 'open an uploaded map', 'Build'), keywords: 'draw on it uploaded map picture edit annotate' },
  { id: 'references', label: 'Worldbuilding references', icon: GlobeSimple, to: (f) => w(f, 'lookup?in=refs'), who: own, where: 'Look it up (Worldbuilding references)', keywords: 'worldbuilding references reference real world history wikipedia medieval bestiary beast lore beasts animals fashion dress clothing costume heraldry coat of arms smithsonian 3d objects museum cookery food recipes' },
  { id: 'beastlore', label: 'Beast lore', icon: PawPrint, to: (f) => w(f, 'lookup?in=refs&from=beasts'), who: own, where: 'Look it up (Worldbuilding references › Beast lore)', keywords: 'beast lore bestiary medieval beasts animals creatures monsters birds serpents dragon basilisk unicorn griffin phoenix pelican folklore what it stands for symbol meaning' },
  { id: 'realobject', label: 'Find a real object', icon: Bank, to: (f) => w(f, 'lookup?in=refs&from=objects'), who: own, where: 'Look it up (Worldbuilding references › Real objects), and under Image when you edit a page', keywords: 'real object museum met metropolitan smithsonian 3d picture prop sword crown cup chalice key skull bone artefact artifact relic treasure public domain cc0 image source' },
  { id: 'fashionsearch', label: 'Search what people wore', icon: Dress, to: (f) => w(f, 'lookup?in=refs&from=fashion'), who: own, where: 'Look it up (Worldbuilding references › Fashion History Timeline)', keywords: 'fashion history timeline dress clothes clothing garment costume doublet gown hat what people wore decade fit' },
  { id: 'beastkind', label: 'Beasts as a kind of page', icon: PawPrint, to: (f) => w(f, 'lookup?in=refs&from=beasts'), who: own, where: 'Look it up (Beast lore), New › More kinds of page…, or World settings › Sheets and pages (Kinds of page)', wherePhone: 'Look it up (Beast lore), or World settings › Sheets and pages (Kinds of page)', keywords: 'beast beasts kind of page creature bestiary sheet template trait tables strange habit weakness stands for good for' },
  { id: 'dress', label: 'Dress that links to its period', icon: CoatHanger, to: (f) => w(f, 'npcs?for=dress'), who: own, where: 'a person, faction or place page (Edit › + Dress)', kit: true, keywords: 'dress clothing clothes fashion costume attire garb period wear wore appearance fashion history' },
  { id: 'arms', label: 'Coat-of-arms maker', icon: ShieldChevron, to: (f) => w(f, 'factions?for=arms'), who: own, where: 'the page of a faction, person, place or family (More › Coat of arms…, or tap its shield › Change the coat of arms)', kit: true, keywords: 'coat of arms heraldry shield crest banner blazon charges lion eagle surprise house family noble person place members livery inherit' },
  { id: 'familykind', label: 'Families as a kind of page', icon: TreeStructure, to: (f) => w(f, 'settings?tab=sheets&at=kinds'), who: own, where: 'New › More kinds of page…, or World settings › Sheets and pages (Kinds of page)', wherePhone: 'World settings › Sheets and pages (Kinds of page)', kit: true, keywords: 'family families house houses noble clan dynasty kind of page sheet template seat words motto coat of arms' },
  { id: 'pagetable', label: 'Table of pages', icon: GridNine, to: (f) => w(f, 'npcs?view=table'), who: own, where: 'any list (Cards | Table)', keywords: 'table spreadsheet columns filter sort group rows tick pages bulk' },
  { id: 'tags', label: 'Tags', icon: Tag, to: (f) => w(f, 'everything?for=tags'), who: own, where: 'any list (Manage tags)', keywords: 'tags tag manager rename merge labels' },
  { id: 'copyworld', label: 'Copy pages to another world', icon: Copy, to: (f) => w(f, 'npcs?view=table&for=copyworld'), who: own, where: 'any list (Table, tick pages, Copy to another world…)', keywords: 'copy pages another world move transfer duplicate' },
  { id: 'pagehistory', label: 'Page history', icon: ClockCounterClockwise, to: (f) => w(f, 'everything?for=pagehistory'), who: own, where: 'any page (More › History)', keywords: 'history versions undo earlier version changes restore' },
  { id: 'mergepages', label: 'Merge two pages', icon: ArrowsMerge, to: (f) => w(f, 'everything?for=mergepages'), who: own, where: 'any page (More › Merge into another page…)', keywords: 'merge combine join fold duplicate pages same person twice' },
  { id: 'happened', label: 'Something happened…', icon: Lightning, to: (f) => w(f, 'npcs?for=happened'), who: own, where: 'any page (More › Something happened…)', searchNames: ['Died', 'Record a death', 'Still says'], keywords: 'something happened died dead death killed captured destroyed renamed moved changed hands sold stolen timeline event still says lines update' },
  { id: 'printpage', label: 'Print a page', icon: Printer, to: (f) => w(f, 'everything?for=printpage'), who: own, when: canPrint, where: 'any page or session (More › Print)', keywords: 'print pdf paper player copy gm copy players’ copy your copy' },
  { id: 'pinpage', label: 'Put a page on a map', icon: MapPin, to: (f) => w(f, 'everything?for=pinpage'), who: own, where: 'any page (More › Pin on a map)', keywords: 'pin on a map put on map place marker' },
  { id: 'wants', label: 'Wants and hooks', icon: Target, to: (f) => w(f, 'characters?for=wants'), who: own, game: true, where: 'a player character’s page', keywords: 'wants hooks goals desires motivations player character backstory' },
  { id: 'margin', label: 'Margin comments', icon: ChatText, to: (f) => w(f, 'stories?for=margin'), who: own, where: 'Stories (open a chapter)', keywords: 'margin comments notes on a chapter writing feedback' },
  // ——— Players, on their Now tab (the GM's turn order shows there while they run the game live) ———
  { id: 'dice', label: 'Dice', icon: DiceFive, to: (f) => w(f), who: players, where: 'the Now tab', keywords: 'dice roll roller d20' },
  { id: 'turns', label: 'Turn order', icon: Sword, to: (f) => w(f), who: players, where: 'the Now tab', keywords: 'turn order initiative whose turn combat fight' },
  { id: 'mapdraw', label: 'Draw, measure and ping on the map', icon: PencilLine, to: (f) => w(f), who: players, where: 'the map your GM is showing (Ruler, Draw, Ping along the bottom)', keywords: 'draw drawing pointer marker arrow ruler measure distance ping point map' },
]

/** A "Go to" place for search. */
export interface NavPlace {
  title: string
  to: string
  words: string
  /** Its other names in the menus: the tab's own word when search calls it something longer ("Play" for The Lectern), or the area that opens on it (Atlas for Maps). */
  names?: string[]
  /** The screen that holds it, for a tool inside a screen ("the Lectern"). */
  where?: string
  /** The same in a phone's words, where the way there differs. */
  wherePhone?: string
  /** A tool that needs a session, in a world with none yet: it goes to where one is planned. */
  planFirst?: boolean
  external?: boolean
  shortcuts?: boolean
  /** What search says under it, in place of “Open” (`searchNote`), and on a phone. */
  note?: string
  notePhone?: string
}

/**
 * Every area, tab and More item the viewer has, and the tools inside screens, for the search's
 * "Go to" places. A place reached two ways (Desk and its first tab, Today) is listed once.
 */
export function navPlaces(f: NavFacts): NavPlace[] {
  const out: NavPlace[] = []
  const add = (title: string, to: string | undefined, words = '', more: Partial<NavPlace> = {}) => {
    if (!to) return
    // The same screen under a second name (an area and its first tab): one row, found by both names.
    // (A note of its own, like Undo, is never folded into the screen it opens.)
    const same = !more.note && out.find((p) => p.to === to && !p.where && !p.note && !more.where)
    if (same) {
      same.words = `${same.words} ${words.toLowerCase()}`
      same.names = [...new Set([...(same.names ?? []), title, ...(more.names ?? [])])]
    } else out.push({ title, to, words: words.toLowerCase(), ...more })
  }
  for (const area of areasFor(f.viewer)) {
    // Tabs first, so a tab keeps its own name when its area opens on it (Atlas opens Maps).
    for (const t of area.tabs) if (showsTab(t, f)) add(t.searchTitle ?? labelOf(t, f), t.to(f), t.keywords, { names: [labelOf(t, f), ...(t.searchNames ?? [])] })
    if (area.tabs.some((t) => showsTab(t, f))) add(labelOf(area, f), areaHome(area, f), area.keywords)
  }
  for (const g of f.viewer === 'gm' ? MORE_GROUPS : PLAYER_MORE_GROUPS)
    for (const t of g.items) if (allowed(t, f)) add(t.searchTitle ?? labelOf(t, f), t.to(f), t.keywords, { names: [labelOf(t, f), ...(t.searchNames ?? [])], external: t.external, shortcuts: t.shortcuts, note: t.searchNote, notePhone: t.searchNotePhone })
  // Campaigns by their own name (a name, like a page's, so never folded into another row). The one the
  // campaign tab goes to is that tab's row already, under the same name.
  for (const c of f.campaigns ?? []) if (!out.some((p) => p.to === w(f, `c/${c.id}`))) out.push({ title: c.name, to: w(f, `c/${c.id}`), words: '' })
  // A tool that opens a window of its own (the GM corner, on the table screen with touch on) does so from search too.
  for (const t of TOOLS) {
    const at = toolPlace(t, f)
    add(labelOf(t, f), at.to, t.keywords, { names: [labelOf(t, f), ...(t.searchNames ?? [])], where: whereFor(t.where, f), wherePhone: t.wherePhone, planFirst: at.planFirst, external: t.external })
  }
  // Each setting by name, opening its section of World settings at it (only the world's owner has them).
  if (f.viewer === 'gm')
    for (const e of SETTINGS_INDEX) {
      if (e.game && f.building) continue
      if (e.building && !f.building) continue
      if (e.example && !f.example) continue
      if (out.some((p) => p.title.toLowerCase() === e.label.toLowerCase())) continue
      // One kept outside World settings that a tool already opens (the fog, the tavern's menu): its words go on the tool's line.
      const tool = !e.tab && e.to ? out.find((p) => p.to === w(f, e.to)) : undefined
      if (tool) {
        tool.words = `${tool.words} ${e.words.toLowerCase()}`
        continue
      }
      const found = SETTINGS_SECTIONS.find((x) => x.id === e.tab)
      const section = found && sectionAs(found, !!f.building)
      add(e.label, e.to ? w(f, e.to) : e.id === 'calendar' ? w(f, 'date?calendar=edit') : undefined, e.words, { where: section ? `World settings › ${section.label}` : whereFor(e.where ?? 'Date and time', f) })
    }
  return out
}

/** Every address pattern the menus answer for, as App.tsx writes them (for the orphan test). */
export function navPatterns(): string[] {
  const all = [...AREAS.flatMap((a) => [...(a.paths ?? []), ...a.tabs.flatMap((t) => t.paths ?? [])]), ...[...MORE_GROUPS, ...PLAYER_MORE_GROUPS].flatMap((g) => g.items.flatMap((t) => t.paths ?? []))]
  return [...new Set(all.map((p) => `/w/:worldId${p.split('?')[0] ? `/${p.split('?')[0]}` : ''}`))]
}
