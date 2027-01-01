import { blankEntity, type Entity } from './db'
import { saidFor } from './generatorWords'

/**
 * Starter random tables: ready-made, editable tables a GM can add to a world in one click, so the
 * table roller isn't empty on day one. Entries can roll dice ({1d6}) like any other table. They
 * stay system-agnostic.
 */

export interface StarterTable {
  name: string
  summary: string
  entries: string[]
}

export const STARTER_TABLES: StarterTable[] = [
  {
    name: 'Tavern rumours',
    summary: 'What the regulars are muttering about',
    entries: [
      'Lights have been seen in the old watchtower at night.',
      'A merchant caravan went missing on the east road, {1d4+1} wagons and all.',
      'Someone is buying up all the silver in town.',
      'The well water has tasted of copper since the tremor.',
      'A noble is hiring discreet adventurers. No questions asked.',
      'The temple’s relic is a fake; the real one was stolen years ago.',
      'Wolves are walking on two legs in the forest.',
      'The old miller died, but his mill still turns at night.',
      'There’s a reward for whoever clears the sewer of “the thing”.',
      'A stranger paid for every drink in the house last night, in coins nobody recognised.',
      'The ferryman refuses to cross after dark, and won’t say why.',
      'Somebody dug up the graveyard’s oldest grave, and filled it in again.',
    ],
  },
  {
    name: 'Plot hooks',
    summary: 'A reason to go somewhere, right now',
    entries: [
      'A dying messenger presses a sealed letter into a hero’s hand.',
      'A child begs the party to find a lost pet that went into the old ruins.',
      'A rival group of adventurers is heading for the same prize, a day ahead.',
      'The party wakes up owing {2d10}0 gold to someone they don’t remember meeting.',
      'A statue in the town square has started weeping.',
      'An old friend sends word: “Come quickly. Trust no one in red.”',
      'Bounty posters show a face exactly like one of the heroes’.',
      'A storm wrecks a ship nearby; something crawls out of the hold.',
      'The local lord offers land to whoever ends the bandit raids.',
      'A map turns up in a second-hand book, marked with today’s date.',
      'A festival’s guest of honour has gone missing the night before it starts.',
      'A god’s priest says the party appeared in a vision. It did not end well.',
    ],
  },
  {
    name: 'Road encounters',
    summary: 'Who or what is on the road today',
    entries: [
      'A merchant with a broken wagon wheel, eager to pay for help.',
      'Pilgrims singing on their way to a shrine; one of them is not who they say.',
      'A toll gate that wasn’t here last week, run by bored “soldiers”.',
      'A fresh grave by the roadside, a sword stuck in the earth for a marker.',
      '{1d6+2} bandits, hungry rather than brave.',
      'A lost courier who has forgotten their message.',
      'A travelling circus with a caged beast that speaks.',
      'A patrol hunting a deserter, who is hiding in a ditch nearby.',
      'A farmer’s cart of turnips, and a very nervous stowaway under them.',
      'Storm clouds and a shepherd’s hut with the door wide open.',
      'A knight who challenges anyone who wants to cross the bridge.',
      'Nothing at all. Too quiet. The birds have stopped singing.',
    ],
  },
  {
    name: 'Wilderness encounters',
    summary: 'Forest, hills and wild places',
    entries: [
      'A wounded beast, more frightened than dangerous.',
      'Hunters’ snares, one holding something that shouldn’t exist.',
      'A ring of mushrooms; anyone who steps in hears music.',
      'An abandoned camp, the fire still warm, {1d4} bedrolls.',
      'A hermit who trades advice for news of the outside world.',
      'A pack of {1d6+1} wolves shadowing the party at a distance.',
      'A ruined shrine to a nature spirit, overgrown but tended.',
      'A river in flood where the ford should be.',
      'Giant footprints, a day old, heading where the party is going.',
      'A tree carved with the names of travellers; the last one is a hero’s.',
      'Bandits’ lookout in the treetops, signalling with mirrors.',
      'A hidden valley full of strange, peaceful creatures.',
    ],
  },
  {
    name: 'Dungeon dressing',
    summary: 'What’s in this room, besides trouble',
    entries: [
      'Scratch marks counting days on the wall: {3d20} of them.',
      'A collapsed tunnel with a draught coming through the rubble.',
      'An old campfire and a torn page from someone’s journal.',
      'Bones arranged in a neat, deliberate spiral.',
      'A puddle that reflects a different ceiling.',
      'Rusted manacles, one still locked around a bony wrist.',
      'A faded mural of the dungeon’s builders, one face scratched out.',
      'Dripping water and the faint smell of the sea.',
      'A door painted on the wall. It doesn’t open. Probably.',
      'Spider webs thick as curtains, recently torn through.',
      'A shrine with fresh offerings. Someone still comes here.',
      'Total silence: no echo, no drip, nothing.',
    ],
  },
  {
    name: 'Trinkets',
    summary: 'Small, odd things found in pockets and chests',
    entries: [
      'A tiny silver bell with no clapper.',
      'A glass eye that sometimes seems to look around.',
      'A pressed flower from a plant nobody has seen.',
      'A wooden token stamped “ONE FREE DRINK”.',
      'A key on a chain, warm to the touch.',
      'A letter that ends mid-sentence.',
      'A coin with a different face on each side, neither a ruler you know.',
      'A whistle that only cats seem to hear.',
      'A child’s drawing of the party. It is dated next year.',
      'A vial of sand that falls upwards.',
      'A ring too small for any finger.',
      'A lock of hair tied with a blue ribbon.',
    ],
  },
  {
    name: 'NPC quirks',
    summary: 'Make anyone memorable in one line',
    entries: [
      'Ends every sentence as if it were a question?',
      'Collects buttons and asks for yours.',
      'Hums the same four notes over and over.',
      'Refers to themselves by their full name.',
      'Is terrified of birds.',
      'Constantly eating something crunchy.',
      'Quotes a holy book, slightly wrong.',
      'Never quite makes eye contact.',
      'Laughs at their own jokes before the punchline.',
      'Keeps a running tally of favours owed.',
      'Speaks very, very quietly; you lean in.',
      'Names everything: their sword, their horse, their spoon.',
    ],
  },
  {
    name: 'Town events',
    summary: 'What’s happening in town today',
    entries: [
      'Market day: crowds, pickpockets and bargains.',
      'A public hanging at noon; the condemned swears they’re innocent.',
      'A wedding procession blocks the main street.',
      'The town crier announces new taxes; the crowd turns ugly.',
      'A fire breaks out in the tanners’ quarter.',
      'A famous bard is in town for one night only.',
      'Soldiers are searching every house for a fugitive.',
      'A strange ship has docked; nobody has come ashore.',
      'The guilds are on strike; nothing can be bought or mended.',
      'A religious festival: masks, music and too much wine.',
      'A beast has escaped from the menagerie.',
      'Nothing much. Children play, dogs bark, the baker burns the bread.',
    ],
  },
]

/**
 * Four tables for making up a beast the way the old bestiaries did: every creature has a strange
 * habit, a meaning, a use and one weakness. They come with the Beast kind of page (src/beasts.ts)
 * and are offered with the other starter tables. The lines are the app's own.
 */
export const BEAST_TABLES: StarterTable[] = [
  {
    name: 'Beast: a strange habit',
    summary: 'What everybody knows it does',
    entries: [
      'Sweeps away its own tracks with its tail.',
      'Sleeps with its eyes open, and is never truly off guard.',
      'Its young are born dead or shapeless, and a parent wakes or shapes them after {1d4+1} days.',
      'Copies a human voice and calls people by name at night.',
      'Weeps over whatever it has just eaten.',
      'Posts a sentry that holds a stone, so that falling asleep wakes it.',
      'Changes its colour to match whatever it stands against.',
      'Buries something precious it makes, so that nobody else can have it.',
      'Lays its eggs when one star rises, and forgets them at once.',
      'Carries its food home stuck on its own spines, horns or feathers.',
      'Plays dead, tongue out, until something comes to feed on it.',
      'Takes one mate for life, and after that none.',
      'Travels in a line where each rests on the one in front, and the leader goes to the back when tired.',
      'Calls out the hours, day and night, on one day of the year.',
      'Walks backwards to its lair so that its trail leads away.',
      'Will not strike anyone who lies down before it.',
      'Steals the eggs or young of its own kind and raises them, until they hear their real mother.',
      'Drives its young out as soon as they can hunt, with blows.',
      'Takes the old of its kind on its back and feeds them, as it was once fed.',
      'Burns, drowns or buries itself when old, and comes back young.',
    ],
  },
  {
    name: 'Beast: what it stands for',
    summary: 'What people mean when they paint or name it',
    entries: [
      'A ruler’s mercy: it spares whoever yields.',
      'A parent’s sacrifice.',
      'Envy: it would sooner hide a treasure than share it.',
      'Watchfulness through the night.',
      'Renewal: the old made young again.',
      'The traitor who smiles first.',
      'Faithfulness after a death.',
      'Children who care for their parents when they are old.',
      'Vanity, and what it distracts you from.',
      'Honour held dearer than life.',
      'A small courage that brings down a great terror.',
      'A sweet thing that kills.',
      'The well-ordered commonwealth, where everybody has a task.',
      'Starting well and giving up.',
      'Being of two natures, and at home in neither.',
      'Putting off until tomorrow.',
      'A debt remembered for a lifetime.',
      'Thrift and foresight against the winter.',
      'The one who cannot be forced, only won.',
      'Shelter that holds only while you stay inside it.',
    ],
  },
  {
    name: 'Beast: what its parts are good for',
    summary: 'Why people hunt it, keep it or pay for it',
    entries: [
      'Its horn or tooth, dipped in a cup, takes the poison out.',
      'A stone from its head or eye, held under the tongue, shows what is coming.',
      'Its fat is a salve for burns, and the only one for burns it caused itself.',
      'Its feathers or scales shine in the dark and mark a path.',
      'Its dung is a paint that hides age, until the wearer sweats.',
      'Its hide turns a blade, {1d4} times, and then is ordinary leather.',
      'Its blood, while still warm, softens a stone that nothing else can cut.',
      'Cloth spun from its coat is cleaned by fire, not burnt.',
      'A tuft of its hair is the heart of every love charm sold here.',
      'Its nest is built of a spice worth its weight in silver.',
      'Its cry at night puts thieves and worse to flight.',
      'Its skin, wrapped round a staff, keeps off the cold.',
      'Its lick or its breath heals a wound.',
      'Its bones, burnt, drive serpents from a house for a year.',
      'Its gall clears clouded eyes.',
      'Brought to a sickbed, it shows whether the patient will live.',
      'Its web, wool or down stops bleeding.',
      'Steeped in wine, a part of it brings a sleep deep enough for the surgeon.',
      'Its shed skin, horn or tail is the badge of office of someone important here.',
      'Nothing at all. The trade in its parts is a swindle, and a profitable one.',
    ],
  },
  {
    name: 'Beast: its one weakness',
    summary: 'How it is caught, turned or beaten',
    entries: [
      'Its own reflection: it stops to stare, or dies of what it sees.',
      'The crow of a cock.',
      'A particular small animal, which is its born enemy and does not fear it.',
      'A common herb, carried or worn: {1d4} sprigs are enough.',
      'Music. It stands still to listen, or sleeps.',
      'Someone innocent sitting alone. It comes and lays down its head.',
      'The smell of a certain tree, or that tree’s shadow, which it will not cross.',
      'It cannot turn its neck. Keep behind it.',
      'It has no knees. If it falls, it cannot rise.',
      'Mud across its doorstep: it will be caught sooner than dirty itself.',
      'Wine left where it drinks.',
      'Being seen first. Whoever sees the other first has the mastery.',
      'It plays in the thickets by the water, and tangles itself there.',
      'A blow to the tail, not the head, where its life really is.',
      'Thunder, which makes it shut itself away and spoils what it was making.',
      'Its long sleep after feeding: {1d4+1} days in which nothing wakes it.',
      'It must kneel to drink, and cannot see while it does.',
      'A wind from one quarter, which carries it off or strikes it blind.',
      'A person with nothing on. It attacks only the clothed.',
      'Its own young, who are the death of it in the end.',
    ],
  },
]

/** The starter tables as this world should read them: a world with no game speaks of people and stories, not of a party (WORLDBUILDING-13). */
export const starterTablesFor = (building: boolean): StarterTable[] =>
  building ? STARTER_TABLES.map((t) => ({ name: saidFor(t.name, { building }), summary: saidFor(t.summary, { building }), entries: t.entries.map((x) => saidFor(x, { building })) })) : STARTER_TABLES

/** A starter table as a GM-only random-table page. */
export function starterTableEntity(worldId: string, t: StarterTable): Entity {
  const e = blankEntity(worldId, 'table', t.name)
  e.summary = t.summary
  e.entries = [...t.entries]
  e.tags = ['starter']
  return e
}
