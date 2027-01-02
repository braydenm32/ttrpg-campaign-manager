import type { Entity, World } from './db'

/**
 * How the generators speak in a world with no game (WORLDBUILDING-13): the same lists, with the few
 * lines about adventurers, a party, players or a hard check said another way, and people of the
 * world's own peoples rather than the usual fantasy ones. A world with a game reads as it always did.
 */
export interface Telling {
  /** A world with no game (`useWords().building`). */
  building?: boolean
  /** The world's own peoples, when people are to be made of those. */
  peoples?: Peoples
}

/** A world's own peoples, and what its pages call the detail (“People”, “Ancestry”), so a made person has it filled in. */
export interface Peoples {
  detail: string
  names: string[]
}

/** Lines that speak of a game, and the same line without one. */
const PLAIN: Record<string, string> = {
  // src/generators.ts
  'adventurers to clear out the cellar': 'someone brave to clear out the cellar',
  'once was an adventurer and ran away': 'once ran away to sea, and came home under another name',
  'A noble is hiring discreet adventurers. No questions.': 'A noble is hiring people who can keep quiet. No questions.',
  '“Adventurers, eh? Last lot didn’t pay their tab.”': '“Strangers, eh? Last lot didn’t pay their tab.”',
  // src/siteGenerators.ts
  'A pressure plate in the middle of the floor drops a portcullis behind the party.': 'A pressure plate in the middle of the floor drops a portcullis behind whoever steps on it.',
  // src/treasure.ts
  'A music box that plays a tune the party half remembers': 'A music box that plays a tune everyone half remembers',
  // src/starterTables.ts
  'A noble is hiring discreet adventurers. No questions asked.': 'A noble is hiring people who can keep quiet. No questions asked.',
  'A dying messenger presses a sealed letter into a hero’s hand.': 'A dying messenger presses a sealed letter into the nearest hand.',
  'A child begs the party to find a lost pet that went into the old ruins.': 'A child’s pet went into the old ruins, and the child has gone in after it.',
  'A rival group of adventurers is heading for the same prize, a day ahead.': 'Two rival treasure hunters set out for the same prize, a day apart.',
  'The party wakes up owing {2d10}0 gold to someone they don’t remember meeting.': 'Somebody wakes up owing {2d10}0 gold to a stranger they don’t remember meeting.',
  'Bounty posters show a face exactly like one of the heroes’.': 'Bounty posters show a face exactly like the baker’s.',
  'A god’s priest says the party appeared in a vision. It did not end well.': 'A god’s priest says the whole town appeared in a vision. It did not end well.',
  'A pack of {1d6+1} wolves shadowing the party at a distance.': 'A pack of {1d6+1} wolves shadowing the travellers at a distance.',
  'Giant footprints, a day old, heading where the party is going.': 'Giant footprints, a day old, going the same way as the road.',
  'A tree carved with the names of travellers; the last one is a hero’s.': 'A tree carved with the names of travellers; the last one was cut today.',
  'A child’s drawing of the party. It is dated next year.': 'A child’s drawing of whoever finds it. It is dated next year.',
  'NPC quirks': 'People’s quirks',
  'Plot hooks': 'Story starters',
  'A reason to go somewhere, right now': 'Something happens, and a story begins',
}

/** A line of a generator's, as this world should read it. */
export const saidFor = (line: string, o?: Telling) => (o?.building && PLAIN[line]) || line

/** Every line with a second wording, for the test that each of them is still in its list. */
export const PLAIN_LINES = Object.keys(PLAIN)

/** The usual peoples in a world with no game: the old tales' own, none that only a rule book has. */
export const TALE_PEOPLES = ['human', 'human', 'human', 'elf', 'dwarf', 'halfling', 'gnome', 'goblin']

/** Creatures for a dungeon in a world with no game: a name and nothing to fight with. */
export const TALE_CREATURES = ['Goblin', 'Giant rat', 'Skeleton', 'Ghoul', 'Wolf', 'Giant spider', 'Bandit', 'Ogre', 'Troll', 'Bat', 'Ghost', 'Wild boar', 'Adder', 'Grave robber'].map((name) => ({ name }))

const DETAIL = /^(people|peoples|ancestry|species|race|folk|kindred|kin)$/i

/**
 * The world's own peoples: the choices its person sheet offers for People (Ancestry, Species…), then
 * whatever its people's pages say there. Pages a generator made are not asked: they would hand the
 * usual list back as the world's own.
 */
export function peoplesOf(world: Pick<World, 'gmScreen'> | null | undefined, entities: Pick<Entity, 'type' | 'template' | 'tags' | 'gmTags' | 'fields'>[]): Peoples | undefined {
  const sheet = world?.gmScreen?.sheets?.npc?.find((f) => DETAIL.test(f.name.trim()))
  let detail = sheet?.name
  const names = new Map<string, string>()
  const add = (raw: string) => {
    const name = raw.replace(/\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g, (_, page: string, shown?: string) => shown || page).trim()
    if (name && name.length <= 40 && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name)
  }
  for (const o of sheet?.options ?? []) add(o)
  for (const e of entities) {
    if ((e.type !== 'npc' && e.type !== 'pc') || e.template || [...(e.tags ?? []), ...(e.gmTags ?? [])].includes('generated')) continue
    const f = e.fields?.find((x) => DETAIL.test(x.key.trim()) && x.value.trim())
    if (!f) continue
    detail ??= f.key.trim()
    add(f.value)
  }
  return detail && names.size ? { detail, names: [...names.values()] } : undefined
}
