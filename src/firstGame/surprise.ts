import { generateNpc, generateShop, generateTavern, SHOP_KIND_NAMES, type GeneratedNpc } from '../generators'
import { generateName } from '../names'
import { TEMPLE_GODS, TEMPLE_SECRETS, VILLAGE_TROUBLE } from '../siteGenerators'
import type { MenuCoins } from '../menu/menu'

/**
 * Surprise me for Your first game: the app's own generators (the Generators page's tavern, shop and
 * people, the village's gods and troubles, the name tables), dealt into the walk's rows. Loaded only
 * when Surprise me is first pressed, so the generators' lists stay off the first page.
 *
 * What a generator says only the GM should know (a person's secret, a tavern's rumours, a shop's
 * hook, a town's trouble) is written in a `:::gm` passage of the page's text, as the generators write
 * it everywhere else.
 */

const pick = <T>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)]
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)
const gm = (text: string) => `:::gm\n${text}\n:::`

export type TownKind = 'Village' | 'Town' | 'City'
export type PlaceKind = 'Inn' | 'Shop' | 'Temple' | 'Landmark' | 'Other place'

const TOWNS: [TownKind, string][] = [
  ['Town', 'A market town on a river crossing, loud on fair days'],
  ['Town', 'A walled hill town under the old lord’s keep'],
  ['Village', 'A fishing village at the end of the coast road'],
  ['Town', 'A mining town of carts, bells and soot'],
  ['Village', 'A crossroads village that lives off travellers'],
  ['City', 'A crowded port city where every ship brings a rumour'],
]

/** A town: a name from the name tables, a line, and a trouble for the GM. */
export function surpriseTown() {
  const [kind, line] = pick(TOWNS)
  return { name: generateName('place', 'common'), kind, line, body: gm(`**Trouble:** ${pick(VILLAGE_TROUBLE)}`) }
}

const LANDMARKS: [string, string, string][] = [
  ['The Old Watchtower', 'Empty for years, yet lights are seen there at night', 'Smugglers use its cellar; the watch is paid to look away.'],
  ['The Hanging Bridge', 'The only way across the gorge, and it creaks', 'One of its ropes has been cut most of the way through.'],
  ['The Standing Stone', 'Older than the town; nobody farms near it', 'On the longest night it hums, and something answers from under the hill.'],
  ['The Drowned Mill', 'Its wheel still turns, though the mill has been empty for years', 'The miller never left: he is walled up in the grain loft.'],
]

export interface PlaceDeal {
  name: string
  line: string
  /** The page's text, with any secret in a GM-only passage. */
  body?: string
  keeper?: GeneratedNpc
}

/** One place of the kind asked for: a tavern or a shop with its keeper, a temple with its priest, a landmark. */
export function surprisePlace(kind: PlaceKind, coins?: MenuCoins): PlaceDeal {
  if (kind === 'Inn') {
    const t = generateTavern(coins)
    // The opening line names the keeper and the patrons, who are people of their own here (or not at all).
    const body = t.body.split('\n\n').filter((p) => !p.startsWith('A tavern') && !p.startsWith('### Patrons')).join('\n\n')
    return { name: t.name, line: cap(t.summary.replace(/^Tavern, /, '')), body, keeper: t.keeper }
  }
  if (kind === 'Shop') {
    const s = generateShop(pick(SHOP_KIND_NAMES))
    const haggle = s.fields.find((f) => f.key === 'Haggling')?.value ?? ''
    const body = s.body.split('\n\n').filter((p) => p.startsWith(':::gm')).join('\n\n')
    return { name: s.name, line: `${s.summary}; the owner ${haggle}`, body, keeper: s.keeper }
  }
  if (kind === 'Temple') {
    const god = pick(TEMPLE_GODS)
    return { name: `The temple of ${god}`, line: `A small temple to ${god}`, body: gm(pick(TEMPLE_SECRETS)), keeper: generateNpc('priest') }
  }
  const [name, line, secret] = pick(LANDMARKS)
  return { name, line, body: gm(secret) }
}

/** A person: name, who they are and a line; their page's text (with the secret GM only) comes from the generator. */
export function surprisePerson(role?: string) {
  return generateNpc(role)
}

/** “Gruff but fair human; wants to pay off a debt”: a generated person in a line. */
export const npcLine = (n: GeneratedNpc) => `${cap(n.manner)} ${n.ancestry}; wants ${n.wants}`

const FIGHTS: { name: (town: string) => string; foes: string[] }[] = [
  { name: (town) => `Ambush on the road out of ${town}`, foes: ['4 bandits hp 11 ac 12', 'bandit captain hp 65 ac 15'] },
  { name: () => 'Wolves at dusk', foes: ['3 wolves hp 11 ac 13', 'dire wolf hp 37 ac 14'] },
  { name: (town) => `Cultists under ${town}`, foes: ['4 cultists hp 9 ac 12', 'cult fanatic hp 33 ac 13'] },
]

/** Three scenes and a fight, built from the town and the people made in step 3 (Suggest scenes). */
export function suggestScenes(made: { town?: { id: string; name: string }; places: { id: string; name: string; tags: string[] }[]; people: { id: string; name: string; parentId?: string }[] }) {
  const town = made.town?.name ?? 'town'
  const inn = made.places.find((p) => p.tags.includes('tavern')) ?? made.places[0]
  const someone = made.people.find((p) => p.parentId !== inn?.id) ?? made.people[0]
  const fight = pick(FIGHTS)
  return {
    start: pick([
      `Rain on the road, and the gates of ${town} are shutting for the night as the party runs for them.`,
      `A bell is ringing in ${town} as the party arrives, and nobody will say why.`,
      `The party wakes in ${inn?.name ?? `an inn in ${town}`} to shouting in the street below.`,
    ]),
    scenes: [
      { text: `A warm welcome at ${inn?.name ?? 'the inn'}, and a rumour worth chasing`, where: inn?.id ?? '' },
      { text: someone ? `${someone.name} asks the party for help, quietly` : 'Someone asks the party for help, quietly', where: someone?.parentId ?? '' },
      { text: fight.name(town), where: made.town?.id ?? '', fight: true },
    ],
    fight: { name: fight.name(town), foes: fight.foes },
  }
}
