import type { OwnSend } from './cloud/ownSends'
import type { Arms } from './arms/model'
import Dexie, { type EntityTable, type Table } from 'dexie'
import type { Drawing } from './mapDrawing'
import type { TokenSize } from './tokenSizes'
import { above, newHome } from './nesting'
import { isSummaryPrompt } from './summaryPrompt'
import { transcriptWorld } from './cloud/transcriptRows'

/** Who can see a piece of content. GM-only content never appears in the player view. */
export type Visibility = 'gm' | 'players'

export const ENTITY_TYPES = [
  'location',
  'npc',
  'pc',
  'faction',
  'item',
  'event',
  'quest',
  'shop',
  'deity',
  'lore',
  'table',
  'custom',
] as const
export type EntityType = (typeof ENTITY_TYPES)[number]

export const ENTITY_LABELS: Record<EntityType, { one: string; many: string; icon: string }> = {
  location: { one: 'Place', many: 'Places', icon: '🏰' },
  npc: { one: 'NPC', many: 'NPCs', icon: '🧙' },
  pc: { one: 'Player character', many: 'Player characters', icon: '🛡️' },
  faction: { one: 'Faction', many: 'Factions', icon: '⚑' },
  item: { one: 'Item', many: 'Items', icon: '🗝️' },
  event: { one: 'Event', many: 'Events', icon: '📜' },
  quest: { one: 'Quest', many: 'Quests', icon: '🧭' },
  shop: { one: 'Shop', many: 'Shops', icon: '🍺' },
  deity: { one: 'Deity', many: 'Deities', icon: '✨' },
  lore: { one: 'Legend', many: 'Legends', icon: '📚' },
  table: { one: 'Random table', many: 'Random tables', icon: '🎲' },
  custom: { one: 'Page', many: 'Other pages', icon: '📄' },
}

/**
 * The word after "+ New" on a button: kinds go in small letters ("+ New place") unless they're short
 * for something ("+ New NPC"). An NPC is "+ New NPC" in a world with a game in it and "+ New person"
 * in a worldbuilding world, where its kind is called Person (typeLabel; the owner's choice of 9 December).
 */
export function newWord(one: string, _type?: EntityType) {
  return /^[A-Z]{2}/.test(one) ? one : one.toLowerCase()
}

/** Colours a world can take for its cover and book: deep, matte cloth colours that keep gold and text readable. */
export const WORLD_COLORS: { name: string; value: string }[] = [
  { name: 'Ink', value: '#2a2633' },
  { name: 'Oxblood', value: '#5e2622' },
  { name: 'Verdigris', value: '#24403c' },
  { name: 'Midnight', value: '#2b3350' },
  { name: 'Moss', value: '#34402a' },
  { name: 'Umber', value: '#4a3424' },
  { name: 'Plum', value: '#43283f' },
  { name: 'Slate', value: '#33393f' },
]

/** A world's colour: its own choice, or one picked from its id so a new shelf isn't all one colour. */
export function worldColor(w: { id: string; color?: string }) {
  if (w.color) return w.color
  let h = 0
  for (const ch of w.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return WORLD_COLORS[h % WORLD_COLORS.length].value
}

/**
 * The same colour for a book's cover, taken down towards black until the pale lettering on it reads
 * (5 to 1, FIRSTRUN-11): Meridew's gold and any light colour a GM picks. A dark one stays as it is.
 */
export function coverColor(hex: string) {
  const m = hex.trim().match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i)
  if (!m) return hex
  const rgb = m.slice(1).map((x) => parseInt(x, 16))
  const light = (c: number[]) => c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0)
  const letters = light([0xf1, 0xe6, 0xcf])
  for (let keep = 1; ; keep -= 0.05) {
    const c = rgb.map((v) => Math.round(v * keep))
    if (keep <= 0.05 || (letters + 0.05) / (light(c) + 0.05) >= 5) return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`
  }
}

/** Types offered when making or changing a page. Custom types are offered separately, from the world's own list. */
export const PICKER_TYPES = ENTITY_TYPES.filter((t) => t !== 'custom')

/** A page type the GM made up, like Ships or Spells. Its pages have type 'custom' and customType set to its id. */
export interface CustomType {
  id: string
  one: string
  many: string
  icon: string
}

/**
 * Worlds showing their worldbuilding face right now (src/building.tsx keeps this as the world's
 * frame is drawn). Kept here, beside the labels, because a person is a "Person" there and an
 * "NPC" in a world with a game in it, and labels are asked for in places that know only the world.
 */
export const buildingWorlds = new Set<string>()
const PERSON = { one: 'Person', many: 'People', icon: ENTITY_LABELS.npc.icon }
/** What a worldbuilding world (and a reader of a world with no campaign) calls an NPC. */
export const PERSON_LABEL = PERSON

/**
 * Stories (src/story.ts, the Stories screen). A story and its chapters are pages, so they sync, keep
 * their earlier versions and reach players like any page (Private until made Public, private
 * passages left out). They are pages of type 'custom' with one of these two kinds, which no world's
 * own kinds can have (those get long ids), and they stay out of the world's page lists, links and
 * search: the Stories screen is where they live. A chapter sits under its story (parentId).
 */
export const STORY_KIND = 'story'
export const CHAPTER_KIND = 'chapter'
const STORY_LABELS: Record<string, { one: string; many: string; icon: string }> = {
  [STORY_KIND]: { one: 'Story', many: 'Stories', icon: '📖' },
  [CHAPTER_KIND]: { one: 'Chapter', many: 'Chapters', icon: '📖' },
}
/** A story or one of its chapters: a page that belongs to the Stories screen, not to the world's lists. */
export const isStoryPage = (e: { type: EntityType; customType?: string }) => e.type === 'custom' && !!e.customType && e.customType in STORY_LABELS

/** The label and icon for a page's type, including the world's custom types. */
export function typeLabel(e: { type: EntityType; customType?: string }, world?: { id?: string; customTypes?: CustomType[] } | null) {
  if (isStoryPage(e)) return STORY_LABELS[e.customType!]
  if (e.type === 'custom') {
    const c = world?.customTypes?.find((x) => x.id === e.customType)
    if (c) return c
  }
  if (e.type === 'npc' && world?.id && buildingWorlds.has(world.id)) return PERSON
  return ENTITY_LABELS[e.type] ?? ((e.type as string) === OLD_THREAD ? ENTITY_LABELS.quest : ENTITY_LABELS.custom)
}

/** A kind's name inside a sentence: “person”, “place”, but “NPC” as it is (PAGES-17). */
export const lowerKind = (s: string) => (/^[A-Z]{2}/.test(s) ? s : s.toLowerCase())
/** What players call a quest: Leads, everywhere a player reads (the owner's 5a). The GM's side keeps Quests. */
export const LEAD_LABEL = { one: 'Lead', many: 'Leads', icon: ENTITY_LABELS.quest.icon }
/** A page's kind as this reader names it: a quest is a lead to a player. */
export const readerLabel = (e: { type: EntityType; customType?: string }, world: Parameters<typeof typeLabel>[1], isGM: boolean) => (!isGM && e.type === 'quest' ? LEAD_LABEL : typeLabel(e, world))

/** The name of a built-in kind of page in this world: "Person" for NPC in a worldbuilding world, the usual name otherwise. */
export const kindLabel = (type: EntityType, worldId?: string) => typeLabel({ type }, { id: worldId })

/** Page types a worldbuilding world offers up front. The rest (player characters, quests, shops, threads, random tables) are for a game, and can still be made from Everything. */
export const BUILDING_TYPES: EntityType[] = ['location', 'npc', 'faction', 'item', 'event', 'deity', 'lore']

export const GAME_SYSTEMS = [
  'System agnostic',
  'D&D 5e (2014)',
  'D&D 5e (2024)',
  'Pathfinder 2e',
  'Pathfinder 1e',
  'Starfinder 2e',
  'Starfinder 1e',
  'Call of Cthulhu 7e',
  'Daggerheart',
  'Shadowdark',
  'Cyberpunk RED',
  'Vampire: The Masquerade 5e',
  'Blades in the Dark',
  'Other',
]

/**
 * Where a quest stands. Quests and loose threads used to be two kinds of page; since December 2026
 * they are one (a thread became a quest at its own stage: see asQuest below). The stored names are
 * the old quest ones, so a page saved by an older version still reads right.
 */
export type QuestStage = 'open' | 'active' | 'done' | 'failed' | 'dropped'
export const QUEST_STAGES: QuestStage[] = ['open', 'active', 'done', 'failed', 'dropped']
export const QUEST_STAGE: Record<QuestStage, { label: string; hint: string }> = {
  open: { label: 'Hook', hint: 'Set up, but the players haven’t taken it up yet' },
  active: { label: 'In play', hint: 'The players are on it' },
  done: { label: 'Done', hint: 'Finished, paid off or answered' },
  failed: { label: 'Failed', hint: 'It went wrong, or time ran out' },
  dropped: { label: 'Dropped', hint: 'Left behind, or no longer matters' },
}
/** A quest's stage (one with none yet is a hook). */
export const stageOf = (e: Pick<Entity, 'questStatus'>): QuestStage => (typeof e.questStatus === 'string' && Object.hasOwn(QUEST_STAGE, e.questStatus) ? e.questStatus : 'open')
/** A quest that is over: done, failed or dropped. */
export const isOver = (e: Pick<Entity, 'questStatus'>) => ['done', 'failed', 'dropped'].includes(stageOf(e))

/** The kind of page loose threads were before they became quests. Only asQuest knows it. */
const OLD_THREAD = 'thread'
const THREAD_TO_STAGE: Record<string, QuestStage> = { open: 'open', active: 'active', resolved: 'done', dropped: 'dropped' }

/**
 * Turns a loose thread, as an older version of the app saved it, into a quest at the same stage
 * (Dangling → Hook, In play, Tied off → Done, Dropped), keeping its urgency and the sessions that
 * raised and tied it off. Changes the page in place and says whether there was anything to do. Every
 * page saved on this device goes through it (the hooks below), so a thread that arrives from a backup,
 * an import, another device still on an older version or a player's copy of a world becomes a quest
 * before anything reads it.
 */
export function asQuest(e: { type: string; threadStatus?: string; questStatus?: string; threadUrgency?: string }) {
  // A quest still carrying a thread's stage: an older device changed a thread's stage after a newer
  // one had already made it a quest, and sync put the two together. The older device's change is the
  // newer news, so it wins.
  const leftover = e.type === 'quest' && e.threadStatus !== undefined
  if (e.type !== OLD_THREAD && !leftover) return false
  e.type = 'quest'
  const was: unknown = e.threadStatus ?? 'open'
  const stage = typeof was === 'string' && Object.hasOwn(THREAD_TO_STAGE, was) ? THREAD_TO_STAGE[was] : undefined
  e.questStatus = stage ?? (leftover ? stageOf(e as Pick<Entity, 'questStatus'>) : 'open')
  delete e.threadStatus
  return true
}

/** Whether a stored page (or anything else) is a loose thread asQuest would still turn over. */
export const needsQuest = (v: unknown) => {
  if (!v || typeof v !== 'object') return false
  const t = (v as { type?: unknown }).type
  return t === OLD_THREAD || (t === 'quest' && (v as { threadStatus?: unknown }).threadStatus !== undefined)
}

export interface CharacterClaim {
  /** Local id of the player character. */
  entityId: string
  userId: string
  /** The player's own notes on their character. */
  notes: string
  /** False while the claim waits for the GM to approve it (older servers leave it out: approved). */
  approved?: boolean
}

/** A player's note on a page (entityId '' is the world's scratchpad), private or shared with the group. */
export interface PlayerNote {
  /** Local id of the page, or '' for the scratchpad. */
  entityId: string
  shared: boolean
  body: string
  updatedBy?: string
  updatedAt?: string
}

/** A player's question to the GM, about a page (or entityId '' for anything else). */
export interface PlayerQuestion {
  id: string
  entityId: string
  /** Who asked (only in the GM's inbox). */
  userId?: string
  body: string
  answer?: string | null
  answeredAt?: string | null
  createdAt: string
}

/** A player's answer to "can you make this date?". */
export type Availability = 'yes' | 'maybe' | 'no'

export interface SharedInfo {
  token?: string
  memberOf?: string
  fetchedAt: number
  /** For joined worlds: who you are, who else is playing, and who plays which character. */
  me?: string
  members?: { userId: string; name: string; role: string }[]
  claims?: CharacterClaim[]
  /** For joined worlds: the group's notes and your own. */
  notes?: PlayerNote[]
  /** For joined worlds: everyone's answers to the GM's proposed session dates. */
  availability?: { optionId: string; userId: string; answer: Availability }[]
  /** For joined worlds: your own questions to the GM, and the answers. */
  questions?: PlayerQuestion[]
  /** What arrived since the player last said "got it": newly revealed pages and sessions, and answers to their questions. */
  /**
   * What's new since the player last said "got it": pages and sessions revealed, answers, and (by
   * page) what changed on pages they already had, recaps that changed, and new handouts.
   */
  news?: {
    entityIds: string[]
    sessionIds: string[]
    questionIds: string[]
    changed?: Record<string, string[]>
    recapIds?: string[]
    handoutIds?: string[]
  }
  /** A fingerprint of what last arrived, so a refresh that brings nothing new doesn't rewrite the copy. */
  hash?: string
}

export interface World {
  id: string
  name: string
  description: string
  system: string
  createdAt: number
  updatedAt: number
  /** Page types the GM added, like Ships or Spells. */
  customTypes?: CustomType[]
  /** A picture (asset id) for the top of Home and the world's book on the shelf. Players see it too. */
  coverId?: string
  /** The world's own colour, one of WORLD_COLORS, for its cover and book. */
  color?: string
  /**
   * The look the GM gave the world (an id from src/looks.ts, never a High contrast one; read it with
   * lookOfWorld). Everyone who opens the world sees it, players and readers too, unless they keep their
   * own on their device (src/theme.tsx). Unset: none.
   */
  look?: string
  /** Bookmarks at the Lectern (pinned pages) and the GM's saved rolls ("My rolls"). GM-only, never sent to players. */
  gmScreen?: GmScreen
  /**
   * "Hide AI tools": the GM's choice that this world shows no AI buttons (the Archivist, recaps,
   * transcripts, Add flavour…). Players' apps get it too (it's only a yes or no) and hide theirs.
   */
  hideAi?: boolean
  /**
   * The GM let players ask the Archivist (src/ai/playersAsk.tsx). Only tells players' apps to show the
   * box: the server's own switch (archivist_settings) decides, and it reads the world as each player.
   */
  playersAsk?: boolean
  /**
   * The GM switched “Filter coarse words in what players write” off (src/softWords.ts), so what players
   * write shows as they typed it. Unset: filtered. Players' apps get it too (it's only a yes or no).
   */
  coarseWords?: boolean
  /** "Hide game tools" (src/building.tsx): the world shows its worldbuilding face even with a campaign in it. Nothing is deleted. */
  hideGame?: boolean
  /** How the world's coats of arms are drawn: hatched ink, or flat colour when unset. Players get it with the world. */
  armsLook?: 'ink'
  /**
   * The details shown as columns in "party at a glance" (AC, Passive Perception…), from before the
   * sheet setup. Read until the GM changes the player character sheet, whose "On the party card"
   * ticks replace it (src/sheetSetup.ts). Unset: from the sheet, or picked from what the party has.
   */
  partyFields?: string[]
  /**
   * What players get of the player character sheet (src/sheetSetup.ts playersSheet): the fields that
   * show as tiles on their phone, never a GM-only one. The whole setup stays in gmScreen.sheets.
   */
  pcSheet?: SheetField[]
  /**
   * What players get of each kind's sheet (src/sheetSetup.ts playerSheetsOf), by kind of page: the
   * headings the GM hasn't kept Private and the names of the details under them that aren't Private
   * on the sheet, and of those only what a page players can read has, so a player's page shows its
   * details under the same headings. Kept in step on the owner's device as the sheet and the pages
   * change (keepPlayerSheets); the whole setup stays in gmScreen.sheets.
   */
  playerSheets?: Record<string, SheetField[]>
  /** The party's money, e.g. [{ name: 'gp', amount: 120 }]. Shown on the party loot page. */
  partyCoin?: { name: string; amount: number }[]
  /** The world's own calendar (months, weekdays, moons) and today's date in the world. */
  calendar?: WorldCalendar
  /** What the weather is usually like where the party is, for rolling the day's weather. Unset: temperate. */
  climate?: Climate
  /** Today's weather, as last rolled or written by the GM. Players see it with the date. */
  weather?: Weather
  /** Named ages of history, oldest first, that split the timeline's history into sections. */
  ages?: TimelineAge[]
  /** Set on a ready-made example world (its content version), so Home can find it and offer a fresh copy. */
  example?: number
  /** Which example it is a copy of (a key of EXAMPLES in src/example/load.ts). Unset on Vael Ardith, the first. */
  exampleOf?: string
  /** Set on a copy of the old small sample world, The Shattered Coast (no longer offered): it still counts as an example, never a world of the GM's own. */
  sample?: boolean
  /** What the GM is showing every player right now (a handout, a page or some text). */
  showing?: Showing | null
  /**
   * Shown to some players only, right now (its `to`): on their phones instead of `showing`, never on
   * the TV. The server sends it as `showing` to those players and not at all to anyone else.
   */
  showingFor?: Showing | null
  /**
   * Several handouts on players' screens at once, as the GM arranged them (instead of `showing`).
   * Only which handouts and where each sits: what they are comes from `handouts`, which the server
   * filters for each player, so this needs nothing of its own in public.player_view.
   */
  spread?: Spread | null
  /**
   * The in-game clock as players see it, only while the GM shows it (src/gameClock.tsx); null or unset
   * otherwise. A copy of gmScreen.gameClock without the GM's alarm, so nothing new is needed in
   * public.player_view.
   */
  gameTime?: GameTime | null
  /** Everything the GM has shown, newest first, so players can read a handout again later. */
  handouts?: Showing[]
  /**
   * Scene art (src/sceneArt.tsx): a picture behind everything on the table screen and behind the live
   * card in players' Common Room, until the GM takes it down. Only the picture's id: the server sends
   * that picture to joined players while it's up (public.player_view, 20261213000000_scene_art.sql),
   * never to a share link. Not indexed, so no db.version.
   */
  sceneArt?: SceneArt | null
  /**
   * How the table screen (the TV, and players' own table screens) is laid out: which pieces are
   * on, where each sits if the GM arranged them by hand, and the curtain. Players get it (it's
   * only switches and spots), so their own table screens look the same; the saved layouts' names
   * stay in gmScreen.
   */
  screen?: TableScreen
  /** The table's safety tools: lines (never in the game) and veils (happens off screen). Everyone sees these. */
  safety?: Safety
  /** Device-only: cloud sync settings for this world. Never uploaded. */
  cloud?: {
    enabled: boolean
    lastPulledAt?: string
    pullVersion?: number
    /**
     * Set once this device has read the world from the start since a session's transcripts became
     * rows of their own (src/cloud/sync.ts). Its own mark rather than a higher pullVersion, because a
     * tab still running an older version writes its own pullVersion back, and the two would take
     * turns reading everything; an older version keeps this as it is.
     */
    transcriptRows?: boolean
    /**
     * This device has sent the whole world at least once since sync was switched on. Until then its first sync may
     * have been cut off, and lastPulledAt doesn't say so: the pull comes before the send (keepNews in src/cloud/sync.ts).
     */
    sentWhole?: boolean
    /** Set when the cloud copy turned out to be gone (deleted on another device, or this GM was removed): sync stops until the GM decides. */
    gone?: boolean
    /** The account (user id) that turned sync on here: the world only syncs while that account is signed in. */
    by?: string
    /**
     * Whether that account owns the cloud copy (false: a co-GM of someone else's world), as last seen
     * while the copy was there. Not known on a device that hasn't synced since this was kept. A co-GM
     * is never offered “Upload it to the cloud again” once the owner deletes the copy (LIVE-3).
     */
    mine?: boolean
  }
  /**
   * Device-only: set when this world is a read-only player copy, either opened from a share link
   * (token) or joined with an invite (memberOf, the GM's cloud world id).
   */
  shared?: SharedInfo
}

/** A piece of the table screen that can be switched on or off, and moved and resized. */
export type ScreenPiece = 'show' | 'turns' | 'timers' | 'clock' | 'title' | 'party' | 'weather' | 'dice'

export interface TableScreen {
  /** Pieces switched on or off; one not listed is as it starts (see SCREEN_PIECES in src/tvScreen.tsx). */
  on?: Partial<Record<ScreenPiece, boolean>>
  /** The party's hit points on the party piece (off unless the GM ticks it: the whole room sees the TV). */
  partyHp?: boolean
  /** Where each piece sits, once the GM has arranged them by hand (in percent of a 16:9 screen). Unset: the screen lays itself out. */
  spots?: Partial<Record<ScreenPiece, Spot>>
  /** The saved layout put up last (an id from gmScreen.screenLayouts), so its chip shows as on. */
  layoutId?: string
  /** The curtain is down: table screens show the title card, and what the GM shows waits (gmScreen.held). */
  curtain?: boolean
  /** A map on the table screen comes in on what's uncovered, instead of fitting whole (src/seenGround.ts). Not part of a saved layout. */
  fillMap?: boolean
}

/** A table screen layout the GM saved, to put up again with one tap (or from a scene card). */
export interface ScreenLayout {
  id: string
  /** The GM's name for it ("Fight", "Big map"); players never see it. */
  name: string
  on?: TableScreen['on']
  partyHp?: boolean
  spots?: TableScreen['spots']
}

/** A picture set behind the table screen and the players' live card (World.sceneArt). */
export interface SceneArt {
  assetId: string
  at: number
}

/** What the GM showed while the curtain was down: it goes up when the curtain opens. */
export interface HeldShow {
  /** Scene art put up (or taken down: null) behind the curtain; unset leaves it as it is. */
  sceneArt?: SceneArt | null
  showing?: Showing | null
  spread?: Spread | null
  /** One shown to some players only ("Show to…"): it goes to their phones then. */
  showingFor?: Showing | null
  /** Handouts to add to the world's list then (newest first). */
  handouts: Showing[]
  /** GM-only pages to reveal then (shown with "Reveal and show", or on a spread). */
  reveal: string[]
}

/** One detail on a kind of page's sheet (src/sheetSetup.ts). Pages still keep plain details, matched to it by name. */
export interface SheetField {
  name: string
  /**
   * A number; now and most ("13 / 20"); tick boxes ("2 / 6"); a word or two; a paragraph; a link to
   * a page; a date; one of a short list; yes or no; or a heading the details after it sit under.
   */
  kind: 'number' | 'track' | 'ticks' | 'text' | 'long' | 'link' | 'date' | 'pick' | 'check' | 'heading'
  /** Tick boxes: how many. */
  boxes?: number
  /** A link: the kind of page it offers (a page type, or "custom:<type id>"). Unset: any page. */
  of?: string
  /** Pick from a list: the choices, in order. */
  options?: string[]
  /** A heading it sits under on the sheet ("Fighting", "Magic"): the starter sets' way. A sheet the GM saves uses heading rows instead. */
  group?: string
  /** Other names it goes by on imported sheets ("Armor Class" for AC). */
  aka?: string[]
  /** A column on the party card. */
  party?: boolean
  /** A chip on the fighter's line in the initiative order. */
  turn?: boolean
  /** A tile on the player's phone (player characters). */
  phone?: boolean
  /** GM only: new details for it start with the lock, and players never learn its name. */
  gm?: boolean
}

/** The GM screen at the Lectern: pages pinned for reference, and dice rolls saved as buttons. */
export interface GmScreen {
  pages: string[]
  rolls: { id: string; name: string; expr: string }[]
  /**
   * The sheet setup for each kind of page (a page type, or 'custom:<type id>'), once the GM changes it
   * from the starter set (src/sheetSetup.ts). Kept here because public.player_view never sends
   * gmScreen; players get World.pcSheet.
   */
  sheets?: Record<string, SheetField[]>
  /**
   * Lines already used on tables set to "Use each line once", by table id (each line as written, once
   * for each time it came up). Kept here, so players never learn which lines are left.
   */
  usedLines?: Record<string, string[]>
  /**
   * Pages that came from Obsidian or Markdown notes, by page id: the note's file in the vault, and a
   * fingerprint of the note and of the page as imported (src/importers.ts updateFromNotes). Kept here:
   * a vault's folder and file names can give secrets away ("GM/Twists/Orlov is the Lich.md").
   */
  fromNotes?: Record<string, { file: string; note: string; page: string }>
  /**
   * The GM's own list of conditions offered on fighters (src/sheetSetup.ts conditionsFor). Unset: the
   * starter list for the game. Kept here: a typed condition can be a spoiler ("Marked by the Lich").
   */
  conditions?: string[]
  /**
   * Conditions with a number whose way the GM turned round, by name (“burning”): true goes down by one each
   * turn, false is a level that stays. Unset: the game's own way (src/conditions.ts).
   */
  conditionCounts?: Record<string, boolean>
  /**
   * Boards for showing several handouts at once (src/showBoard.tsx), each named ("Crime scene",
   * "The letters") so they can be set up in prep and put up with one tap. Kept here because
   * public.player_view never sends gmScreen, so nothing on them reaches players until Show.
   */
  showBoards?: ShowBoard[]
  /** The first, single board (before boards had names): read as the first board, then left behind. */
  board?: Omit<ShowBoard, 'id' | 'name'>
  /**
   * Each map's layers as the GM lists them, by map id: their order, ones with nothing on them yet, and
   * ones that start hidden. Kept here because public.player_view never sends gmScreen: a layer that
   * holds only GM-only things ("Cult hideouts") must not reach players by its name.
   */
  mapLayers?: Record<string, MapLayer[]>
  /**
   * Each map's earlier pictures, by map id (src/mapAges.tsx): how the land itself looked up to a date,
   * shown when the time bar is on a date that far back. The owner's own list: kept here, and not on the
   * map, because public.player_view sends a map whole. One shown to players is a pin with no place on
   * the map as well (`Pin.picture`, src/mapPictures.ts).
   */
  mapAges?: Record<string, MapAge[]>
  /**
   * The pictures laid over each uploaded map, by map id, the top one first (src/pictureLayers.ts): a
   * roof, a floor above, the GM's key. The owner's own list, never on the map (public.player_view sends
   * a map whole): players get one picture with the shown ones painted in (`WorldMap.playerImageId`).
   */
  pictureLayers?: Record<string, PictureLayer[]>
  /**
   * How many times who sees each of those layers has been changed, by the layer's id, and what it came to (a deleted
   * one: nobody). Two devices that send in the same moment write over each other's list; by this the one whose
   * change is gone knows, and puts it back (`whoSees` in src/cloud/mergeParts.ts).
   */
  pictureTurns?: Record<string, { n: number; players: boolean }>
  /**
   * Each hex map's hexcrawl, by map id (src/hexcrawl.tsx): the ground in each hex, how long a hex
   * takes, and the encounter roll. The GM's own: terrain can give away what the fog still hides.
   */
  hexcrawl?: Record<string, Hexcrawl>
  /**
   * Groups of map pieces the GM saved in the map builder to drop onto other maps (src/mapPicks.ts).
   * The GM's own: a group may hold GM-only marks, and public.player_view never sends gmScreen.
   */
  pieceGroups?: import('./mapPicks').PieceGroup[]
  /**
   * The tools the GM starred in the Toolbox (src/toolbox.tsx): `m:<id>` for a More item, `t:<id>`
   * for a tool inside a screen. Unset means the starting few. Listed under Starred tools in the sidebar.
   */
  tools?: string[]
  /**
   * The owner's choices for each kind's table of pages (src/tableChoices.ts): columns, sorting,
   * grouping, filters and whether the list opens as a table. Kept here so they follow the owner to
   * their other devices and never reach players (a filter can name a GM-only detail).
   */
  tables?: Record<string, import('./tableChoices').TableChoices>
  /** The GM's own map packs switched on for this world (MapPack ids), for the map builder's "Your packs". */
  mapPacks?: string[]
  /** Built-in packs (the Warded Atlas pack) switched off for this world; they're on unless listed here. */
  packsOff?: string[]
  /**
   * Pieces whose pack has newer pictures that the GM chose not to use on this world's maps: piece id
   * to the newest picture (rev) they said no to, so they aren't asked again until it changes again.
   */
  packKept?: Record<string, number>
  /** The in-game clock (src/gameClock.tsx), with the GM's own alarm. Players get World.gameTime while it's shown. */
  gameClock?: GameClock
  /** Table screen layouts the GM saved (src/tvScreen.tsx). */
  screenLayouts?: ScreenLayout[]
  /** What's waiting behind the curtain (World.screen.curtain), to go up when it opens. */
  held?: HeldShow
  /**
   * The GM's own weather for a day (rerolled, or written in their own words), by date ("3011-8-14",
   * src/worldDate.ts dayKey). Every other day's weather is worked out from the world and the date.
   * Kept here, never sent: only today's weather goes to players, in World.weather.
   */
  weatherDays?: Record<string, Weather>
  /** Progress clocks that fill by themselves, by clock id. Kept here so players never learn when a slice is due. */
  clockFills?: Record<string, ClockFill>
  /** GM-only pages that reveal themselves when the world's date reaches a day, by page id (Reveal on a date). */
  revealOn?: Record<string, CalDate>
  /**
   * One-shot mode (src/oneShot.ts): the world can be reset to a starting point after a game, to run
   * it again for the next table. Kept here because public.player_view never sends gmScreen.
   */
  oneShot?: OneShot
  /**
   * What is on the face of each card still face down on players' screens (src/cards.ts), by the
   * card's id: it moves onto the card when the GM turns it over.
   */
  cardFaces?: Record<string, { title?: string; text: string }>
  /** The GM's drafts of each campaign's keepsake (src/keepsake.ts), by campaign id, until given to players. */
  keepsakes?: Record<string, KeepsakeWords>
  /**
   * The GM's own written summary of each campaign, by campaign id (History › Summary,
   * src/campaignSummary.ts): the whole truth, secrets and all. Kept here because public.player_view
   * never sends gmScreen; the players' version of it is the campaign's storySoFar.
   */
  campaignSummaries?: Record<string, CampaignSummaryWords>
  /**
   * The story writer's own notes on each chapter, by chapter id (src/story.ts): the session it draws
   * on, and the moments from sessions already dropped into it. Kept here because
   * public.player_view never sends gmScreen: a chapter can be Public while its session is not.
   */
  storyNotes?: Record<string, StoryNote>
  /**
   * The GM's own wants and hooks for each player character, by page id (src/wants.tsx): the ones
   * players don't know about. Kept here because public.player_view never sends gmScreen; the ones
   * players know are on the character (Entity.hooks).
   */
  hooks?: Record<string, Hook[]>
  /**
   * What each new session brought from the last one (src/carryOver.tsx), by the new session's id,
   * until the GM answers its card on Prepare (Keep these, Start clean). Kept here because
   * public.player_view never sends gmScreen; a session that is binned takes its entry with it
   * (moveToBin, through changeBrought).
   */
  brought?: Record<string, Brought>
  /**
   * For each campaign, by its id: who was typed into its date planner by name, and which days and hour
   * were on offer, the last time a date was booked (src/playDate.ts), so the next one starts from them.
   * Here and not on the campaign, which a public link gets.
   */
  planners?: Record<string, { people: string[]; days: number[]; time: string }>
  /**
   * “Something happened…” (src/happened/): for each page something happened to, by its id, what it
   * was and the ids the “Still says…” cards need (the timeline event, the new holder or place, the
   * lines dealt with by page id and a fingerprint of their words). Never a quote: the lines are found
   * again from the pages each time. The GM's own (player_view never sends gmScreen); a backup moves it.
   */
  happened?: Record<string, HappenedNote>
  /**
   * What players may do with their own tokens on a map shown to them (src/tokenMoves.ts): "Hold still"
   * (hold, off unless set) and "In a fight, only on their own turn" (on unless anyTurn is set). The GM's
   * own: players' apps hear them on the live link, never with the world.
   */
  tokenRules?: TokenRules
  /** The coat-of-arms maker gives no advice from the classic rules and offers more colours (“Anything goes”). */
  armsFree?: boolean
  /**
   * What a mug of ale costs in this world (src/menu/menu.ts): a tavern's menu prices everything beside
   * it. The GM's own setting; none means the game's usual price (4 cp, or 1 cp in Pathfinder).
   */
  menuCoins?: { ale: number; coin: string }
  /**
   * Tokens the GM lets a player move besides their own characters' ("Let … move this" on a token's card:
   * a pet, a hireling, an absent friend's character): pin id → the players' user ids. The GM's own, never
   * on the pin and never sent with the world: the GM's app works out who may move each token from it as
   * it sends the live map, and the referee reads it at each try (moversOf in src/mapTokens.ts). A loan
   * for a pin that is gone is ignored, and dropped the next time loans are written (withLoan).
   */
  tokenLoans?: TokenLoans
  /**
   * "Sees in the dark" on a player character's token's card, in feet, by pin id (src/partySight.ts): the
   * GM's own number where it differs from the first number in the page's "Darkvision" detail (0: none). It
   * only matters on a dark map in Party's view. Never on the pin; an entry for a pin that is gone is
   * dropped the next time one is written (withDark).
   */
  tokenDark?: Record<string, number>
  /**
   * The master screen's PIN (src/masterPin.ts), which opens its GM corner: never the digits, only a
   * salted SHA-256 of them, so a backup file doesn't show it. The GM's own (player_view never sends
   * gmScreen). None: no PIN set, and the corner can't be opened.
   */
  masterPin?: MasterPin
  /**
   * The world's own calendar as it was when another (or none) was picked in the calendar editor, so
   * “My own calendar” brings it back rather than a blank one (src/calendar.tsx). The GM's own:
   * player_view never sends gmScreen.
   */
  ownCalendar?: WorldCalendar
  /**
   * A world started from a starter kit or a kit file (src/kit/): the names its “Make it yours” card
   * offers to change, each a page by id with what it is and one line on its role (the kit's own words,
   * never a quote from a page), until the card is used or put away for good. The GM's own: player_view
   * never sends gmScreen; a backup moves it to the new page ids (src/backup.ts).
   */
  kit?: KitCardNames
}

/** The names a kit's card offers to change (gmScreen.kit). `surprise` says which names Surprise me deals (src/kit/names.ts). */
export interface KitCardNames {
  names: { id: string; what: string; role: string; surprise?: string }[]
}

/** A PIN as it is kept: a random salt and the SHA-256 of the salt and the digits, both in hex, and how many digits it has (so the pad knows when it is typed in full). */
export interface MasterPin {
  salt: string
  hash: string
  length?: number
}

/**
 * The GM's switches for players on a map shown to them (GmScreen.tokenRules): Hold still, the opposite
 * of "In a fight, only on their own turn", and the opposite of "Players can draw" (noDraw: players' drawings
 * and rulers are left out on every screen, src/tableMarks.ts).
 */
export interface TokenRules {
  hold?: boolean
  anyTurn?: boolean
  noDraw?: boolean
}

/** Tokens lent to players (GmScreen.tokenLoans): pin id → user ids. */
export type TokenLoans = Record<string, string[]>

/**
 * One want, fear, bond or bit of unfinished business on a player character, for the GM to build
 * sessions around (the prep helper reads them, Spotlight says which have waited longest).
 */
export interface Hook {
  id: string
  text: string
  /** It came to a head in play: ticked off. */
  done?: boolean
  /** When it was written down (ms since 1970). */
  at: number
  /** When the GM last marked it as having come up at the table (Spotlight's "Came up"). */
  touched?: number
}

/**
 * What a new session brought from the session before it (gmScreen.brought): that session's number
 * and title, and the ids of the scenes, clues and fights in the NEW session's plan that came from it.
 */
export interface Brought {
  from: number
  title: string
  scenes: string[]
  clues: string[]
  fights: string[]
}

/** What happened to one page (gmScreen.happened, src/happened/keep.ts). */
export interface HappenedNote {
  kind: 'died' | 'captured' | 'destroyed' | 'hands' | 'renamed' | 'moved'
  /** When it was recorded (ms since 1970). */
  at: number
  /** The event on the timeline (its date is read from it). */
  event?: string
  /** The new holder ('party' for the party) or place, or where they are held. */
  to?: string
  /** Renamed: the name before, which the lines are looked for by. */
  from?: string
  /** Renamed while players read the page and weren't told: the new name, waiting. */
  name?: string
  /** Players were told (the page's change, the event, and lines changed since). */
  told?: boolean
  /** The page's own change waits until players are told (they read the page): set whenever `pending` is. */
  waits?: boolean
  /**
   * What waits until players are told, this happening's and any earlier one's on the same page not yet
   * told (a newer one that sets the same thing wins): the status, the holder, the place, the new name.
   */
  pending?: { status?: 'dead' | 'captured'; heldBy?: string; parentId?: string; name?: string }
  /** The details this note locked itself ('held at', 'destroyed'): the only ones telling players unlocks. */
  locked?: string[]
  /** Earlier events on the same page that players weren't told of, shown with this one's. */
  events?: string[]
  /** Lines dealt with (used or left), by page id: `<part>:<fingerprint>`. */
  dealt?: Record<string, string[]>
  /** New wordings waiting in a GM-only passage beside a line players read, by page id: their fingerprints. */
  asides?: Record<string, string[]>
  /** Pages whose card was put away whole (“Leave the rest”). */
  closed?: string[]
}

/** What the story writer remembers about one chapter (gmScreen.storyNotes). */
export interface StoryNote {
  /** The session the chapter draws on ("From session 3"). */
  session?: string
  /** Moments, quotes and lines from sessions already dropped in (their keys, see sessionBits). */
  used?: string[]
  /** The writer's comments in the margin, each on some words of the chapter. */
  comments?: StoryComment[]
}

/** A comment in the margin of a chapter: on some words of it (found again by those words), never part of the chapter. */
export interface StoryComment {
  id: string
  /** The words it is on, as they were when it was made. */
  quote: string
  /** Which time those words appear in the chapter, counted from 0, when they appear more than once. */
  nth?: number
  text: string
  at: number
  /** Dealt with: kept, but no longer marked in the text. */
  done?: boolean
}

/** A world run as a one-shot: when it was switched on, how many times it has been reset, and its "Past runs" page. */
export interface OneShot {
  on: boolean
  since: number
  /** Resets so far (each one is a run played). */
  runs?: number
  lastReset?: number
  /** The GM-only page that keeps a short record of each run. It survives resets. */
  logId?: string
}

/**
 * The starting point of a one-shot: a copy of the whole world as it was when the GM saved it, which
 * "Reset for the next table" goes back to. Device-only (never synced or in backups); files are
 * copied in too, so a picture deleted later still comes back. Session recordings are left out.
 */
export interface StartingPoint {
  worldId: string
  savedAt: number
  world: World
  campaigns: Campaign[]
  entities: Entity[]
  maps: WorldMap[]
  pins: Pin[]
  sessions: Session[]
  boards: Board[]
  sounds: Sound[]
  reputation: Reputation[]
  assets: Asset[]
}

/**
 * The time of day in the world, kept as a starting point so every screen works it out for itself:
 * `secs` game seconds after midnight of the world's date (calendar.today) at real time `at`, moving
 * on `rate` game seconds each real second while running. Past midnight it counts on (86400 and up)
 * until the GM's app moves the date on a day and takes 86400 off.
 */
export interface GameTime {
  secs: number
  at: number
  rate: number
  running: boolean
  /** "Reach 21:00 in 1½ hours": the clock stops here (same count as secs). */
  until?: number
  /** A clock face (12 hours, with a sun or moon) or 24-hour digital. */
  look?: 'face' | 'digital'
  /** Where it sits on the players' screen over something shown, or 'full' to fill the screen. */
  place?: 'tl' | 'tr' | 'bl' | 'br' | 'full'
}

export interface GameClock extends GameTime {
  /** On players' screens now (World.gameTime is set). */
  shown?: boolean
  /** Pings the GM (only) when the clock gets here (same count as secs). */
  alarm?: { secs: number; label?: string }
}

/** Where something sits on the table: left, top, width and height, in percent of a 16:9 screen. */
export interface Spot {
  x: number
  y: number
  w: number
  h: number
  /** Leave its name off the screen (a map scrap needs no caption). */
  noTitle?: boolean
}

/** One thing on the GM's arranging board: what it is (as a handout) and where it sits. */
export type BoardItem = Omit<Showing, 'id' | 'at'> & Spot & { key: string }

export interface ShowBoard {
  id: string
  /** The GM's name for it; players never see it. */
  name: string
  /** When it last changed, so the arranging screen opens on the one in hand. */
  at?: number
  /** An optional heading over it on the players' screen. */
  title?: string
  items: BoardItem[]
  /** Laid out by the app (Tidy up) until the GM moves something by hand. */
  auto?: boolean
  /** The spread last shown from this board, and whether the board has changed since. */
  shown?: string
  changed?: boolean
}

/** Several handouts on players' screens at once (World.spread). */
export interface Spread {
  id: string
  at: number
  title?: string
  items: (Spot & { handoutId: string })[]
}

/** A date on the world's calendar. month is the position in the calendar's list (from 0), day starts at 1. */
/** A named age of history on the timeline, such as "The Age of Wards". */
export interface TimelineAge {
  id: string
  name: string
  /** When it ran, in the world's own words, e.g. "0 to 940 AW". The Line view reads its years from this (yearsIn in src/timelineScale.ts). */
  span?: string
  summary?: string
}

export interface CalDate {
  year: number
  month: number
  day: number
}

export interface WorldCalendar {
  /** Which ready-made calendar this started from, if any. */
  preset?: string
  /**
   * Months in order. A festival is a named stretch of days between months (Midwinter, Needfest):
   * dates in it read "Midwinter" or "3rd day of Needfest". leapDays are added in leap years; a
   * festival that only happens in leap years (Shieldmeet) has 0 days and 1 leap day.
   */
  months: { name: string; days: number; leapDays?: number; festival?: boolean }[]
  /** Leap years come every this many years, counting from year 0. Unset or 0: no leap years. */
  leapEvery?: number
  /** Named days that come round every year (holidays, feast days), shown with the date. */
  holidays?: { name: string; month: number; day: number }[]
  /** Day names, in order. Empty for calendars without named days (dates then show without one). */
  weekdays: string[]
  /** Written after the year, like "DR" or "AR". */
  era: string
  /** Moons and how many days each takes to go round; offset shifts which day is full. */
  moons: { name: string; cycle: number; offset: number }[]
  /** Which weekday the first day of year 0 falls on, so weekdays line up with a published calendar. */
  weekdayOffset?: number
  /** Today in the world. The GM moves it on as time passes in the game. */
  today?: CalDate
  /** Seasons, each from the day it starts until the next one starts (wrapping round the year). */
  seasons?: Season[]
  /**
   * "New weather each morning": whenever the date moves (the date buttons, the clock passing
   * midnight, a day on the road), the new day's weather comes with it (src/worldDate.ts). Unset: on
   * once the world has seasons or has had weather rolled. Players get it (only a yes or no).
   */
  dailyWeather?: boolean
}

/** A season of the world's year. feel decides the weather it brings. */
export interface Season {
  name: string
  month: number
  day: number
  feel: SeasonFeel
}
export type SeasonFeel = 'winter' | 'spring' | 'summer' | 'autumn'
export type Climate = 'cold' | 'temperate' | 'warm' | 'desert' | 'tropical'

export interface Weather {
  text: string
  /** The world date it was rolled for, so an old forecast reads as old. */
  on?: CalDate
  /** Bad enough to halve travel (blizzard, sandstorm, gale). */
  slow?: boolean
  /** Written by the GM in their own words ("A red mist"), not rolled. */
  own?: boolean
}

/** A progress clock that fills a slice by itself every so many days of the world's date (gmScreen.clockFills). */
export interface ClockFill {
  /** The page the clock is on. */
  pageId: string
  every: number
  /** The world date its next slice fills on. */
  next: CalDate
}

/** Something the GM puts on every player's screen. */
export interface Showing {
  id: string
  kind: 'image' | 'page' | 'text'
  title: string
  assetId?: string
  /**
   * A map shown from its own "Show this map (live)" button: while it's up it stays live, the picture
   * (assetId, the players' copy: fogged, without GM-only pieces) follows the fog (src/liveMap.tsx).
   * mapId is the map, only for a map players can see (they get its revealed pins on it); a GM-only
   * map is found by its picture instead, so players are never sent the id of a map they can't see.
   * Neither is indexed, so neither needs a db.version.
   */
  live?: boolean
  mapId?: string
  entityId?: string
  text?: string
  at: number
  /**
   * Shown to some players only (their user ids): it pops up on their phones and waits in their
   * Handouts, never on the TV or anyone else's. The server sends it only to them, without this list
   * (public.player_view, 20261201000000_players_round5.sql).
   */
  to?: string[]
  /**
   * Cards laid face down on players' screens (src/cards.ts), on a showing of kind 'text' with no
   * text. A card face down carries only its id: what is on its face waits in the GM-only
   * gmScreen.cardFaces until the GM turns it over, so players are never sent it before then. The
   * server passes a text showing and a text handout on whole (public.player_view), so no SQL.
   */
  cards?: ShownCard[]
  /** How the cards look: playing cards, or an omen (dark, with a glow). */
  deck?: 'cards' | 'omen'
}

/** One card on players' screens: face down (only its id), or turned over (its face). */
export interface ShownCard {
  id: string
  up?: boolean
  title?: string
  text?: string
}

export interface Safety {
  /** Lines: things that never happen in the game. */
  lines: string[]
  /** Veils: things that can happen, but off screen ("fade to black"). */
  veils: string[]
  /** Anything else the table agreed, like the X-card or "open door". */
  notes: string
  /** Whether players get the anonymous X-card button. */
  xcard?: boolean
}

export interface Campaign {
  id: string
  worldId: string
  name: string
  description: string
  system: string
  status: 'planning' | 'active' | 'paused' | 'finished'
  /** 'gm' keeps the campaign and its sessions from players (one you're still planning). Unset means players. */
  visibility?: Visibility
  /** Dates the GM has proposed for the next session; players say whether they can make each one. */
  schedule?: DateOption[]
  /** The date the GM booked for the next session, so players can see it. */
  booked?: DateOption
  /** "The story so far": a catch-up of the whole campaign for players (and anyone joining late). */
  storySoFar?: string
  /** The session number the story so far was written up to, so the GM can tell when it's behind. */
  storySoFarUpTo?: number
  /**
   * The keepsake as the GM gave it to players when the campaign ended (src/keepsake.ts): an epilogue
   * for each character and the GM's closing words, already without GM-only passages or links.
   * Players get it with the campaign (player_view sends a campaign whole, so no SQL); the GM's
   * drafts wait in gmScreen.keepsakes until "Give it to players".
   */
  keepsake?: Keepsake
  createdAt: number
}

/** The GM's written summary of a campaign (gmScreen.campaignSummaries). */
export interface CampaignSummaryWords {
  text: string
  /** The number of the last session it was written up to, so the page can tell when it's behind. */
  upTo?: number
}

/** What the GM writes for a campaign's keepsake: an epilogue by character id, and closing words. */
export interface KeepsakeWords {
  epilogues: Record<string, string>
  closing?: string
}

export interface Keepsake extends KeepsakeWords {
  /** When it was given to players. */
  at: number
}

export interface DateOption {
  id: string
  /** The GM's local date and time, "2026-11-02T19:00"; a day set on the Desk has no hour, "2026-11-02" (`isDayOnly`). */
  at: string
  /** The same moment as a full timestamp, so players in other time zones see it in their own time. */
  utc?: string
  note?: string
  /**
   * Answers the GM keeps by hand on this date (the session date planner, `src/players/datePlanner.ts`):
   * their own (`gm`) and those of people who aren't in the app, by name. Players in the group read
   * them with the campaign; `player_view` leaves `schedule` out for a public link.
   */
  hand?: HandAnswer[]
}

/** The GM's own answer on a date (`gm`, no name) or one they typed in for someone by name; no answer keeps the person in the planner. */
export interface HandAnswer {
  name: string
  gm?: true
  answer?: Availability
}

/**
 * One detail on a page: a name and what it says. Always readable as plain text (`value`), so search,
 * exports, imports and older copies of the app need to know nothing more.
 */
export interface Detail {
  key: string
  value: string
  /** Never shown to players, even on a revealed page. */
  gm?: boolean
  /**
   * A link to a page (its id); `value` holds that page's name. The server leaves the whole detail out
   * for a player who can't see that page (public.player_view), so its name never reaches them.
   */
  to?: string
  /** A date on the world's calendar; `value` holds it as written out. */
  when?: CalDate
}

export interface Entity {
  id: string
  worldId: string
  type: EntityType
  /** For type 'custom': the id of one of the world's custom types. */
  customType?: string
  /** A template: a starting point for new pages, never shown in lists or to players. */
  template?: boolean
  name: string
  /** One-line description shown in lists and map popups. */
  summary: string
  /** Markdown. Supports [[Entity Name]] links and :::gm ... ::: secret blocks. */
  body: string
  /** Always GM-only, regardless of visibility. */
  gmNotes: string
  visibility: Visibility
  /** GM-only pages can still be revealed to chosen players (their account ids). Needs cloud sync. */
  revealedTo?: string[]
  /**
   * A GM-only page can reveal itself to every player at this time (ms since 1970), without the GM
   * doing anything: the server checks the date. Never sent to players.
   */
  revealAt?: number
  /** Player copies only: this page was revealed to you alone, not to the whole table. */
  secretForYou?: boolean
  tags: string[]
  /**
   * Where the page sits: a place it is in (a town in a region, a person in a tavern), or a page of
   * its own kind it is part of (a faction under a faction). See src/nesting.ts.
   */
  parentId?: string
  /** Free-form key/value fields (stats, prices, alignment...). Keeps the core system-agnostic. gm: never shown to players. */
  fields: Detail[]
  /** Other names the page goes by; [[links]] to any of them find it. GM-only. */
  aliases?: string[]
  /** Tags for the GM alone (players get only the ordinary tags). */
  gmTags?: string[]
  imageId?: string
  /** Events: in-world date label and whether it happened before or during the campaign. */
  eventDate?: string
  eventEra?: 'pre' | 'campaign'
  /** Which named age of history a "before the campaign" event belongs to (a TimelineAge id on the world). */
  eventAge?: string
  /** Ordering key for the timeline (lower = earlier). */
  eventOrder?: number
  /** Quests: where it stands (QUEST_STAGE: Hook, In play, Done, Failed, Dropped). */
  questStatus?: QuestStage
  /** Quests: the steps to finish it. Ones players don't know about yet stay GM-only. */
  objectives?: QuestObjective[]
  /** Quests: what finishing it is worth. Ones players don't know about yet stay GM-only. */
  rewards?: QuestReward[]
  /**
   * Quests: how pressing it is, the session that raised it and the one it ended in (done, failed or
   * dropped). Named for the loose threads they came from, which are quests now.
   */
  threadUrgency?: 'low' | 'normal' | 'high'
  raisedIn?: string
  tiedOffIn?: string
  /** Random tables: one entry per line. Entries can roll dice ({1d6}) or roll on another table ({Table name}). */
  entries?: string[]
  /** Random tables: what to roll ("d20", "2d6"); lines can then say their numbers ("1-3: Rats"). Unset: one number per line. */
  tableDie?: string
  /** Random tables: each line comes up once until the GM starts the table over (the GM's rolls only; used lines are in gmScreen.usedLines). */
  tableOnce?: boolean
  /** Random tables: players can roll on it from their phones, and their roll goes to the whole table. */
  playersRoll?: boolean
  /** Items: who carries it (a character's page id, or 'party' for the shared stash), and how many. */
  heldBy?: string
  quantity?: number
  /** Factions, in Blades in the Dark: this is the players' own crew, so its page has the crew's boxes (src/sheetSetup.ts, crewBoxes). No secret: it reaches players with the page. */
  playersCrew?: boolean
  /** Shops: players who joined the world can buy what it sells themselves (buy_item on the server takes the price from the party's purse). */
  shopOpen?: boolean
  /** The page readers of the wiki or the saved web page are sent to first, and when it was picked (src/startHere.tsx). Kept here, not on the world, so it never goes out without its page. */
  startHere?: number
  /** How this page relates to others: family, allies, enemies, who serves whom. */
  relations?: Relation[]
  /** Progress clocks, like a villain's plan filling up a slice at a time. */
  clocks?: Clock[]
  /** Events: the date on the world's calendar, when there is one. */
  eventWhen?: CalDate
  /** Events that lasted a while (a war, a reign): the day it ended. The timeline's Line view draws these as bars. */
  eventEnd?: CalDate
  /** Player characters: written by the player who plays them. Never holds secrets. */
  playerBody?: string
  /**
   * Player characters: their wants and hooks that players know (src/wants.tsx). They go to players
   * with the page, so a GM-only one is never here: those are in gmScreen.hooks.
   */
  hooks?: Hook[]
  /** Characters: alive, dead, missing or captured (unset means alive or not worth saying). */
  status?: LifeStatus | null
  /** Whether players may see the status. Unticked, it stays GM-only even on a revealed page. */
  statusKnown?: boolean
  /** Player characters: the campaign they play in, when a world has several groups. Unset means any. */
  campaignId?: string
  /** Player characters: inspiration or hero points the GM has handed out. Players can see it. */
  inspiration?: number
  /**
   * Chapters of a story (isStoryPage): its place in the book, counted from 1. Players get this and
   * the three below with the page, so nothing GM-only goes in them (that is in gmScreen.storyNotes).
   */
  storyOrder?: number
  /** A chapter a player wrote and the GM took: the player's name, shown as "Written by …". */
  storyBy?: string
  /** A chapter kept beside the story rather than in it: left out of the book and its exports until it is added in. */
  storyAside?: boolean
  /** A story: players who have joined may send in chapters of their own. */
  storyOpen?: boolean
  /** A story: the typeface of its files and printed book (STORY_FONTS in src/story.ts). Unset: Garamond. */
  storyFont?: string
  /** A story: the page size of its Word file and printed book (STORY_PAGES in src/story.ts). Unset: A4. */
  storyPage?: string
  /**
   * A coat of arms (src/arms): what is on the shield, in a herald's words, never a picture. It goes to
   * players and readers with the page, so nothing GM-only is ever in it; read it with `readArms`.
   */
  arms?: Arms
  /**
   * A page among a story's chapters that starts a part of the book ("Part Two: The Long Road"): the
   * chapters after it, up to the next part, are in it. Its own text, if any, sits on the part's page.
   */
  storyPart?: boolean
  createdAt: number
  updatedAt: number
}

export interface QuestObjective {
  id: string
  text: string
  done: boolean
  /** Whether players know about this step. Unticked, it stays GM-only (a twist, a hidden goal). */
  known?: boolean
}

export interface QuestReward {
  id: string
  text: string
  /** Whether players know what's on offer. */
  known?: boolean
  /** Coins handed to the party's purse when it's given. */
  coins?: { name: string; amount: number }[]
  /** An item page that goes into the party stash when it's given. */
  itemId?: string
  /** Set once handed out. */
  given?: boolean
}

export interface Relation {
  id: string
  /** The other page. */
  to: string
  /** "parent of", "ally of", "serves"… read as: this page <kind> the other page. */
  kind: string
  note?: string
  /** Whether players may see this link. Unticked, it stays GM-only even on a revealed page. */
  known?: boolean
}

export interface Clock {
  id: string
  name: string
  segments: number
  filled: number
  /** Whether players may see this clock. */
  known?: boolean
}

export type LifeStatus = 'alive' | 'dead' | 'missing' | 'captured'
export const LIFE_STATUS: Record<LifeStatus, { label: string; icon: string }> = {
  alive: { label: 'Alive', icon: '💚' },
  dead: { label: 'Dead', icon: '💀' },
  missing: { label: 'Missing', icon: '❓' },
  captured: { label: 'Captured', icon: '⛓️' },
}
/** Page types that can have a status. */
export const HAS_STATUS: EntityType[] = ['npc', 'pc']

/** An earlier version of a page, kept on this device so a bad edit or delete can be undone. */
export interface PageVersion {
  id: string
  entityId: string
  worldId: string
  at: number
  /** Why it was kept: before an edit here, before a change from another device, or when deleted. */
  reason: 'edit' | 'synced' | 'deleted' | 'conflict'
  entity: Entity
  /**
   * For a deleted page: the links to it that were cleared when it was deleted (places inside it,
   * items it carried, map pins, maps that show it), so restoring it puts them back.
   */
  relinks?: PageRelink[]
}

/** Rows whose link to a deleted page was cleared: `field` on each of `ids` pointed at it. */
export interface PageRelink {
  table: 'entities' | 'pins' | 'maps'
  field: 'parentId' | 'heldBy' | 'entityId' | 'locationId'
  ids: string[]
  /** Pages under it that moved up to another page instead of being cleared: where each went. */
  to?: Record<string, string>
}

export interface WorldMap {
  id: string
  worldId: string
  name: string
  imageId: string
  width: number
  height: number
  visibility: Visibility
  /** The location this map depicts, so a location page can open its map. */
  locationId?: string
  /** Set for maps made with the in-app map builder; the image is re-rendered from it on every edit. */
  drawing?: Drawing
  /**
   * A drawn map with secrets on it (secret doors, traps, anything ticked GM only): the picture
   * players get, drawn without them. The GM's picture (imageId) then never reaches players.
   * A map with picture layers the GM shows has one too, with those painted on it (src/pictureLayers.ts).
   */
  playerImageId?: string
  /** Fog of war: players see only the areas the GM has uncovered. */
  fog?: MapFog
  /** How far things are: this many image pixels are this distance. Players get it too, for the ruler. */
  scale?: MapScale
  /** Dungeon and town maps: numbers on the pins and linked pieces, with a key beside the map. */
  numbers?: boolean
  /**
   * Squares on an uploaded battle map (Map settings › Squares, or brought in from a .dd2vtt file):
   * the ruler counts them and spell shapes snap to them. Players get it too, to see the lines.
   */
  grid?: MapGrid
  /**
   * Hexes for a hexcrawl (Map settings › Hexes; sums in src/hexGrid.ts, read through readHexes).
   * Players get it too, to see the lines, the numbers and the hexes they have explored. The GM's
   * terrain and encounter roll are gmScreen.hexcrawl, never here.
   */
  hexes?: MapHexes
  createdAt: number
}

export interface MapHexes {
  /** A hex's radius, middle to corner, in image pixels. */
  size: number
  /** The middle of the first hex, in image pixels from the left and from the top. */
  x: number
  y: number
  /** Pointy-topped hexes in rows (else flat-topped, in columns). */
  pointy?: boolean
  /** Draw the lines, and the numbers, over the picture. */
  lines: boolean
  numbers: boolean
  /** How far across one hex is, in miles (6 unless the GM says otherwise). */
  miles?: number
  /** The hexes the party has been through (by number, "0304"): players see these marked. */
  explored?: string[]
}

/** A hex map's hexcrawl, the GM's own (GmScreen.hexcrawl). */
export interface Hexcrawl {
  /** The ground in each hex, by its number (a key of TERRAINS in src/hexGrid.ts). */
  terrain?: Record<string, string>
  /** Hours to cross one hex of open ground (else worked out from the hex's miles at 3 miles an hour). */
  hours?: number
  /** The random table rolled for an encounter on entering a hex, and the chance: 1 in this many. */
  tableId?: string
  chance?: number
  /** Show the terrain's colours on the GM's map. */
  tint?: boolean
}

export interface MapGrid {
  /** How wide one square is, in image pixels. */
  size: number
  /** Where the lines start, in image pixels from the left and from the top (0 up to size). */
  x: number
  y: number
  /** Draw the lines over the picture (a picture with its own grid needs none). */
  lines: boolean
  /** How far one square is, in feet (5 unless the GM says otherwise). */
  feet?: number
}

/**
 * A saved version of a drawn map, kept on this device only (never synced): the drawing as it was,
 * and the pins of its linked pieces, so Restore puts both back. The last few are kept per map, plus
 * any the GM has named.
 */
export interface MapVersion {
  id: string
  mapId: string
  worldId: string
  at: number
  /** Named by the GM ("Before the flood"); named versions are never dropped to make room. */
  name?: string
  drawing: Drawing
  piecePins: Pin[]
}

export interface MapScale {
  pixels: number
  distance: number
  /** miles, km, leagues, ft or m. */
  unit: string
}

/** An area uncovered (or covered again) on a map, in image coordinates [y, x] like pins. Later shapes win. */
export interface FogShape {
  id: string
  mode: 'reveal' | 'hide'
  points: [number, number][]
}

export interface MapFog {
  on: boolean
  shapes: FogShape[]
  /** The picture players get: the map with the fog painted on, so hidden parts never leave the GM's device. */
  imageId?: string
  /** What that picture was made from (map image version and shapes), to know when to remake it. */
  renderedFrom?: string
  /**
   * The walls of a map brought in from a .dd2vtt file, in map points [y, x] like fog shapes, for the
   * fog's Room tool, light and tokens. Kept in the fog, which never reaches players (a secret door is a
   * door). A map brought in before doors could be opened has its doors in here too, as walls.
   */
  walls?: [number, number][][]
  /**
   * The doors of a map brought in from a .dd2vtt file (its portals), apart from its walls: each its two
   * ends, in map points. A door is known by its number in this list (MapFog.doors). Shut unless opened.
   */
  portals?: [number, number][][]
  /**
   * Doors the GM opened or shut with a click (src/mapDoors.ts): by the drawn door piece's id, or a
   * portal's number. No entry: the door is as its picture shows it (a portal: shut). Kept in the fog,
   * which never reaches players; they get only the badges of opened or shut doors they can see.
   */
  doors?: Record<string, 'open' | 'shut'>
  /** Light and dark (src/mapLight.ts): kept in the fog, so it never reaches players; they get the picture with the dark painted on. */
  light?: MapLight
  /**
   * How the map is uncovered (src/partySight.ts): none, by hand as ever; 'party' ("Party's view"), it
   * also clears by itself where the player characters' tokens can see, as ordinary `reveal` shapes whose
   * ids begin "seen:". Kept in the fog, which never reaches players.
   */
  uncover?: 'party'
  /**
   * "Each their own" (src/ownView.ts): Party's view (`uncover: 'party'`, kept as it is, so an app of
   * the version before, which knows only Party's view, goes on reading Party's view), and each player's
   * own screen also covers what the party has seen since that their own character has not (`own`).
   * Counts only on a map in Party's view with its fog on (ownView); left anywhere else it counts for
   * nothing and is tidied away.
   */
  each?: true
  /**
   * In "Each their own": the ground each player character's token (by pin id) has seen since it was
   * switched on, that is not everyone's (seen before the switch, or uncovered by the GM's own hand), as
   * rows of runs of the cells it is counted in (`lattice`, the fingerprint of those cells). Kept for a
   * character's token while it is on the map, shown or hidden. Kept in the fog, which never reaches
   * players; the live link sends phones only the cells the party has uncovered (src/ownView.ts).
   */
  own?: OwnSeen
  /**
   * In Party's view, the foe tokens no character can see that the app hid for that reason (their pins'
   * visibility set to 'gm'), by pin id: shown again when a character sees them, or when the map goes
   * back to By hand or its fog comes off. A foe hidden and not listed here is hidden by the GM's own choice.
   */
  unseen?: string[]
  /**
   * "They see … ft" (src/partyView.tsx), in Party's view on a map with no walls at all (noWalls in
   * src/mapSight.ts): how far each eye sees, in the map's own measure (sightMeasure: feet on squares,
   * miles on hexes, else its scale's unit). None: the whole map. On a map with walls it counts for
   * nothing. Kept in the fog, which never reaches players.
   */
  sees?: number
}

/**
 * What each character has seen in "Each their own" (MapFog.own): `eyes` by token pin id, each a list
 * of runs [row, first column, last column, ...] in the cells `lattice` names (src/ownView.ts).
 */
export interface OwnSeen {
  lattice: string
  eyes: Record<string, number[]>
}

/** How dark a map is outside its lights, the lights the GM put down and the one the party carries. */
export interface MapLight {
  /** Daylight is no lighting at all; dim and dark paint the dark onto the players' picture. */
  level: 'day' | 'dim' | 'dark'
  lights: LightSource[]
  /** The light the party carries, on the party marker. */
  party?: { kind: string; bright: number; dim: number } & LightLook
  /**
   * What each token carries ("Carries" on its card, src/mapTokensPanel.tsx): token pin id → a kind of
   * light (a key of LIGHT_KINDS in src/mapLight.ts), its reach worked out on the map as it is. Kept here,
   * in the fog, never on the pin: a token's light counts only while players get the token (carriedOf,
   * carriedLights). None: the token carries nothing.
   */
  carried?: Record<string, string>
  /**
   * What each token's carried light looks like (its colour, whether it flickers), by pin id, beside
   * `carried` (so an app of the version before, which knows only kinds, goes on reading `carried`). Read
   * with carriedLooksOf (src/lightColour.ts). Kept here, in the fog, never on the pin.
   */
  carriedLook?: Record<string, LightLook>
  /** Fog was switched on only for the lighting: daylight switches it off again. */
  fogForLight?: boolean
}

/**
 * How a light looks (src/lightColour.ts), both unset for a plain, steady one. `colour`: a named colour's id
 * (LIGHT_COLOURS) or the GM's own as #rrggbb; it tints the ground the light reaches, in the players'
 * painted picture too. `flicker`: its edge wavers on the GM's screens and the table screen; a show, never
 * part of what is seen, and never sent.
 */
export interface LightLook {
  colour?: string
  flicker?: true
}

/** A light on a map: where it is (map point [y, x]) and how far its bright light and then its dim light reach, in picture pixels. */
export interface LightSource extends LightLook {
  id: string
  kind: string
  at: [number, number]
  bright: number
  dim: number
}

export interface Pin {
  id: string
  worldId: string
  mapId: string
  label: string
  /** A pin at one spot, an area with an outline (a region, a realm), or a line (a road, a river, a border). */
  kind: 'point' | 'region' | 'line'
  /** Point position, in image pixel coordinates [y, x]. */
  position?: [number, number]
  /** A region's outline or a line's bends, in image pixel coordinates. */
  points?: [number, number][]
  /**
   * How a line is drawn (a road, a river…), or 'border' on a region for a realm: a dashed outline
   * with its name written across it. See src/mapLines.tsx. Players get it with the pin.
   */
  line?: LineKind
  /**
   * How wide a line (or a realm's outline) is drawn: how many times its kind's usual weight (1 when
   * not set; see `LINE_WIDTHS` in src/mapLineKinds.ts). Players get it with the pin.
   */
  width?: number
  /**
   * A realm's outline runs straight from corner to corner, as a region's does. Not set (every realm made
   * before this choice), it is a flowing curve, which swells a little past its corners. Players get it with the pin.
   */
  straight?: boolean
  color: string
  visibility: Visibility
  entityId?: string
  /** Clicking "enter" on this pin opens another map (e.g. city map from a region pin). */
  childMapId?: string
  note: string
  /** Set when the pin is a piece on a drawn map that was linked to a page: the piece's id in the drawing. */
  pieceId?: string
  /**
   * The layer it sits on, by name ("Roads", "Realms", "Quest sites"): the row above the map shows and
   * hides layers. Players get the layers of the things they can see, never one that holds only GM-only
   * things (the name travels on the pins, nowhere else; the GM's own list is gmScreen.mapLayers).
   */
  category?: string
  /** Its number in the map's key ("Room 4"), once the GM has switched numbers on for the map. Players see it on pins they can see. */
  number?: number
  /**
   * Maps through time (src/mapTime.ts): the date it appears on the map, and the last date it is on it.
   * Without them it has always been there and still is. Players get them with the pin only once the
   * day has come in the world (`playersPin`, and player_pin on the server): a pin that isn't on the
   * map yet isn't sent, and a last day still to come is left off.
   */
  since?: PinWhen
  until?: PinWhen
  /**
   * The GM keeps that date to themselves, whenever it is: with a Private first day the pin looks to
   * players as if it was always there, with a Private last day as if it still is. Never sent.
   */
  sinceGm?: boolean
  untilGm?: boolean
  /**
   * Where it stands, or how it is shaped, from later dates on: `position` and `points` above are how
   * it starts, and each stage takes over from its date (a town that moved, a border that shifted).
   * Players get the stages whose day has come, and never one marked `gm`.
   */
  stages?: PinStage[]
  /**
   * A GM-only pin shown to some players anyway (their user ids), as a page can be: the server sends it
   * to them alone, without this list (public.player_view), and never to a public wiki link. It stays
   * off every screen the table shares (Show players, the TV), even on those players' own devices.
   */
  revealedTo?: string[]
  /** On a player's device: this pin was revealed to them alone (set by the server, never by the GM). */
  secretForYou?: boolean
  /**
   * The party marker: where the party is on this map, one to a map (src/partyMarker.ts, its look in src/partyIcon.ts). An ordinary
   * point pin in every other way, so players get it by the usual rules (Players see it, the fog).
   */
  party?: boolean
  /**
   * Not a pin at all: an earlier picture of the map that the GM shows to players (src/mapPictures.ts),
   * with no place on it. `note` is only the picture, `since` and `until` its days. Never listed or drawn as a pin.
   */
  picture?: boolean
  /**
   * With `picture`, and then it is no earlier picture either: today's map with its top layers lifted off
   * (src/liftPins.ts). How many, and the name of the last one: nothing else of the GM's layers. `of`: the picture
   * players get of the map that it was made beside (`stamp` in src/pictureFit.ts); it counts only while that is still it.
   */
  lift?: { n: number; name: string; of?: string }
  /**
   * A token: someone standing on the map (src/mapTokens.ts). Everything in here goes to players with
   * the pin, so it never holds anything GM only. Its `label` is the name players see ("Enemy 1" for
   * a foe whose page they don't know), `color` its ring and `entityId` the page it stands for.
   */
  token?: PinToken
}

/** What makes a pin a token (Pin.token). */
export interface PinToken {
  /** Which side it is on, for its ring: a player character, an ally, or a foe. */
  side: 'pc' | 'ally' | 'foe'
  /** The combatant it stands for in a fight (Combatant.id): set when it was put down from the fight. */
  fighter?: string
  /** Bigger than one square (TOKEN_SIZES in src/mapTokens.ts): plain to see, so it may be on the pin. None: one square. */
  size?: TokenSize
  // Never who may move it: everything on a pin reaches a stranger with the public link too, so players'
  // user ids are worked out on the GM's device and go out only on the live link (moversOf in src/mapTokens.ts).
}

/** A date on a pin: a whole year, a month of it, or one day (month and day as in CalDate). */
/** An earlier picture of a map: the picture it had up to (and on) a date. See `GmScreen.mapAges`. */
export interface MapAge {
  id: string
  until: PinWhen
  /** The picture (a file of the world, GM only). */
  imageId: string
  /** The map's file this one is a copy of (src/mapPictures.ts `ownFile`): where that may never go to players, nor may the copy be shown. */
  from?: string
}

export interface PinWhen {
  year: number
  month?: number
  day?: number
}

/** A pin's spot or shape from a date on. */
export interface PinStage {
  at: PinWhen
  position?: [number, number]
  points?: [number, number][]
  /** The GM's own: players never get this stage, and see the pin as it stood before it. */
  gm?: boolean
}

/** How a line on a map is drawn. */
export type LineKind = 'road' | 'trail' | 'river' | 'border' | 'route' | 'wall'

/** A layer in the GM's own list for one map: its place in the order, and whether it starts hidden. */
export interface MapLayer {
  name: string
  /** Hidden when the map opens, until its chip is tapped (on the GM's own screens). */
  off?: boolean
}

/** A picture laid over a map, the size of the map's own (src/pictureLayers.ts). See `GmScreen.pictureLayers`. */
export interface PictureLayer {
  id: string
  /** What the GM calls it. Never leaves the GM's devices, but for one players can lift (`lift`). */
  name: string
  /** The picture (a file of the world, GM only: players never get the file itself). */
  imageId: string
  /** Painted into the picture players get. Unset: GM only. */
  players?: true
  /** Players may take it off their own map (src/liftPins.ts): only on a layer shown to them, and its name goes to them too. */
  lift?: true
  /** Hidden when the map opens, on the GM's own screens. Changes nothing for players. */
  off?: true
  /** How solid it is drawn, 0.1 to 1. Unset: 1. */
  opacity?: number
}

export interface Bookmark {
  id: string
  /** Seconds into the recording. */
  t: number
  text: string
}

export interface TranscriptLine {
  /** Seconds into the recording. */
  start: number
  end: number
  text: string
  /** Speaker label from the transcription service ("A", "B"…); renamed via Transcript.speakers. */
  speaker?: string
}

export interface Transcript {
  /** "device": made on this device, free and private. "cloud": AssemblyAI, with speaker labels. */
  engine: 'device' | 'cloud'
  model?: string
  lines: TranscriptLine[]
  /** Names the GM gave to speaker labels, e.g. { A: 'Brayden (GM)' }. */
  speakers?: Record<string, string>
  /** Set while a transcript is still being made, so it can carry on after a reload. */
  pending?: { doneUntil?: number; jobId?: string; duration?: number }
  createdAt: number
}

export interface Recording {
  assetId: string
  startedAt: number
  bookmarks: Bookmark[]
  transcript?: Transcript
}

export interface SessionHighlight {
  id: string
  kind: 'moment' | 'quote' | 'award'
  /** The moment, what was said, or the award's title. */
  text: string
  /** Who said it, or who won the award. */
  who?: string
}

export interface RecapDraft {
  gm: string
  players: string
  /** Highlights Claude picked out, for the GM to keep or drop. */
  highlights?: SessionHighlight[]
  /** "claude-api" when made in the app, "pasted" when pasted back from claude.ai. */
  source: 'claude-api' | 'pasted'
  /** Changes to the world Claude suggested from the session, for the GM to tick and apply. */
  updates?: WorldUpdate[]
  /** Set once the GM has applied (or skipped) the suggested changes. */
  updatesDone?: boolean
  /**
   * When the suggested changes couldn't be read: Claude's text for that part as it came, or '' when
   * the reply had no world updates at all (cut off before them, say).
   */
  updatesProblem?: string
  createdAt: number
  /** When the GM last edited it here, so a draft from another tab or device doesn't replace their edits. */
  editedAt?: number
  /** Claude ran out of room before the end, so the draft is unfinished; cutOffSeen once the GM has read that. */
  cutOff?: boolean
  cutOffSeen?: boolean
}

/**
 * One change to the world suggested from a session: a new page, a line on an existing page, a quest
 * moving on, a relationship, a timeline event, a character's fate, loot changing hands, a loose
 * thread, or something that doesn't match the notes. Names refer to pages by name (or nickname).
 */
export type WorldUpdate = { id: string; on: boolean; /** Also put this on the timeline. */ timeline?: boolean } & (
  | { kind: 'new'; type: EntityType; name: string; summary: string; details: string; in?: string; sameAs?: string; useSameAs?: boolean }
  | { kind: 'note'; page: string; note: string; players?: boolean }
  | { kind: 'quest'; page: string; status: QuestStage; note?: string }
  | { kind: 'relation'; from: string; to: string; relation: string; note?: string }
  | { kind: 'event'; name: string; summary: string; involves?: string[]; where?: string }
  | { kind: 'status'; page: string; status: LifeStatus; note?: string }
  | { kind: 'item'; item: string; to: string; quantity?: number }
  /** A new hook ("raised", which makes a quest). Moving a known one was asked for this way before quests and threads were one; saved drafts still can. */
  | { kind: 'thread'; action: 'raised' | 'moved' | 'resolved' | 'dropped'; page?: string; name?: string; note?: string }
  | { kind: 'conflict'; page: string; note: string }
  | {
      kind: 'reputation'
      /** "party", or a player character's name. */
      who: string
      /** How far word spread: one level further, or back one. */
      reach?: 'up' | 'down'
      /** Which way the talk turned: toward fame (heroes) or infamy (villains). */
      lean?: 'fame' | 'infamy'
      reason: string
      /** Players can see why (the reason in the history). */
      players?: boolean
    }
)

/** A line in a session’s “What changed” (once the Chronicle): one change made to the world from a session. Always GM-only. */
export interface LedgerEntry {
  id: string
  at: number
  text: string
  /** The page it changed or made, when there is one. */
  entityId?: string
  /** "new" for a page that was made, so it reads differently from a change. */
  made?: boolean
}

/**
 * How well known the party (or one character) is: how far their name has spread, which way the talk
 * leans, what particular places make of them, and every change with its reason. One row per world
 * for the party, and one per character the GM has started tracking. GM-only apart from what the GM
 * marks for players: public.player_view sends the reach, the lean, the level names, and only the
 * notes and reasons ticked "players can see" (see src/reputation.tsx).
 */
export interface Reputation {
  /** repId(worldId, of): one row per world for the party, one per character. */
  id: string
  worldId: string
  /** Whose name it is: 'party', or a character's page id. */
  of: string
  /** How far it has spread: 0 is not known yet, then 1 for the first level of the ladder, and so on. */
  reach: number
  /** Which way the talk leans: -3 (notorious) through 0 (mixed) to 3 (celebrated). */
  lean: number
  /** The party's row only: the world's own names for the ladder's levels, nearest first. Unset: Town to Global. */
  levels?: string[]
  /** How particular places see them ("Cinderford: owe us a debt"). GM only unless known. */
  notes: ReputationNote[]
  /** Every change, oldest first (shown newest first). */
  history: ReputationChange[]
  createdAt: number
  updatedAt: number
}

/** Whose reputation a row is when it's the whole party's. */
export const PARTY = 'party'
/** A reputation row's id: one per world for the party, one per character. */
export const repId = (worldId: string, of: string) => (of === PARTY ? `rep-party-${worldId}` : `rep-${of}`)

export interface ReputationNote {
  id: string
  /** The place as written; a linked page's own name is shown instead when there is one. */
  place: string
  /** The place's page, when it has one. */
  entityId?: string
  text: string
  /** Players can see this note. */
  known?: boolean
}

export interface ReputationChange {
  id: string
  at: number
  /** Reach and lean before and after. */
  fromReach: number
  reach: number
  fromLean: number
  lean: number
  reason: string
  /** The session it happened in. */
  sessionId?: string
  /** The world's date when it was written (a world with a calendar and a today), shown in place of the real day. GM only: player_view sends only the fields it names. */
  when?: CalDate
  /** Players can see why. */
  known?: boolean
}

export interface Session {
  id: string
  worldId: string
  campaignId: string
  number: number
  title: string
  date: string
  /**
   * "Plan": the GM's notes written before the game (Markdown). Sessions from before there were two
   * boxes keep all their notes here. GM-only.
   */
  notes: string
  /**
   * "What happened": the GM's notes during and after the game (Markdown): the Lectern's notes and
   * quick notes go here. Unset on sessions from before there were two boxes (src/sessions.ts,
   * notesFromPlay); new sessions start with it empty. GM-only (player_view
   * sends sessions from a list of player-safe fields, which leaves it out).
   */
  happened?: string
  /** Player-facing recap (Markdown). Shown in player view. */
  recap: string
  visibility: Visibility
  entityIds: string[]
  recordings: Recording[]
  /** Moments, quotes and awards from the session, for players to look back on. Shown with the recap. */
  highlights?: SessionHighlight[]
  /** The last AI recap draft, kept until the GM uses or discards it. Always GM-only. */
  recapDraft?: RecapDraft
  /** Set while a tab is having Claude write the recap, so others don't pay for it twice. Always GM-only. */
  recapWriting?: { since: number; tab: string }
  /** Changes made to the world from this session (“What changed” in its Wrap up). Always GM-only. */
  ledger?: LedgerEntry[]
  /** The Lectern: live state while running this session at the table. Always GM-only. */
  lectern?: LecternState
  /** The GM's plan for this session. Always GM-only. */
  prep?: SessionPrep
  /** The in-world date when this session starts. */
  worldDate?: CalDate
  /**
   * When the GM pressed "Start playing" (or moved to the next scene at the Lectern), and when they
   * marked it played at the end of Wrap up. Together with the date and the recap they give the
   * session's stage (src/sessions.ts, sessionStage). Not indexed; GM-only (players get the session
   * from a list of player-safe fields in public.player_view, which leaves these out).
   */
  startedAt?: number
  playedAt?: number
  /**
   * When the GM last went live to players with this session (the "Start playing" box, or the
   * Lectern's switch). Wrap up's first step, "End the live session", only counts for a session that
   * was live at some point. Not indexed; GM-only (player_view leaves it out, like startedAt).
   */
  liveAt?: number
  /**
   * Who was there: the ids of the player characters at the table (src/attendance.tsx). Unset means
   * nobody said, which counts as the whole party. Players see it with the recap (only characters
   * they can see).
   */
  present?: string[]
  /**
   * What the session held when play began (the pages already linked), so Wrap up can tell what came
   * up in play from what was only planned. `notes` is only on sessions started before there were two
   * notes boxes: the notes as they were at the start, so what was typed after it still counts as what
   * happened (src/sessions.ts, notesFromPlay). `datedWorld` says Start playing also gave the session
   * its date in the world, so taking the start back takes that back too. GM-only.
   */
  playStart?: { notes?: string; entityIds: string[]; datedWorld?: boolean }
  createdAt: number
}

export interface CheckItem {
  id: string
  text: string
  done: boolean
}

/**
 * A scene the GM expects, and (optionally) everything it needs, so "Start" at the Lectern sets it
 * all going at once: where it is, the read-aloud text, who's there, the music, a fight, something
 * to show the players and pages to reveal.
 */
export interface PrepScene extends CheckItem {
  placeId?: string
  readAloud?: string
  presentIds?: string[]
  soundIds?: string[]
  /** One of this session's planned encounters. */
  encounterId?: string
  /** Where it happens on a map: a pin, whose popup then offers to start this scene. */
  pinId?: string
  /** Put on players' screens when it starts: a page (revealed first) or a picture from the world's files. */
  show?: { kind: 'page'; entityId: string } | { kind: 'image'; assetId: string; /** What players see it called (blank: its page's name if they can see it, else "A picture"). */ title?: string }
  /** GM-only pages revealed to everyone when it starts. */
  revealIds?: string[]
  /** A saved table screen layout (gmScreen.screenLayouts) put up when it starts. */
  layoutId?: string
  /** Scene art (World.sceneArt) put up when it starts: a picture from the world's files. */
  art?: string
  /**
   * The scene's music: one looping sound or Syrinscape mood. Starting the scene stops the music that
   * was playing (other looping sounds) and plays this.
   */
  moodId?: string
}

/** The session prep sheet: how it opens, likely scenes, clues to drop and fights ready to run. */
export interface SessionPrep {
  strongStart: string
  scenes: PrepScene[]
  /** Secrets and clues the players might find this session; ticked once they do. */
  clues: CheckItem[]
  encounters: Encounter[]
  /**
   * The GM's own plans, typed into "Prep with Claude" before asking for suggestions: where the party
   * is heading next, and ideas they want in (new threads, quests, clues). Claude builds around them.
   * GM-only, like the rest of the prep (player_view sends sessions from a list of player-safe fields).
   */
  heading?: string
  ideas?: string
  /**
   * A trip planned on a map ("Plan a trip": tap the stops), waiting for Set out at the Lectern, where
   * it fills in the journey. Kept here rather than in the Lectern's state, which is saved as one piece
   * and can lose a change when another device rolls a die at the same moment.
   */
  trip?: PlannedTrip
}

/** A trip planned on a map: its stops, how far and how fast, and where it ends. */
export interface PlannedTrip {
  mapId: string
  /** Stops in order, the first where the party sets out from; a stop on a pin carries its name and page. */
  stops: { at: [number, number]; name?: string; entityId?: string }[]
  distance: number
  unit: string
  pace: string
  /** Where it ends: the last stop's name ("the road ahead" if it's not on a pin) and its place page. */
  to: string
  toId?: string
}

export const blankPrep = (): SessionPrep => ({ strongStart: '', scenes: [], clues: [], encounters: [] })

/** A fight planned ahead, loaded into the Lectern's initiative tracker in one click. */
export interface Encounter {
  id: string
  name: string
  notes: string
  foes: EncounterFoe[]
  /** Set once it's been loaded into the Lectern's fight. A fight never fought carries on to the next session. */
  fought?: boolean
}

export interface EncounterFoe {
  id: string
  name: string
  count: number
  hp?: number | null
  /** Hit points as dice ("2d8+4"), rolled for each one when the fight is loaded. Used instead of hp when set. */
  hpDice?: string
  ac?: string
  side: Combatant['side']
  /** The NPC page this foe comes from, if any. */
  entityId?: string
}

export interface Combatant {
  id: string
  name: string
  /** Initiative result; null until rolled or typed in. */
  init: number | null
  hp?: number | null
  maxHp?: number | null
  /** Temporary hit points: damage takes these first, and healing never adds to them. */
  tempHp?: number
  ac?: string
  side: 'pc' | 'ally' | 'foe'
  conditions: string[]
  entityId?: string
  /** Out of the fight (listed under "Down", skipped in the turn order) without being removed. */
  defeated?: boolean
  /**
   * "Show in players' order anyway": in the turn order players get although they can't see its token
   * (fightForPlayers in src/mapTokens.ts). The GM's own choice, kept here in the session's fight, which
   * no player is ever sent: never on a pin, and never in the turn order itself.
   */
  anyway?: boolean
  /**
   * Where the initiative number came from, after "Ask for initiative": rolled on the player's phone,
   * or real dice typed in (by the player or the GM). Cleared when the GM types or rolls it here.
   */
  initFrom?: 'phone' | 'real'
  /** The roll-call answer that set the number, so each answer fills it once and the GM can type over it. */
  initAnswer?: string
  /**
   * Old: where the combatant stood on a battle map, before tokens (src/mapTokens.ts). Never written
   * now: read once, when the GM opens that map, to put a token there instead (convertSpots).
   */
  spot?: { mapId: string; at: [number, number] }
}

export interface LecternState {
  /** The location the party is in right now. */
  sceneId?: string
  /** GM scene notes: read-aloud text, what's here, what happens next. */
  sceneText: string
  /** NPCs and others present in the scene. */
  presentIds: string[]
  /** The planned scene (from the prep) being played now, so "Next scene" knows where it is. */
  planSceneId?: string
  /**
   * The fight. `rule`: how initiative works in it (an id from src/initiativeRules.ts), once the GM has
   * picked one or started it; until then the campaign's game decides. `opening`: who has the first turn of
   * a fight started before everyone had a number, until the first Next (settleOpening in src/playing.ts).
   */
  combat: { round: number; activeId?: string; combatants: Combatant[]; rule?: string; opening?: string }
  /** The GM's rolls at the Lectern, newest first. `typed`: typed in from real dice. */
  rolls: { id: string; expr: string; total: number; detail: string; crit?: 'high' | 'low'; outcome?: string; typed?: boolean; at: number }[]
  /** Player characters' hit points stay on the tracker only (a scratch copy) instead of following their pages. */
  scratchHp?: boolean
  /**
   * What joined players see of this session in their Common Room while it's being run: the scene's
   * name (if its page is revealed), the turn order and the music. Unset means the usual: all of
   * that, with names, and the GM's own rolls kept private. noConditions keeps player characters'
   * conditions off players' phones (they're sent by default: only ready-made ones, only on player characters).
   */
  share?: { off?: boolean; hideNames?: boolean; noMusic?: boolean; rolls?: boolean; noConditions?: boolean; /** Players see how the journey is going (off unless the GM ticks it). */ journey?: boolean }
  /** The roll the GM last called for ("everyone roll Perception, DC 15") and the results so far. */
  rollCall?: RollCall
  /** Countdowns ("the bridge falls in 3 minutes"): endsAt while running, left (ms) while paused. Hidden ones aren't shown to players. */
  timers?: LecternTimer[]
  /** A journey under way: where to, how far, how fast, and each day on the road so far. */
  journey?: Journey
  /**
   * Who's speaking (src/speaking.tsx): someone in the scene whose face and name are on the table
   * screen and players' phones. Players get it through the live link only, as tableStateFor allows:
   * a page they can't see goes out as a shadow and the name the GM typed, never the page.
   */
  speaking?: Speaking
  /** What the GM said players call someone they haven't met ("the hooded woman"), by page id, so the next tap uses it again. */
  calledAs?: Record<string, string>
}

export interface Speaking {
  entityId: string
  /** What players see them called, for a page players can't see (blank: "Someone"). */
  calledAs?: string
  /** A line they say, typed by the GM. */
  line?: string
  at: number
}

export interface Journey {
  to: string
  /** The place page it goes to (a trip planned on a map): arriving moves the party there, so the map's party marker moves. */
  toId?: string
  /** A trip planned on a map: the map and the spot it ends on, so arriving moves the party marker there. */
  mapId?: string
  toAt?: [number, number]
  distance: number
  unit: string
  pace: string
  /** How far they've come, in the same unit. */
  travelled: number
  /** The random table rolled on for encounters, and the chance each day (1 in encounterChance). */
  encounterTableId?: string
  encounterChance?: number
  /** Rations left, if counted; each day on the road eats one per character. */
  rations?: number
  days: { n: number; date?: string; went: number; weather?: string; encounter?: string }[]
}

export interface RollCall {
  id: string
  /** What it's for: "Perception", "Dexterity save"… */
  label: string
  /** The dice before anyone's bonus, usually d20. */
  dice: string
  dc?: number
  /** under: a result at or under `dc` passes, and no bonus is added (Call of Cthulhu's d100). asIs: the dice are rolled as they stand, with no bonus (a pool). Absent: high is good, bonus added. */
  way?: 'under' | 'asIs'
  /** Players see the DC too. */
  showDc?: boolean
  /** Players don't see each other's results (only the GM does). */
  secret?: boolean
  /** Player characters asked (their page ids); empty means the whole party. */
  to: string[]
  at: number
  answers: RollAnswer[]
  /** "Ask for initiative": answers go straight into the fight's initiative numbers. */
  initiative?: boolean
}

export interface RollAnswer {
  id: string
  /** The character's page id (the GM's). */
  entityId?: string
  who: string
  expr: string
  total: number
  detail: string
  crit?: 'high' | 'low'
  outcome?: string
  /** Typed in from real dice (by the player, or by the GM for them). */
  typed?: boolean
  /** Rolled by the GM for them. */
  byGM?: boolean
}

export interface LecternTimer {
  id: string
  label: string
  endsAt?: number
  left?: number
  hidden?: boolean
}

export const blankLectern = (): LecternState => ({ sceneText: '', presentIds: [], combat: { round: 0, combatants: [] }, rolls: [] })

export interface Asset {
  id: string
  worldId: string
  name: string
  mime: string
  size: number
  blob: Blob
  tags: string[]
  visibility: Visibility
  createdAt: number
  /** Bumped when the file itself changes (e.g. a drawn map is re-rendered), so sync re-uploads it. */
  updatedAt?: number
  /** Of a players' copy with picture layers on it: what it was painted from (src/pictureLayers.ts), to know when it is out of date. The server never sends it on. */
  paintedFrom?: string
}

/**
 * The GM's own map packs (src/packs/): pictures they made or bought, used as map pieces next to the
 * drawn ones. A pack belongs to the GM's account, not to a world: it's stored online once (when signed
 * in) and switched on per world (GmScreen.mapPacks). Device copies live in packs, packPieces and packFiles.
 */
export interface MapPack {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  /** The account that owns it (its user id); unset while it's only on this device. */
  owner?: string
  /** Taken out of the pack list. Its pieces stay readable, so maps that use them never break. */
  deleted?: boolean
  /** Waiting to be sent to the cloud (made or changed while signed out or offline). */
  pending?: boolean
  /** Came with a backup, or is another GM's pack used on a shared world: read-only here. */
  borrowed?: boolean
  /** Comes with the app (the Warded Atlas pack), for everyone: read from its own web address, never changed here. */
  builtin?: boolean
}

/** What kind of map a pack piece is for: battle maps and dungeons, town maps, or world and region maps. */
export type PackScene = 'battle' | 'city' | 'world'

/** One version (picture) of a pack piece. */
export interface PackVersion {
  /** Size of the full picture in pixels. */
  w: number
  h: number
  /** 'webp' or 'png'. */
  ext: string
  /** Bytes, full picture plus preview. */
  bytes: number
  /**
   * For packs with a look for every map (imported from a pack index): which design this picture is
   * (0-7, what the version picker shows), its look, climate and condition. The map picks the
   * picture that matches it. Left out, each picture is a design of its own.
   */
  d?: number
  mode?: 'colour' | 'ink'
  biome?: string
  state?: string
  /** A wall or fence set's tile: which part of the wall it is (see src/packs/tiles.ts). */
  part?: string
}

export interface PackPiece {
  id: string
  packId: string
  label: string
  group: string
  scene: PackScene
  /** How big it is: on battle and town maps, in 5 ft squares across and down; on world maps, the width in squares of 30 px. */
  cols: number
  rows: number
  /** Gives off light in a VTT export (torches, braziers, fires). */
  light?: boolean
  /** How it's drawn: from above (centred), or side-on standing on its base (world maps' mountains and towns). Left out: side-on on world maps. */
  view?: 'top' | 'side'
  /** The conditions it comes in (intact, damaged, burned…), chosen when it's placed. */
  states?: string[]
  /**
   * Not a piece to place: a set of wall or fence tiles that join up square by square (the Walls
   * tool), or a floor texture to paint ground with (the Ground tool). Left out: a piece.
   */
  use?: 'wall' | 'fence' | 'ground'
  versions: PackVersion[]
  /** Goes up each time the pictures change; maps keep the rev they were made with until the GM swaps. */
  rev: number
  /** The versions of earlier revs, for maps still drawn with them. */
  older?: Record<number, PackVersion[]>
  /** The account the pictures are filed under online. */
  owner?: string
  /** Taken out of the pack: hidden from the picker, still drawn on maps that use it. */
  hidden?: boolean
  updatedAt: number
  /** Not yet sent to the cloud. */
  pending?: boolean
}

/** A picture of a pack piece kept on this device: `${pieceId}@${rev}/${version}/${kind}`. */
export interface PackFile {
  key: string
  pieceId: string
  blob: Blob
  /** Made on this device and not yet uploaded. */
  unsent?: boolean
}

/** A corkboard: pages and notes pinned up, with string between them. GM-only. */
export interface Board {
  id: string
  worldId: string
  name: string
  cards: BoardCard[]
  strings: BoardString[]
  createdAt: number
  updatedAt: number
}

export interface BoardCard {
  id: string
  x: number
  y: number
  /** A page on the board; otherwise a note card with text. */
  entityId?: string
  text?: string
  color?: string
}

export interface BoardString {
  id: string
  from: string
  to: string
  label?: string
}

/** A soundboard button: an uploaded file, or a Syrinscape mood or element. GM-only. */
export interface Sound {
  id: string
  worldId: string
  name: string
  source: 'file' | 'syrinscape'
  assetId?: string
  syrinscape?: { kind: 'mood' | 'element'; id: string }
  loop: boolean
  /** 0 to 1. */
  volume: number
  /** Buttons with the same group sit together, e.g. Ambience, Music, Effects. */
  group: string
  createdAt: number
}

/**
 * A few seconds of a recording in progress, kept on this device only. The pieces are joined into one
 * file when the GM presses Stop; if the app closed first, the session page offers to recover them.
 */
export interface RecordingChunk {
  id?: number
  recordingId: string
  sessionId: string
  worldId: string
  startedAt: number
  /** Order within the recording. */
  seq: number
  mime: string
  blob: Blob
  /** Bookmarks so far (each piece carries the latest list). */
  bookmarks: Bookmark[]
}

/** Something deleted on this device (not a page: those live in history), kept a while so it can be restored. */
export interface BinItem {
  id: string
  worldId: string
  at: number
  /**
   * "elsewhere": removed because it was deleted on another device (several things at once, maybe).
   * "conflict": another device's version of a session, board or the world's settings, kept when both
   * devices changed the same part at once and this device's version won (see `fields`).
   */
  kind: 'session' | 'campaign' | 'file' | 'board' | 'sound' | 'map' | 'pin' | 'elsewhere' | 'conflict' | 'reset'
  /** What to call it in the list, e.g. the session's title. */
  label: string
  /** The rows that were removed, by table, so restoring puts every one back. */
  rows: { table: 'campaigns' | 'sessions' | 'assets' | 'boards' | 'sounds' | 'maps' | 'pins' | 'worlds' | 'reputation'; rows: unknown[] }[]
  /** Set for "conflict": only these parts of the rows are put back on restore (the rest stays as it is now). */
  fields?: string[]
  /** A transcript's "conflict": only that recording's transcript (by its file id) goes back, onto the session as it is now. */
  transcript?: string
  /**
   * Links that pointed at what was deleted and were cleared (pins on other maps that led into a map,
   * characters who played in a campaign), so restoring puts them back.
   */
  relinks?: { table: 'pins' | 'entities'; field: 'childMapId' | 'campaignId'; value: string; ids: string[] }[]
}

/** How long the recently deleted bin keeps things. */
export const BIN_KEEP_FOR = 30 * 24 * 60 * 60_000

/** What was last synced for each row, so only real changes are uploaded. */
export interface SyncMeta {
  key: string
  worldId: string
  hash: string
  deleted?: boolean
  /**
   * Upload failed: tried again on the next few syncs (a file too large waits until it changes), and
   * named in every sync's note until it's up (src/cloud/sync.ts uploadTries). DOWNLOAD_FAILED (with
   * deleted, as there's no copy here) for a file that couldn't be downloaded: tried again each time the app opens.
   */
  failed?: string
  /** The row as last synced (without files), so edits made here and elsewhere can be merged. */
  base?: Record<string, unknown>
  /** A transcript's: the last copy that came inside an older version's session and was kept in Recently deleted, so it's kept once. */
  seen?: string
  /**
   * What makes every hit count once on several devices (src/cloud/ownSends.ts): the mark the session last came
   * with (which device's sends are in it), the number of this device's last send that is in `base`, and what
   * this device sent lately, written down before it is sent. Device-only, like the rest of a sync note.
   */
  sends?: Record<string, number>
  upto?: number
  own?: OwnSend[]
}

export const db = new Dexie('ttrpg-campaign-manager') as Dexie & {
  worlds: EntityTable<World, 'id'>
  campaigns: EntityTable<Campaign, 'id'>
  entities: EntityTable<Entity, 'id'>
  maps: EntityTable<WorldMap, 'id'>
  pins: EntityTable<Pin, 'id'>
  sessions: EntityTable<Session, 'id'>
  assets: EntityTable<Asset, 'id'>
  syncMeta: EntityTable<SyncMeta, 'key'>
  history: EntityTable<PageVersion, 'id'>
  boards: EntityTable<Board, 'id'>
  sounds: EntityTable<Sound, 'id'>
  bin: EntityTable<BinItem, 'id'>
  recordingChunks: EntityTable<RecordingChunk, 'id'>
  mapVersions: EntityTable<MapVersion, 'id'>
  reputation: EntityTable<Reputation, 'id'>
  packs: EntityTable<MapPack, 'id'>
  packPieces: EntityTable<PackPiece, 'id'>
  packFiles: EntityTable<PackFile, 'key'>
  startingPoints: EntityTable<StartingPoint, 'worldId'>
}

db.version(1).stores({
  worlds: 'id, name, updatedAt',
  campaigns: 'id, worldId',
  entities: 'id, worldId, [worldId+type], name, parentId, *tags',
  maps: 'id, worldId, locationId',
  pins: 'id, mapId, entityId',
  sessions: 'id, campaignId, number',
  assets: 'id, worldId',
})

// v2: pins and sessions carry their worldId (needed for sync), plus the sync bookkeeping table.
db.version(2)
  .stores({
    pins: 'id, mapId, entityId, worldId',
    sessions: 'id, campaignId, number, worldId',
    syncMeta: 'key, worldId',
  })
  .upgrade(async (tx) => {
    const mapWorld = new Map((await tx.table('maps').toArray()).map((m: WorldMap) => [m.id, m.worldId]))
    const campaignWorld = new Map((await tx.table('campaigns').toArray()).map((c: Campaign) => [c.id, c.worldId]))
    await tx.table('pins').toCollection().modify((p: Pin) => {
      p.worldId = mapWorld.get(p.mapId) ?? ''
    })
    await tx.table('sessions').toCollection().modify((s: Session) => {
      s.worldId = campaignWorld.get(s.campaignId) ?? ''
    })
  })

// v3: page history (device-only, never synced).
db.version(3).stores({
  history: 'id, entityId, worldId, at',
})

// v4: corkboards and soundboard buttons (both synced, both GM-only).
db.version(4).stores({
  boards: 'id, worldId',
  sounds: 'id, worldId',
})

// v5: the recently deleted bin for sessions, campaigns, files, maps, boards and sounds (device-only, never synced).
db.version(5).stores({
  bin: 'id, worldId, at',
})

// v6: recordings are saved a few seconds at a time while they run, so a crash loses almost nothing.
db.version(6).stores({
  recordingChunks: '++id, recordingId, sessionId',
})

// v7: deleted pages are found without reading every saved version of every page.
db.version(7).stores({
  history: 'id, entityId, worldId, at, [worldId+reason]',
})

// v8: who was there (Session.present) and a page's "reveal on" date (Entity.revealAt), neither
// indexed, so nothing to move; saved versions of drawn maps (device-only, never synced); and the
// party's reputation and each character's (synced; GM-only apart from what's marked for players).
// The two tables are new, so there is nothing in older versions to move over.
db.version(8).stores({
  mapVersions: 'id, mapId, worldId, at',
  reputation: 'id, worldId',
})

// v9: the GM's own map packs (src/packs/), which belong to the account rather than any one world:
// the packs, their pieces and the pictures kept on this device. All new, so nothing to move.
db.version(9).stores({
  packs: 'id',
  packPieces: 'id, packId',
  packFiles: 'key, pieceId',
})

// v10: one-shot starting points (src/oneShot.ts), one per world, device-only. A new table, so
// nothing to move.
db.version(10).stores({
  startingPoints: 'worldId',
})

// v11: a session's notes are two boxes, "Plan" (Session.notes, as before) and "What happened"
// (Session.happened, new and not indexed). Existing notes stay in Plan, with one exception: a
// session being played right now (started, not yet marked played) whose notes still begin with the
// copy kept at its start (playStart.notes). What was typed after the start is what happened tonight,
// so it moves to What happened and the Plan goes back to how it was at the start. Played sessions
// are left as they are. A session also notes when it last went live to players (Session.liveAt, not
// indexed either), for Wrap up's "End the live session" step.
//
// Version 11 changes no table and no index, and that matters: a browser will not bring a database
// up a version while any other tab still has it open, and a tab asleep in the background on a phone
// never lets go. When version 11 first went out as an ordinary step, the app sat on its opening
// page for good on phones with an older tab asleep. So a database that is still at version 10 is
// opened as it is, with no step up and nothing to wait for, and the one piece of tidying is done as
// an ordinary save once it is open (below). A new database, or one already at 11, is version 11.
// settleDbVersion() decides which, and src/main.tsx waits for it before anything reads the database.
//
// When version 12 comes with a real change to tables, declare 11 for everyone again (delete the
// "stay on ten" branch): by then every tab runs code that lets go of the database when it sleeps.
function splitNotesInPlay(s: Session) {
  const before = s.playStart?.notes
  if (!s.startedAt || s.playedAt || typeof before !== 'string' || typeof s.notes !== 'string' || !s.notes.startsWith(before)) return
  const tail = s.notes.slice(before.length).trim()
  const was = s.happened?.trim() ?? ''
  s.happened = [tail, was].filter(Boolean).join('\n\n')
  s.notes = before
  delete s.playStart!.notes
}

let stayOnTen = false
let settled: Promise<void> | undefined

/** The version the browser has saved for this database (Dexie's version × 10), if it will say. */
async function versionOnDisk(): Promise<number | undefined> {
  try {
    if (typeof indexedDB === 'undefined' || !indexedDB.databases) return undefined
    // Some browsers have been known never to answer this: don't wait long.
    const list = await Promise.race([indexedDB.databases(), new Promise<undefined>((done) => setTimeout(() => done(undefined), 1500))])
    return list?.find((d) => d.name === db.name)?.version
  } catch {
    return undefined
  }
}

/** Decides, once, whether this device's database stays at version 10 or is version 11. Call before the first read. */
export const settleDbVersion = () =>
  (settled ??= (async () => {
    stayOnTen = (await versionOnDisk()) === 100
    if (stayOnTen) return
    db.version(11)
      .stores({})
      .upgrade((tx) => tx.table('sessions').toCollection().modify(splitNotesInPlay))
  })())

// The tidying of version 11, for a database left at version 10: an ordinary save, each time it opens
// (it finds nothing to do the second time).
db.on('ready', (vip) => {
  if (!stayOnTen) return
  return (vip as typeof db).sessions
    .toCollection()
    .modify(splitNotesInPlay)
    .then(
      () => {},
      () => {},
    )
})

// Loose threads became quests (December 2026). Every page saved on this device is turned into one on
// the way in (asQuest), and any still here from before are turned over each time the database opens,
// as an ordinary save (it finds nothing the second time). No new version: see version 11 above.
// A middleware rather than a table hook: declaring version 11 (settleDbVersion) makes the tables
// again, and a hook on the old ones would be lost with them.
// Reads are turned over too, so a thread written by a tab still on an older version (it shares this
// database and has no such middleware) or left behind by a ready pass that failed is a quest to every
// screen. The history of a page (deleted pages included) keeps a whole copy of it, so that is turned
// over the same way.
const turned = (v: unknown) => {
  if (!needsQuest(v)) return v
  const e = { ...(v as Parameters<typeof asQuest>[0]) }
  asQuest(e)
  return e
}
const turnedVersion = (v: unknown) => {
  const e = v && typeof v === 'object' ? (v as { entity?: unknown }).entity : undefined
  return needsQuest(e) ? { ...(v as object), entity: turned(e) } : v
}
db.use({
  stack: 'dbcore',
  name: 'ThreadsAreQuests',
  create: (down) => ({
    ...down,
    table: (name) => {
      const table = down.table(name)
      const fix = name === 'entities' ? turned : name === 'history' ? turnedVersion : undefined
      if (!fix) return table
      return {
        ...table,
        mutate: (req) => {
          if (name !== 'entities' || (req.type !== 'add' && req.type !== 'put') || !req.values.some(needsQuest)) return table.mutate(req)
          return table.mutate({ ...req, values: req.values.map(turned) })
        },
        get: (req) => table.get(req).then(fix),
        getMany: (req) => table.getMany(req).then((rows) => rows.map(fix)),
        query: (req) => table.query(req).then((res) => (req.values ? { ...res, result: res.result.map(fix) } : res)),
      }
    },
  }),
})
db.on('ready', (vip) => {
  const d = vip as typeof db
  return d.worlds
    .toCollection()
    .primaryKeys()
    .then((ids) => (ids.length ? d.entities.where('[worldId+type]').anyOf(ids.flatMap((id) => [[id, OLD_THREAD], [id, 'quest']])).filter(needsQuest).modify((e) => void asQuest(e as Parameters<typeof asQuest>[0])) : 0))
    .then(
      () => {},
      () => {},
    )
})

// A tab that is put to sleep lets go of the database first, so it can never hold up a newer tab's
// update of it. The next read after waking opens it again.
if (typeof document !== 'undefined') {
  document.addEventListener('freeze', () => db.close({ disableAutoOpen: false }))
}

// Another tab is bringing the database up a version: let go at once, then load the new app here too,
// now if this tab is being looked at, or when it next is. (Without this the tab would carry on with
// old code over a newer database and show an error.) Not more than once in ten seconds, so two tabs
// can never send each other round in circles.
db.on('versionchange', () => {
  db.close({ disableAutoOpen: false })
  if (typeof document === 'undefined') return
  const reload = () => {
    try {
      const last = Number(sessionStorage.getItem('atlas.versionReload') ?? 0)
      if (Date.now() - last < 10_000) return
      sessionStorage.setItem('atlas.versionReload', String(Date.now()))
    } catch {
      // No session storage: reload anyway.
    }
    window.location.reload()
  }
  if (document.visibilityState === 'visible') reload()
  else document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && reload())
})

// The bin is cleared of anything over a month old soon after the app opens, not only when it's
// looked at, so deleting a big recording to make room does give the space back in time.
db.on('ready', () => {
  setTimeout(() => db.bin.where('at').below(Date.now() - BIN_KEEP_FOR).delete().catch(() => {}), 5000)
})

export const newId = () => crypto.randomUUID()

/** Versions kept per page; older ones are dropped. */
const HISTORY_PER_PAGE = 40

/** Keeps a copy of a page as it was, so it can be restored later. */
export async function keepVersion(entity: Entity, reason: PageVersion['reason'], relinks?: PageRelink[]) {
  const v: PageVersion = { id: newId(), entityId: entity.id, worldId: entity.worldId, at: Date.now(), reason, entity, ...(relinks?.length ? { relinks } : {}) }
  await db.history.add(v)
  const old = await db.history.where({ entityId: entity.id }).sortBy('at')
  if (old.length > HISTORY_PER_PAGE) await db.history.bulkDelete(old.slice(0, old.length - HISTORY_PER_PAGE).map((v) => v.id))
  return v
}

/** Saves a page, keeping the version it replaces. */
export async function saveEntity(next: Entity) {
  const before = await db.entities.get(next.id)
  if (before && JSON.stringify(before) !== JSON.stringify(next)) await keepVersion(before, 'edit')
  await db.entities.put(next)
}

/** Changes one thing on a page from a button, starting from the page as it is saved now (the copy on screen can be a moment old), keeping the version it replaces. */
export async function changeEntity(id: string, change: (now: Entity) => Entity) {
  await db.transaction('rw', db.entities, db.history, async () => {
    const now = await db.entities.get(id)
    if (now) await saveEntity({ ...change(now), updatedAt: Date.now() })
  })
}

export function blankEntity(worldId: string, type: EntityType, name = ''): Entity {
  const now = Date.now()
  return {
    id: newId(),
    worldId,
    type,
    name,
    summary: '',
    body: '',
    gmNotes: '',
    visibility: 'gm',
    tags: [],
    fields: [],
    createdAt: now,
    updatedAt: now,
    ...(type === 'event' ? { eventEra: 'pre' as const, eventOrder: now } : {}),
    ...(type === 'quest' ? { questStatus: 'open' as const } : {}),
    ...(type === 'table' ? { entries: [] } : {}),
  }
}

/**
 * A fresh page that keeps only what a template should hand on: the wording and the shape. Anything
 * tied to one particular page or to play (links to other pages, how full a clock is, who carries it,
 * dates, a player's own text) is left out, and clocks start empty with ids of their own.
 */
export function templateOf(t: Entity): Entity {
  const c = structuredClone(t)
  const keep = <K extends keyof Entity>(...keys: K[]) => Object.fromEntries(keys.filter((k) => c[k] !== undefined).map((k) => [k, c[k]])) as Partial<Entity>
  return {
    ...blankEntity(c.worldId, c.type, c.name),
    ...keep('customType', 'summary', 'body', 'gmNotes', 'tags', 'gmTags', 'fields', 'entries', 'tableDie', 'tableOnce', 'playersRoll', 'imageId', 'quantity', 'eventEra', 'eventAge', 'threadUrgency'),
    ...(c.clocks?.length ? { clocks: c.clocks.map((k) => ({ ...k, id: newId(), filled: 0 })) } : {}),
  }
}

/** A new page that starts as a copy of a template. A prompt in the template's summary stays a prompt (PAGES-43). */
export function fromTemplate(t: Entity, name: string): Entity {
  const e = { ...templateOf(t), name }
  return isSummaryPrompt(e.summary) ? { ...e, summary: '' } : e
}

export async function deleteWorld(worldId: string) {
  await db.transaction('rw', [db.worlds, db.campaigns, db.entities, db.maps, db.pins, db.sessions, db.assets, db.syncMeta, db.history, db.boards, db.sounds, db.bin, db.recordingChunks, db.mapVersions, db.reputation, db.startingPoints], async () => {
    await db.startingPoints.delete(worldId)
    await db.history.where({ worldId }).delete()
    await db.mapVersions.where({ worldId }).delete()
    await db.reputation.where({ worldId }).delete()
    await db.bin.where({ worldId }).delete()
    await db.recordingChunks.filter((c) => c.worldId === worldId).delete()
    await db.boards.where({ worldId }).delete()
    await db.sounds.where({ worldId }).delete()
    await db.sessions.where({ worldId }).delete()
    await db.pins.where({ worldId }).delete()
    // Transcripts' sync notes are filed apart (src/cloud/transcriptRows.ts).
    await db.syncMeta.where('worldId').anyOf(worldId, transcriptWorld(worldId)).delete()
    await db.maps.where({ worldId }).delete()
    await db.campaigns.where({ worldId }).delete()
    await db.entities.where({ worldId }).delete()
    await db.assets.where({ worldId }).delete()
    await db.worlds.delete(worldId)
  })
}

/** What deleting a page would unlink: places (or pages) inside it, items it carries, map pins and maps that show it. */
export async function whatDeleteUnlinks(id: string) {
  const inside = await db.entities.where({ parentId: id }).toArray()
  const carried = await db.entities.filter((x) => x.heldBy === id).primaryKeys()
  const pins = await db.pins.where({ entityId: id }).primaryKeys()
  const maps = await db.maps.where({ locationId: id }).primaryKeys()
  const relinks: PageRelink[] = [
    { table: 'entities' as const, field: 'parentId' as const, ids: inside.map((e) => e.id) },
    { table: 'entities' as const, field: 'heldBy' as const, ids: carried },
    { table: 'pins' as const, field: 'entityId' as const, ids: pins },
    { table: 'maps' as const, field: 'locationId' as const, ids: maps },
  ].filter((l) => l.ids.length)
  return { inside, carried: carried.length, pins: pins.length, maps: maps.length, relinks }
}

/**
 * Deletes a page. Links to it are cleared (pages inside or under it move up a level, items it carried
 * belong to no one, pins and maps stop pointing at it) and remembered with the deleted version,
 * so restoring it (restoreDeletedPage) puts them back.
 */
export async function deleteEntity(id: string) {
  return db.transaction('rw', [db.entities, db.pins, db.maps, db.history], async () => {
    const e = await db.entities.get(id)
    const { inside, relinks } = await whatDeleteUnlinks(id)
    // Pages under it move up to the page above it when that can hold them (a sub-faction to the
    // faction above, a district to the city), else to the top of their list.
    const byId = new Map(e ? (await db.entities.where({ worldId: e.worldId }).toArray()).map((x) => [x.id, x]) : [])
    const to: Record<string, string> = {}
    for (const x of inside) {
      const home = newHome(x, e?.parentId, byId, id)
      if (home) to[x.id] = home
    }
    const parents = relinks.find((l) => l.field === 'parentId')
    if (parents && Object.keys(to).length) parents.to = to
    const v = e ? await keepVersion(e, 'deleted', relinks) : undefined
    await db.entities.filter((x) => x.heldBy === id).modify({ heldBy: undefined })
    await db.pins.where({ entityId: id }).modify({ entityId: undefined })
    await db.maps.where({ locationId: id }).modify({ locationId: undefined })
    await db.entities.where({ parentId: id }).modify((x) => {
      x.parentId = to[x.id]
    })
    await db.entities.delete(id)
    return v
  })
}

/**
 * Brings a deleted page back from its deleted version, and puts back the links to it that are
 * still empty (a place moved somewhere else since stays where it is now). A page that used to be
 * under it but that it now sits under (moved there since) stays where it is, so nothing loops.
 */
export async function restoreDeletedPage(v: PageVersion) {
  await db.transaction('rw', [db.entities, db.pins, db.maps], async () => {
    const back = { ...v.entity, updatedAt: Date.now() }
    await db.entities.put(back)
    const byId = new Map((await db.entities.where({ worldId: back.worldId }).toArray()).map((x) => [x.id, x]))
    const over = new Set(above(back, byId).map((x) => x.id))
    for (const l of v.relinks ?? []) {
      const table = db[l.table] as unknown as Table<Record<string, unknown>, string>
      await table
        .where(':id')
        .anyOf(l.ids)
        // Still where deleting it left them (cleared, or moved up a level).
        .filter((x) => !x[l.field] || (!!l.to && x[l.field] === l.to[x.id as string]))
        .filter((x) => l.field !== 'parentId' || !over.has(x.id as string))
        .modify({ [l.field]: v.entityId, ...(l.table === 'entities' ? { updatedAt: Date.now() } : {}) })
    }
  })
}
