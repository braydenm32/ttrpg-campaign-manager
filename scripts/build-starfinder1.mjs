#!/usr/bin/env node
/**
 * Builds public/rules/sf1e.json, the Starfinder first edition rules that "Look it up" searches inside
 * the app (no other website is asked), in the same shape as the second edition's (scripts/build-paizo.mjs).
 *
 * The rules are Open Game Content under the Open Game License 1.0a. They are read from the data of the
 * Foundry VTT "Starfinder" (sfrpg) game system, which names the book and page of each entry and carries
 * the license with it. Only the core rulebooks are built in (BOOKS); the setting books, adventures and
 * later supplements are left to Archives of Nethys. The license covers the game mechanics and never the
 * setting: a creature's own story, a species' history and every sentence that names a god, a world or
 * an organisation of Paizo's are left out (IDENTITY, and openText in scripts/open-text.mjs). To update it:
 *
 *   git clone --depth 1 --filter=blob:none --sparse https://github.com/foundryvtt-starfinder/foundryvtt-starfinder /tmp/sfrpg
 *   cd /tmp/sfrpg && git sparse-checkout set src/items && cd -
 *   node scripts/build-starfinder1.mjs /tmp/sfrpg
 *
 * The JSON is committed, so building the app never needs the internet. The license and its copyright
 * lines are public/rules/OGL.txt; see docs/RULES-LICENSES.md.
 */
import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import { cap, commitOf, head, jsonFiles, line, md, plain, readJson, signed, tidy, writePack } from './open-text.mjs'

const src = process.argv[2]
const items = join(src ?? '', 'src', 'items')
if (!src || !existsSync(items)) {
  console.error('Usage: node scripts/build-starfinder1.mjs <path to a checkout of foundryvtt-starfinder/foundryvtt-starfinder>')
  process.exit(1)
}

/** How the data names each book it is built from, and the book's own name. */
const BOOKS = [
  [/^(CRB|SCR|Core Rulebook|Starfinder Core Rulebook)\b/i, 'Core Rulebook'],
  [/^(AA ?1|Alien Archive(?! ?[2-4]))\b/i, 'Alien Archive'],
  [/^(AA ?2|Alien Archive 2)\b/i, 'Alien Archive 2'],
  [/^(AA ?3|Alien Archive 3)\b/i, 'Alien Archive 3'],
  [/^(AA ?4|Alien Archive 4)\b/i, 'Alien Archive 4'],
  [/^(AR|Armory)\b/i, 'Armory'],
  [/^(COM|Character Operations? Manual)\b/i, 'Character Operations Manual'],
]
const bookOf = (source) => BOOKS.find(([re]) => re.test(String(source ?? '').trim()))?.[1]

/** Paizo's gods, worlds, peoples' homelands, organisations and makers. The gods and worlds are the data's own “setting” folder; the rest were read out of the text. */
const SETTING = jsonFiles(join(items, 'setting'))
  .map((f) => basename(f, '.json').replace(/_/g, ' '))
  .filter((n) => !/^(the sun|the drift|stopgap|the devourer|eldest|black butterfly|diaspora|entha)$/i.test(n))
const MORE = [
  'Golarion', 'Absalom', 'Pact Worlds?', 'Pact', 'Near Space', 'the Vast', 'Azlanti', 'Azlant', 'Veskarium', 'Vesk Prime', 'Eoxians?', 'Akitonian', 'Aballonian', 'Castrovelian', 'Triaxian', 'Vercites?', 'Brethedan homeworld', 'Liavaran', 'Apostaen',
  'Kasath', 'Kasathan', 'Hellknights?', 'Starstone', 'Starfinder Society', 'Starfinders', 'Starfinder(?! Core| Armory| Alien| Character| Pact)', 'Stewards', 'AbadarCorp', 'Aspis', 'Xenowardens?', 'Knights of Golarion', 'Arabani', 'Ulrikka', 'Zeizerer', 'Sivv', 'Kishalee',
  'Aeon Guards?', 'Drift', 'the Swarm', 'The Swarm', 'Devourer', 'the Eldest', 'the Diaspora', 'Diaspora', 'Black Butterfly', 'Gideron', 'Idari', 'Free Captains', 'Android Abolitionist', 'Augmented', 'Corpse Fleet', 'First Ones', 'Skyfire Legion', 'Zon-Kuthon', 'Midnight Lord', 'Shadari', 'MuniTech', 'Ning', 'Outlaw Kingdoms', 'Kalo-Mahoi(?:an)?', 'Athaeum', 'Chaldira', 'Chaldira?i?lists?', 'Colveare', 'Fullbright', 'Arkanen', 'Osoro', 'Songbird Station', 'Great Shadar',
  // The people of the books' own examples.
  'Navasi', 'Keskodai', 'Iseph', 'Obozaya', 'Raia', 'Altronus', 'Quig', 'Zemir', 'Dae', 'Velloro', 'Xicton', 'Veskarians?', 'Jenikar', 'Varturan', 'Brenneris', 'Brenneri', 'Castrovellian',
  'Gap', 'harrow deck', 'Paizo',
]
const IDENTITY = new RegExp(`(?<![\\w-])(?:${[...SETTING.map((n) => n.split(' ').map((w) => (w.length > 2 ? `[${w[0].toUpperCase()}]${w.slice(1)}` : `(?:${w}|${w.toUpperCase()}|${cap(w)})`)).join('[ -]')), ...MORE].join('|')})(?:['’]s)?(?![\\w])`)

// ---------- text ----------

/** Foundry's marks inside the text, as the words a reader sees. */
const enrich = (t) =>
  String(t ?? '')
    // The way back to a chapter that opens some entries (“> Conditions”) is Foundry's own.
    .replace(/(?:&gt;|&lt;)\s*@UUID\[[^\]]+\](?:\{[^}]*\})?/g, '')
    // (a mark written twice, and a table's aside about the setting)
    .replace(/@UUID (?=@UUID\[)/g, '')
    .replace(/ \(non-Pact Worlds starships or items\)/g, '')
    // (a link run into the next word)
    .replace(/(@(?:UUID|Compendium)\[[^\]]+\]\{[^}]*\})(?=[A-Za-z]{2})/g, (_m, x, at, all) => `${x}${/^(?:s|es|ed|ing|’s|'s)\b/.test(all.slice(at + x.length)) ? '' : ' '}`)
    .replace(/@(?:UUID|Compendium|Item|Actor|JournalEntry)\[([^\]]+)\](?:\{([^}]*)\})?/g, (_m, ref, label) => label || ref.split('.').pop())
    .replace(/@Check\[([^\]]+)\](?:\{([^}]*)\})?/g, (_m, inner, label) => {
      if (label) return label
      const o = Object.fromEntries(inner.split('|').map((p) => p.split(':')))
      return `${o.dc ? `DC ${o.dc} ` : ''}${cap(o.type ?? '')}`.trim()
    })
    .replace(/@Template\[([^\]]+)\](?:\{([^}]*)\})?/g, (_m, inner, label) => {
      if (label) return label
      const o = Object.fromEntries(inner.split('|').map((p) => p.split(':')))
      return o.distance ? `${o.distance}-foot ${o.type ?? 'area'}` : inner
    })
    .replace(/@\w+\[[^\]]*\](?:\{([^}]*)\})?/g, (_m, label) => label ?? '')
    .replace(/\[\[(?:\/\w+\s+)?([^\][#]+?)(?:\s*#[^\]]*)?\]\](?:\{([^}]*)\})?/g, (_m, f, label) => label || f.trim())
/** Page numbers point into the printed book, which a reader here may not have. */
const pages = (t) => t
  // (how to set an entry up in Foundry, and a mail program's own footer that got into one)
  .replace(/(?<!\*)\*(?!\*)[^*\n]*\b(?:tab|Foundry|compendium|modifiers?['’]?s? tab|Limited uses|\w+\.mod|Magicical Item)\b[^*\n]*\*(?!\*)/gi, '')
  .replace(/^[^\n]*(?:from the compendium|Spellbook tab|Modifiers tab|Magicical Item)[^\n]*$/gim, '').replace(/\s*Site Owner:.*Guarddog/g, '').replace(/\b(?:SFRPG|Starfinder) (?=Core Rulebook|Alien Archive|Armory|Character Operations)/g, '').replace(/\[MultiATK\] ?/gi, '')
  // (rows of a table that belong to a book that isn't built in)
  .replace(/^\|.*\b(?:SOM|PW|TR|GM|NS|DS|IS),? p(?:g|\.).*\|$\n?/gm, '')
  .replace(/ ?\((?:see )?(?:the )?(?:Starfinder )?(?:Core Rulebook|Armory|Alien Archive(?: \d)?|Character Operations Manual),? (?:pages? |pg\.? )?\d+(?:[–-]\d+)?\)/g, '').replace(/\b((?:Core Rulebook|Armory|Alien Archive(?: \d)?|Character Operations Manual)) (?:page |pg\.? )?\d{2,3}\b/g, '$1')
  .replace(/ \((?:see )?(?:page|pages|pg\.?) \d+(?:[–-]\d+)?\)/g, '').replace(/ (?:on|see) pages? \d+(?:[–-]\d+)?/g, ' in the core rules')
const text = (html, level) => pages(md(enrich(html), level))
const oneLine = (html) => text(html).replace(/\n\n+/g, ' ').replace(/\n/g, ' ')

const DAMAGE = { acid: 'A', bludgeoning: 'B', cold: 'C', electricity: 'E', fire: 'F', piercing: 'P', slashing: 'S', sonic: 'So' }
const types = (o) => Object.entries(o ?? {}).filter(([, v]) => v === true).map(([k]) => DAMAGE[k] ?? k).join(' & ')
/** What a thing deals, without what the wielder adds. */
const damageOf = (d) =>
  (d?.parts ?? [])
    .map((p) => [String(p.formula ?? '').replace(/\[\[(?:\/\w+ )?([^\]]+)\]\]/g, '$1').replace(/\s*\+\s*(?:floor\()?@[\w.]+(?:\s*\/\s*\d+\))?/g, '').replace(/\s+/g, ''), types(p.types)])
    .filter(([f]) => f && !/[@(]/.test(f))
    .map((x) => x.filter(Boolean).join(' '))
    .join(' plus ')
const SCHOOL = { abj: 'abjuration', con: 'conjuration', div: 'divination', enc: 'enchantment', evo: 'evocation', ill: 'illusion', nec: 'necromancy', trs: 'transmutation', uni: 'universal' }
const CLASSES = { myst: 'mystic', tech: 'technomancer', wysh: 'witchwarper', precog: 'precog' }
const SAVE = { fort: 'Fortitude', reflex: 'Reflex', ref: 'Reflex', will: 'Will' }
const ACTION = { action: 'standard action', move: 'move action', full: 'full action', swift: 'swift action', reaction: 'reaction', round: 'round', min: 'minute', minute: 'minute', hour: 'hour', special: 'special', none: '' }
const activation = (a) => {
  if (!a?.type || a.type === 'none') return ''
  const w = ACTION[a.type] ?? a.type
  return ['round', 'minute', 'hour'].includes(w) ? `${a.cost || 1} ${w}${a.cost > 1 ? 's' : ''}` : a.cost > 1 && w ? `${a.cost} ${w}s` : w ? cap(w) : ''
}
const RANGE = { none: '', personal: 'personal', self: 'personal', touch: 'touch', close: 'close (25 ft. + 5 ft./2 levels)', medium: 'medium (100 ft. + 10 ft./level)', long: 'long (400 ft. + 40 ft./level)', planetary: 'planetary', system: 'system-wide', plane: 'plane', unlimited: 'unlimited', spec: 'see text', any: 'any', text: '' }
const range = (r) => (r?.units === 'ft' && r.value ? `${r.value} ft.` : r?.units === 'mi' && r.value ? `${r.value} miles` : RANGE[r?.units] ?? (r?.value ? `${r.value} ${r.units ?? ''}`.trim() : ''))
const duration = (d) => {
  if (!d) return ''
  const v = String(d.value ?? '').trim()
  if (d.units === 'instantaneous' && !v) return 'instantaneous'
  if (/@/.test(v)) return ''
  return [v, /text|spec|instantaneous/.test(d.units ?? '') ? '' : { round: 'rounds', minute: 'minutes', hour: 'hours', day: 'days', perm: 'permanent' }[d.units] ?? ''].filter(Boolean).join(' ')
}
const save = (s) => (SAVE[s?.type] ? [SAVE[s.type], s.descriptor === 'negate' ? 'negates' : s.descriptor].filter(Boolean).join(' ') : '')
const ABILITY = { str: 'Str', dex: 'Dex', con: 'Con', int: 'Int', wis: 'Wis', cha: 'Cha' }
const SKILLS = { acr: 'Acrobatics', ath: 'Athletics', blu: 'Bluff', com: 'Computers', cul: 'Culture', dip: 'Diplomacy', dis: 'Disguise', eng: 'Engineering', int: 'Intimidate', lsc: 'Life Science', med: 'Medicine', mys: 'Mysticism', per: 'Perception', phs: 'Physical Science', pil: 'Piloting', pro: 'Profession', sen: 'Sense Motive', sle: 'Sleight of Hand', ste: 'Stealth', sur: 'Survival' }
const credits = (n) => (Number(n) ? `${Number(n).toLocaleString('en-US')} credits` : '')
const bulk = (b) => (b === undefined || b === null || b === '' || b === '-' ? '—' : String(b))

// ---------- one entry of each kind ----------

function spell(d, s) {
  const by = Object.entries(CLASSES).filter(([k]) => s.allowedClasses?.[k]).map(([, v]) => v).join(', ')
  const area = s.area?.value && !/^0$|@/.test(s.area.value) && s.area.shape ? `${s.area.value}-ft. ${s.area.shape}` : (s.area?.effect ?? '')
  const lasts = [duration(s.duration), s.concentration && !/concentration/i.test(duration(s.duration)) ? 'concentration' : '', s.dismissible ? '(D)' : ''].filter(Boolean).join(' ')
  const level = s.isVariableLevel ? '1–6' : String(s.level ?? '')
  const saves = save(s.save)
  return {
    k: 'Spell',
    f: [['Level', level], ['School', SCHOOL[s.school]], ['Classes', by], ['Casting time', activation(s.activation)], ['Range', range(s.range)], ['Saving throw', saves]],
    b: [
      head(`Spell ${level}`, [SCHOOL[s.school], by].filter(Boolean).join(', ')),
      line([['Casting time', activation(s.activation)], ['Range', range(s.range)], ['Area', plain(area)], ['Targets', plain(s.target?.value)]]),
      line([['Duration', lasts], ['Saving throw', saves], ['Spell resistance', s.sr ? 'yes' : '']]),
      '',
      text(s.description?.value),
    ],
  }
}

function feat(d, s) {
  const body = text(s.description?.value)
  const need = body.match(/^\*\*Prerequisites?:?\*\*:?\s*(.+)$/m)?.[1]?.replace(/\.$/, '') ?? plain(s.requirements)
  const combat = s.details?.combat ? 'Combat' : ''
  return { k: 'Feat', f: [['Kind', combat], ['Prerequisites', need.length <= 120 ? need : '']], b: [head('Feat', combat), '', body.replace(/^---$/gm, '')] }
}

const GEAR = {
  weapon: 'Weapon', equipment: 'Armor', shield: 'Shield', augmentation: 'Augmentation', magic: 'Magic item', hybrid: 'Hybrid item', technological: 'Technological item', consumable: 'Consumable',
  ammunition: 'Ammunition', fusion: 'Weapon fusion', upgrade: 'Armor upgrade', weaponAccessory: 'Weapon accessory', goods: 'Gear', container: 'Gear',
}
const PROPERTIES = (p) => Object.entries(p ?? {}).filter(([, v]) => v && v !== false && !(typeof v === 'object' && v.value === false)).map(([k, v]) => `${k.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()}${typeof v === 'object' && v.extension ? ` (${v.extension})` : ''}`).join(', ')
const WEAPONS = { basicM: 'Basic melee', advancedM: 'Advanced melee', smallA: 'Small arm', longA: 'Longarm', heavy: 'Heavy weapon', sniper: 'Sniper weapon', grenade: 'Grenade', special: 'Special weapon', solarian: 'Solarian weapon crystal' }

function gear(d, s) {
  const kind = GEAR[d.type]
  const a = s.armor ?? {}
  const isArmor = kind === 'Armor' || kind === 'Shield'
  const what = kind === 'Weapon' ? [WEAPONS[s.weaponType] ?? '', s.weaponCategory && s.weaponCategory !== 'uncategorized' ? s.weaponCategory : ''].filter(Boolean).join(', ') : kind === 'Armor' ? `${cap(a.type ?? '')} armor`.trim() : kind === 'Augmentation' ? cap(s.type ?? '') : kind === 'Consumable' ? cap(String(s.consumableType ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()) : ''
  const damage = damageOf(s.damage)
  const critical = [enrich(s.critical?.effect), damageOf(s.critical)].filter(Boolean).join(' ')
  const far = range(s.range)
  const store = s.capacity?.max ? `${s.capacity.max}${s.usage?.value ? `, uses ${s.usage.value}` : ''}` : ''
  const level = s.level ?? ''
  return {
    k: kind,
    y: 'item',
    numbers: true,
    f: [['Level', level], ['Price', credits(s.price)], ['Bulk', bulk(s.bulk)], ['Damage', damage], ['Critical', critical], ['EAC bonus', isArmor && a.eac !== undefined ? signed(a.eac) : ''], ['KAC bonus', isArmor && a.kac !== undefined ? signed(a.kac) : '']],
    b: [
      head(`${kind}${level === '' ? '' : ` ${level}`}`, what),
      line([['Price', credits(s.price)], ['Bulk', bulk(s.bulk)], ['Hands', kind === 'Weapon' && s.properties?.two ? '2' : '']]),
      kind === 'Weapon' ? line([['Damage', damage], ['Range', far], ['Critical', critical], ['Capacity', store], ['Special', PROPERTIES({ ...s.properties, two: false, one: false })]]) : null,
      isArmor ? line([['EAC bonus', a.eac !== undefined ? signed(a.eac) : ''], ['KAC bonus', a.kac !== undefined ? signed(a.kac) : ''], ['Maximum Dex bonus', a.dex !== undefined && a.dex !== null ? signed(a.dex) : ''], ['Armor check penalty', a.acp ? String(a.acp) : ''], ['Speed adjustment', a.speedAdjust ? `${a.speedAdjust} ft.` : ''], ['Upgrade slots', a.upgradeSlots]]) : null,
      d.type === 'upgrade' ? line([['Slots', s.slots], ['Armor type', s.allowedArmorType === 'any' ? 'any' : s.allowedArmorType]]) : null,
      d.type === 'augmentation' ? line([['System', s.system]]) : null,
      '',
      text(s.description?.value, 4),
    ],
  }
}

const speeds = (sp) => {
  const out = [['land', ''], ['burrowing', 'burrow '], ['climbing', 'climb '], ['flying', 'fly '], ['swimming', 'swim ']].filter(([k]) => sp?.[k]?.base).map(([k, w]) => `${w}${sp[k].base} ft.`)
  // (“original base: 30 ft.; original special: fly 60 ft. (Su” is the book's own line, sometimes cut before its last bracket)
  const said = plain(sp?.special).replace(/original (?:base|special): */g, '').replace(/;\s*/g, ', ').replace(/^(.*\([^)]*)$/, '$1)')
  return /original/.test(sp?.special ?? '') ? said : [out.join(', '), said].filter(Boolean).join(', ')
}
/** Each once: the data often has a creature's immunities both ticked and typed. */
const once = (words) => [...new Map(words.split(/,\s*(?![^()]*\))/).map((w) => w.trim()).filter(Boolean).map((w) => [w.toLowerCase(), w])).values()].join(', ')
const traitList = (t, words = {}) => once([...(Array.isArray(t?.value) ? t.value : []).map((x) => (typeof x === 'string' ? words[x] ?? x : Object.entries(x).map(([k, v]) => `${k} ${v}`).join(' '))), plain(t?.custom)].filter(Boolean).join(', '))
/** The languages, without those named for Paizo's own worlds (they come in small letters, so IDENTITY doesn't see them). */
const tongues = (t) => t.split(/, /).filter((x) => !/^(azlanti|vercite|castrovelian|eoxian|triaxian|brethedan|akitonian|aballonian|kasatha|kalo|orocoran|sarcesian|diasporan|shadari)$/i.test(x)).join(', ')
const SIZES = { fine: 'Fine', diminutive: 'Diminutive', tiny: 'Tiny', small: 'Small', medium: 'Medium', large: 'Large', huge: 'Huge', gargantuan: 'Gargantuan', colossal: 'Colossal' }
const crOf = (n) => (n > 0 && n < 1 ? `1/${Math.round(1 / n)}` : String(n ?? ''))

function creature(d, s) {
  const a = s.attributes ?? {}
  const t = s.traits ?? {}
  const all = d.items ?? []
  const cr = crOf(s.details?.cr)
  const saves = [['Fort', a.fort?.base], ['Ref', a.reflex?.base], ['Will', a.will?.base]].map(([k, v]) => [k, v === undefined || v === '' ? '' : signed(v)])
  const skills = Object.entries(s.skills ?? {}).filter(([, v]) => v.enabled && v.ranks !== '' && v.ranks !== undefined)
  const perception = s.skills?.per?.enabled ? signed(s.skills.per.ranks) : ''
  const skillLine = skills.filter(([k]) => k !== 'per').map(([k, v]) => `${v.subname ? `${SKILLS[k.slice(0, 3)] ?? 'Profession'} (${v.subname})` : SKILLS[k] ?? SKILLS[k.slice(0, 3)] ?? k} ${signed(v.ranks)}`).sort().join(', ')
  const init = a.init?.value === undefined || a.init?.value === '' ? '' : signed(a.init.value)
  const attacks = all
    .filter((i) => i.type === 'weapon' && i.system?.attackBonus !== undefined && /ak$/.test(i.system?.actionType ?? ''))
    .map((i) => {
      const w = i.system
      const crit = [enrich(w.critical?.effect), damageOf(w.critical)].filter(Boolean).join(' ')
      const deals = [damageOf(w.damage), crit && `critical ${crit}`].filter(Boolean).join('; ')
      const far = /^r/.test(w.actionType) ? range(w.range) : ''
      return `**${/^m/.test(w.actionType) ? 'Melee' : 'Ranged'}** ${plain(i.name).replace(/^\[MultiATK\] ?/i, '')} ${signed(w.attackBonus)}${deals ? ` (${deals})` : ''}${far ? `, range ${far}` : ''}`
    })
  const byLevel = new Map()
  for (const i of all.filter((x) => x.type === 'spell')) {
    const m = plain(i.name).match(/^(.*?)\s*\((at will|constant|\d+\/(?:day|week|hour))[^)]*\)?(.*)$/i)
    const key = m ? cap(m[2].toLowerCase()) : i.system?.level === 0 || i.system?.level === undefined ? '0 (at will)' : `Level ${i.system.level}`
    byLevel.set(key, [...(byLevel.get(key) ?? []), (m ? `${m[1]}${m[3]}` : plain(i.name)).trim().toLowerCase().replace(/\bdc\b/g, 'DC')])
  }
  const order = (k) => (/^Constant/.test(k) ? 0 : /^At/.test(k) ? 1 : /day|week|hour/.test(k) ? 2 : /^Level/.test(k) ? 10 - Number(k.slice(6)) : 20)
  const spells = [...byLevel].sort((x, y) => order(x[0]) - order(y[0])).map(([k, n]) => `**${k}** ${n.sort().join(', ')}`).join('; ')
  const powers = all.filter((i) => i.type === 'feat')
  const gearNames = all.filter((i) => ['equipment', 'shield', 'goods', 'ammunition', 'technological', 'consumable', 'augmentation', 'upgrade', 'hybrid', 'magic', 'weaponAccessory'].includes(i.type)).map((i) => `${plain(i.name).toLowerCase()}${i.system?.quantity > 1 ? ` (${i.system.quantity})` : ''}`)
  const ability = Object.entries(ABILITY).map(([k, n]) => [n, s.abilities?.[k]?.base === undefined || s.abilities[k].base === null || s.abilities[k].base === '' ? '—' : signed(s.abilities[k].base)])
  return {
    k: 'Creature',
    y: 'npc',
    f: [['CR', cr], ['EAC', a.eac?.base], ['KAC', a.kac?.base], ['HP', a.hp?.max], ['Initiative', init], ['Perception', perception], ...saves, ['Speed', speeds(a.speed)]],
    b: [
      head(`Creature CR ${cr || '—'}`, [s.details?.alignment, SIZES[t.size] ?? '', [plain(s.details?.type).toLowerCase(), s.details?.subtype && !/\(/.test(s.details?.type ?? '') && `(${plain(s.details.subtype).toLowerCase()})`].filter(Boolean).join(' ')].filter(Boolean).join(' ')),
      line([['Initiative', init], ['Senses', plain(t.senses)], ['Perception', perception]]),
      line([['EAC', a.eac?.base], ['KAC', a.kac?.base], ['HP', a.hp?.max], ['Resolve', a.rp?.max || '']]),
      line(saves),
      line([['DR', traitList(t.damageReduction)], ['Immunities', once([traitList(t.di), traitList(t.ci)].join(', '))], ['Resistances', traitList(t.dr)], ['SR', t.sr || ''], ['Weaknesses', traitList(t.dv)]]),
      line([['Speed', speeds(a.speed)], ['Space', a.space && a.space !== '0' ? `${a.space} ft.` : ''], ['Reach', a.reach && a.reach !== '0' ? `${a.reach} ft.` : '']]),
      line(ability),
      line([['Skills', skillLine]]),
      line([['Languages', tongues(traitList(t.languages))]]),
      line([['Gear', gearNames.join(', ')]]),
      line([['Environment', plain(s.details?.environment).replace(/\s*\([^)]*[A-Z][^)]*\)/g, '')], ['Organization', plain(s.details?.organization)]]),
      ...attacks.flatMap((x) => ['', x]),
      ...(spells ? ['', `**Spells** ${spells}`] : []),
      ...powers.flatMap((i) => {
        const said = oneLine(i.system?.description?.value)
        return ['', `**${plain(i.name)}**${said ? ` ${said}` : ''}`]
      }),
    ],
  }
}

/** Only what a species gives a character: its ability scores, hit points and traits, never its history. */
function species(d, s, traits) {
  const mods = (s.abilityMods?.parts ?? []).filter((p) => p[1]).map(([n, k]) => `${signed(n)} ${ABILITY[k] ?? k}`).join(', ')
  const mine = traits.filter((x) => (d.system?.description?.value ?? '').includes(x._id))
  const said = mine.map((x) => [plain(x.name).replace(/\s*\((?!Ex|Su|Sp)[^)]*\)$/, ''), oneLine(x.system?.description?.value)]).filter(([, x]) => x)
  if (!mods && !said.length) return undefined
  return { k: 'Species', f: [['Ability scores', mods], ['Hit Points', s.hp?.value]], b: [head('Species', cap(SIZES[s.size] ?? '') || undefined), line([['Ability scores', mods], ['Hit Points', s.hp?.value], ['Size', SIZES[s.size] ?? '']]), ...said.flatMap(([n, x]) => ['', `**${n}** ${x}`])] }
}

/** A class, theme or archetype from its first heading on: what comes before is its story. */
function headed(d, s, kind) {
  const whole = text(s.description?.value)
  const at = whole.search(/^#{2,6} /m)
  // (“THEME KNOWLEDGE (1ST)” as “Theme Knowledge (1st)”)
  const body = (at > 0 ? whole.slice(at) : whole).replace(/^(#{2,6} )(.+)$/gm, (_m, h, w) => h + (w === w.toUpperCase() ? w.toLowerCase().replace(/(^|[\s(-])([a-z])/g, (_x, p, c) => p + c.toUpperCase()).replace(/\b(Of|The|And|To|In|A)\b/g, (x) => x.toLowerCase()) : w))
  const facts = kind === 'Class' ? [['Hit Points', s.hp?.value && `${s.hp.value} + Constitution modifier per level`], ['Stamina Points', s.sp?.value && `${s.sp.value} + Constitution modifier per level`], ['Key ability', ABILITY[s.kas]], ['Skill ranks', s.skillRanks?.value && `${s.skillRanks.value} + Intelligence modifier per level`]] : []
  return { k: kind, f: [], b: [head(kind), line(facts), '', body] }
}

function vehicle(d, s) {
  const a = s.attributes ?? {}
  return {
    k: 'Vehicle',
    y: 'item',
    f: [['Level', s.details?.level], ['Price', credits(s.details?.price)], ['EAC', a.eac?.value], ['KAC', a.kac?.value], ['HP', a.hp?.max], ['Hardness', a.hardness?.value]],
    b: [
      head(`Vehicle ${s.details?.level ?? ''}`.trim(), plain([SIZES[s.traits?.size] ?? '', s.details?.type].filter(Boolean).join(' '))),
      line([['Price', credits(s.details?.price)], ['Speed', plain([a.speed?.drive && `drive ${a.speed.drive} ft.`, a.speed?.full && `full ${a.speed.full} ft.`].filter(Boolean).join(', '))]]),
      line([['EAC', a.eac?.value], ['KAC', a.kac?.value], ['HP', a.hp?.max], ['Hardness', a.hardness?.value], ['Cover', plain(a.cover?.value ?? a.cover)]]),
      '',
      text(s.details?.description?.value ?? s.description?.value),
    ],
  }
}

function hazard(d, s) {
  const a = s.attributes ?? {}
  const cr = plain(s.details?.cr?.value ?? s.details?.cr)
  return {
    k: 'Trap',
    f: [['CR', cr], ['Perception', s.dcs?.notice?.value], ['Disable', s.dcs?.disable?.value]],
    b: [head(`Trap CR ${cr || '—'}`, plain(s.details?.source).toLowerCase()), line([['Perception', plain(s.dcs?.notice?.value).replace(/^Perception /, '')], ['Disable', plain(s.dcs?.disable?.value)], ['Trigger', plain(a.trigger?.value)], ['Reset', plain(a.reset?.value)]]), '', text(s.details?.description?.value), a.effect?.value && `\n**Effect** ${plain(a.effect.value)}`],
  }
}

// ---------- everything ----------

const load = (folder) => jsonFiles(join(items, folder)).map(readJson).filter((d) => d?.name)
const made = []
/** One entry, if it is from one of the books. */
const add = (d, make, source) => {
  const s = d.system ?? {}
  const book = source ?? bookOf(s.source ?? s.details?.source)
  if (!book) return
  const e = make(d, s)
  if (e) made.push({ t: d.name, s: book, ...e })
}

for (const d of load('conditions')) {
  if (d.type !== 'effect') continue
  add(d, (_d, s) => ({ k: 'Condition', b: [head('Condition'), '', text(s.description?.value)] }), 'Core Rulebook')
}
for (const j of load('rules')) {
  const chapter = plain(j.name)
  // The cards, and rules from books that aren't built in.
  if (/cards/i.test(chapter)) continue
  for (const p of [...(j.pages ?? [])].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0))) {
    const html = p.text?.content ?? ''
    const said = plain(html).match(/^Sources?:\s*([A-Z][A-Za-z ]*\d?)\s*(?:pg|,|p\.)/)?.[1]
    const book = bookOf(said)
    if (!book) continue
    const body = text(html).replace(/^\*\*Sources?:?\*\*:?[^\n]*\n*/, '')
    if (body.length > 40) made.push({ t: plain(p.name), s: book, k: chapter === 'Conditions' ? 'Rules: Conditions' : `Rules: ${chapter.replace(/\s*\(optional\)$/i, '')}`, b: [body] })
  }
}
for (const d of load('universal-creature-rules')) add(d, (_d, s) => ({ k: 'Creature rule', b: [head('Creature rule'), '', text(s.description?.value)] }))
for (const d of load('spells')) add(d, spell)
for (const d of load('feats')) add(d, feat)
for (const d of load('equipment')) if (GEAR[d.type]) add(d, gear)
for (const d of load('alien-archives')) if (d.type === 'npc2') add(d, creature)
const traits = load('racial-features')
for (const d of load('races')) add(d, (x, s) => species(x, s, traits))
for (const d of load('classes')) add(d, (x, s) => headed(x, s, 'Class'))
for (const d of load('class-features')) add(d, (_d, s) => ({ k: 'Class feature', b: [head('Class feature'), '', text(s.description?.value)] }))
for (const d of load('archetypes')) add(d, (x, s) => headed(x, s, 'Archetype'))
for (const d of load('themes')) add(d, (x, s) => headed(x, s, 'Theme'))
for (const d of load('vehicles')) add(d, vehicle)
for (const d of load('hazards')) add(d, hazard, bookOf(d.system?.details?.type) ?? undefined)
for (const d of load('starship-actions')) add(d, (_d, s) => ({ k: 'Starship action', b: [head('Starship action', [plain(s.role), plain(s.phase?.name).toLowerCase()].filter(Boolean).join(', ')), '', text(s.description?.value)] }))

const commit = commitOf(src)
writePack(
  'sf1e',
  {
    name: 'Starfinder 1e core rules',
    credit:
      'This is Open Game Content, used under the Open Game License 1.0a. The license and its copyright notice are at https://wardedatlas.com/rules/OGL.txt: send them along with this text if you share it. Not published, endorsed or approved by Paizo.',
    from: `https://github.com/foundryvtt-starfinder/foundryvtt-starfinder${commit ? `/tree/${commit}` : ''}`,
    identity: IDENTITY,
  },
  made.map((e) => ({ ...e, b: e.b.map((x) => (typeof x === 'string' ? tidy(x) || x : x)) })),
)
