import { playersDetails } from './details'
import type { Detail, Entity } from './db'

/**
 * Dress: a detail called "Dress" (or Clothing, Attire…) whose words name a real period or people
 * ("1480s", "15th century", "Byzantine", "Tudor", "Hanfu") gets a link to what was worn then, on the
 * Fashion Institute of Technology's Fashion History Timeline where it has an essay (every decade
 * from 1400, and Byzantine) and on Wikipedia for the rest.
 *
 * Nothing is kept for it: the detail stays plain words (`Detail.value`), and the link is worked out
 * from those words on whatever device shows the page, so players get it with the detail and a
 * detail kept from them brings no link. The table below is only names and addresses; none of either
 * site's text or pictures is in the app.
 *
 * A person with no Dress of their own shows the Dress of a page they are tied to (`dressOf`): the
 * first of their link details that has one (their culture, their house, their order), else the
 * nearest place they are in. Only pages the reader has count, and only details the reader may see.
 */

const FIT = 'https://fashionhistory.fitnyc.edu'
/** A Wikipedia article by its title; a title that has moved lands on Wikipedia's search for it instead of a dead page. */
const wiki = (title: string) => `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(title)}`

export interface DressLink {
  /** Where the link goes. */
  url: string
  /** The site it is on, for the link's hover text. */
  site: 'Fashion History Timeline' | 'Wikipedia'
  /** What it shows: "the 1480s", "Byzantine dress". */
  about: string
}

/** Details that say what someone wears. */
export const isDressKey = (key: string) => /^(dress|clothing|clothes|attire|garb|costume|fashion|wears|what (they|he|she) wears?)$/i.test(key.trim())

const fit = (path: string, about: string): DressLink => ({ url: `${FIT}/${path}/`, site: 'Fashion History Timeline', about })
const wp = (title: string, about: string): DressLink => ({ url: wiki(title), site: 'Wikipedia', about })

/** The Timeline's essay for a year: a decade from 1400 to 2019, a half century for the 1300s. */
function forYear(year: number): DressLink | undefined {
  if (year >= 1400 && year <= 2019) {
    const d = Math.floor(year / 10) * 10
    return fit(`${d}-${d + 9}`, `the ${d}s`)
  }
  if (year >= 1300 && year < 1350) return fit('1300-1349', '1300 to 1349')
  if (year >= 1350 && year < 1400) return fit('1350-1399', '1350 to 1399')
  if (year >= 1200 && year < 1300) return wp('1200–1300 in European fashion', 'the 1200s')
  if (year >= 1100 && year < 1200) return wp('1100–1200 in European fashion', 'the 1100s')
  if (year >= 400 && year < 1100) return wp('Early medieval European dress', 'the early Middle Ages')
  return undefined
}

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth', 'twentieth', 'twenty-first']
const nth = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`

/** A whole century: the Timeline's list for the 14th on, Wikipedia before. */
function forCentury(n: number): DressLink | undefined {
  if (n >= 14 && n <= 21) return { url: `${FIT}/category/${nth(n)}-century/`, site: 'Fashion History Timeline', about: `the ${nth(n)} century` }
  if (n === 13) return wp('1200–1300 in European fashion', 'the 13th century')
  if (n === 12) return wp('1100–1200 in European fashion', 'the 12th century')
  if (n >= 5 && n <= 11) return wp('Early medieval European dress', `the ${nth(n)} century`)
  return undefined
}

/**
 * Peoples and named ages, the first that matches winning. Each is a word or two a GM would write, and
 * where to read about it. The Timeline's pages for the ancient world are still empty, so those go to Wikipedia.
 */
const NAMED: [RegExp, DressLink][] = [
  [/\bbyzantine|\bbyzantium|\beastern roman/, fit('byzantine', 'Byzantine dress')],
  [/\banglo[- ]saxon|\bsaxon\b/, wp('Anglo-Saxon dress', 'Anglo-Saxon dress')],
  [/\bviking|\bnorse\b|\bnorsem[ae]n/, wp('Viking Age clothing', 'Viking Age dress')],
  [/\bcarolingian|\bfrankish|\bmerovingian|\bmigration period|\bdark ages?\b|\bearly middle ages|\bearly medi(a)?eval/, wp('Early medieval European dress', 'the early Middle Ages')],
  [/\bancient rom(e|an)|\broman\b|\brome\b/, wp('Clothing in ancient Rome', 'ancient Rome')],
  [/\bancient gree(k|ce)|\bgreek\b|\bhellen(ic|istic)/, wp('Clothing in ancient Greece', 'ancient Greece')],
  [/\begypt(ian)?\b|\bpharaonic/, wp('Clothing in ancient Egypt', 'ancient Egypt')],
  [/\bsumer(ian)?\b|\bmesopotamia|\bbabylon|\bassyria|\bbronze age|\bancient world/, wp('Clothing in the ancient world', 'the ancient world')],
  [/\bceltic?\b|\bcelts\b|\bgaul(ish)?\b/, wp('Celtic clothing', 'Celtic dress')],
  [/\bhighland(er)?s?\b|\bscottish clan|\btartan|\bkilt/, wp('Highland dress', 'Highland dress')],
  [/\bhanfu|\bhan chinese|\bchinese\b|\bchina\b|\btang\b|\bsong dynasty|\bming\b|\bhan dynasty/, wp('Hanfu', 'Chinese dress')],
  [/\bkimono|\bjapan(ese)?\b|\bheian|\bedo\b|\bsamurai|\bsengoku/, wp('Japanese clothing', 'Japanese dress')],
  [/\bhanbok|\bkorea(n)?\b|\bjoseon|\bgoryeo/, wp('Hanbok', 'Korean dress')],
  [/\bottoman|\bturk(ish|ey)?\b/, wp('Ottoman clothing', 'Ottoman dress')],
  [/\bpersian?\b|\bsafavid|\bsasanian|\bachaemenid|\biran(ian)?\b/, wp('Persian clothing', 'Persian dress')],
  [/\bmughal|\bindia(n)?\b|\brajput|\bsari\b/, wp('History of clothing in the Indian subcontinent', 'dress in India')],
  [/\bmongol(ian)?s?\b|\bsteppe\b|\bdeel\b/, wp('Deel (clothing)', 'Mongol dress')],
  [/\barab(ian|ic)?\b|\bislamic|\babbasid|\bumayyad|\bmoorish|\bbedouin|\bcaliphate/, wp('Islamic clothing', 'dress in the Islamic world')],
  [/\baztec|\bmexica\b/, wp('Aztec clothing', 'Aztec dress')],
  [/\bmaya(n)?\b/, wp('Maya textiles', 'Maya dress')],
  [/\binca(n)?\b|\bandean/, wp('Andean textiles', 'Andean dress')],
  [/\binuit|\barctic\b/, wp('Inuit clothing', 'Inuit clothing')],
  [/\bs[aá]mi\b|\bg[aá]kti/, wp('Gákti', 'Sámi dress')],
  [/\bafrica(n)?\b|\bashanti|\byoruba|\bmali\b|\bkente/, { url: `${FIT}/category/africa/`, site: 'Fashion History Timeline', about: 'dress in Africa' }],
  [/\brus\b|\brussian?\b|\bmuscov|\bslav(ic)?\b|\bkievan/, wp('Russian traditional costume', 'Russian dress')],
  // Named ages of European dress, each sent to a decade in the middle of it.
  [/\bgothic\b|\bhigh middle ages|\bhigh medi(a)?eval/, forCentury(14)!],
  [/\bburgundian/, fit('1450-1459', 'the Burgundian court, 1450s')],
  [/\blandsknecht/, fit('1520-1529', 'the 1520s')],
  [/\btudor\b|\bhenrician/, fit('1530-1539', 'Tudor dress, 1530s')],
  [/\belizabethan/, fit('1580-1589', 'Elizabethan dress, 1580s')],
  [/\bjacobean/, fit('1610-1619', 'Jacobean dress, 1610s')],
  [/\bcavalier|\bcaroline\b|\bthirty years/, fit('1630-1639', 'the 1630s')],
  [/\bpuritan|\bcommonwealth|\bcivil war\b/, fit('1650-1659', 'the 1650s')],
  [/\brestoration\b/, fit('1660-1669', 'the Restoration, 1660s')],
  [/\bbaroque|\bgolden age of piracy|\bpirate/, forCentury(17)!],
  [/\brococo/, fit('1750-1759', 'Rococo dress, 1750s')],
  [/\bgeorgian\b|\benlightenment/, forCentury(18)!],
  [/\brevolution(ary)?\b|\bdirectoire/, fit('1790-1799', 'the 1790s')],
  [/\bregency|\bnapoleonic|\bempire (line|waist|style)/, fit('1810-1819', 'Regency dress, 1810s')],
  [/\bold west|\bwild west|\bfrontier\b|\bcowboy/, fit('1870-1879', 'the 1870s')],
  [/\bvictorian|\bsteampunk|\bgaslamp|\bgaslight/, forCentury(19)!],
  [/\bedwardian|\bbelle [ée]poque/, fit('1900-1909', 'Edwardian dress, 1900s')],
  [/\bjazz age|\broaring twenties|\bart deco|\bflapper|\bprohibition/, fit('1920-1929', 'the 1920s')],
  [/\bdieselpunk|\bnoir\b|\bpulp\b/, fit('1930-1939', 'the 1930s')],
  [/\brenaissance|\bquattrocento/, forCentury(15)!],
  [/\bmedi(a)?eval|\bmiddle ages|\bfeudal/, wp('English medieval clothing', 'medieval dress')],
]

/** The page about what was worn, for the words of a Dress detail; nothing when they name no period or people the table knows. */
export function dressLink(value: string): DressLink | undefined {
  const v = value.toLowerCase().replace(/[‐‑‒–—]/g, '-')
  // "1480s", "the 1480's"
  const decade = v.match(/\b(1[1-9]\d0|20[01]0)['’]?s\b/)
  if (decade) {
    const found = forYear(Number(decade[1]))
    if (found) return found
  }
  // A people or a named age says more than a bare century beside it ("Byzantine, 10th century").
  for (const [words, link] of NAMED) if (words.test(v)) return link
  // "15th century", "fifteenth century", "15th c."
  const century = v.match(/\b(\d{1,2})(?:st|nd|rd|th)[- ]c(?:entury|ent\.?|\.)?(?![a-z])/)
  if (century) {
    const found = forCentury(Number(century[1]))
    if (found) return found
  }
  const spelt = ORDINALS.findIndex((o) => new RegExp(`\\b${o}[- ]century`).test(v))
  if (spelt >= 0) {
    const found = forCentury(spelt + 1)
    if (found) return found
  }
  // A year by itself, or a span ("1485", "c. 1485", "1480-1489"): its decade.
  const year = v.match(/\b(1[0-9]\d\d|20[01]\d|[4-9]\d\d)\b/)
  if (year) return forYear(Number(year[1]))
  return undefined
}

/**
 * Things to offer while a Dress detail is typed: the named ages and peoples, then the centuries, then
 * each decade the Timeline has an essay for. Anything else can still be typed.
 */
export const DRESS_IDEAS: string[] = [
  'Ancient Egypt',
  'Ancient Greece',
  'Ancient Rome',
  'Celtic',
  'Byzantine',
  'Anglo-Saxon',
  'Viking Age',
  'Early medieval',
  'Medieval',
  'Gothic',
  'Burgundian',
  'Renaissance',
  'Landsknecht',
  'Tudor',
  'Elizabethan',
  'Jacobean',
  'Cavalier',
  'Restoration',
  'Baroque',
  'Rococo',
  'Georgian',
  'Regency',
  'Victorian',
  'Old West',
  'Edwardian',
  'Jazz Age',
  'Highland',
  'Russian',
  'Ottoman',
  'Arabian',
  'Persian',
  'Mughal India',
  'Mongol',
  'Hanfu (Chinese)',
  'Japanese',
  'Korean',
  'African',
  'Aztec',
  'Maya',
  'Inca',
  'Inuit',
  'Sámi',
  ...[11, 12, 13, 14, 15, 16, 17, 18, 19].map((n) => `${nth(n)} century`),
  ...Array.from({ length: 52 }, (_, i) => `${1400 + i * 10}s`),
]

const dressDetail = (fields: Detail[]) => fields.find((f) => isDressKey(f.key) && f.value.trim())

/**
 * What a page's people wear: its own Dress detail, or one it takes from a page it is tied to (`from`).
 * `byId` holds the pages the reader has; with `forPlayers`, details kept from players don't count
 * (the GM's view as a player; a player's own copy never has them).
 */
export function dressOf(page: Entity, byId: Map<string, Entity>, forPlayers: boolean): { detail: Detail; from?: Entity } | undefined {
  const seen = (e: Entity) => (forPlayers ? playersDetails(e.fields, (id) => byId.has(id)) : e.fields)
  const own = dressDetail(seen(page))
  if (own) return { detail: own }
  // The first link detail whose page says how its people dress (a culture, a house, an order, a homeland).
  for (const f of seen(page)) {
    const to = f.to ? byId.get(f.to) : undefined
    const theirs = to && to.id !== page.id ? dressDetail(seen(to)) : undefined
    if (to && theirs) return { detail: theirs, from: to }
  }
  // Else the nearest page it sits in (a person in a tavern, in a town, in a realm).
  const walked = new Set([page.id])
  for (let up = page.parentId ? byId.get(page.parentId) : undefined; up && !walked.has(up.id); up = up.parentId ? byId.get(up.parentId) : undefined) {
    walked.add(up.id)
    const theirs = dressDetail(seen(up))
    if (theirs) return { detail: theirs, from: up }
  }
  return undefined
}
