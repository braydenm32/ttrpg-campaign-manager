/**
 * World settings, as a list: its sections (the cards on a phone, the list down the left on a
 * laptop) and a small index of the settings in them, each with the words someone might type for
 * it and the address that opens its section and scrolls to it (?at=<at> finds `id="settings-<at>"`).
 * "Find a setting" on World settings searches it; the app's Ctrl K search can list it too.
 * Plain data, no React, so anything can read it.
 */
import { sameLetters } from './text'

export type SettingsTab = 'features' | 'world' | 'sheets' | 'players' | 'account' | 'device' | 'data' | 'advanced' | 'about'

export interface SettingsSection {
  id: SettingsTab
  label: string
  /** One line on what is in it (the card on a phone). */
  blurb: string
  /** The heading it sits under in the laptop's list. */
  group: 'world' | 'you' | 'safe' | 'about'
  /** Its name and line in a world with no game, where they differ (the owner's 6a: readers, not players). */
  buildLabel?: string
  buildBlurb?: string
}

/** A section as a world names it: in its worldbuilding words in a world with no game. */
export const sectionAs = (s: SettingsSection, building: boolean) => (building ? { ...s, label: s.buildLabel ?? s.label, blurb: s.buildBlurb ?? s.blurb } : s)

export const SETTINGS_SECTIONS: SettingsSection[] = [
  { id: 'features', label: 'Features', blurb: 'The big tools, each with what it does: switch game tools and AI tools on or off, and set up the rest.', group: 'world' },
  { id: 'world', label: 'The world', blurb: 'Name, description, cover picture and colour, game system.', group: 'world' },
  { id: 'sheets', label: 'Sheets and pages', blurb: 'What a sheet holds, conditions in a fight, your own kinds of page and templates.', group: 'world', buildBlurb: 'What a sheet holds, your own page types and templates.' },
  { id: 'players', label: 'Players and sharing', blurb: 'Cloud sync, invites, the wiki link and who plays whom.', group: 'world', buildLabel: 'Readers and sharing', buildBlurb: 'Cloud sync, invites and the wiki link.' },
  { id: 'account', label: 'Account', blurb: 'Who is signed in, your cloud space, signing out.', group: 'you' },
  { id: 'device', label: 'This device', blurb: 'Dark or light look, help tips, Discord, AI keys and voice.', group: 'you' },
  { id: 'data', label: 'Data and backups', blurb: 'Download the whole world, save it as one web page, import pages and sheets, Recently deleted.', group: 'safe' },
  { id: 'advanced', label: 'Advanced', blurb: 'One-shot reset and your own map pieces.', group: 'safe', buildBlurb: 'Your own map pieces.' },
  { id: 'about', label: 'About', blurb: 'The app, its privacy policy and terms.', group: 'about' },
]

export const SETTINGS_GROUPS: { id: SettingsSection['group']; label?: string }[] = [
  { id: 'world', label: 'This world' },
  { id: 'you', label: 'You' },
  { id: 'safe', label: 'Keeping it safe' },
  { id: 'about' },
]

export interface SettingEntry {
  id: string
  label: string
  /** Other words someone might type for it. */
  words: string
  /** The section it is in; undefined for one kept elsewhere (the calendar is on Date and time). */
  tab?: SettingsTab
  /** The part to scroll to: `id="settings-<at>"`. */
  at?: string
  /** The address inside the world, as nav.ts writes them (`settings?tab=device&at=theme`). */
  to: string
  /** Only in a world with game tools (left out of a worldbuilding world). */
  game?: boolean
  /** Only in a copy of an example world, where it is on the page (FIRSTRUN-14: the small sample has no reset). */
  example?: boolean
}

const entry = (id: string, label: string, words: string, tab: SettingsTab | undefined, at?: string, game?: boolean): SettingEntry => ({
  id,
  label,
  words,
  tab,
  at,
  to: tab ? `settings?tab=${tab}${at ? `&at=${at}` : ''}` : '',
  ...(game ? { game } : {}),
})

export const SETTINGS_INDEX: SettingEntry[] = [
  // Features
  entry('game', 'Game tools on or off', 'hide game tools worldbuilding session quests clocks table campaign building', 'features', 'game'),
  entry('ai', 'AI tools on or off', 'hide ai tools artificial intelligence claude archivist transcription recap no ai', 'features', 'ai'),
  entry('players-ask', 'Players ask the Archivist', 'archivist players ask questions ai claude cap spend', 'features', 'players-ask'),
  entry('master-pin', 'Touchscreen PIN (table screen)', 'master screen pin gm corner lock touchscreen usable with a touchscreen table screen tv code password digits', 'features', 'master-pin', true),
  entry('features', 'Stories, hexcrawl, soundboard, Look it up', 'stories story writer hexcrawl hexes soundboard syrinscape music look it up rules srd map packs features tools', 'features'),
  // The world
  entry('name', 'World name and description', 'name rename title description', 'world', 'name'),
  entry('game-system', 'Game system', 'game system d&d 5e daggerheart pathfinder rules default', 'world', 'game-system'),
  entry('cover', 'Cover picture and colour', 'cover picture image colour color look book shelf', 'world', 'cover'),
  entry('arms', 'Coats of arms: hatched ink or flat colour', 'coat of arms heraldry shield crest badge hatched ink flat colour color classic rules anything goes tincture', 'world', 'arms'),
  { id: 'calendar', label: 'Calendar', words: 'calendar months weekdays seasons moons holidays date', to: 'date?calendar=edit' },
  // Sheets and pages
  entry('kinds', 'Kinds of page', 'kinds of page page types custom types own types beasts beast families family house ready-made', 'sheets', 'kinds'),
  entry('sheets', 'Sheet setup', 'sheet setup character sheet stats fields details party card pick-list tick box', 'sheets', 'sheets'),
  entry('conditions', 'Conditions', 'conditions status effects poisoned prone fight combat', 'sheets', 'conditions', true),
  entry('templates', 'Templates', 'templates starting point new page', 'sheets', 'templates'),
  // Players and sharing
  entry('sync', 'Cloud sync', 'cloud sync devices backup online sign in', 'players', 'sync'),
  entry('invites', 'Invite players', 'invite players link join claims who plays whom characters', 'players', 'invites'),
  entry('wiki-link', 'Public wiki link', 'wiki link public share read-only readers', 'players', 'wiki-link'),
  entry('co-gm', 'Co-GMs', 'co-gm cogm second gm another gm share edit', 'players', 'co-gm'),
  // Account
  entry('account', 'Your account', 'account sign in sign out log out email password delete my account', 'account', 'account'),
  entry('cloud-space', 'Cloud space', 'cloud space storage used files full megabytes', 'account', 'account'),
  entry('keys-in-account', 'Save my keys to my account', 'ai keys account save keys every device', 'device', 'ai-keys'),
  // This device
  entry('theme', 'Dark or light look', 'theme dark light look candlelit parchment colours appearance', 'device', 'theme'),
  entry('help-tips', 'Help tips', 'help tips ? question marks hints', 'device', 'theme'),
  entry('space-here', 'Room on this device', 'storage space device room persistent', 'device', 'device-space'),
  entry('discord', 'Discord posts', 'discord webhook channel post recaps session dates', 'device', 'discord', true),
  entry('ai-keys', 'AI keys', 'ai keys anthropic claude assemblyai api key transcription recaps', 'device', 'ai-keys'),
  entry('voice', 'Voice for reading aloud', 'voice read aloud speech speak', 'device', 'voice'),
  // Data and backups
  entry('backup', 'Backups', 'backup download export save copy json', 'data', 'backup'),
  entry('one-file', 'Save the world as one web page', 'one web page html wiki file export offline publish', 'data', 'one-file'),
  entry('import', 'Import pages and character sheets', 'import character sheet d&d beyond foundry kanka markdown world anvil', 'data', 'import'),
  entry('update-notes', 'Update from Obsidian', 'obsidian vault markdown notes update re-import', 'data', 'update-notes'),
  entry('deleted', 'Recently deleted', 'recently deleted bin trash restore undelete', 'data', 'deleted'),
  { ...entry('example', 'Reset the example world', 'example world reset new', 'data', 'example'), example: true },
  entry('delete-world', 'Delete this world', 'delete world remove danger zone', 'data', 'delete-world'),
  // Advanced
  entry('oneshot', 'One-shot reset', 'one-shot oneshot reset starting point run again convention', 'advanced', 'oneshot', true),
  entry('packs', 'Map pieces for this world', 'map pieces packs your own pictures tokens', 'advanced', 'packs'),
  // About
  entry('about', 'About, privacy and terms', 'about privacy policy terms version guide', 'about'),
]

/** Which section holds each part an ?at= address points at (anything else is on The world). */
export const AT_TAB: Record<string, SettingsTab> = Object.fromEntries(SETTINGS_INDEX.flatMap((e) => (e.tab && e.at ? [[e.at, e.tab]] : [])))

/**
 * The words typed, each of which must begin a word of the text (either apostrophe, a hyphen or a
 * space: `sameLetters`), never letters inside one (FRAME-7: “layers” found Players, “ale” Calendar).
 */
const words = (q: string) => sameLetters(q).split(/\s+/).filter(Boolean)
const escape = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const has = (text: string, q: string[]) => {
  const t = sameLetters(text)
  return q.every((w) => new RegExp(`(^|[^\\p{L}\\p{N}])${escape(w)}`, 'u').test(t))
}

/** The settings that match what was typed (nothing for nothing typed). */
export function findSettings(query: string, opts: { building?: boolean; example?: boolean } = {}): SettingEntry[] {
  const q = words(query)
  if (!q.length) return []
  // Its own name and words only: "backup" shouldn't list everything in Data and backups.
  return SETTINGS_INDEX.filter((e) => !(opts.building && e.game) && !(e.example && !opts.example) && has(`${e.label} ${e.words}`, q))
}

/** Whether a section has what was typed, in its name, its line or one of its settings. */
export function sectionMatches(id: SettingsTab | 'calendar', query: string, opts: { building?: boolean; example?: boolean } = {}) {
  const q = words(query)
  if (!q.length) return true
  const s = SETTINGS_SECTIONS.find((x) => x.id === id)
  if (s && has(`${s.label} ${s.blurb}`, q)) return true
  return findSettings(query, opts).some((e) => (id === 'calendar' ? e.id === 'calendar' : e.tab === id))
}
