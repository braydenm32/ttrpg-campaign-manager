#!/usr/bin/env node
/**
 * Builds public/rules/pf2e.json and public/rules/sf2e.json, the Pathfinder 2e and Starfinder 2e rules
 * that "Look it up" searches inside the app (no other website is asked), in the same shape as the
 * Daggerheart rules (scripts/build-daggerheart.mjs).
 *
 * The text is Paizo's Licensed Material under the ORC License, from the remastered core rulebooks
 * only (CORE below): Pathfinder Player Core, Player Core 2, GM Core, Monster Core, Monster Core 2 and
 * NPC Core, and Starfinder Player Core, GM Core, Alien Core and Tech Core. Every entry in the data says
 * which book it is from and under which licence, so anything from another book, or under the older
 * OGL, is left out. It is read from the data of the Foundry VTT "pf2e" game system (Apache 2.0 code;
 * its packs hold the books' rules), which has both games. To update it:
 *
 *   git clone --depth 1 --filter=blob:none --sparse https://github.com/foundryvtt/pf2e /tmp/pf2e
 *   cd /tmp/pf2e && git sparse-checkout set packs static/lang && cd -
 *   node scripts/build-paizo.mjs /tmp/pf2e
 *
 * The JSON is committed, so building the app never needs the internet. See docs/RULES-LICENSES.md
 * for the licence notices.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const src = process.argv[2]
if (!src) {
  console.error('Usage: node scripts/build-paizo.mjs <path to a checkout of foundryvtt/pf2e>')
  process.exit(1)
}

const GAMES = {
  pf2e: {
    name: 'Pathfinder 2e core rules',
    books: ['Pathfinder Player Core', 'Pathfinder Player Core 2', 'Pathfinder GM Core', 'Pathfinder Monster Core', 'Pathfinder Monster Core 2', 'Pathfinder NPC Core'],
    packs: ['pf2e/actions', 'pf2e/conditions', 'pf2e/spells', 'pf2e/feats', 'pf2e/equipment', 'pf2e/pathfinder-monster-core', 'pf2e/pathfinder-monster-core-2', 'pf2e/pathfinder-npc-core', 'pf2e/hazards', 'pf2e/ancestries', 'pf2e/heritages', 'pf2e/backgrounds', 'pf2e/classes'],
    credit:
      'This work includes Licensed Material from Pathfinder Player Core, Player Core 2, GM Core, Monster Core, Monster Core 2 and NPC Core, © 2023–2025 Paizo Inc., used under the ORC License (www.paizo.com/orclicense). All warranties are disclaimed as set forth therein. Not published, endorsed or approved by Paizo.',
  },
  sf2e: {
    name: 'Starfinder 2e core rules',
    books: ['Starfinder Player Core', 'Starfinder GM Core', 'Starfinder Alien Core', 'Starfinder Tech Core', 'Pathfinder Player Core'],
    // Starfinder 2e plays on Pathfinder 2e's rules: its conditions are Player Core's.
    packs: ['sf2e/actions', 'sf2e/conditions', 'pf2e/conditions', 'sf2e/spells', 'sf2e/feats', 'sf2e/equipment', 'sf2e/alien-core-bestiary', 'sf2e/rulebook-bestiaries', 'sf2e/ancestries', 'sf2e/heritages', 'sf2e/backgrounds', 'sf2e/classes'],
    only: { 'Pathfinder Player Core': ['condition'] },
    credit:
      'This work includes Licensed Material from Starfinder Player Core, GM Core, Alien Core and Tech Core, © 2025 Paizo Inc., and the conditions from Pathfinder Player Core, © 2023 Paizo Inc., used under the ORC License (www.paizo.com/orclicense). All warranties are disclaimed as set forth therein. Not published, endorsed or approved by Paizo.',
  },
}

// ---------- the words Foundry looks up (@Localize[...]) ----------

const lang = {}
for (const f of ['en.json', 're-en.json', 'action-en.json']) {
  const p = join(src, 'static', 'lang', f)
  if (!existsSync(p)) continue
  const walk = (o, path) => {
    if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) walk(v, path ? `${path}.${k}` : k)
    else if (typeof o === 'string') lang[path] = o
  }
  walk(JSON.parse(readFileSync(p, 'utf8')), '')
}

// ---------- text ----------

const GLYPHS = { 1: '◆', 2: '◆◆', 3: '◆◆◆', a: '◆', d: '◆◆', t: '◆◆◆', r: '⤾', f: '◇', '1 or 2': '◆ or ◆◆', '1 to 3': '◆ to ◆◆◆', '2 or 3': '◆◆ or ◆◆◆' }
const glyph = (v) => GLYPHS[String(v).trim().toLowerCase()] ?? ''
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '')
const words = (slug) => String(slug ?? '').replace(/-([a-z])$/, (_m, x) => ` ${x.toUpperCase()}`).replace(/-/g, ' ')
const signed = (n) => (n >= 0 ? `+${n}` : `${n}`)
const entities = (s) =>
  s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&ndash;/g, '–')
    .replace(/&mdash;/g, '—')
    .replace(/&times;/g, '×')

/** Foundry's marks inside the text, as the words a reader sees. */
function enrich(t) {
  return t
    .replace(/@Localize\[([^\]]+)\]/g, (_m, k) => enrich(lang[k] ?? ''))
    .replace(/@UUID\[([^\]]+)\](?:\{([^}]*)\})?/g, (_m, ref, label) => label || ref.split('.').pop())
    .replace(/@Check\[([^\]]+)\](?:\{([^}]*)\})?/g, (_m, inner, label) => {
      if (label) return label
      const parts = inner.split('|')
      const type = parts.find((p) => !p.includes(':')) ?? parts.find((p) => p.startsWith('type:'))?.slice(5) ?? ''
      const dc = parts.find((p) => p.startsWith('dc:'))?.slice(3)
      return `${dc && /^\d+$/.test(dc) ? `DC ${dc} ` : ''}${parts.includes('basic') ? 'basic ' : ''}${cap(words(type))}`.trim()
    })
    .replace(/@Damage\[((?:[^[\]]|\[[^\]]*\])+)\](?:\{([^}]*)\})?/g, (_m, inner, label) => {
      if (label) return label
      return inner
        .split(/,(?![^[]*\])/)
        .map((part) => {
          const m = part.match(/^\(?([^[)]+?)\)?(?:\[([^\]]+)\])?$/)
          return m ? `${m[1].replace(/@\w+(\.\w+)*/g, '').trim()}${m[2] ? ` ${m[2].split(',').filter((x) => !/^(persistent|splash|precision)$/.test(x)).join(' ')}${m[2].includes('persistent') ? ' persistent' : ''}` : ''}` : part
        })
        .join(' plus ')
        .trim()
    })
    .replace(/@Template\[([^\]]+)\](?:\{([^}]*)\})?/g, (_m, inner, label) => {
      if (label) return label
      const o = Object.fromEntries(inner.split('|').map((p) => p.split(':')))
      return o.distance ? `${o.distance}-foot ${o.type ?? 'area'}` : inner
    })
    .replace(/@\w+\[[^\]]*\](?:\{([^}]*)\})?/g, (_m, label) => label ?? '')
    .replace(/\[\[\/act\s+([\w-]+)[^\]]*\]\](?:\{([^}]*)\})?/g, (_m, act, label) => label || cap(words(act)))
    .replace(/\[\[\/\w+\s+((?:\[[^\]]*\]|[^\][#])+?)(?:\s*#[^\]]*)?\]\](?:\{([^}]*)\})?/g, (_m, f, label) => label || f.replace(/\[[^\]]*\]/g, '').trim())
}

/** Foundry's HTML as Markdown: paragraphs, bold, italics, lists, tables, rules, headings. */
function md(html) {
  if (!html) return ''
  let t = enrich(String(html))
  t = t
    .replace(/<span[^>]*class="[^"]*action-glyph[^"]*"[^>]*>([^<]*)<\/span>/g, (_m, v) => glyph(v) || v)
    .replace(/<br\s*\/?>/g, '\n')
    .replace(/<hr\s*\/?>/g, '\n\n---\n\n')
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/g, (_m, n, x) => `\n\n${'#'.repeat(Math.min(6, Number(n) + 2))} ${x.trim()}\n\n`)
    .replace(/<(strong|b)>([\s\S]*?)<\/\1>/g, (_m, _t, x) => (x.trim() ? `**${x.trim()}**${/\s$/.test(x) ? ' ' : ''}` : x))
    .replace(/<(em|i)>([\s\S]*?)<\/\1>/g, (_m, _t, x) => (x.trim() ? `*${x.trim()}*${/\s$/.test(x) ? ' ' : ''}` : x))
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/g, (_m, x) => `\n- ${x.replace(/<\/?p[^>]*>/g, ' ').trim()}`)
    .replace(/<\/?(ul|ol)[^>]*>/g, '\n\n')
    .replace(/<tr[^>]*>([\s\S]*?)<\/tr>/g, (_m, row) => {
      const cells = [...row.matchAll(/<t([hd])[^>]*>([\s\S]*?)<\/t\1>/g)].map((c) => c[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim())
      const head = /<th/.test(row)
      return `\n| ${cells.join(' | ')} |${head ? `\n|${cells.map(() => ' --- |').join('')}` : ''}`
    })
    .replace(/<\/?(table|thead|tbody|tfoot|colgroup|col)[^>]*>/g, '\n')
    .replace(/<p[^>]*>([\s\S]*?)<\/p>/g, (_m, x) => `\n\n${x.trim()}\n\n`)
    .replace(/<[^>]+>/g, '')
  return entities(t)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+(?=\S)/g, (m) => (/^\n\s*[-|]/.test(m) ? m : '\n'))
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^(\s*---\s*)+|(\s*---\s*)+$/g, '')
    .trim()
}

/** First words of a description, for a short line. */
const firstSentence = (s) => (s.split('\n').find((l) => l.trim() && !l.startsWith('-') && !l.startsWith('|') && !l.startsWith('**')) ?? '').replace(/\*/g, '').slice(0, 220)

// ---------- one entry ----------

const traitsOf = (s) => (s.traits?.value ?? []).filter((x) => typeof x === 'string')
const traitLine = (s, extra = []) => {
  const r = s.traits?.rarity && s.traits.rarity !== 'common' ? [cap(s.traits.rarity)] : []
  const size = s.traits?.size?.value ? [{ tiny: 'Tiny', sm: 'Small', med: 'Medium', lg: 'Large', huge: 'Huge', grg: 'Gargantuan' }[s.traits.size.value] ?? ''] : []
  return [...r, ...size, ...extra, ...traitsOf(s).map((x) => cap(words(x)))].filter(Boolean).join(', ')
}
const head = (kind, level, s, extra) => {
  const t = traitLine(s, extra)
  return `**${kind}${level !== undefined && level !== null ? ` ${level}` : ''}**${t ? ` · ${t}` : ''}`
}
const line = (parts) => {
  const out = parts.filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '').map(([k, v]) => `**${k}** ${v}`)
  return out.length ? `- ${out.join('; ')}` : null
}
const price = (p) => {
  const v = p?.value ?? {}
  return ['pp', 'gp', 'sp', 'cp', 'credits', 'upb']
    .filter((k) => v[k])
    .map((k) => `${v[k]} ${k}`)
    .join(', ')
}
const speedOf = (sp) => {
  if (!sp) return ''
  const others = (sp.otherSpeeds ?? []).map((o) => `${o.type} ${o.value} feet`)
  return [sp.value ? `${sp.value} feet` : '', ...others, sp.details ?? ''].filter(Boolean).join(', ')
}
const defences = (list, withValue) =>
  (list ?? [])
    .map((x) => `${words(x.type)}${withValue && x.value ? ` ${x.value}` : ''}${x.exceptions?.length ? ` (except ${x.exceptions.map((e) => words(e.label ?? e)).join(', ')})` : ''}`)
    .join(', ')

const TYPE_KIND = {
  spell: 'Spell',
  feat: 'Feat',
  action: 'Action',
  condition: 'Condition',
  weapon: 'Weapon',
  armor: 'Armor',
  shield: 'Shield',
  equipment: 'Item',
  consumable: 'Consumable',
  treasure: 'Treasure',
  backpack: 'Item',
  ammo: 'Ammunition',
  kit: 'Kit',
  npc: 'Creature',
  hazard: 'Hazard',
  vehicle: 'Vehicle',
  ancestry: 'Ancestry',
  heritage: 'Heritage',
  background: 'Background',
  class: 'Class',
}
const PAGE_TYPE = { npc: 'npc', weapon: 'item', armor: 'item', shield: 'item', equipment: 'item', consumable: 'item', treasure: 'item', backpack: 'item', ammo: 'item', kit: 'item', vehicle: 'item' }

function spellEntry(d, s) {
  const tt = traitsOf(s)
  const kind = s.ritual ? 'Ritual' : tt.includes('cantrip') ? 'Cantrip' : tt.includes('focus') ? 'Focus spell' : 'Spell'
  const time = s.time?.value ?? ''
  const cast = glyph(time) || time
  const area = s.area?.value ? `${s.area.value}-foot ${s.area.type}` : ''
  const save = s.defense?.save ? `${s.defense.save.basic ? 'basic ' : ''}${cap(s.defense.save.statistic)}` : s.defense?.passive ? cap(words(s.defense.passive.statistic)) : ''
  const body = [
    head(kind, s.level?.value, s, []),
    line([['Traditions', (s.traits?.traditions ?? []).join(', ')]]),
    line([['Cast', cast], ['Cost', s.cost?.value]]),
    line([['Range', s.range?.value], ['Area', area], ['Targets', s.target?.value]]),
    line([['Defense', save], ['Duration', [s.duration?.sustained ? 'sustained' : '', s.duration?.value].filter(Boolean).join(' up to ')]]),
    '',
    md(s.description?.value),
  ]
  return { k: kind, f: [['Rank', s.level?.value], ['Cast', cast], ['Range', s.range?.value], ['Defense', save]] , b: body }
}

function featEntry(d, s) {
  const act = glyph(s.actions?.value ?? (s.actionType?.value === 'reaction' ? 'r' : s.actionType?.value === 'free' ? 'f' : ''))
  const pre = (s.prerequisites?.value ?? []).map((p) => p.value).filter(Boolean).join('; ')
  const body = [head(`${act ? `${act} ` : ''}${d.type === 'action' ? 'Action' : 'Feat'}`, d.type === 'action' ? undefined : s.level?.value, s), line([['Prerequisites', pre], ['Frequency', s.frequency ? `${s.frequency.max ?? 1} per ${words(s.frequency.per)}` : '']]), '', md(s.description?.value)]
  return { k: d.type === 'action' ? 'Action' : 'Feat', f: [['Level', d.type === 'action' ? undefined : s.level?.value], ['Actions', act]], b: body }
}

function itemEntry(d, s) {
  const kind = TYPE_KIND[d.type] ?? 'Item'
  const dmg = s.damage?.die ? `${s.damage.dice ?? 1}${s.damage.die} ${s.damage.damageType ?? ''}`.trim() : ''
  const range = s.range ? `${s.range} feet` : ''
  const body = [
    head(kind === 'Item' ? 'Item' : kind, s.level?.value, s),
    line([['Price', price(s.price)], ['Bulk', s.bulk?.value === 0.1 ? 'L' : s.bulk?.value === 0 ? '—' : s.bulk?.value], ['Usage', words(s.usage?.value)]]),
    d.type !== 'weapon' ? null : line([['Damage', dmg], ['Range', range], ['Category', s.category], ['Group', s.group], ['Hands', s.usage?.value?.includes('two') ? '2' : '']]),
    d.type !== 'armor' ? null : line([['AC bonus', s.acBonus !== undefined ? signed(s.acBonus) : ''], ['Dex cap', s.dexCap !== undefined ? signed(s.dexCap) : ''], ['Strength', s.strength], ['Check penalty', s.checkPenalty || ''], ['Speed penalty', s.speedPenalty ? `${s.speedPenalty} ft.` : ''], ['Category', s.category]]),
    d.type !== 'shield' ? null : line([['AC bonus', s.acBonus !== undefined ? signed(s.acBonus) : ''], ['Hardness', s.hardness], ['HP', s.hp?.max ? `${s.hp.max} (BT ${Math.floor(s.hp.max / 2)})` : '']]),
    '',
    md(s.description?.value),
  ]
  return { k: kind, f: [['Level', s.level?.value], ['Price', price(s.price)], ['Bulk', s.bulk?.value === 0.1 ? 'L' : s.bulk?.value], ['Damage', dmg]], b: body }
}

/** Words after a number, in brackets, unless they come with their own ("(trained)", "(BT 3) each"), which made "+14 ((expert))". */
const bracketed = (words) => (String(words).startsWith('(') ? ` ${words}` : ` (${words})`)

const SKILLS = (skills) =>
  Object.entries(skills ?? {})
    .map(([k, v]) => `${cap(words(k))} ${signed(v.base ?? v.value ?? 0)}`)
    .join(', ')

function creatureEntry(d, s) {
  const a = s.attributes ?? {}
  const level = s.details?.level?.value
  const items = d.items ?? []
  const perc = s.perception?.mod
  const senses = (s.perception?.senses ?? []).map((x) => `${words(x.type)}${x.acuity && x.acuity !== 'precise' ? ` (${x.acuity})` : ''}${x.range ? ` ${x.range} feet` : ''}`)
  const langs = [...(s.details?.languages?.value ?? []).map(cap), s.details?.languages?.details].filter(Boolean).join(', ')
  const abil = ['str', 'dex', 'con', 'int', 'wis', 'cha'].map((k) => `**${cap(k)}** ${signed(s.abilities?.[k]?.mod ?? 0)}`).join(', ')
  const lores = items.filter((i) => i.type === 'lore').map((i) => `${i.name} ${signed(i.system?.mod?.value ?? 0)}`)
  const saves = s.saves ?? {}
  const out = [
    head('Creature', level, s),
    line([['Perception', perc !== undefined ? `${signed(perc)}${senses.length ? `; ${senses.join(', ')}` : ''}${s.perception?.details ? `; ${s.perception.details}` : ''}` : '']]),
    line([['Languages', langs]]),
    line([['Skills', [SKILLS(s.skills), ...lores].filter(Boolean).join(', ')]]),
    `- ${abil}`,
    line([['Items', items.filter((i) => ['weapon', 'armor', 'equipment', 'consumable', 'shield', 'treasure', 'backpack'].includes(i.type)).map((i) => i.name).join(', ')]]),
    line([
      ['AC', a.ac?.value !== undefined ? `${a.ac.value}${a.ac.details ? bracketed(a.ac.details) : ''}` : ''],
      ['Fort', saves.fortitude?.value !== undefined ? signed(saves.fortitude.value) : ''],
      ['Ref', saves.reflex?.value !== undefined ? signed(saves.reflex.value) : ''],
      ['Will', `${saves.will?.value !== undefined ? signed(saves.will.value) : ''}${a.allSaves?.value ? `; ${a.allSaves.value}` : ''}`],
    ]),
    line([['HP', a.hp?.max !== undefined ? `${a.hp.max}${a.hp.details ? `, ${a.hp.details}` : ''}` : ''], ['Hardness', a.hardness?.value], ['Immunities', defences(a.immunities)], ['Weaknesses', defences(a.weaknesses, true)], ['Resistances', defences(a.resistances, true)]]),
    line([['Speed', speedOf(a.speed)]]),
    '',
  ]
  // Strikes, then other abilities, then spells.
  for (const i of items.filter((x) => x.type === 'melee')) {
    const is = i.system ?? {}
    const traits = (is.traits?.value ?? []).map(words)
    const ranged = !!is.range?.increment || traits.some((t) => /^(range|thrown)/.test(t))
    const dmg = Object.values(is.damageRolls ?? {})
      .map((r) => `${r.damage} ${r.damageType ?? ''}${r.category === 'persistent' ? ' persistent' : ''}`.trim())
      .join(' plus ')
    const effects = (is.attackEffects?.value ?? []).map(words)
    out.push(`**${ranged ? 'Ranged' : 'Melee'}** ◆ ${i.name} ${signed(is.bonus?.value ?? 0)}${traits.length || is.range?.increment ? ` (${[...traits, is.range?.increment ? `range increment ${is.range.increment} feet` : ''].filter(Boolean).join(', ')})` : ''}, **Damage** ${dmg}${effects.length ? ` plus ${effects.join(' and ')}` : ''}`, '')
  }
  for (const i of items.filter((x) => x.type === 'spellcastingEntry')) {
    const is = i.system ?? {}
    const spells = items.filter((x) => x.type === 'spell' && x.system?.location?.value === i._id)
    const byRank = new Map()
    for (const sp of spells) {
      const r = (sp.system?.traits?.value ?? []).includes('cantrip') ? 0 : (sp.system?.location?.heightenedLevel ?? sp.system?.level?.value ?? 1)
      byRank.set(r, [...(byRank.get(r) ?? []), sp.name])
    }
    const ranks = [...byRank.entries()]
      .sort((x, y) => y[0] - x[0])
      .map(([r, ns]) => `**${r === 0 ? 'Cantrips' : `Rank ${r}`}** ${ns.sort().join(', ')}`)
      .join('; ')
    out.push(`**${i.name}** DC ${is.spelldc?.dc ?? '?'}${is.spelldc?.value ? `, attack ${signed(is.spelldc.value)}` : ''}${ranks ? `; ${ranks}` : ''}`, '')
  }
  for (const i of items.filter((x) => x.type === 'action')) {
    const is = i.system ?? {}
    const act = glyph(is.actions?.value ?? (is.actionType?.value === 'reaction' ? 'r' : is.actionType?.value === 'free' ? 'f' : ''))
    const traits = (is.traits?.value ?? []).map(words)
    const text = md(is.description?.value).replace(/\n\n+/g, ' ').replace(/\s*---\s*/g, ' ')
    out.push(`**${i.name}**${act ? ` ${act}` : ''}${traits.length ? ` (${traits.join(', ')})` : ''} ${text}`.trim(), '')
  }
  const notes = md(s.details?.publicNotes)
  if (notes) out.push('---', '', notes)
  return {
    k: 'Creature',
    f: [
      ['Level', level],
      ['AC', a.ac?.value],
      ['HP', a.hp?.max],
      ['Perception', perc !== undefined ? signed(perc) : ''],
      ['Fort', saves.fortitude?.value !== undefined ? signed(saves.fortitude.value) : ''],
      ['Ref', saves.reflex?.value !== undefined ? signed(saves.reflex.value) : ''],
      ['Will', saves.will?.value !== undefined ? signed(saves.will.value) : ''],
      ['Speed', speedOf(a.speed)],
    ],
    b: out,
    sum: firstSentence(notes),
  }
}

function hazardEntry(d, s) {
  const a = s.attributes ?? {}
  const out = [
    head('Hazard', s.details?.level?.value, s, s.details?.isComplex ? ['Complex'] : []),
    line([['Stealth', a.stealth?.value !== undefined ? `${signed(a.stealth.value)}${a.stealth.details ? bracketed(md(a.stealth.details)) : ''}` : '']]),
    line([['AC', a.ac?.value], ['Hardness', a.hardness], ['HP', a.hp?.max ? `${a.hp.max}${a.hp.details ? bracketed(a.hp.details) : ''}` : '']]),
    '',
    s.details?.description ? md(s.details.description) : '',
    s.details?.disable ? `**Disable** ${md(s.details.disable)}` : '',
  ]
  for (const i of (d.items ?? []).filter((x) => x.type === 'action' || x.type === 'melee')) {
    const is = i.system ?? {}
    if (i.type === 'melee') {
      const dmg = Object.values(is.damageRolls ?? {}).map((r) => `${r.damage} ${r.damageType ?? ''}`.trim()).join(' plus ')
      out.push('', `**Strike** ◆ ${i.name} ${signed(is.bonus?.value ?? 0)}, **Damage** ${dmg}`)
    } else {
      const act = glyph(is.actions?.value ?? (is.actionType?.value === 'reaction' ? 'r' : is.actionType?.value === 'free' ? 'f' : ''))
      out.push('', `**${i.name}**${act ? ` ${act}` : ''} ${md(is.description?.value).replace(/\n\n+/g, ' ').replace(/\s*---\s*/g, ' ')}`)
    }
  }
  if (s.details?.routine) out.push('', `**Routine** ${md(s.details.routine)}`)
  if (s.details?.reset) out.push('', `**Reset** ${md(s.details.reset)}`)
  return { k: 'Hazard', f: [['Level', s.details?.level?.value], ['Stealth', a.stealth?.value], ['AC', a.ac?.value], ['HP', a.hp?.max]], b: out }
}

function plainEntry(d, s) {
  const kind = TYPE_KIND[d.type] ?? cap(d.type)
  const extra =
    d.type === 'ancestry'
      ? line([['Hit Points', s.hp], ['Size', [].concat(s.size ?? []).map((x) => ({ tiny: 'Tiny', sm: 'Small', med: 'Medium', lg: 'Large' })[x] ?? x).join(' or ')], ['Speed', s.speed ? `${s.speed} feet` : '']])
      : d.type === 'class'
        ? line([['Hit Points', s.hp ? `${s.hp} plus your Constitution modifier` : ''], ['Key attribute', (s.keyAbility?.value ?? []).map((x) => x.toUpperCase()).join(' or ')]])
        : null
  return { k: kind, f: [], b: [head(kind, undefined, s), extra, '', md(s.description?.value)] }
}

function entryFor(d) {
  const s = d.system ?? {}
  if (d.type === 'spell') return spellEntry(d, s)
  if (d.type === 'feat' || d.type === 'action') return featEntry(d, s)
  if (d.type === 'npc') return creatureEntry(d, s)
  if (d.type === 'hazard') return hazardEntry(d, s)
  if (PAGE_TYPE[d.type] === 'item' && d.type !== 'vehicle') return itemEntry(d, s)
  return plainEntry(d, s)
}

// ---------- the files ----------

const jsonFiles = (dir) => {
  const out = []
  const walk = (p) => {
    for (const n of readdirSync(p)) {
      const q = join(p, n)
      if (statSync(q).isDirectory()) walk(q)
      else if (n.endsWith('.json') && !n.startsWith('_')) out.push(q)
    }
  }
  if (existsSync(dir)) walk(dir)
  return out
}

let commit = ''
try {
  commit = execFileSync('git', ['-C', src, 'rev-parse', 'HEAD']).toString().trim()
} catch {
  /* not a git checkout */
}

mkdirSync('public/rules', { recursive: true })
for (const [id, game] of Object.entries(GAMES)) {
  const entries = []
  const seen = new Set()
  for (const pack of game.packs) {
    for (const f of jsonFiles(join(src, 'packs', pack))) {
      let d
      try {
        d = JSON.parse(readFileSync(f, 'utf8'))
      } catch {
        continue
      }
      const s = d?.system ?? {}
      const pub = s.publication ?? s.details?.publication ?? {}
      if (pub.license !== 'ORC' || !game.books.includes(pub.title)) continue
      if (game.only?.[pub.title] && !game.only[pub.title].includes(d.type)) continue
      if (!TYPE_KIND[d.type]) continue
      const key = `${d.type}|${d.name}`
      if (seen.has(key)) continue
      seen.add(key)
      const e = entryFor(d)
      entries.push({
        t: d.name,
        k: e.k,
        y: PAGE_TYPE[d.type] ?? 'lore',
        b: e.b
          .filter((x) => x !== undefined && x !== null)
          .join('\n')
          .replace(/\n{3,}/g, '\n\n')
          .trim(),
        f: e.f.filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '').map(([key, value]) => ({ key, value: String(value) })),
        s: pub.title,
      })
    }
  }
  entries.sort((a, b) => a.t.localeCompare(b.t))
  const out = { name: game.name, credit: game.credit, from: `https://github.com/foundryvtt/pf2e${commit ? `/tree/${commit}` : ''}`, entries }
  writeFileSync(`public/rules/${id}.json`, JSON.stringify(out))
  const kinds = {}
  for (const e of entries) kinds[e.k] = (kinds[e.k] ?? 0) + 1
  console.log(`public/rules/${id}.json: ${entries.length} entries, ${(JSON.stringify(out).length / 1e6).toFixed(1)} MB`, kinds)
}
