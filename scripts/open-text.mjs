/**
 * What the two first-edition rules files are made with (scripts/build-pathfinder1.mjs and
 * scripts/build-starfinder1.mjs): HTML as Markdown, the line every entry opens with, and the filter
 * that keeps Product Identity out.
 *
 * Both games' rules are Open Game Content under the Open Game License 1.0a, whose text and copyright
 * lines ship beside the files as public/rules/OGL.txt. The license leaves out Product Identity: the
 * publisher's gods, places, organisations and people. `openText` drops every sentence that names one,
 * and an entry named for one (or left with little once those sentences are gone) is dropped whole. A
 * thing that is mostly its numbers, such as a weapon (`numbers`), keeps them when its story goes.
 */
import { readdirSync, readFileSync, statSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

const NAMED = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ndash: '–', mdash: '—', times: '×', minus: '-', frac12: '½', frac14: '¼', frac34: '¾', hellip: '…', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', deg: '°', eacute: 'é', acirc: 'â', ucirc: 'û', uuml: 'ü', ouml: 'ö', iuml: 'ï', auml: 'ä', bull: '•', dagger: '†', Dagger: '‡', trade: '™', reg: '®', copy: '©', plusmn: '±', divide: '÷', sup1: '¹', sup2: '²', sup3: '³', shy: '' }
export const entities = (s) =>
  String(s ?? '')
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
    .replace(/&(\w+);/g, (m, n) => NAMED[n] ?? m)
    .replace(/&([mn]dash)\b/g, (_m, n) => NAMED[n])
    .replace(/\u00a0/g, ' ')

/** HTML as Markdown: paragraphs, bold, italics, lists, tables, rules. `level` is the depth its own headings start at. */
export function md(html, level = 3) {
  if (!html) return ''
  const wrap = (mark) => (_m, _t, x) => (x.replace(/<[^>]+>/g, '').trim() ? `${/^\s/.test(x) ? ' ' : ''}${mark}${x.trim()}${mark}${/\s$/.test(x) ? ' ' : ''}` : x)
  const t = String(html)
    .replace(/\r/g, '')
    .replace(/<caption[^>]*>([\s\S]*?)<\/caption>/g, (_m, x) => `\n\n**${x.replace(/<[^>]+>/g, '').trim()}**\n\n`)
    .replace(/<tr[^>]*>([\s\S]*?)<\/tr>/g, (_m, row) => {
      const cells = [...row.matchAll(/<t([hd])[^>]*>([\s\S]*?)<\/t\1>/g)].map((c) => c[2].replace(/<\/p>\s*<p[^>]*>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\|/g, '/').replace(/\s+/g, ' ').trim())
      if (!cells.length) return ''
      return `\n| ${cells.join(' | ')} |${/<th/.test(row) && !/<td/.test(row) ? `\n|${cells.map(() => ' --- |').join('')}` : ''}`
    })
    .replace(/<br\s*\/?>/g, '\n')
    .replace(/<hr[^>]*>/g, '\n\n---\n\n')
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/g, (_m, n, x) => `\n\n${'#'.repeat(Math.min(6, Number(n) + level - 1))} ${x.replace(/<[^>]+>/g, '').trim()}\n\n`)
    .replace(/<(strong|b)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g, wrap('**'))
    .replace(/<(em|i)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g, wrap('*'))
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/g, (_m, x) => `\n- ${x.replace(/<\/?p[^>]*>/g, ' ').trim()}`)
    .replace(/<\/?(ul|ol|dl)[^>]*>/g, '\n\n')
    .replace(/<\/?(table|thead|tbody|tfoot|colgroup|col)[^>]*>/g, '\n\n')
    .replace(/<p[^>]*>/g, '\n\n')
    .replace(/<\/(p|div|section)>/g, '\n\n')
    .replace(/<[^>]+>/g, '')
  return tidy(tables(entities(t)))
}

/** A table needs a heading row to be one: rows that come with none get an empty one, and a second heading row is an ordinary row. */
function tables(t) {
  const out = []
  let inside = false
  const lines = t.split('\n')
  lines.forEach((l, i) => {
    const row = /^\s*\|.*\|\s*$/.test(l)
    // (blank lines between two rows are the source's own line ends)
    if (!l.trim() && inside && /^\s*\|/.test(lines.slice(i).find((x) => x.trim()) ?? '')) return
    const rule = row && /^\s*\|(\s*---\s*\|)+\s*$/.test(l)
    if (row && !inside) {
      const next = lines.slice(i + 1).find((x) => x.trim()) ?? ''
      out.push('')
      if (!/^\s*\|(\s*---\s*\|)+\s*$/.test(next)) {
        const n = l.trim().slice(1, -1).split('|').length
        out.push(`|${' |'.repeat(n)}`, `|${' --- |'.repeat(n)}`)
        inside = 'ruled'
      } else inside = 'heading'
      out.push(l.trim())
      return
    }
    if (rule && inside !== 'heading') return
    if (rule) inside = 'ruled'
    if (!row) inside = false
    out.push(row ? l.trim() : l)
  })
  return out.join('\n')
}

export const tidy = (t) =>
  t
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+(?=\S)/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^(\s*---\s*)+|(\s*---\s*)+$/g, '')
    .trim()

/** Plain words: no marks, on one line. */
export const plain = (html) => entities(String(html ?? '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').replace(/ ([,.;:)])/g, '$1').trim()

export const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '')
export const signed = (n) => (Number(n) >= 0 ? `+${Number(n)}` : `${Number(n)}`)
export const line = (parts) => {
  const out = parts.filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '').map(([k, v]) => `**${k}** ${v}`)
  return out.length ? `- ${out.join('; ')}` : null
}
/** The line an entry opens with: "**Spell 3** · evocation, fire" (the app reads it as the entry's summary). */
export const head = (kind, what) => `**${kind}**${what ? ` · ${what}` : ''}`

// ---------- Product Identity ----------

/**
 * Text with every sentence that names a piece of Product Identity left out, and how much of it went.
 * A heading or a table row that names one goes whole.
 */
export function openText(text, identity) {
  if (!identity.test(text)) return { text, lost: 0 }
  const kept = text
    .split('\n')
    .map((l) => {
      if (!identity.test(l)) return l
      if (/^(#|\|)/.test(l)) return undefined
      const [, lead, rest] = l.match(/^(\s*(?:- )?(?:\*\*[^*]+\*\*:? )?)(.*)$/)
      if (identity.test(lead)) return undefined
      const stay = rest.split(/(?<=[.!?]["”’)*]*)\s+(?=["“‘(*]*[A-Z])/).filter((s) => !identity.test(s))
      return stay.length ? lead + stay.join(' ') : undefined
    })
    .filter((l) => l !== undefined)
    .join('\n')
  // (a mark opened in a sentence that went is closed in one that stayed)
  const fixed = kept.split('\n').map((l) => ((l.match(/\*\*/g) ?? []).length % 2 ? l.replace(/\*\*/g, '') : l)).join('\n')
  return { text: tidy(fixed), lost: 1 - fixed.length / text.length }
}

// ---------- the files ----------

export const jsonFiles = (dir) => {
  const out = []
  const walk = (p) => {
    for (const n of readdirSync(p).sort()) {
      const q = join(p, n)
      if (statSync(q).isDirectory()) walk(q)
      else if (n.endsWith('.json') && !n.startsWith('_')) out.push(q)
    }
  }
  if (existsSync(dir)) walk(dir)
  return out
}
export const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'))

export function commitOf(src) {
  try {
    return execFileSync('git', ['-C', src, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  } catch {
    return ''
  }
}

/** Puts entries through the filter, sorts them and writes the file Look it up reads (the shape is BundledEntry in src/lookup/fetch.ts). */
export function writePack(id, { name, credit, from, identity, banned = /$^/ }, made) {
  const seen = new Set()
  const entries = []
  const dropped = []
  for (const e of made) {
    const title = plain(e.t)
    const key = `${e.k}|${title}`.toLowerCase()
    if (!title || seen.has(key)) continue
    const body = tidy(e.b.filter((x) => x !== undefined && x !== null && x !== false).join('\n'))
    const open = openText(body, identity)
    if (identity.test(title) || banned.test(title) || (open.lost > 0.4 && !e.numbers)) {
      dropped.push(`${title} (${e.k})`)
      continue
    }
    // Nothing but its first line and its numbers: only for the kinds that are all numbers.
    if (!open.text) continue
    seen.add(key)
    entries.push({
      t: title,
      k: e.k,
      y: e.y ?? 'lore',
      b: open.text,
      f: (e.f ?? []).map(([k, v]) => ({ key: k, value: plain(v) })).filter((f) => f.value && f.value !== '—' && !identity.test(f.value)),
      s: e.s,
      ...(e.a?.length ? { a: e.a } : {}),
    })
  }
  entries.sort((a, b) => a.t.localeCompare(b.t))
  mkdirSync('public/rules', { recursive: true })
  const text = JSON.stringify({ name, credit, from, entries })
  writeFileSync(`public/rules/${id}.json`, text)
  const kinds = {}
  for (const e of entries) kinds[e.k] = (kinds[e.k] ?? 0) + 1
  console.log(`public/rules/${id}.json: ${entries.length} entries, ${(Buffer.byteLength(text) / 1e6).toFixed(1)} MB`, kinds)
  console.log(`Left out as Product Identity: ${dropped.length}`, process.env.SHOW_DROPPED ? dropped.join('\n') : '')
}
