#!/usr/bin/env node
/**
 * Builds public/rules/pf1e.json, the Pathfinder first edition rules that "Look it up" searches inside
 * the app (no other website is asked), in the same shape as the second edition's (scripts/build-paizo.mjs).
 *
 * The text is the Pathfinder Roleplaying Game Reference Document, which Paizo published on the web as
 * Open Game Content under the Open Game License 1.0a. It is read from the copy kept as data at
 * https://github.com/devonjones/PSRD-Data (one file per spell, creature, feat…, each naming its book).
 * Only the core line is built in (BOOKS). A creature's own story and looks are left out: the license
 * covers the game mechanics. To update it:
 *
 *   git clone --depth 1 https://github.com/devonjones/PSRD-Data /tmp/psrd
 *   node scripts/build-pathfinder1.mjs /tmp/psrd
 *
 * The JSON is committed, so building the app never needs the internet. The license and its copyright
 * lines are public/rules/OGL.txt; see docs/RULES-LICENSES.md.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { cap, commitOf, entities, head, jsonFiles, line, md, plain, readJson, writePack } from './open-text.mjs'

const src = process.argv[2]
if (!src || !existsSync(join(src, 'core_rulebook'))) {
  console.error('Usage: node scripts/build-pathfinder1.mjs <path to a checkout of devonjones/PSRD-Data>')
  process.exit(1)
}

/** Each book's folder, and its name as the app gives it. */
const BOOKS = {
  core_rulebook: 'Core Rulebook',
  bestiary: 'Bestiary',
  bestiary_2: 'Bestiary 2',
  bestiary_3: 'Bestiary 3',
  bestiary_4: 'Bestiary 4',
  advanced_players_guide: 'Advanced Player’s Guide',
  game_mastery_guide: 'GameMastery Guide',
  ultimate_magic: 'Ultimate Magic',
  ultimate_combat: 'Ultimate Combat',
  ultimate_equipment: 'Ultimate Equipment',
}

/** Names that belong to Paizo's own setting. The Reference Document has very few of them left in. */
const IDENTITY = /\b(Golarion|Absalom|Cheliax|Chelaxian|Varisian?|Sandpoint|Taldor|Andoran|Osirion|Qadira|Katapesh|Garund|Avistan|Ustalav|Numeria|Mwangi|Korvosa|Magnimar|Thassilon(?:ian)?|Azlant(?:i)?|Vudra(?:ni)?|Tian Xia|Darklands|Worldwound|Runelords?|Harrow (?:deck|card)s?|harrow (?:deck|card)s?|Aroden|Abadar|Asmodeus|Calistria|Cayden Cailean|Desna|Erastil|Gorum|Gozreh|Iomedae|Irori|Lamashtu|Nethys|Norgorber|Pharasma|Rovagug|Sarenrae|Shelyn|Torag|Urgathoa|Zon-Kuthon|Besmara|Groetus|Achaekek|Pathfinder Society|Darabont|Paizo|R'lyeh)\b/
/** Beings with names of their own (demon lords, empyreal lords, Great Old Ones, kaiju), by the words after their kind. */
const NAMED = /\b(demon lord|empyreal lord|great old one|kaiju|archdevil|Dagon|Kostchtchie|Pazuzu|Baphomet|Cernunnos|Korada|Vildeis)\b/i

const text = (s) => entities(s ?? '').trim()
const fix = (s) => plain(s).replace(/\s*-\s*(?=\d)/g, (m) => (/\s/.test(m) ? ` -` : '-')).trim()

/** A thing's sections, one under another, with their names as headings (or, for the short ones, in bold at the start). */
function sections(list, depth = 3, { skip = /$^/, run = false } = {}) {
  const out = []
  for (const s of list ?? []) {
    const name = plain(s.name)
    if (s.type === 'link' || s.type === 'list' || name === 'See Also' || skip.test(name)) continue
    const type = s.ability_types ? [].concat(s.ability_types).map((x) => ({ Extraordinary: 'Ex', Supernatural: 'Su', 'Spell-Like': 'Sp' })[x.ability_type]).filter(Boolean).join(', ') : ''
    const body = [s.description ? md(s.description) : '', s.body ? md(s.body, depth + 1) : ''].filter(Boolean).join('\n\n')
    const title = name + (type ? ` (${type})` : '')
    const inline = run || (body && body.length < 700 && !body.includes('\n\n') && !/^[|#-]/.test(body) && !s.sections?.length && depth > 3)
    if (name && inline) out.push('', `**${title}** ${body}`)
    else {
      if (name && !/^Table:?\s/i.test(name)) out.push('', `${'#'.repeat(Math.min(6, depth))} ${title}`)
      if (body) out.push('', body)
    }
    if (s.sections?.length) out.push(...sections(s.sections, name ? depth + 1 : depth, { skip, run }))
  }
  return out
}

const bookOf = (dir) => BOOKS[dir]
const read = (dir, kind) => jsonFiles(join(src, dir, kind)).map(readJson)

// ---------- one entry of each kind ----------

function spell(d) {
  const levels = plain(d.level_text ?? (d.levels ?? []).map((l) => `${l.class}: ${l.level}`).join('; ')).replace(/: /g, ' ')
  const school = [d.school, d.subschool && `(${[].concat(d.subschool).join(', ')})`, d.descriptor && `[${[].concat(d.descriptor).join(', ')}]`].filter(Boolean).join(' ')
  const effects = (d.effects ?? []).map((e) => [cap(plain(e.name)), plain(e.text)])
  return {
    t: d.name,
    k: 'Spell',
    f: [['School', school], ['Level', levels], ['Casting time', d.casting_time], ['Range', d.range], ['Duration', d.duration], ['Saving throw', d.saving_throw]],
    b: [
      head('Spell', plain(school)),
      line([['Level', levels]]),
      line([['Casting time', plain(d.casting_time)], ['Components', plain(d.component_text)]]),
      line([['Range', plain(d.range)], ...effects, ['Duration', plain(d.duration)]]),
      line([['Saving throw', plain(d.saving_throw)], ['Spell resistance', plain(d.spell_resistance)]]),
      '',
      md(d.body),
      ...sections(d.sections),
    ],
  }
}

function feat(d) {
  const kinds = [].concat(d.feat_types?.feat_type ?? []).filter((x) => x && x !== 'General')
  const pre = (d.sections ?? []).find((s) => /^prerequisites?$/i.test(s.name ?? ''))
  const need = pre ? plain(pre.description ?? pre.body).replace(/\.$/, '') : ''
  return {
    t: d.name,
    k: 'Feat',
    f: [['Kind', kinds.join(', ')], ['Prerequisites', need.length <= 120 ? need : '']],
    b: [head('Feat', kinds.join(', ')), line([['Prerequisites', need]]), '', md(d.description), d.body && md(d.body), ...sections((d.sections ?? []).filter((s) => s !== pre), 4, { run: true })],
  }
}

const ABILITIES = [['strength', 'Str'], ['dexterity', 'Dex'], ['constitution', 'Con'], ['intelligence', 'Int'], ['wisdom', 'Wis'], ['charisma', 'Cha']]

function creature(d) {
  if (!d.ac || !d.hp) return undefined
  const ac = fix(d.ac)
  const [, plainAc, touch, flat] = ac.match(/^(\d+)(?:,\s*touch\s*(\d+))?(?:,\s*flat-footed\s*(\d+))?/i) ?? []
  const senses = fix(d.senses)
  const perception = senses.match(/Perception ([+-]\d+)/)?.[1] ?? ''
  const saves = [['Fort', fix(d.fortitude)], ['Ref', fix(d.reflex)], ['Will', fix(d.will)]]
  const kind = [d.alignment, d.size, [plain(d.creature_type), d.creature_subtype && `(${plain(d.creature_subtype)})`].filter(Boolean).join(' '), plain(d.level)].filter(Boolean).join(' ')
  const magic = (d.spells ?? [])
    .flatMap((s) => Object.entries(s))
    .flatMap(([name, x]) => ['', `**${cap(name)}** ${md(x).replace(/\n+/g, '; ').replace(/(^|; |\) ?)((?:At will|Constant|\d+\/(?:day|hour|week|month|round)(?: \(.*?\))?|\d(?:st|nd|rd|th)?(?: \([^)]*\))?))\s*[-–—]\s*/gi, '$1$2: ').replace(/^(\([^)]*\));/, '$1')}`])
  // Special abilities, and what its people get as player characters: never its story.
  const abilities = (d.sections ?? []).filter((s) => s.subtype === 'special_abilities' || s.type === 'ability' || s.type === 'race')
  const cr = plain(d.cr)
  return {
    t: d.name,
    k: 'Creature',
    y: 'npc',
    f: [['CR', cr], ['AC', plainAc ?? ac], ['Touch AC', touch], ['Flat-footed AC', flat], ['HP', fix(d.hp)], ['Initiative', fix(d.init)], ['Perception', perception], ...saves, ['CMD', fix(d.cmd)], ['Speed', fix(d.speed)]],
    b: [
      head(`Creature CR ${cr || '—'}`, kind),
      line([['XP', plain(d.xp)], ['Initiative', fix(d.init)], ['Senses', senses], ['Aura', plain(d.aura)]]),
      line([['AC', ac]]),
      line([['HP', fix(d.hp)], ...saves]),
      line([['Defensive abilities', plain(d.defensive_abilities)], ['DR', plain(d.dr)], ['Immune', plain(d.immune)], ['Resist', plain(d.resist)], ['SR', plain(d.sr)], ['Weaknesses', plain(d.weaknesses)]]),
      line([['Speed', fix(d.speed)], ['Space', plain(d.space)], ['Reach', plain(d.reach)]]),
      line([['Melee', fix(d.melee)]]),
      line([['Ranged', fix(d.ranged)]]),
      line([['Special attacks', plain(d.special_attacks)], ['Breath weapon', plain(d.breath_weapon)]]),
      line([...ABILITIES.map(([k, s]) => [s, fix(d[k])])]),
      line([['Base attack', fix(d.base_attack)], ['CMB', fix(d.cmb)], ['CMD', fix(d.cmd)]]),
      line([['Feats', plain(d.feats)]]),
      line([['Skills', fix(d.skills)], ['Racial modifiers', fix(d.racial_modifiers)]]),
      line([['Languages', plain(d.languages)], ['Special qualities', plain(d.special_qualities)]]),
      line([['Gear', [d.combat_gear, d.other_gear, d.gear].map(plain).filter(Boolean).join('; ')]]),
      line([['Environment', plain(d.environment)], ['Organization', plain(d.organization)], ['Treasure', plain(d.treasure)]]),
      ...magic,
      ...sections(abilities, 4),
    ],
  }
}

function item(d) {
  const m = d.misc ?? {}
  const weapon = m.Weapon
  const armor = m.Armor
  const none = m.null ?? {}
  const kind = weapon ? 'Weapon' : armor ? 'Armor' : d.aura || d.cl ? 'Magic item' : 'Gear'
  const facts = (o, skip = []) => Object.entries(o ?? {}).filter(([k]) => !skip.includes(k)).map(([k, v]) => [cap(k.replace(/([a-z)])([A-Z])/g, '$1 $2').replace('Armor/Shield', 'Armor or shield ')), plain(v).replace(/^–/, '-').replace(/ft\.\d$/, 'ft.')])
  const price = plain(d.price) || plain(weapon?.Price ?? armor?.Price ?? none.Price)
  const damage = plain(weapon?.['Dmg (M)'] ?? weapon?.Dmg)
  const making = facts(m.Construction ?? m['Construction Requirements']).map(([k, v]) => [k === 'Descriptor' ? 'Requirements' : k, v])
  const others = Object.entries(m).filter(([k]) => !['Weapon', 'Armor', 'null', 'Construction', 'Construction Requirements'].includes(k))
  return {
    t: d.name,
    k: kind,
    y: 'item',
    f: [['Price', price], ['Weight', d.weight === '&mdash;' ? '' : d.weight], ['Slot', /^none$/i.test(d.slot ?? 'none') ? '' : d.slot], ['Damage', damage], ['Critical', weapon?.Critical === '&mdash;' ? '' : weapon?.Critical], ['Armor bonus', armor?.['Armor Bonus'] ?? armor?.ArmorBonus ?? armor?.['Armor/ShieldBonus']]],
    b: [
      head(kind, plain(weapon ? [weapon.Proficiency, weapon['Weapon Class']].filter(Boolean).join(', ') : armor?.['Armor Type'] ?? none['Gear Type'] ?? d.aura)),
      line([['Price', price], ['Weight', plain(d.weight)], ['Slot', plain(d.slot)], ['Caster level', plain(d.cl)]]),
      weapon ? line([['Damage (small)', plain(weapon['Dmg (S)'])], ['Damage (medium)', damage], ['Critical', plain(weapon.Critical)], ['Range', plain(weapon.Range)], ...facts(weapon, ['Proficiency', 'Weapon Class', 'Price', 'Weight', 'Dmg', 'Dmg (T)', 'Dmg (S)', 'Dmg (M)', 'Dmg (L)', 'Critical', 'Range'])]) : null,
      armor ? line(facts(armor, ['Armor Type', 'Price', 'Weight'])) : null,
      line(facts(none, ['Gear Type', 'Price'])),
      ...others.map(([k, v]) => line([[k, facts(v).map(([a, b]) => `${a.toLowerCase()} ${b}`).join(', ')]])),
      '',
      md(d.description),
      md(d.body),
      ...(d.sections ?? []).flatMap((s) => (plain(s.name) === 'Description' ? ['', md(s.body)] : sections([s], 4))),
      making.length ? `\n**Construction** ${making.map(([k, v]) => `${k} ${v}`).join('; ')}` : null,
    ],
  }
}

function trap(d, kind = 'Trap') {
  const facts = Object.entries(d)
    .filter(([k, v]) => typeof v === 'string' && !['name', 'url', 'source', 'type', 'cr', 'effect', 'description', 'body', 'trap_type', 'haunt_type', 'abbrev', 'subtype'].includes(k))
    .map(([k, v]) => [k === 'hp' ? 'HP' : k === 'xp' ? 'XP' : cap(k.replace(/_/g, ' ')), plain(v)])
  return { t: d.name, k: kind, f: [['CR', d.cr], ['Perception', d.perception], ['Disable Device', d.disable_device]], b: [head(`${kind} CR ${plain(d.cr) || '—'}`, plain(d.trap_type)), line(facts), '', md(d.description), md(d.body), d.effect && `**Effect** ${plain(d.effect)}`, ...sections(d.sections, 4)] }
}

function affliction(d) {
  const kind = cap(plain(d.subtype || 'affliction'))
  const facts = [['Type', d.contracted], ['Save', d.save], ['Onset', d.onset], ['Frequency', d.frequency], ['Effect', d.effect], ['Initial effect', d.initial_effect], ['Secondary effect', d.secondary_effect], ['Damage', d.damage], ['Cure', d.cure], ['Cost', d.cost]].map(([k, v]) => [k, plain(v)])
  return { t: d.name, k: kind, f: facts.filter(([k, v]) => ['Save', 'Onset', 'Frequency', 'Cost'].includes(k) && v.length < 80), b: [head(kind), line(facts), '', md(d.description), md(d.body), ...sections(d.sections, 4)] }
}

/** A class or an archetype: what it does, without the story it opens on. */
function classOf(d, kind = 'Class') {
  const die = plain(d.hit_die)
  return { t: d.name, k: kind, f: [['Hit die', die], ['Alignment', d.alignment]], b: [head(kind, kind === 'Archetype' ? cap(plain(d.subtype)) : ''), line([['Hit die', die], ['Alignment', plain(d.alignment).replace(/\.$/, '')]]), '', ...(d.sections?.length ? [] : [md(d.description), md(d.body)]), ...sections(d.sections)] }
}

/** Only a people's racial traits: who they are and how they live is not a rule. */
function race(d) {
  const traits = (d.sections ?? []).filter((s) => /racial traits?$/i.test(s.name ?? '') && !/alternate|variant/i.test(s.name ?? ''))
  return traits.length ? { t: d.name, k: 'Race', a: /ves$/.test(d.name) ? [d.name.replace(/ves$/, 'f')] : [], b: [head('Race'), ...traits.flatMap((s) => ['', md(s.body), ...sections(s.sections, 4, { run: true })])] } : undefined
}

function skill(d) {
  // (The data marks every skill as trained only and slowed by armor, so neither is said; the text says it where it is so.)
  return { t: d.name, k: 'Skill', f: [['Ability', d.attribute]], b: [head('Skill', plain(d.attribute)), '', md(d.description), md(d.body), ...sections(d.sections)] }
}

const rule = (d, chapter) => ({ t: d.name, k: /^conditions$/i.test(chapter) ? 'Condition' : `Rules: ${chapter}`, b: [/^conditions$/i.test(chapter) ? head('Condition') : null, md(d.description), md(d.body), ...sections(d.sections)] })

/** The Core Rulebook's own chapters, a part of each at a time. Lists of spells and items are left out: every one is an entry of its own. */
function rules() {
  const dir = join(src, 'core_rulebook', 'rules')
  const out = []
  const chapters = ['getting_started', 'using_skills', 'combat', 'magic', 'additional_rules', 'environment', 'gamemastering', 'equipment', 'magic_items', 'feats', 'classes']
  for (const c of chapters) {
    const top = readJson(join(dir, `${c}.json`))
    const chapter = plain(top.name)
    const intro = [md(top.description), md(top.body)].filter(Boolean)
    if (intro.join('').length > 200) out.push({ t: chapter, k: 'Rules', b: intro })
    for (const part of (top.sections ?? []).filter((s) => ['section', 'table'].includes(s.type) && plain(s.name))) {
      if (/^(the )?sample|^table/i.test(plain(part.name)) && c === 'feats') continue
      const e = rule(part, chapter)
      // A long part (“Actions in Combat”) is found by its own parts too.
      if (JSON.stringify(part).length > 14000 && part.sections?.length) {
        out.push({ ...e, b: [md(part.description), md(part.body), ...sections(part.sections.filter((s) => !s.name || s.type === 'table'))] })
        for (const s of part.sections.filter((x) => x.type === 'section' && plain(x.name))) out.push(rule(s, chapter))
      } else out.push(e)
    }
  }
  for (const [file, chapter] of [['conditions', 'Conditions'], ['special_abilities', 'Special abilities']]) {
    const g = readJson(join(dir, 'glossary', `${file}.json`))
    out.push({ t: chapter, k: chapter === 'Conditions' ? 'Rules' : `Rules: ${chapter}`, b: [md(g.body), `${chapter} are each listed under their own name.`] })
    for (const s of (g.sections ?? []).filter((x) => plain(x.name))) out.push(rule(s, chapter))
  }
  return out.map((e) => ({ ...e, s: 'Core Rulebook' }))
}

// ---------- the file ----------

const made = [...rules()]
for (const dir of Object.keys(BOOKS)) {
  const add = (list) => made.push(...list.filter(Boolean).map((e) => ({ ...e, s: bookOf(dir) })))
  add(read(dir, 'creature').filter((d) => !NAMED.test(`${plain(d.name)} ${plain(d.creature_subtype)}`)).map(creature))
  add(read(dir, 'spell').map(spell))
  add(read(dir, 'feat').map(feat))
  add(read(dir, 'item').map(item))
  add(read(dir, 'affliction').map(affliction))
  add(read(dir, 'trap').map((d) => trap(d)))
  add(read(dir, 'haunt').map((d) => trap(d, 'Haunt')))
  add(read(dir, 'class').map((d) => classOf(d)))
  add(read(dir, 'class_archetype').map((d) => classOf(d, 'Archetype')))
  add(read(dir, 'race').map(race))
  add(read(dir, 'skill').map(skill))
}

const commit = commitOf(src)
writePack(
  'pf1e',
  {
    name: 'Pathfinder 1e reference document',
    credit:
      'This is Open Game Content, used under the Open Game License 1.0a. The license and its copyright notice are at https://wardedatlas.com/rules/OGL.txt: send them along with this text if you share it. Not published, endorsed or approved by Paizo.',
    from: `https://github.com/devonjones/PSRD-Data${commit ? `/tree/${commit}` : ''}`,
    identity: IDENTITY,
  },
  made.map((e) => ({ ...e, b: e.b.map((x) => (typeof x === 'string' ? text(x).replace(/Pathfinder (?:RPG|Roleplaying Game) /g, '').replace(/\*{4}/g, '').replace(/ ?\*\* ?\)/g, ')**') : x)) })),
)
