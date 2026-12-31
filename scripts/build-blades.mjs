#!/usr/bin/env node
/**
 * Builds public/rules/blades.json, the Blades in the Dark rules that "Look it up" searches inside the
 * app, in the same shape as the other games' (scripts/build-paizo.mjs, scripts/build-daggerheart.mjs).
 *
 * The text is the Blades in the Dark System Reference Document, licensed under the Creative Commons
 * Attribution 3.0 Unported license; the credit line it asks for is kept with every entry. It is read
 * from the Markdown edition of the document and cut into one entry a heading. The document's own notes
 * to its editors, and the blank templates for making a new playbook, are left out. To update it:
 *
 *   git clone --depth 1 https://github.com/amazingrando/blades-in-the-dark-srd-content /tmp/bitd
 *   node scripts/build-blades.mjs /tmp/bitd
 *
 * The JSON is committed, so building the app never needs the internet. See docs/RULES-LICENSES.md.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { commitOf, entities, head, plain, writePack } from './open-text.mjs'

const src = process.argv[2]
const file = join(src ?? '', 'Blades-in-the-Dark-SRD.md')
if (!src || !existsSync(file)) {
  console.error('Usage: node scripts/build-blades.mjs <path to a checkout of amazingrando/blades-in-the-dark-srd-content>')
  process.exit(1)
}

/** Headings that are a blank form for writing a new playbook or crew, not rules. */
const TEMPLATE = /^(Short Descriptor of Character|STARTING ACTIONS|Starting builds|Starting upgrades|Friends, rivals|Character items|CLAIMS: PRISON|EXAMPLE ACTION & ATTRIBUTE RATINGS|Character playbook|Crew playbook|Favored Operations|Contacts)$/i
/** Loose ends of the document's own typesetting: notes to its editors, empty links, and marks that open and close around nothing. */
const clean = (t) =>
  entities(t)
    .replace(/^@TODO.*$/gm, '')
    .replace(/\[\]\(\)/g, '')
    .replace(/^[⏣⊕⊖⊗□]\s*/gm, '- ')
    .replace(/\*\*\*\*:/g, '**:')
    .replace(/\*\*\*\*/g, '')
    .replace(/\bget\*\* \*\*(?=[+-]?\d)/g, 'get **')
    .replace(/\*\*Suffer 6 \*\*Stress\*\* minus the highest die result\.\*\*/g, '**Suffer 6 stress minus the highest die result.**')
    .replace(/(\w)\*\* (\w+)\*\*(?! *\w*\*\*)/g, '$1 **$2**')
    // (a mark with no partner on its line)
    .replace(/^.*$/gm, (l) => ((l.match(/\*\*/g) ?? []).length % 2 ? l.replace(/\*\*(?=[.,)]|$)/, '') : l))
    // A list inside a list, run on into the line it belongs to.
    .replace(/\n {4}- /g, ' ')
    .replace(/^---$/gm, '')
    // A table's cells are padded to line up in the source.
    .replace(/^\|.*\|$/gm, (l) => l.replace(/ {2,}/g, ' ').replace(/-{4,}/g, '---'))
    .replace(/[ \t]+$/gm, '')
/** "ACTION ROLL" as "Action roll", and "1. The Player States Their Goal" without its number. */
const title = (t) => {
  const bare = plain(t.replace(/\*/g, '')).replace(/^\d+\.\s*/, '')
  // (the document's boxes, which say a roll again in short, have their names in capitals)
  return bare === bare.toUpperCase() && / ROLL$/.test(bare) ? `${bare.charAt(0)}${bare.slice(1).toLowerCase()} at a glance` : bare === bare.toUpperCase() ? bare.charAt(0) + bare.slice(1).toLowerCase() : bare
}

// ---------- the document as a tree of headings ----------

const text = clean(readFileSync(file, 'utf8'))
const parts = []
let at = null
for (const l of text.split('\n')) {
  const m = l.match(/^(#{1,3}) (.+)$/)
  if (m) parts.push((at = { level: m[1].length, name: m[2].trim(), lines: [] }))
  // (a fourth heading stays inside its entry)
  else at?.lines.push(l)
}

const made = []
const entry = (t, k, body, alias) => {
  const b = body.trim()
  if (b.length > 25) made.push({ t, k, s: 'Blades in the Dark System Reference Document', b: [b], a: alias, f: [] })
}
const kinded = (t, kind, body, what) => {
  const b = body.trim()
  if (b.length > 15) made.push({ t, k: kind, s: 'Blades in the Dark System Reference Document', b: [head(kind, what), '', b], f: [] })
}
/** "* **Cold**: You're not moved…" as [name, words]. */
const list = (body) => [...body.matchAll(/^\*\s+\*\*([^*]+?):?\*\*:?\s*(.+)$/gm)].map((m) => [m[1].trim(), m[2].trim()])

let chapter = ''
let section = ''
for (const p of parts) {
  const name = title(p.name)
  const body = p.lines.join('\n')
  if (p.level === 1) [chapter, section] = [name, '']
  if (p.level === 2) section = name
  if (TEMPLATE.test(p.name)) continue
  // The abilities, claims and troubles are entries of their own kind, to be found by name.
  if (p.level === 3 && chapter === 'Character playbook') {
    kinded(name, 'Special ability', body)
    continue
  }
  if (p.level === 2 && chapter === 'Character playbook' && name === 'Fortitude') {
    kinded(name, 'Special ability', body)
    continue
  }
  if (p.level === 3 && chapter === 'Crew playbook') {
    if (/Claim Map/i.test(name)) for (const m of body.matchAll(/^\*\*([^*]+)\*\*:?\s+(.+)$/gm)) kinded(m[1].replace(/:$/, '').trim(), 'Claim', m[2].replace(/^\*\* \*\*/, '**'))
    else kinded(name, 'Crew ability', body)
    continue
  }
  if (p.level === 3 && section === 'Prison claims') {
    kinded(name, 'Claim', body, 'prison')
    continue
  }
  if (p.level === 3 && chapter === 'Entanglements') {
    kinded(name, 'Entanglement', body)
    continue
  }
  if (p.level === 3 && chapter === 'Downtime activities' && !/^(Overindulgence|Ignoring|Roleplaying|Vice roll|Downtime activities summary)/i.test(name)) kinded(name, 'Downtime activity', body)
  else if (body.trim()) entry(name, `Rules: ${chapter === name ? 'Core' : chapter}`, body)

  // Lists inside a chapter whose lines are looked up by name.
  if (/^(Crew upgrade Examples|Crew upgrades)$/i.test(p.name)) for (const [n, x] of list(body)) kinded(n, 'Crew upgrade', x)
  if (/^Trauma Conditions$/i.test(p.name)) for (const [n, x] of list(body)) kinded(n, 'Condition', x, 'trauma')
  if (/^Choose your vice$/i.test(p.name)) for (const [n, x] of list(body)) kinded(n, 'Vice', x)
  if (/^Edges & flaws$/i.test(p.name)) {
    const [edges, flaws] = body.split('**Flaws**')
    for (const [n, x] of list(edges)) kinded(n, 'Cohort edge', x)
    for (const [n, x] of list(flaws)) kinded(n, 'Cohort flaw', x)
  }
  if (p.name === 'Actions') for (const m of body.matchAll(/When you \*\*(\w+)\*\*, ([^\n]+)\n+\*([^\n]+)\*/g)) kinded(m[1], 'Action', `When you **${m[1]}**, ${m[2]}\n\n*${m[3]}*`)
  if (p.name === 'Loadout') for (const [n, x] of [...body.matchAll(/^\*\s+\*\*([\d-/]+ load)\*\*:\s*(.+)$/gm)].map((m) => [m[2].match(/\*\*(\w+)\.\*\*/)?.[1], `**${m[1]}.** ${m[2].replace(/\*\*\w+\.\*\*\s*/, '')}`])) if (n) kinded(`${n} load`, 'Load', x)
  if (/^Harm examples$/i.test(p.name))
    for (const m of body.matchAll(/^\*\*(\w+) \((\d)\)\*\*:\s*(.+)$/gm)) {
      const does = { 4: 'The character dies, or suffers another permanent, catastrophic end.', 3: 'The character is incapacitated, and needs help or to push themselves to act.', 2: 'The character takes -1d to rolls the harm applies to.', 1: 'The character has reduced effect when the harm applies.' }[m[2]]
      kinded(m[2] === '4' ? 'Fatal harm' : `${m[1]} harm`, 'Condition', `${does}\n\nFor example: ${m[3]}`, `harm, level ${m[2]}`)
    }
}

const commit = commitOf(src)
writePack(
  'blades',
  {
    name: 'Blades in the Dark SRD',
    credit:
      'This work is based on Blades in the Dark (found at http://www.bladesinthedark.com/), product of One Seven Design, developed and authored by John Harper, and licensed for our use under the Creative Commons Attribution 3.0 Unported license (http://creativecommons.org/licenses/by/3.0/). Cut into entries for this app.',
    from: `https://github.com/amazingrando/blades-in-the-dark-srd-content${commit ? `/tree/${commit}` : ''}`,
    identity: /$^/,
  },
  made,
)
