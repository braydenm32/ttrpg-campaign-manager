#!/usr/bin/env node
/**
 * Builds public/rules/bestiary.json, the beast lore that "Look it up" searches inside the app under
 * Worldbuilding references (no other website is asked).
 *
 * The words are the app's own, written in reference/bestiary/*.md from what the old books said
 * (Pliny, Isidore, the Physiologus and others long out of copyright). Nothing is copied from
 * The Medieval Bestiary (medievalbestiary.info): each beast only links to its page there, by the
 * page's number. Change a beast in the Markdown, then run:
 *
 *   node scripts/build-bestiary.mjs
 *
 * `--check` writes nothing and fails if the JSON is out of step with the Markdown (the browser
 * tests run it). The JSON is committed, so building the app never needs this script.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(fileURLToPath(import.meta.url), '..', '..')
const from = join(root, 'reference', 'bestiary')
const out = join(root, 'public', 'rules', 'bestiary.json')
const SITE = 'https://medievalbestiary.info'

/** Every line a beast may have, and the ones it must. */
const KEYS = ['bestiary', 'also', 'in', 'stands', 'weak', 'good', 'line', 'said', 'meant', 'yours', 'beat', 'says']
const NEEDED = ['bestiary', 'in', 'stands', 'line', 'said', 'meant', 'yours', 'says']
/** The kinds a file may be, in the order the app lists them. */
const KINDS = ['Beast', 'Bird', 'Serpent', 'Fish', 'Insect', 'Plant']

const problems = []
const entries = []
for (const file of readdirSync(from).filter((f) => f.endsWith('.md') && f !== 'README.md').sort()) {
  let kind = ''
  let beast
  const lines = readFileSync(join(from, file), 'utf8').split('\n')
  lines.forEach((raw, i) => {
    const line = raw.trim()
    const at = `${file}:${i + 1}`
    if (!line || line.startsWith('# ')) return
    if (line.startsWith('## ')) {
      beast = { name: line.slice(3).trim(), kind, at }
      entries.push(beast)
      return
    }
    const m = line.match(/^([a-z]+):\s*(.*)$/)
    if (!m) return problems.push(`${at}: a line that is neither a heading nor "word: text"`)
    const [, key, value] = m
    if (!beast) {
      if (key !== 'kind' || !KINDS.includes(value)) problems.push(`${at}: before the first beast only "kind: ${KINDS.join(' | ')}" may stand`)
      else kind = value
      return
    }
    if (!KEYS.includes(key)) return problems.push(`${at}: "${key}:" isn't one of ${KEYS.join(', ')}`)
    if (key in beast) return problems.push(`${at}: ${beast.name} has "${key}:" twice`)
    if (!value) return problems.push(`${at}: "${key}:" is empty (leave the line out instead)`)
    beast[key] = value
  })
  if (!kind) problems.push(`${file}: no "kind:" line at the top`)
}

const seen = new Map()
for (const b of entries) {
  for (const key of NEEDED) if (!b[key]) problems.push(`${b.at}: ${b.name} has no "${key}:"`)
  // A name goes into a link's words as it is.
  if (/[[\]*_$`]/.test(b.name)) problems.push(`${b.at}: ${b.name}: a name can't have [ ] * _ $ or \` in it`)
  if (b.bestiary && !/^\d+$/.test(b.bestiary)) problems.push(`${b.at}: ${b.name}'s "bestiary:" must be the number of its page`)
  if (!b.kind) problems.push(`${b.at}: ${b.name} comes before the file's "kind:" line`)
  for (const key of [b.name.toLowerCase(), `#${b.bestiary}`]) {
    if (seen.has(key)) problems.push(`${b.at}: ${b.name} repeats ${seen.get(key)} (${key})`)
    seen.set(key, b.name)
  }
}
if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}

const stop = (s) => (/[.!?”"]$/.test(s) ? s : `${s}.`)
const list = (s) =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)

/** One beast as Look it up keeps it: title, kind, page type, Markdown, details, its page elsewhere, other names. */
function entry(b) {
  const also = b.also ? list(b.also) : []
  const body = [
    stop(b.line),
    also.length ? `Also called ${also.join(', ')}.` : '',
    `### Looks and habits\n\n${b.said}`,
    `### What it meant\n\n${b.meant}\n\n**In a world of your own:** ${b.yours}`,
    b.beat ? `### How to catch or beat it\n\n${b.beat}` : '',
    `### Who says so\n\n${stop(b.says)}`,
  ]
  const f = [
    { key: 'Kind', value: b.kind },
    { key: 'Found in', value: b.in },
    { key: 'Stands for', value: b.stands },
    ...(b.weak ? [{ key: 'Weakness', value: b.weak }] : []),
    ...(b.good ? [{ key: 'Good for', value: b.good }] : []),
  ]
  return { t: b.name, k: b.kind, y: 'lore', b: body.filter(Boolean).join('\n\n'), f, u: `${SITE}/beasts/beast${b.bestiary}.htm`, ...(also.length ? { a: also } : {}) }
}

const order = (b) => KINDS.indexOf(b.kind)
const rules = {
  name: 'Beast lore',
  credit:
    'Old beast lore, retold in The Warded Atlas’s own words from Pliny, Isidore of Seville, the Physiologus and other writers long out of copyright. These words are yours to use and change.',
  more: 'Read more, with the manuscripts and their pictures, on [{name} at The Medieval Bestiary]({url}), by David Badke.',
  entries: entries.sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name, 'en')).map(entry),
}
const json = `${JSON.stringify(rules)}\n`

if (process.argv.includes('--check')) {
  let now = ''
  try {
    now = readFileSync(out, 'utf8')
  } catch {
    // No file yet: out of step.
  }
  // A checkout that turned line ends into Windows ones is still in step.
  if (now.replace(/\r\n/g, '\n') !== json) {
    console.error('public/rules/bestiary.json is out of step with reference/bestiary/. Run: node scripts/build-bestiary.mjs')
    process.exit(1)
  }
  console.log(`✓ ${rules.entries.length} beasts, in step.`)
} else {
  writeFileSync(out, json)
  const by = KINDS.map((k) => `${rules.entries.filter((e) => e.k === k).length} ${k.toLowerCase()}`).join(', ')
  console.log(`Wrote ${rules.entries.length} beasts (${by}) to public/rules/bestiary.json, ${(json.length / 1024).toFixed(0)} KB.`)
}
