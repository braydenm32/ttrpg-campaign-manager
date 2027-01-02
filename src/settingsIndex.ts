/**
 * World settings, as a list: its sections (the cards on a phone, the list down the left on a
 * laptop) and a small index of the settings in them, each with the words someone might type for
 * it and the address that opens its section and scrolls to it (?at=<at> finds `id="settings-<at>"`).
 * "Find a setting" on World settings searches it; the app's Ctrl K search can list it too.
 * Plain data, no React, so anything can read it.
 */
import { readsBeyond } from './appKind'
import { folded, matches, rankOf, readQuery } from './finder'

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
  { id: 'world', label: 'The world', blurb: 'Name, description, cover picture and colour, its look, game system.', group: 'world' },
  { id: 'sheets', label: 'Sheets and pages', blurb: 'What a sheet holds, conditions in a fight, your own kinds of page and templates.', group: 'world', buildBlurb: 'What a sheet holds, your own kinds of page and templates.' },
  { id: 'players', label: 'Players and sharing', blurb: 'Cloud sync, invites, the wiki link and who plays whom.', group: 'world', buildLabel: 'Readers and sharing', buildBlurb: 'Cloud sync, invites and the wiki link.' },
  { id: 'account', label: 'Account', blurb: 'Who is signed in, your cloud space, signing out.', group: 'you' },
  { id: 'device', label: 'This device', blurb: 'Dark or light look, text size, help tips, Discord, AI keys and voice.', group: 'you' },
  { id: 'data', label: 'Data and backups', blurb: 'Download the whole world, save it as one web page, import pages and sheets, Recently deleted.', group: 'safe' },
  { id: 'advanced', label: 'Advanced', blurb: 'One-shot reset and your own map pieces.', group: 'safe', buildBlurb: 'Your own map pieces.' },
  { id: 'about', label: 'About', blurb: 'The app’s version, reporting a problem, support, accessibility, privacy, terms and licences.', group: 'about' },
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
  /** Only in a worldbuilding world (left out of a world with game tools). */
  building?: boolean
  /** Only in a copy of an example world, where it is on the page (FIRSTRUN-14: the small sample has no reset). */
  example?: boolean
  /** Where a setting kept outside World settings lives, in words (FRAME-7: the ale price is on Generators). */
  where?: string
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
  entry('features', 'Stories, hexcrawl, music, Look it up', 'stories story writer hexcrawl hexes soundboard syrinscape music look it up rules srd map packs features tools', 'features'),
  // The world
  entry('name', 'World name and description', 'name rename title description', 'world', 'name'),
  entry('game-system', 'Game system', 'game system d&d 5e daggerheart pathfinder rules default', 'world', 'game-system'),
  entry('cover', 'Cover picture and colour', 'cover picture image colour color look book shelf', 'world', 'cover'),
  entry('look', 'The world’s look', 'world look theme colours mood players see moonlit greenwood illuminated parchment candlelit', 'world', 'look'),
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
  entry('players-see', 'What players will see', 'what players see get revealed hidden gm only starter set reveal first night ready', 'players', 'players-see', true),
  entry('wiki-link', 'Public wiki link', 'wiki link public share read-only readers', 'players', 'wiki-link'),
  entry('co-gm', 'Co-GMs', 'co-gm cogm second gm another gm share edit', 'players', 'co-gm'),
  entry('coarse-words', 'Filter coarse words in what players write', 'filter coarse words swearing slurs language profanity bad words censor moderation safe', 'players', 'coarse-words'),
  // Account
  entry('account', 'Your account', 'account sign in sign out log in login log out logout email password delete my account', 'account', 'account'),
  entry('sign-out-everywhere', 'Sign out on every device', 'sign out everywhere all devices lost phone stolen borrowed laptop log out other devices', 'account', 'account'),
  entry('cloud-space', 'Cloud space', 'cloud space storage used files full megabytes', 'account', 'account'),
  entry('keys-in-account', 'Save my keys to my account', 'ai keys account save keys every device', 'device', 'ai-keys'),
  // This device
  entry('theme', 'Dark or light look', 'theme dark light look candlelit parchment moonlit greenwood illuminated high contrast match this device colours appearance dark mode light mode night mode day mode', 'device', 'theme'),
  entry('own-look', 'Use each world’s own look', 'world look own keep my look theme everywhere', 'device', 'theme'),
  entry('text-size', 'Text size', 'text size font size bigger larger large letters words small print zoom read eyes accessibility accessible', 'device', 'theme'),
  entry('notes-stay', 'Keep notes until I close them', 'notes stay keep undo note time longer slow close dismiss accessibility accessible', 'device', 'notes-keys'),
  entry('lectern-keys', 'Single-letter keys at the Lectern', 'keyboard shortcuts keys single letter next turn n d voice typing switch off lectern accessibility accessible', 'device', 'notes-keys', true),
  entry('install', 'Keep the app on this device', 'install the app add to home screen download get the app phone computer icon desktop dock offline', 'device', 'install'),
  entry('help-tips', 'Help tips', 'help tips ? question marks hints', 'device', 'theme'),
  entry('space-here', 'Room on this device', 'storage space device room persistent', 'device', 'device-space'),
  entry('discord', 'Discord posts', 'discord webhook channel post recaps session dates', 'device', 'discord', true),
  entry('ai-keys', 'AI keys', 'ai keys anthropic claude assemblyai api key transcription recaps', 'device', 'ai-keys'),
  entry('ai-agreed', 'What this device may send to AI', 'ai agreed ok permission consent take back claude chatgpt openai anthropic assemblyai send', 'device', 'ai-agreed'),
  entry('voice', 'Voice for reading aloud', 'voice read aloud speech speak', 'device', 'voice'),
  // Data and backups
  entry('backup', 'Backups', 'backup download export save copy json', 'data', 'backup'),
  { ...entry('ready-to-publish', 'Ready to publish?', 'ready to publish public private readers pins relationships ties chapters make public all at once', 'data', 'ready-to-publish'), building: true },
  entry('start-here', 'Start reading here', 'start reading here first page wiki front page readers landing', 'data', 'start-here'),
  entry('one-file', 'Save the world as one web page', 'one web page html wiki file export offline publish', 'data', 'one-file'),
  entry('make-kit', 'Save as a starter world', 'starter world starter kit kit file make a kit share adventure template start from a kit', 'data', 'make-kit', true),
  entry('import', 'Import pages and character sheets', `import character sheet ${readsBeyond() ? 'd&d beyond ' : ''}foundry kanka markdown world anvil`, 'data', 'import'),
  entry('update-notes', 'Update from Obsidian', 'obsidian vault markdown notes update re-import', 'data', 'update-notes'),
  entry('deleted', 'Recently deleted', 'recently deleted bin trash restore undelete', 'data', 'deleted'),
  { ...entry('example', 'Reset the example world', 'example world reset new', 'data', 'example'), example: true },
  entry('delete-world', 'Delete this world', 'delete world remove danger zone', 'data', 'delete-world'),
  // Advanced
  entry('oneshot', 'One-shot reset', 'one-shot oneshot reset starting point run again convention', 'advanced', 'oneshot', true),
  entry('packs', 'Map pieces for this world', 'map pieces packs your own pictures tokens', 'advanced', 'packs'),
  // Kept outside World settings, where they are used (FRAME-7): each opens where it lives.
  { id: 'menu-coins', label: 'Price of a mug of ale (every menu price)', words: 'coins coin currency money price prices cost ale mug menu tavern gold silver copper', to: 'generators?at=menu', where: 'Generators › A tavern’s menu' },
  { id: 'token-rules', label: 'Hold still, own turn only and Players can draw', words: 'table rules token rules hold still freeze own turn their turn can draw drawing players move tokens', to: 'maps?for=tokens', where: 'a map › Tokens', game: true },
  { id: 'fog', label: 'Fog of war on a map', words: 'fog fog of war cover uncover hide reveal', to: 'maps?for=fog', where: 'a map › What players see', game: true },
  { id: 'place-prompt', label: 'Ask “What is here?” each time', words: 'ask this each time what is here pin place prompt new pin', to: 'maps', where: 'a map, as you put a pin down' },
  { id: 'tags', label: 'Tags', words: 'tags tag manage rename merge labels', to: 'everything?for=tags', where: 'any list of pages › Manage tags' },
  { id: 'date-time', label: 'The world’s date, time of day and weather', words: 'date time time of day weather today clock hour season', to: 'date', where: 'History › Date and time' },
  // About
  entry('about', 'About, privacy, terms and licences', 'about support help accessibility accessible screen reader keyboard disability privacy policy terms licences licenses open source credits srd orc version guide', 'about'),
  entry('report', 'Report a problem', 'report a problem bug broken error help support contact email write to us feedback something wrong', 'about', 'report'),
]

/** Which section holds each part an ?at= address points at (anything else is on The world). */
export const AT_TAB: Record<string, SettingsTab> = Object.fromEntries(SETTINGS_INDEX.flatMap((e) => (e.tab && e.at ? [[e.at, e.tab]] : [])))

/**
 * The words typed, each of which must begin a word of the text (either apostrophe, a hyphen or a
 * space: `sameLetters`), never letters inside one (FRAME-7: “layers” found Players, “ale” Calendar),
 * with one slip forgiven in a longer word: the app's one matcher (src/finder.ts).
 */
const has = (text: string, query: string) => matches(query, text)

/** The settings that match what was typed (nothing for nothing typed), the one named so first. */
export function findSettings(query: string, opts: { building?: boolean; example?: boolean } = {}): SettingEntry[] {
  const q = readQuery(query)
  if (!q.q) return []
  // Its own name and words only: "backup" shouldn't list everything in Data and backups.
  return SETTINGS_INDEX.filter((e) => !(opts.building && e.game) && !(e.building && !opts.building) && !(e.example && !opts.example))
    .map((e, i) => ({ e, i, rank: rankOf(q, [folded(e.label)], folded(e.words)) }))
    .filter((x) => x.rank > 0)
    .sort((a, b) => b.rank - a.rank || a.i - b.i)
    .map((x) => x.e)
}

/** Whether a section has what was typed, in its name, its line or one of its settings. */
export function sectionMatches(id: SettingsTab | 'calendar', query: string, opts: { building?: boolean; example?: boolean } = {}) {
  if (!readQuery(query).q) return true
  const s = SETTINGS_SECTIONS.find((x) => x.id === id)
  if (s && has(`${s.label} ${s.blurb}`, query)) return true
  return findSettings(query, opts).some((e) => (id === 'calendar' ? e.id === 'calendar' : e.tab === id))
}
