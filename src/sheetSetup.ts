import { ACTIONS } from './actionRoll'
import { db, type Detail, type Entity, type SheetField, type World } from './db'
import { CONDITIONS, detailKey, detailOf } from './encounters'

/**
 * The sheet setup: for each kind of page (characters, people, places, factions, the world's own
 * types…), which details its sheet has, what kind each one is (a number, now and most, tick boxes, a
 * word or two, a paragraph, a link to a page, a date, one of a short list, yes or no), under which
 * heading, and where it shows: a column on the party card, a chip on the initiative line, a tile on
 * the player's phone. The same list gives a kind's table its columns (src/pageTable.tsx).
 *
 * Details on pages stay plain name and value, so imports, backups and players' own edits work as
 * before; the setup is matched to them by name (and the other names it goes by). Until the GM
 * changes it, a world uses the starter set for its game, so most GMs never open it.
 *
 * Where it's kept: the whole setup sits in gmScreen.sheets, which players never get. Players get
 * World.pcSheet (the player character fields that show on their phone, never a GM-only one) and
 * World.playerSheets (each kind's headings and the names of its details, so their pages show the
 * same headings: only the ones with no lock that a page they can see has, see playerSheetsOf).
 */

/** Which setup a page uses: its type, or "custom:<id>" for one of the world's own types. */
export const sheetKindOf = (e: Pick<Entity, 'type' | 'customType'>) => (e.type === 'custom' ? `custom:${e.customType ?? ''}` : e.type)

/** The kinds of page that can have a sheet: characters and people, and the world's own types (Ships, Spells…). */
export const SHEET_KINDS = ['pc', 'npc'] as const

const f = (name: string, kind: SheetField['kind'], more: Partial<SheetField> = {}): SheetField => ({ name, kind, ...more })

/** A game, as the starter sets know it, from whatever the world or campaign says it plays. */
export function gameOf(system: string | undefined) {
  const s = (system ?? '').toLowerCase()
  if (/d&d|dnd|dungeons/.test(s)) return 'dnd'
  if (/pathfinder\s*2|pf2|starfinder\s*2|sf2/.test(s)) return 'pf2'
  if (/starfinder|sf1/.test(s)) return 'sf1'
  if (/pathfinder|pf1/.test(s)) return 'pf1'
  if (/cthulhu|coc/.test(s)) return 'coc'
  if (/daggerheart/.test(s)) return 'daggerheart'
  if (/shadowdark/.test(s)) return 'shadowdark'
  if (/cyberpunk/.test(s)) return 'cyberpunk'
  if (/vampire|vtm/.test(s)) return 'vampire'
  if (/blades/.test(s)) return 'blades'
  // A bare "5e" last: "Vampire: The Masquerade 5e" is not D&D.
  if (/5e|5\.5/.test(s)) return 'dnd'
  return ''
}

/** The games the starter sets know, as the app says them. */
export const GAME_NAMES: Record<string, string> = {
  dnd: 'D&D 5e',
  pf2: 'Pathfinder 2e and Starfinder 2e',
  pf1: 'Pathfinder 1e',
  sf1: 'Starfinder 1e',
  coc: 'Call of Cthulhu',
  daggerheart: 'Daggerheart',
  shadowdark: 'Shadowdark',
  cyberpunk: 'Cyberpunk RED',
  vampire: 'Vampire: The Masquerade',
  blades: 'Blades in the Dark',
}

const AC = f('AC', 'number', { group: 'Fighting', aka: ['Armor Class', 'Armour Class', 'Armor', 'Armour'], party: true, phone: true })
/** Starfinder 1e has two armour classes, against energy and against kinetic attacks, and no plain AC or CMD (WORLDBUILDING-7). */
const EAC = ['Energy AC', 'Energy Armor Class', 'Energy Armour Class']
const KAC = ['Kinetic AC', 'Kinetic Armor Class', 'Kinetic Armour Class']
const HP = f('HP', 'track', { group: 'Fighting', aka: ['Hit Points', 'Health'], party: true, phone: true })
const LEVEL = f('Level', 'number', { aka: ['Lvl'], party: true, phone: true })
const INIT = f('Initiative', 'text', { group: 'Fighting', aka: ['Init'] })
const SPEED = f('Speed', 'text', { group: 'Fighting' })

/** The first editions' three saves, as a character has them. */
const SAVES = [f('Fort', 'text', { group: 'Saves', aka: ['Fortitude'] }), f('Ref', 'text', { group: 'Saves', aka: ['Reflex'] }), f('Will', 'text', { group: 'Saves' })]

/** Player character sheets for each game. A game not listed here has none: the app keeps guessing, as before. */
const PC_SHEETS: Record<string, SheetField[]> = {
  dnd: [
    AC,
    HP,
    LEVEL,
    INIT,
    SPEED,
    f('Passive Perception', 'number', { group: 'Senses', aka: ['PP', 'Passive Wisdom (Perception)'], party: true, turn: true }),
    f('Spell save DC', 'number', { group: 'Magic', aka: ['Spell DC', 'Save DC'] }),
    f('Death save successes', 'ticks', { group: 'When down', boxes: 3, phone: true }),
    f('Death save failures', 'ticks', { group: 'When down', boxes: 3, phone: true }),
  ],
  pf2: [
    AC,
    HP,
    LEVEL,
    f('Perception', 'text', { group: 'Senses', party: true, turn: true }),
    f('Class DC', 'number', { group: 'Magic' }),
    SPEED,
    f('Hero Points', 'ticks', { boxes: 3, phone: true, party: true }),
    f('Dying', 'ticks', { group: 'When down', boxes: 4, phone: true }),
    f('Wounded', 'number', { group: 'When down' }),
  ],
  pf1: [
    AC,
    f('Touch AC', 'number', { group: 'Fighting', aka: ['Touch'] }),
    f('Flat-footed AC', 'number', { group: 'Fighting', aka: ['Flat-footed'] }),
    HP,
    LEVEL,
    INIT,
    ...SAVES,
    f('CMB', 'text', { group: 'Fighting', aka: ['Combat Maneuver Bonus'] }),
    f('CMD', 'number', { group: 'Fighting', aka: ['Combat Maneuver Defense'] }),
    SPEED,
    f('Perception', 'text', { group: 'Senses', party: true, turn: true }),
  ],
  sf1: [
    f('EAC', 'number', { group: 'Fighting', aka: EAC, party: true, phone: true }),
    f('KAC', 'number', { group: 'Fighting', aka: KAC, party: true, phone: true }),
    HP,
    f('Stamina', 'track', { group: 'Fighting', aka: ['Stamina Points', 'SP'], party: true, phone: true }),
    f('Resolve', 'track', { group: 'Fighting', aka: ['Resolve Points', 'RP'], phone: true }),
    LEVEL,
    INIT,
    ...SAVES,
    f('Perception', 'text', { group: 'Senses', party: true, turn: true }),
    SPEED,
  ],
  coc: [
    f('HP', 'track', { aka: ['Hit Points'], party: true, phone: true }),
    f('Sanity', 'track', { aka: ['SAN'], party: true, phone: true }),
    f('Magic Points', 'track', { aka: ['MP'], phone: true }),
    f('Luck', 'number', { phone: true }),
    f('DEX', 'number', { aka: ['Dexterity'] }),
    f('Move', 'number'),
    f('Damage bonus', 'text', { aka: ['DB'] }),
  ],
  daggerheart: [
    f('Evasion', 'number', { group: 'Fighting', party: true, turn: true, phone: true }),
    f('Armor Score', 'track', { group: 'Fighting', aka: ['Armor', 'Armour'] }),
    f('Thresholds', 'text', { group: 'Fighting', aka: ['Damage thresholds'], turn: true }),
    f('HP', 'track', { group: 'Fighting', aka: ['Hit Points'], party: true, phone: true }),
    f('Stress', 'ticks', { boxes: 6, phone: true }),
    f('Hope', 'ticks', { boxes: 6, party: true, phone: true }),
    LEVEL,
  ],
  shadowdark: [AC, HP, LEVEL, f('Dex', 'text', { group: 'Fighting', aka: ['Dexterity'] }), f('Luck token', 'ticks', { boxes: 1, phone: true })],
  cyberpunk: [
    f('HP', 'track', { aka: ['Hit Points'], party: true, phone: true }),
    f('REF', 'number', { aka: ['Reflexes'] }),
    f('SP head', 'number', { group: 'Armour', aka: ['Head SP'], phone: true }),
    f('SP body', 'number', { group: 'Armour', aka: ['Body SP'], phone: true }),
    f('Humanity', 'track', { party: true }),
    f('Luck', 'track'),
  ],
  vampire: [
    f('Health', 'track', { party: true, phone: true }),
    f('Willpower', 'track', { phone: true }),
    f('Hunger', 'ticks', { boxes: 5, party: true, phone: true }),
    f('Humanity', 'number'),
    f('Blood Potency', 'number'),
  ],
  blades: [
    f('Playbook', 'text', { party: true, phone: true }),
    f('Heritage', 'text'),
    f('Background', 'text'),
    f('Vice', 'pick', { options: ['Faith', 'Gambling', 'Luxury', 'Obligation', 'Pleasure', 'Stupor', 'Weird'] }),
    f('Stress', 'ticks', { group: 'Stress and harm', boxes: 9, party: true, phone: true }),
    f('Trauma', 'ticks', { group: 'Stress and harm', boxes: 4, party: true, phone: true }),
    f('Trauma conditions', 'text', { group: 'Stress and harm', phone: true }),
    // (one line called Harm is what this sheet had before the three levels)
    f('Lesser harm', 'text', { group: 'Stress and harm', aka: ['Harm'], phone: true }),
    f('Moderate harm', 'text', { group: 'Stress and harm', phone: true }),
    f('Severe harm', 'text', { group: 'Stress and harm', phone: true }),
    f('Armor', 'ticks', { group: 'Stress and harm', boxes: 3, aka: ['Armour'] }),
    f('Load', 'pick', { group: 'Gear', options: ['Light', 'Normal', 'Heavy', 'Encumbered'], phone: true }),
    f('Coin', 'ticks', { group: 'Gear', boxes: 4, phone: true }),
    f('Stash', 'number', { group: 'Gear' }),
    // Each action under its attribute, a number of dots each (src/actionRoll.ts rolls them).
    ...Object.entries(ACTIONS).flatMap(([attribute, actions]) => [f(attribute, 'number', { group: `${attribute} actions` }), ...actions.map((a) => f(a, 'number', { group: `${attribute} actions` }))]),
    f('Playbook XP', 'ticks', { group: 'Experience', boxes: 8 }),
    ...Object.keys(ACTIONS).map((attribute) => f(`${attribute} XP`, 'ticks', { group: 'Experience', boxes: 6 })),
  ],
}

/** NPC and creature sheets for each game: what a GM wants on the initiative line and in a stat block. */
const NPC_SHEETS: Record<string, SheetField[]> = {
  dnd: [f('AC', 'number', { aka: AC.aka }), f('HP', 'track', { aka: HP.aka }), INIT, SPEED, f('Passive Perception', 'number', { aka: ['PP'], turn: true }), f('CR', 'text', { aka: ['Challenge'] })],
  pf2: [
    f('AC', 'number', { aka: AC.aka }),
    f('HP', 'track', { aka: HP.aka }),
    f('Perception', 'text', { turn: true }),
    f('Level', 'number'),
    f('Fort', 'text', { aka: ['Fortitude'] }),
    f('Ref', 'text', { aka: ['Reflex'] }),
    f('Will', 'text'),
    SPEED,
  ],
  // (the names the built-in rules give a creature: scripts/build-pathfinder1.mjs, scripts/build-starfinder1.mjs)
  pf1: [
    f('AC', 'number', { aka: AC.aka }),
    f('Touch AC', 'number', { aka: ['Touch'] }),
    f('Flat-footed AC', 'number', { aka: ['Flat-footed'] }),
    f('HP', 'track', { aka: HP.aka }),
    INIT,
    f('Perception', 'text'),
    f('CR', 'text'),
    f('Fort', 'text', { aka: ['Fortitude'] }),
    f('Ref', 'text', { aka: ['Reflex'] }),
    f('Will', 'text'),
    f('CMD', 'number', { aka: ['Combat Maneuver Defense'] }),
    SPEED,
  ],
  sf1: [
    f('EAC', 'number', { aka: EAC }),
    f('KAC', 'number', { aka: KAC }),
    f('HP', 'track', { aka: HP.aka }),
    INIT,
    f('Perception', 'text'),
    f('CR', 'text'),
    f('Fort', 'text', { aka: ['Fortitude'] }),
    f('Ref', 'text', { aka: ['Reflex'] }),
    f('Will', 'text'),
    SPEED,
  ],
  daggerheart: [
    f('Difficulty', 'number', { turn: true }),
    f('Thresholds', 'text', { turn: true }),
    f('HP', 'track', { aka: HP.aka }),
    f('Stress', 'ticks', { boxes: 3 }),
    f('Attack', 'text', { aka: ['ATK'] }),
  ],
  shadowdark: [f('AC', 'number', { aka: AC.aka }), f('HP', 'track', { aka: HP.aka }), f('Level', 'number', { aka: ['LV'] }), f('Dex', 'text', { aka: ['Dexterity', 'DEX'] })],
  coc: [f('HP', 'track', { aka: HP.aka }), f('DEX', 'number', { aka: ['Dexterity'], turn: true }), f('Damage bonus', 'text', { aka: ['DB'] }), f('Armour', 'text', { aka: ['Armor'] })],
  cyberpunk: [f('HP', 'track', { aka: HP.aka }), f('REF', 'number', { aka: ['Reflexes'], turn: true }), f('SP', 'text', { aka: ['Armor', 'Armour'] })],
}

/** The heading the crew's own boxes sit under, in Blades in the Dark. */
const CREW = 'The crew'

/**
 * And for its factions, in the one game that keeps numbers on them: Blades in the Dark, where the crew is
 * a faction like the ones it rises against. Every faction has the first few; the one marked as the
 * players' crew has the rest too (crewBoxes).
 */
const FACTION_SHEETS: Record<string, SheetField[]> = {
  blades: [
    f('Tier', 'number'),
    f('Hold', 'pick', { options: ['Strong', 'Weak'] }),
    f('Status', 'text', { aka: ['Status with the crew'] }),
    f('Crew type', 'text', { group: CREW }),
    f('Reputation', 'text', { group: CREW }),
    f('Lair', 'text', { group: CREW }),
    f('Rep', 'ticks', { group: CREW, boxes: 12 }),
    f('Turf', 'ticks', { group: CREW, boxes: 6 }),
    f('Heat', 'ticks', { group: CREW, boxes: 9 }),
    f('Wanted level', 'ticks', { group: CREW, aka: ['Wanted'], boxes: 4 }),
    f('Coin', 'number', { group: CREW }),
    f('Crew XP', 'ticks', { group: CREW, boxes: 8 }),
  ],
}

/** The starter set for a kind of page in a game ([] for the world's own types, and for games it doesn't know). */
export function starterSheet(system: string | undefined, kind: string): SheetField[] {
  const game = gameOf(system)
  const set = kind === 'pc' ? PC_SHEETS[game] : kind === 'npc' ? NPC_SHEETS[game] : kind === 'faction' ? FACTION_SHEETS[game] : undefined
  return structuredClone(set ?? [])
}

const KINDS: SheetField['kind'][] = ['number', 'track', 'ticks', 'text', 'long', 'link', 'date', 'pick', 'check', 'heading']

/** A pick-list's choices as typed ("Rising, Holding, Fallen"): trimmed, no blanks, no repeats, at most 40. */
export const cleanOptions = (list: unknown): string[] | undefined => {
  if (!Array.isArray(list)) return undefined
  const out: string[] = []
  for (const o of list) {
    const t = typeof o === 'string' ? o.trim().slice(0, 60) : ''
    if (t && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t)
  }
  return out.length ? out.slice(0, 40) : undefined
}

/** A sheet from a backup or another device, made safe to show: names are text, kinds are known, lists are lists. */
export function cleanSheet(fields: unknown): SheetField[] {
  if (!Array.isArray(fields)) return []
  return fields
    .filter((x): x is SheetField => !!x && typeof x === 'object' && typeof (x as SheetField).name === 'string' && !!(x as SheetField).name.trim())
    .map((x) => ({
      ...x,
      kind: KINDS.includes(x.kind) ? x.kind : 'text',
      boxes: typeof x.boxes === 'number' && x.boxes > 0 ? Math.min(20, Math.round(x.boxes)) : undefined,
      of: typeof x.of === 'string' && x.of ? x.of : undefined,
      options: cleanOptions(x.options),
      group: typeof x.group === 'string' ? x.group : undefined,
      aka: Array.isArray(x.aka) ? x.aka.filter((a): a is string => typeof a === 'string') : undefined,
    }))
}

/**
 * A sheet with its headings as rows of their own. The starter sets (and sheets saved before headings
 * were rows) name a group on each detail instead: those come out as the details with no group, then
 * each group's heading with its details under it, which is how they were always shown.
 * Those details are copies: whoever matches fields with === (sheetMatches beside sheetGroups) must
 * hand both the same withHeadings(sheet), or nothing matches and what is typed is never shown.
 */
export function withHeadings(fields: SheetField[]): SheetField[] {
  if (!fields.some((x) => x.group?.trim())) return fields
  const loose: SheetField[] = []
  const groups: { name: string; fields: SheetField[] }[] = []
  for (const { group, ...x } of fields) {
    const name = group?.trim() ?? ''
    if (!name) loose.push(x)
    else {
      let g = groups.find((y) => y.name === name)
      if (!g) groups.push((g = { name, fields: [] }))
      g.fields.push(x)
    }
  }
  return [...loose, ...groups.flatMap((g) => [{ name: g.name, kind: 'heading' as const }, ...g.fields])]
}

/**
 * The sheet for a kind of page, as the GM set it up, or the starter set for the game. A heading is a
 * row in it (kind 'heading'), or, in the starter sets, a group named on each detail: read headings
 * through sheetGroups, which knows both, and details through sheetDetails or isField.
 */
export function sheetFor(world: Pick<World, 'gmScreen'>, kind: string, system: string | undefined): SheetField[] {
  const own = world.gmScreen?.sheets?.[kind]
  return own ? cleanSheet(own) : starterSheet(system, kind)
}

/** Whether a page can be marked as the players' crew: a faction, in Blades in the Dark. */
export const canBeCrew = (e: Pick<Entity, 'type'>, system: string | undefined) => e.type === 'faction' && gameOf(system) === 'blades'

/**
 * A faction's sheet to fill in, in Blades in the Dark: the crew's boxes only on the page marked as the
 * players' crew (Entity.playersCrew). On any other faction the ones already filled in stay, so nothing
 * written is lost sight of. Takes and gives a sheet with its headings as rows (withHeadings).
 */
export function crewBoxes(sheet: SheetField[], e: Pick<Entity, 'type' | 'fields' | 'playersCrew'>, system: string | undefined): SheetField[] {
  if (!canBeCrew(e, system)) return sheet
  const at = sheet.findIndex((x) => x.kind === 'heading' && x.name.trim().toLowerCase() === CREW.toLowerCase())
  if (e.playersCrew) {
    // (a sheet the GM set up before there was a crew hasn't got them: they come after its own)
    if (at >= 0) return sheet
    const more = FACTION_SHEETS.blades.filter((x) => x.group === CREW && !sheet.some((y) => isField(y, x.name)))
    return more.length ? [...sheet, ...withHeadings(more)] : sheet
  }
  if (at < 0) return sheet
  const next = sheet.findIndex((x, i) => i > at && x.kind === 'heading')
  const end = next < 0 ? sheet.length : next
  const filled = sheet.slice(at + 1, end).filter((x) => detailFor(e, x))
  return [...sheet.slice(0, at), ...(filled.length ? [sheet[at], ...filled] : []), ...sheet.slice(end)]
}

/** A sheet's details, without its headings. */
export const sheetDetails = (fields: SheetField[]) => fields.filter((x) => x.kind !== 'heading')

/** Whether the GM has set up this kind's sheet (or it is still the starter set). */
export const ownSheet = (world: Pick<World, 'gmScreen'>, kind: string) => !!world.gmScreen?.sheets?.[kind]

/** What players get of the player character sheet: the fields that show on their phone, never a GM-only one. */
export function playersSheet(fields: SheetField[]): SheetField[] {
  let heading: SheetField | undefined
  return fields.flatMap((x) => {
    if (x.kind === 'heading') {
      heading = x
      return []
    }
    if (!x.phone || x.gm) return []
    // A heading goes with its details unless the GM keeps the heading itself to themselves.
    const group = x.group?.trim() || (heading && !heading.gm ? heading.name : '')
    const { name, kind, boxes, aka, options } = x
    return [{ name, kind, phone: true, ...(boxes ? { boxes } : {}), ...(aka?.length ? { aka } : {}), ...(options?.length ? { options } : {}), ...(group ? { group } : {}) }]
  })
}

/**
 * What players get of a kind's sheet, so their pages show details under the same headings (and tick
 * boxes as boxes): each heading the GM hasn't kept Private, with the details under it that aren't
 * Private on the sheet. Only a name, what it is, its boxes and its other names go: never a pick-list's
 * choices, what a link offers, or where a detail shows. A detail under a Private heading comes first,
 * under no heading; a heading with nothing left under it is left out.
 */
export function playersLayout(fields: SheetField[]): SheetField[] {
  const loose: SheetField[] = []
  const under: SheetField[] = []
  for (const g of sheetGroups(fields)) {
    const mine = g.fields
      .filter((x) => !x.gm)
      .map(({ name, kind, boxes, aka }): SheetField => ({ name, kind, ...(boxes ? { boxes } : {}), ...(aka?.length ? { aka } : {}) }))
    if (!mine.length) continue
    if (!g.name || g.gm) loose.push(...mine)
    else under.push({ name: g.name, kind: 'heading' }, ...mine)
  }
  return [...loose, ...under]
}

/**
 * A kind's sheet as a player has it: on the owner's device worked out from the sheet itself (for
 * "view as player"), on a player's from what came with the world (World.playerSheets), else the
 * game's starter set.
 */
export function playersSheetFor(world: Pick<World, 'playerSheets' | 'pcSheet' | 'gmScreen' | 'shared'> | null | undefined, kind: string, system: string | undefined): SheetField[] {
  if (!world) return []
  if (!world.shared) return playersLayout(sheetFor(world, kind, system))
  const got = world.playerSheets?.[kind]
  if (got) return playersLayout(cleanSheet(got))
  // A world last saved before headings went to players still has the player character's tiles.
  if (kind === 'pc' && world.pcSheet) return playersLayout(cleanSheet(world.pcSheet))
  return playersLayout(starterSheet(system, kind))
}

/**
 * A players' layout cut down to what the given pages have: a detail stays only if one of the pages
 * has it (by its name or another name it goes by, and then only the names in use go), a heading
 * only with a detail left under it. The pages are as their reader gets them: no locked detail, no
 * link to a page they can't see. A heading or a detail's name that no page shows could be a secret
 * of its own ("Secret loyalties"), so it never leaves the owner's device.
 */
export function usedLayout(layout: SheetField[], pages: Pick<Entity, 'fields'>[]): SheetField[] {
  const keys = new Set(pages.flatMap((p) => p.fields.map((d) => detailKey(d.key))))
  return playersLayout(
    layout.flatMap((x): SheetField[] => {
      if (x.kind === 'heading') return [x]
      const inUse = [x.name, ...(x.aka ?? [])].filter((n) => keys.has(detailKey(n)))
      if (!inUse.length) return []
      const [name, ...aka] = inUse
      return [{ name, kind: x.kind, ...(x.boxes ? { boxes: x.boxes } : {}), ...(aka.length ? { aka } : {}) }]
    }),
  )
}

/**
 * The players' copy of every sheet the GM has set up, as it should be kept on the world: for each
 * kind, playersLayout of its sheet, cut down (usedLayout) to what the pages players can read have.
 * A kind with no such page (a type of page kept wholly private, say) is left out altogether.
 */
export function playerSheetsOf(world: Pick<World, 'gmScreen'>, pages: Pick<Entity, 'id' | 'type' | 'customType' | 'fields' | 'visibility' | 'revealedTo' | 'template'>[]): Record<string, SheetField[]> | undefined {
  const own = world.gmScreen?.sheets
  if (!own) return undefined
  const read = pages.filter((p) => !p.template && (p.visibility === 'players' || (p.revealedTo?.length ?? 0) > 0))
  const ids = new Set(read.map((p) => p.id))
  const out: Record<string, SheetField[]> = {}
  for (const kind of Object.keys(own)) {
    // As player_view sends a page's details: none that is locked, no link to a page they can't see.
    const theirs = read.filter((p) => sheetKindOf(p) === kind).map((p) => ({ fields: (Array.isArray(p.fields) ? p.fields : []).filter((d) => !d.gm && (!d.to || ids.has(d.to))) }))
    const layout = usedLayout(playersLayout(cleanSheet(own[kind])), theirs)
    if (layout.length) out[kind] = layout
  }
  return Object.keys(out).length ? out : undefined
}

/** The same thing whatever order its keys are in: the cloud hands a record back with its keys sorted its own way. */
const stable = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(stable).join(',')}]`
    : v && typeof v === 'object'
      ? `{${Object.keys(v).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`
      : (JSON.stringify(v) ?? 'null')

/**
 * Brings the players' copy of the sheets up to date on the owner's device: after a sheet changes,
 * when a page is revealed or gains a detail, and for a world set up before headings went to
 * players. Writes only when something differs (in content, not in the order of keys: two devices
 * must never take turns rewriting the same thing).
 */
export async function keepPlayerSheets(worldId: string) {
  const now = await db.worlds.get(worldId)
  if (!now || now.shared || (!now.gmScreen?.sheets && !now.playerSheets)) return
  const pages = await db.entities.where({ worldId }).toArray()
  const same = (w: Pick<World, 'gmScreen' | 'playerSheets'>) => stable(playerSheetsOf(w, pages) ?? null) === stable(w.playerSheets ?? null)
  if (same(now)) return
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      if (w.shared || same(w)) return
      const forPlayers = playerSheetsOf(w, pages)
      if (forPlayers) w.playerSheets = forPlayers
      else delete w.playerSheets
      w.updatedAt = Date.now()
    })
}

const waiting = new Map<string, ReturnType<typeof setTimeout>>()
/** keepPlayerSheets a moment after the last call for this world, so a run of changes to pages is one look. */
export function keepPlayerSheetsSoon(worldId: string) {
  if (!worldId) return
  clearTimeout(waiting.get(worldId))
  waiting.set(
    worldId,
    setTimeout(() => {
      waiting.delete(worldId)
      void keepPlayerSheets(worldId).catch(() => {})
    }, 1500),
  )
}

/** The player character fields for phone tiles: the GM's (from the world players got) or the starter set's. */
export function phoneSheet(world: Pick<World, 'pcSheet' | 'gmScreen'> | null | undefined, system: string | undefined): SheetField[] {
  if (!world) return []
  if (world.gmScreen?.sheets?.pc) return playersSheet(cleanSheet(world.gmScreen.sheets.pc))
  return world.pcSheet ? cleanSheet(world.pcSheet) : playersSheet(starterSheet(system, 'pc'))
}

/**
 * Saves a kind's sheet (or, with null, goes back to the starter set). The player character one also
 * updates what players get. Given a function, it changes the sheet as it is saved right now (with
 * its headings as rows), so two quick changes in a row never undo each other.
 */
export async function saveSheet(worldId: string, kind: string, change: SheetField[] | null | ((now: SheetField[]) => SheetField[]), system?: string) {
  // The pages decide which of the sheet's names players need (playerSheetsOf).
  const pages = await db.entities.where({ worldId }).toArray()
  return db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      const fields = typeof change === 'function' ? change(withHeadings(sheetFor(w, kind, system))) : change
      const sheets = { ...(w.gmScreen?.sheets ?? {}) }
      if (fields) sheets[kind] = fields
      else delete sheets[kind]
      w.gmScreen = { pages: [], rolls: [], ...w.gmScreen, sheets }
      // What players get of every sheet (their headings), kept in step with the GM's own.
      const forPlayers = playerSheetsOf(w, pages)
      if (forPlayers) w.playerSheets = forPlayers
      else delete w.playerSheets
      if (kind === 'pc') {
        if (fields) w.pcSheet = playersSheet(fields)
        else delete w.pcSheet
        // The party card's columns are the sheet's "on the party card" ticks from now on.
        delete w.partyFields
      }
      w.updatedAt = Date.now()
    })
}

const names = (x: SheetField) => [x.name, ...(x.aka ?? [])].map(detailKey)

/** Whether a page's detail is this sheet field (by its name, or another name it goes by). A heading is never a detail. */
export const isField = (x: SheetField, key: string) => x.kind !== 'heading' && names(x).includes(detailKey(key))

/** The sheet's field for a page's detail, if it has one. */
export const fieldFor = (sheet: SheetField[], key: string) => sheet.find((x) => isField(x, key))

/** The page's detail for a sheet field, if it has one. */
export const detailFor = (e: Pick<Entity, 'fields'>, x: SheetField) => e.fields.find((d) => isField(x, d.key))

/** A page's value for a sheet field: its own detail, else a number after the name in a longer stat line ("AC 15, HP 13"). */
export function sheetValue(e: Entity, x: SheetField) {
  const own = detailFor(e, x)
  if (own) return own.value
  for (const n of [x.name, ...(x.aka ?? [])]) {
    const v = detailOf(e, n)
    if (v) return v
  }
  return ''
}

/** Tick boxes: how many are ticked, and how many there are ("2 / 6"; a lone number uses the setup's count). */
export function ticksOf(value: string | undefined, boxes = 0) {
  const m = value?.match(/(\d+)\s*(?:\/|of)\s*(\d+)/)
  if (m) return { n: Math.min(Number(m[1]), Number(m[2])), max: Number(m[2]) }
  const n = Number(value?.match(/\d+/)?.[0] ?? 0)
  return { n: Math.min(n, Math.max(boxes, n)), max: Math.max(boxes, n) }
}

export const ticksText = (n: number, max: number) => `${n} / ${max}`

/** Now and most ("13 / 20"): either may be missing. */
export function trackOf(value: string | undefined) {
  const m = value?.match(/^\s*(-?\d+)?\s*(?:\/|of|out of)\s*(\d+)?/i)
  if (m) return { now: m[1] ?? '', max: m[2] ?? '' }
  return { now: value?.match(/-?\d+/)?.[0] ?? (value ?? '').trim(), max: '' }
}
export const trackText = (now: string, max: string) => (max.trim() ? `${now.trim()} / ${max.trim()}` : now.trim())

/** The sheet's details under their headings, in order (the ones before any heading first, under no name). */
export function sheetGroups(fields: SheetField[]) {
  const groups: { name: string; gm?: boolean; fields: SheetField[] }[] = []
  for (const x of withHeadings(fields)) {
    if (x.kind === 'heading') groups.push({ name: x.name, gm: x.gm, fields: [] })
    else {
      if (!groups.length) groups.push({ name: '', fields: [] })
      groups[groups.length - 1].fields.push(x)
    }
  }
  return groups
}

/** Which of a page's details each sheet field uses (the first one it finds by name), by detail index. */
export function sheetMatches(details: Detail[], sheet: SheetField[]) {
  const used = new Map<number, SheetField>()
  for (const x of sheet) {
    const i = details.findIndex((d, j) => !used.has(j) && isField(x, d.key))
    if (i >= 0) used.set(i, x)
  }
  return used
}

/**
 * A page's details as it shows them: with a sheet that has headings, the sheet's details in the
 * sheet's order under their headings, and any other detail the page has before the first heading;
 * otherwise just as the page keeps them.
 */
export function detailsUnderHeadings(all: Detail[], fields: SheetField[]): { name: string; gm?: boolean; details: Detail[] }[] {
  const sheet = withHeadings(fields)
  // One with nothing in it yet (a template's “Seat”, waiting to be filled in) is only for the editor.
  const details = all.filter((d) => d.value.trim() || d.to)
  const groups = sheetGroups(sheet)
  if (!groups.some((g) => g.name)) return [{ name: '', details }]
  const matches = sheetMatches(details, sheet)
  const of = (x: SheetField) => [...matches.entries()].filter(([, y]) => y === x).map(([i]) => details[i])
  const out: { name: string; gm?: boolean; details: Detail[] }[] = groups.map((g) => ({ name: g.name, gm: g.gm, details: g.fields.flatMap(of) }))
  const other = details.filter((_, i) => !matches.has(i))
  if (out[0]?.name === '') out[0].details.push(...other)
  else out.unshift({ name: '', details: other })
  return out.filter((g) => g.details.length)
}

/** Conditions for each game, offered on every fighter. A game not listed gets the D&D-shaped list. */
const CONDITION_SETS: Record<string, string[]> = {
  dnd: CONDITIONS,
  shadowdark: CONDITIONS,
  pf2: [
    'Blinded', 'Clumsy', 'Concealed', 'Confused', 'Controlled', 'Dazzled', 'Deafened', 'Doomed', 'Drained', 'Dying', 'Enfeebled', 'Fascinated', 'Fatigued',
    'Fleeing', 'Frightened', 'Grabbed', 'Hidden', 'Immobilized', 'Invisible', 'Off-guard', 'Paralyzed', 'Persistent damage', 'Petrified', 'Prone', 'Quickened',
    'Restrained', 'Sickened', 'Slowed', 'Stunned', 'Stupefied', 'Unconscious', 'Wounded',
  ],
  pf1: [
    'Bleed', 'Blinded', 'Confused', 'Cowering', 'Dazed', 'Dazzled', 'Deafened', 'Disabled', 'Dying', 'Energy drained', 'Entangled', 'Exhausted', 'Fascinated', 'Fatigued', 'Flat-footed', 'Frightened', 'Grappled', 'Helpless',
    'Invisible', 'Nauseated', 'Panicked', 'Paralyzed', 'Petrified', 'Pinned', 'Prone', 'Shaken', 'Sickened', 'Stable', 'Staggered', 'Stunned', 'Unconscious',
  ],
  sf1: [
    'Asleep', 'Bleeding', 'Blinded', 'Burning', 'Confused', 'Cowering', 'Dazed', 'Dazzled', 'Deafened', 'Dying', 'Encumbered', 'Entangled', 'Exhausted', 'Fascinated',
    'Fatigued', 'Flat-footed', 'Frightened', 'Grappled', 'Helpless', 'Invisible', 'Nauseated', 'Off-kilter', 'Off-target', 'Overburdened', 'Panicked', 'Paralyzed', 'Pinned', 'Prone',
    'Shaken', 'Sickened', 'Stable', 'Staggered', 'Stunned', 'Unconscious',
  ],
  daggerheart: ['Hidden', 'Restrained', 'Vulnerable', 'Unconscious'],
  coc: ['Major wound', 'Dying', 'Unconscious', 'Prone', 'Temporary insanity', 'Indefinite insanity'],
  cyberpunk: ['Seriously wounded', 'Mortally wounded', 'Stunned', 'Prone', 'Grappled', 'On fire', 'Unconscious'],
  vampire: ['Impaired', 'Hungry', 'Frenzy', 'Torpor', 'Staked', 'Blinded'],
  blades: ['Lesser harm', 'Moderate harm', 'Severe harm', 'Shaken', 'Hidden'],
}

/** The starter conditions for a game. */
export const starterConditions = (system: string | undefined) => [...(CONDITION_SETS[gameOf(system)] ?? CONDITIONS)]

/** The conditions offered on fighters: the GM's own list for the world, or the starter list for the game. */
export const conditionsFor = (world: Pick<World, 'gmScreen'> | null | undefined, system: string | undefined) => {
  const own = world?.gmScreen?.conditions
  return Array.isArray(own) && own.length ? own.filter((k): k is string => typeof k === 'string') : starterConditions(system)
}

/**
 * Daggerheart's damage thresholds on a page ("Thresholds: 8/15", "Major 8, Severe 15"), so damage
 * can be turned into hit points to mark: under Major marks 1, Major or more marks 2, Severe or more 3.
 */
export function thresholdsOf(e: Entity | undefined) {
  if (!e) return undefined
  const d = e.fields.find((x) => /^(damage\s+)?thresholds?$/i.test(x.key.trim()))
  const nums = d?.value.match(/\d+/g)
  if (!nums || nums.length < 2) return undefined
  const [major, severe] = nums.map(Number)
  return major < severe ? { major, severe } : undefined
}

export const marksFor = (damage: number, t: { major: number; severe: number }) => (damage <= 0 ? 0 : damage >= t.severe ? 3 : damage >= t.major ? 2 : 1)
