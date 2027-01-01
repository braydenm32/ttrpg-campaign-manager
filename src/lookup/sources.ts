/**
 * Where "Look it up" searches, for each game in GAME_SYSTEMS (src/db.ts).
 *
 * Three kinds of source:
 *  - 'open5e': the Open5e API, which serves the D&D System Reference Documents (5.1 for 2014, 5.2 for
 *    2024). Both SRDs are released under Creative Commons Attribution 4.0, so the text can be copied
 *    into a page as long as the page says where it came from.
 *  - 'wiki': a fan wiki that runs MediaWiki (Fandom wikis, PathfinderWiki, Starfinder Wiki). Their
 *    text is Creative Commons Attribution-ShareAlike; the licence is read from the wiki itself and
 *    written under the copied text with a link back to the article.
 *  - 'bundled': rules that come with the app itself (public/rules/, made by a script in scripts/), so
 *    no other site is asked: the Daggerheart SRD, under the Darrington Press Community Gaming License,
 *    and the Pathfinder 2e and Starfinder 2e core rulebooks, under the ORC License
 *    (scripts/build-paizo.mjs; the books are named in each entry, see docs/RULES-LICENSES.md); the
 *    Pathfinder 1e and Starfinder 1e ones, under the Open Game License, which must travel with them
 *    (public/rules/OGL.txt); and the Blades in the Dark SRD, under CC BY 3.0. One with no monsters or
 *    other foes to put in a fight says `foes: false`.
 *  - 'peek': a site the app may ask but never copy from (the Fashion History Timeline: its text is
 *    non-commercial and its pictures are museums'). A search shows its titles, a line and a small picture,
 *    each a link to the site in a new tab; nothing is kept. It has a plain `search` link too, for where
 *    its server won't answer the app.
 *  - 'objects': museums that give their pictures away (The Met, Smithsonian 3D: src/realObjects.ts).
 *    Look it up shows “Find a real object” in place of its own search box.
 *  - 'web': a site that has no open API, or whose rules text isn't free to copy here (Archives of Nethys, for the books not built in,
 *    D&D Beyond, Shadowdark…). Search opens that site in a new tab instead.
 *
 * Besides the games' sources there are the worldbuilding references (REFERENCE_SOURCES, further down):
 * Wikipedia as a 'wiki', and sites about the real past that only open in a new tab.
 *
 * Every 'open5e' and 'wiki' host must also be in the connect-src of the security policy
 * (public/_headers and src-tauri/tauri.conf.json), or the browser won't let the app ask it.
 */

import { OBJECT_APIS } from '../realObjects'
import { FASHION_API } from './fashionSearch'

export type LookupKind = 'open5e' | 'wiki' | 'bundled' | 'web' | 'peek' | 'objects'

export interface LookupSource {
  id: string
  /** The name shown on its button and under copied text. */
  name: string
  kind: LookupKind
  /** What it's good for, one short line. */
  blurb: string
  /** Its home page. */
  site: string
  /** bundled: the file in public/ that holds it. */
  data?: string
  /** bundled: false when its rules have no foes to add to a fight (src/statBlocks.tsx). */
  foes?: boolean
  /** open5e: the document key (srd-2014, srd-2024). */
  document?: string
  /** wiki: where its MediaWiki API might live (tried in order, the first that answers is kept). peek and objects: every address the app asks. */
  apis?: string[]
  /** wiki: an article's address, from its title. */
  article?: (title: string) => string
  /** web: the address of a search for these words. */
  search?: (q: string) => string
  /** The licence, when it's fixed (wikis say theirs when asked). */
  licence?: { name: string; url: string }
}

const CC_BY_4 = {
  name: 'CC BY 4.0',
  url: 'https://creativecommons.org/licenses/by/4.0/',
}

const fandom = (sub: string, name: string, blurb: string): LookupSource => ({
  id: sub,
  name,
  kind: 'wiki',
  blurb,
  site: `https://${sub}.fandom.com`,
  apis: [`https://${sub}.fandom.com/api.php`],
  article: (t) => `https://${sub}.fandom.com/wiki/${encodeURIComponent(t.replace(/ /g, '_'))}`,
})

/** A small wiki that keeps MediaWiki under /w/ (PathfinderWiki and Starfinder Wiki today) or /mediawiki/ (we try both, /w/ first: a wrong address costs a refused request and a second or two). */
const mediawiki = (id: string, host: string, name: string, blurb: string): LookupSource => ({
  id,
  name,
  kind: 'wiki',
  blurb,
  site: `https://${host}`,
  apis: [`https://${host}/w/api.php`, `https://${host}/mediawiki/api.php`, `https://${host}/api.php`],
  article: (t) => `https://${host}/wiki/${encodeURIComponent(t.replace(/ /g, '_'))}`,
})

const web = (id: string, name: string, blurb: string, site: string, search: (q: string) => string): LookupSource => ({
  id,
  name,
  kind: 'web',
  blurb,
  site,
  search,
})
const q = encodeURIComponent
/** A web search kept to one site, for sites without a search address of their own. */
const siteSearch = (host: string) => (words: string) => `https://duckduckgo.com/?q=${q(`site:${host} ${words}`)}`

/** The Medieval Bestiary answers at this address and at bestiary.ca; every link to it is built from here. */
export const BESTIARY_SITE = 'https://medievalbestiary.info'

export const SOURCES: Record<string, LookupSource> = {
  srd2014: {
    id: 'srd2014',
    name: 'D&D 5e SRD 5.1',
    kind: 'open5e',
    blurb: 'Spells, monsters, magic items, conditions and rules from the 2014 System Reference Document.',
    site: 'https://open5e.com',
    document: 'srd-2014',
    licence: CC_BY_4,
  },
  srd2024: {
    id: 'srd2024',
    name: 'D&D 5e SRD 5.2',
    kind: 'open5e',
    blurb: 'Spells, monsters, magic items, conditions and rules from the 2024 System Reference Document.',
    site: 'https://open5e.com',
    document: 'srd-2024',
    licence: CC_BY_4,
  },
  forgottenrealms: fandom('forgottenrealms', 'Forgotten Realms Wiki', 'Places, people, gods and history of the Forgotten Realms.'),
  pathfinderwiki: mediawiki('pathfinderwiki', 'pathfinderwiki.com', 'PathfinderWiki', 'Golarion: places, people, gods and history.'),
  starfinderwiki: mediawiki('starfinderwiki', 'starfinderwiki.com', 'Starfinder Wiki', 'The Pact Worlds and beyond: places, people and history.'),
  lovecraft: fandom('lovecraft', 'Lovecraft Wiki', 'The Cthulhu Mythos: beings, books, places and people.'),
  cyberpunk: fandom('cyberpunk', 'Cyberpunk Wiki', 'Night City and the Time of the Red: corps, gangs, people and gear.'),
  whitewolf: fandom('whitewolf', 'White Wolf Wiki', 'The World of Darkness: clans, sects, disciplines and characters.'),

  dndbeyond: web('dndbeyond', 'D&D Beyond', 'Rules you own on D&D Beyond.', 'https://www.dndbeyond.com', (w) => `https://www.dndbeyond.com/search?q=${q(w)}`),
  aon2e: web('aon2e', 'Archives of Nethys', 'The official Pathfinder 2e rules.', 'https://2e.aonprd.com', (w) => `https://2e.aonprd.com/Search.aspx?q=${q(w)}`),
  aon1e: web('aon1e', 'Archives of Nethys', 'The official Pathfinder 1e rules.', 'https://aonprd.com', (w) => `https://aonprd.com/Search.aspx?Query=${q(w)}`),
  aonsf2e: web(
    'aonsf2e',
    'Archives of Nethys',
    'The official Starfinder 2e rules.',
    'https://2e.aonsrd.com',
    (w) => `https://2e.aonsrd.com/Search.aspx?q=${q(w)}`,
  ),
  aonsf1e: web(
    'aonsf1e',
    'Archives of Nethys',
    'The official Starfinder 1e rules.',
    'https://aonsrd.com',
    (w) => `https://aonsrd.com/Search.aspx?Query=${q(w)}`,
  ),
  d20pfsrd: web('d20pfsrd', 'd20pfsrd', 'Pathfinder 1e rules, including third-party books.', 'https://www.d20pfsrd.com', siteSearch('d20pfsrd.com')),
  daggerheart: {
    id: 'daggerheart',
    name: 'Daggerheart SRD 1.0',
    kind: 'bundled',
    blurb: 'Adversaries, environments, classes, domain cards, ancestries, gear and the core rules. Built into the app.',
    site: 'https://www.daggerheart.com',
    data: 'rules/daggerheart.json',
  },
  pf2e: {
    id: 'pf2e',
    name: 'Pathfinder 2e core rules',
    kind: 'bundled',
    blurb: 'Creatures, spells, feats, items, actions and conditions from Player Core 1 and 2, GM Core, Monster Core 1 and 2 and NPC Core. Built into the app.',
    site: 'https://paizo.com/pathfinder',
    data: 'rules/pf2e.json',
  },
  sf2e: {
    id: 'sf2e',
    name: 'Starfinder 2e core rules',
    kind: 'bundled',
    blurb: 'Creatures, spells, feats, gear, actions and conditions from Player Core, GM Core, Alien Core and Tech Core. Built into the app.',
    site: 'https://paizo.com/starfinder',
    data: 'rules/sf2e.json',
  },
  pf1e: {
    id: 'pf1e',
    name: 'Pathfinder 1e core rules',
    kind: 'bundled',
    blurb: 'Creatures, spells, feats, magic items, gear, classes, conditions and rules from the Core Rulebook, Advanced Player’s Guide, GameMastery Guide, Ultimate Magic, Combat and Equipment, and Bestiary 1 to 4. Built into the app.',
    site: 'https://paizo.com/pathfinder',
    data: 'rules/pf1e.json',
  },
  sf1e: {
    id: 'sf1e',
    name: 'Starfinder 1e core rules',
    kind: 'bundled',
    blurb: 'Creatures, spells, feats, weapons, armor, gear, classes, conditions and rules from the Core Rulebook, Alien Archive 1 to 4, Armory and Character Operations Manual. Built into the app.',
    site: 'https://paizo.com/starfinder',
    data: 'rules/sf1e.json',
  },
  shadowdark: web(
    'shadowdark',
    'The Arcane Library',
    'Shadowdark’s publisher (its rules text isn’t free to copy).',
    'https://www.thearcanelibrary.com',
    (w) => `https://duckduckgo.com/?q=${q(`Shadowdark RPG ${w}`)}`,
  ),
  blades: {
    id: 'blades',
    name: 'Blades in the Dark SRD',
    kind: 'bundled',
    blurb: 'Actions, position and effect, stress, trauma and harm, clocks, crews, downtime and special abilities. Built into the app.',
    site: 'https://bladesinthedark.com',
    data: 'rules/blades.json',
    foes: false,
  },
  bladesite: web(
    'bladesite',
    'Blades in the Dark',
    'The game’s own site, with its playbooks and downloads.',
    'https://bladesinthedark.com',
    siteSearch('bladesinthedark.com'),
  ),
  chaosium: web(
    'chaosium',
    'Chaosium',
    'Call of Cthulhu’s publisher.',
    'https://www.chaosium.com',
    (w) => `https://duckduckgo.com/?q=${q(`Call of Cthulhu 7e ${w}`)}`,
  ),
  rtalsorian: web(
    'rtalsorian',
    'R. Talsorian Games',
    'Cyberpunk RED’s publisher.',
    'https://rtalsorian.com',
    (w) => `https://duckduckgo.com/?q=${q(`Cyberpunk RED ${w}`)}`,
  ),

  /**
   * Worldbuilding references: sites about the real world's past that a made-up world can borrow from.
   * They belong to no game, so they are never in SYSTEM_SOURCES (which the fight list reads for
   * monsters); Look it up shows them in a section of their own, for every game and for worlds with no
   * game at all. Only Wikipedia is read by the app (its text is CC BY-SA, so it can be kept as a page
   * with its credit line); the others say their text and pictures aren't free to copy, so they open in a
   * new tab with the search already made.
   */
  wikipedia: {
    id: 'wikipedia',
    name: 'Wikipedia',
    kind: 'wiki',
    blurb: 'The real world to borrow from: peoples, crafts, trades, clothes, weapons, beliefs, beasts and history.',
    site: 'https://en.wikipedia.org',
    apis: ['https://en.wikipedia.org/w/api.php'],
    article: (t) => `https://en.wikipedia.org/wiki/${encodeURIComponent(t.replace(/ /g, '_'))}`,
  },
  /** The app's own retelling (reference/bestiary/, scripts/build-bestiary.mjs): each beast links to its page at The Medieval Bestiary. */
  beasts: {
    id: 'beasts',
    name: 'Beast lore',
    kind: 'bundled',
    blurb: 'What the old bestiaries said of 128 beasts, birds, serpents and sea creatures, real and fabled, and what each stood for. Built into the app, in its own words.',
    site: BESTIARY_SITE,
    data: 'rules/bestiary.json',
  },
  bestiary: web(
    'bestiary',
    'The Medieval Bestiary',
    'What the Middle Ages believed about animals, real and imagined, and what each one stood for.',
    BESTIARY_SITE,
    (w) => `${BESTIARY_SITE}/search.htm?q=${q(w)}`,
  ),
  /** Asked live, shown as links with a small picture, never kept (src/lookup/fashionSearch.ts). */
  fashion: {
    ...web(
      'fashion',
      'Fashion History Timeline',
      'What people wore, decade by decade from 1400, with a dictionary of garments (Fashion Institute of Technology).',
      'https://fashionhistory.fitnyc.edu',
      (w) => `https://fashionhistory.fitnyc.edu/?s=${q(w)}`,
    ),
    kind: 'peek',
    apis: [FASHION_API],
  },
  /** “Find a real object”: The Met and Smithsonian 3D, whose pictures are free to copy (src/realObjects.ts). */
  objects: {
    id: 'objects',
    name: 'Real objects',
    kind: 'objects',
    blurb: 'Real swords, cups, keys, crowns, books and bones from The Met and the Smithsonian, whose pictures are free to use.',
    site: 'https://www.metmuseum.org/art/collection',
    apis: OBJECT_APIS,
  },
  heraldry: web(
    'heraldry',
    'SCA College of Arms',
    'How coats of arms are designed and described: rules, a glossary and primers.',
    'https://heraldry.sca.org',
    siteSearch('heraldry.sca.org'),
  ),
  objects3d: web(
    'objects3d',
    'Smithsonian 3D',
    'Real objects to turn around on screen: skulls, fossils, bronzes, statues, masks and vessels.',
    'https://3d.si.edu',
    (w) => `https://3d.si.edu/explore?edan_q=${q(w)}`,
  ),
  cookery: web(
    'cookery',
    'Medieval Cookery',
    'What was cooked and eaten: recipes and a search across the cookbooks of the 14th to 16th centuries.',
    'https://www.medievalcookery.com',
    (w) => `https://www.medievalcookery.com/search/search.html?term=${q(w)}&file=all`,
  ),
}

/** The worldbuilding references, in the order they're shown. */
export const REFERENCE_SOURCES = ['wikipedia', 'beasts', 'objects', 'bestiary', 'fashion', 'heraldry', 'objects3d', 'cookery']

/** The references as sources. */
export const referenceSources = (): LookupSource[] => REFERENCE_SOURCES.map((id) => SOURCES[id])

/** Each game's sources, the most useful first. Games not listed (System agnostic, Other) can pick from all of them. */
export const SYSTEM_SOURCES: Record<string, string[]> = {
  'D&D 5e (2014)': ['srd2014', 'forgottenrealms', 'dndbeyond'],
  'D&D 5e (2024)': ['srd2024', 'forgottenrealms', 'dndbeyond'],
  'Pathfinder 2e': ['pf2e', 'pathfinderwiki', 'aon2e'],
  'Pathfinder 1e': ['pf1e', 'pathfinderwiki', 'aon1e', 'd20pfsrd'],
  'Starfinder 2e': ['sf2e', 'starfinderwiki', 'aonsf2e'],
  'Starfinder 1e': ['sf1e', 'starfinderwiki', 'aonsf1e'],
  'Call of Cthulhu 7e': ['lovecraft', 'chaosium'],
  Daggerheart: ['daggerheart'],
  Shadowdark: ['shadowdark'],
  'Cyberpunk RED': ['cyberpunk', 'rtalsorian'],
  'Vampire: The Masquerade 5e': ['whitewolf'],
  'Blades in the Dark': ['blades', 'bladesite'],
}

/** The games that have sources, in the order of GAME_SYSTEMS. */
export const LOOKUP_SYSTEMS = Object.keys(SYSTEM_SOURCES)

/** The sources for a world's game; for a game without its own list, the D&D 5e (2024) ones to start with. */
export function sourcesFor(system: string): LookupSource[] {
  return (SYSTEM_SOURCES[system] ?? SYSTEM_SOURCES['D&D 5e (2024)']).map((id) => SOURCES[id])
}

/** Every host the app asks directly (for the security policy test). */
export const LOOKUP_HOSTS = [
  'https://api.open5e.com',
  ...Object.values(SOURCES)
    .flatMap((s) => s.apis ?? [])
    .map((u) => new URL(u).origin),
].filter((h, i, all) => all.indexOf(h) === i)
