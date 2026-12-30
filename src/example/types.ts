import type { Arms } from '../arms/model'
import type { LineKind } from '../db'
import type { CalDate, Clock, Combatant, Entity, EntityType, LifeStatus, Safety, SheetField, WorldCalendar } from '../db'
import type { Drawing } from '../mapDrawing'

/**
 * The example world is written as plain data: every page and session has a short `key`, and
 * pages point at each other by key. The loader swaps keys for real ids and draws the pictures.
 * Inside text, link pages the usual way, by name: [[Cinderford]].
 */

/** A picture drawn when the world loads (see art/). */
export type ArtKey = string

/**
 * Kinds of page a file can name as its `type` beside the app's own: a story and its chapters (the
 * Stories screen, src/story.ts), and the two ready-made kinds a world can add (src/beasts.ts,
 * src/families.ts). In the app all four are pages of type 'custom'.
 */
export type ExKind = 'story' | 'chapter' | 'beast' | 'family'

export interface ExPage {
  key: string
  type: EntityType
  /** Set when the file's type is one of ExKind (then `type` is 'custom'). */
  kind?: ExKind
  name: string
  summary?: string
  /** Markdown. :::gm … ::: for GM secrets, :::for Name … ::: for one character's player. */
  body?: string
  gmNotes?: string
  /** Revealed to every player. Pages are GM only unless this is true. */
  players?: boolean
  /** The page this one sits inside (a town in a region, an NPC in a tavern). */
  parent?: string
  tags?: string[]
  gmTags?: string[]
  /**
   * Details. Where the world's sheet for this kind of page says a detail is a link or a date, the
   * reader fills in `to` (the linked page's key, not yet an id) and `when` (months counting from 1,
   * as on events); the loader swaps them for the real id and the app's own month count.
   */
  fields?: Entity['fields']
  aliases?: string[]
  /** A silhouette or other drawing for the page's picture. */
  image?: ArtKey
  /** A coat of arms, as the maker keeps one (src/arms/model.ts). */
  arms?: Arms
  status?: LifeStatus
  statusKnown?: boolean
  relations?: { to: string; kind: string; note?: string; known?: boolean }[]
  clocks?: Omit<Clock, 'id'>[]
  /** Events: the age of history (an ExAge key), or `campaign` for something that happens in play. */
  age?: string | 'campaign'
  /** Events: the date on the world calendar. Months count from 1 here (1 = Hollowfrost, 9 = Ashfall). */
  when?: CalDate
  /** Events that lasted a while: the day they ended. */
  until?: CalDate
  /** Events: when, in words ("0 AW", "the night of the Battle of Cinders"). */
  date?: string
  /** Events: order within their section, smallest first. Defaults to the order written. Chapters: their place in the story. */
  order?: number
  /** Quests: the stage (open is a hook). */
  questStatus?: Entity['questStatus']
  threadUrgency?: Entity['threadUrgency']
  /** Quests: the session number that raised it, and the one it ended in. */
  raisedIn?: number
  tiedOffIn?: number
  /** Quests: the steps to finish it that players know, one line each, and the GM's own (Entity.objectives). */
  steps?: string[]
  gmSteps?: string[]
  /** Quests: what players know is on offer, one line each, and what only the GM knows (Entity.rewards). Coins in the words go to the purse. */
  rewards?: string[]
  gmRewards?: string[]
  /** Chapters: the session number it draws on, which only the writer sees (gmScreen.storyNotes). */
  session?: number
  /** Random tables: one entry per line. */
  entries?: string[]
  /** Items: a page key or 'party'. */
  heldBy?: string
  quantity?: number
  /** Shops: players who joined the world can buy what it holds themselves ("Players can buy here"). */
  shopOpen?: boolean
  /** Player characters: their wants and hooks that players know, one line each (Entity.hooks). */
  hooks?: string[]
  /** Player characters: the GM's own wants and hooks for them, which players never get (gmScreen.hooks). */
  gmHooks?: string[]
  template?: boolean
}

export interface ExAge {
  key: string
  name: string
  span?: string
  summary?: string
}

export interface ExFoe {
  name: string
  count: number
  hp?: number
  ac?: string
  side: Combatant['side']
  page?: string
}

/**
 * A planned scene: its line in the plan, and its scene card (what "Start" at the Lectern puts on
 * screen). Pages are by key; the fight is one of the session's encounters, by name.
 */
export interface ExScene {
  text: string
  /** The place it happens. */
  where?: string
  /** Who's there. */
  who?: string[]
  /** Read-aloud text, one paragraph per line. */
  readAloud?: string
  fight?: string
  /** A page put on players' screens (revealing it first if it's GM only). */
  show?: string
  /** GM-only pages revealed to everyone when it starts. */
  reveal?: string[]
}

export interface ExSession {
  number: number
  title: string
  /** Revealed to players (sessions already played). */
  players?: boolean
  /** Months count from 1 here, as on events. */
  worldDate?: CalDate
  /** The GM's plan for the session (Markdown): the file's main text. Shown under "Plan". */
  notes: string
  /** The GM's notes on what happened (Markdown), for a session already played: the "== What happened ==" part. */
  happened?: string
  recap?: string
  /** Pages involved. */
  pages?: string[]
  prep?: {
    strongStart: string
    scenes: ExScene[]
    clues: string[]
    encounters: { name: string; notes: string; foes: ExFoe[] }[]
  }
  lectern?: { scene?: string; sceneText: string; present?: string[] }
}

export interface ExWorld {
  name: string
  description: string
  system: string
  color?: string
  cover?: ArtKey
  calendar: WorldCalendar
  ages: ExAge[]
  safety?: Safety
  partyCoin?: { name: string; amount: number }[]
  /**
   * The sheet for each kind of page (a page type, or `beast` or `family`): which details are links, dates, pick-lists, tick
   * boxes or headings. Private to the world's owner, like any sheet.
   */
  sheets?: Record<string, SheetField[]>
  /** The campaign its sessions belong to. A world without one is a setting only: a worldbuilding world, with no game tools. */
  campaign?: { name: string; description: string }
  /** A starter kit (worlds/kit-*): its line and what is in it for the chooser, and the names its “Make it yours” card offers to change. */
  kit?: ExKit
}

/** What surprise names a kit's name is dealt from (src/kit/kitNames.ts). */
export type KitSurprise = 'person' | 'place' | 'inn' | 'ship' | 'faction' | 'ruin'
export const KIT_SURPRISES: KitSurprise[] = ['person', 'place', 'inn', 'ship', 'faction', 'ruin']

export interface ExKit {
  /** One line on the chooser's card. */
  line: string
  /** What is in it, in a few words, on the chooser's card. */
  holds: string
  /** The names the card offers to change, in order: the page (by key), what it is, and one line on its role. */
  names: { page: string; what: string; role: string; surprise?: KitSurprise }[]
}

/** A pin on an example map. */
export interface ExMapPin {
  /** The page it opens. Pins to GM-only pages (or on GM-only maps) are GM-only. */
  page: string
  /** Where it sits, in map pixels from the top left. */
  at: [number, number]
  /** The id of a piece in the drawing: the piece itself becomes the pin (a linked piece), instead of a marker. */
  piece?: string
  /** The key of another example map this pin leads into. */
  map?: string
  label?: string
  note?: string
  /** Kept from players (Private in a worldbuilding world) even though its page and its map are not: a secret spot for a public page. */
  secret?: boolean
  /** Drawn along these points (map pixels from the top left) instead of as a marker: a road, a river, a border. */
  line?: { kind: LineKind; points: [number, number][] }
  /** Drawn as a realm with this outline (map pixels from the top left) instead of as a marker. */
  realm?: { points: [number, number][]; colour?: string }
  /** The layer it sits on ("Roads", "Realms", "Towns"). */
  layer?: string
  /**
   * Maps through time: the date it appears on the map, and its last date on it, written like
   * "2981", "Frostcall 2981" or "14 Frostcall 2981" (the world's own month names). Without them it
   * has always been there and still is.
   */
  from?: string
  until?: string
  /** A realm's or a line's shape from later dates on (its own `points` are how it starts). */
  then?: { from: string; points: [number, number][] }[]
}

/**
 * A token standing on an example map (a battle map ready to play): an ordinary token pin when the world
 * loads, named as players may see it by the app's own rule (src/mapTokens.ts newToken), never by words
 * written here for a page.
 */
export interface ExToken {
  /** Whose token it is: a page by key (a player character, an NPC). */
  page?: string
  /** A token for no page (a glass-spider): the name players see under it. Only without `page`. */
  name?: string
  side: 'pc' | 'ally' | 'foe'
  /** Where it stands, in map pixels from the top left; it goes to the middle of that square. */
  at: [number, number]
}

/** A map drawn in the classic style when the world loads, kept editable in the map builder. */
export interface ExMap {
  key: string
  name: string
  width: number
  height: number
  /** Builds the drawing. The same every time: pieces carry fixed seeds. */
  drawing: () => Drawing
  /** Revealed to players. Maps are GM only unless this is true. */
  players?: boolean
  /** The page this is a map of, so that page (and pins to it) can open it. */
  location?: string
  /** The owner's own list of this map's layers, in order; `hidden` ones start switched off on their screens. Without it, layers come in the order their pins do. */
  layers?: { name: string; hidden?: boolean }[]
  pins: ExMapPin[]
  /** Tokens standing on the map, ready for a fight. */
  tokens?: ExToken[]
  /**
   * Party's view: the fog is on, everything covered, and it uncovers itself where the player
   * characters' tokens can see (worked out on the GM's device when the map is opened, src/partySight.ts).
   */
  partyView?: boolean
}

export interface ExampleContent {
  world: ExWorld
  pages: ExPage[]
  sessions: ExSession[]
  maps?: ExMap[]
}
