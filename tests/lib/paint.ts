import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'

/**
 * What tests/look-sweep.spec.ts looks at a screen with, once for every look: the words too faint to read
 * against what is behind them, and the colours that don't change when a look does. Plus the looks'
 * blocks of colours, read out of src/looks.css.
 */

const css = readFileSync('src/looks.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** What one rule of src/looks.css sets, by the start of its selector. The last one wins, as in the browser. */
export function block(selector: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!m[1].split(/,(?![^()]*\))/).some((s) => s.trim() === selector)) continue
    for (const d of m[2].matchAll(/(--[\w-]+|color-scheme)\s*:\s*([^;]+);/g)) out[d[1]] = d[2].trim()
  }
  return out
}

/** The look's own variables, the ones every look must set for itself. */
export const lookBlock = (id: string) => {
  const all: Record<string, string> = {}
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!m[1].includes(`[data-theme='${id}']`)) continue
    for (const d of m[2].matchAll(/(--[\w-]+|color-scheme)\s*:\s*([^;]+);/g)) all[d[1]] = d[2].trim()
  }
  return all
}

/** A colour's sum used in both checks below; put on the page once. */
const KIT = `(() => {
  if (window.paint) return
  const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })
  const known = new Map()
  const read = (s) => {
    if (known.has(s)) return known.get(s)
    let v
    const m = /^rgba?\\(([\\d.]+), ([\\d.]+), ([\\d.]+)(?:, ([\\d.]+))?\\)$/.exec(s)
    if (m) v = [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]]
    else {
      pen.clearRect(0, 0, 1, 1)
      pen.fillStyle = '#000'
      pen.fillStyle = s
      pen.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data
      v = [r, g, b, a / 255]
    }
    known.set(s, v)
    return v
  }
  const over = (f, b) => [0, 1, 2].map((i) => f[i] * f[3] + b[i] * (1 - f[3])).concat(1)
  const lum = (c) => c.slice(0, 3).map((x) => ((x /= 255) <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0)
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
  const hex = (c) => '#' + c.slice(0, 3).map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')
  const seen = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  // Told by its classes, two steps up: enough to find it in the styles.
  const say = (e) => {
    const out = []
    for (let q = e, i = 0; q && i < 3 && q !== document.body; q = q.parentElement, i++) {
      const c = typeof q.className === 'string' ? q.className : (q.className?.baseVal ?? '')
      out.unshift(q.tagName.toLowerCase() + (c.trim() ? '.' + c.trim().split(/\\s+/).slice(0, 3).join('.') : ''))
    }
    return out.join(' > ')
  }
  window.paint = { read, over, ratio, hex, seen, say }
})()`

/**
 * Words on this screen that are too faint: under 4.5 to 1 (3 to 1 for big ones), or under what is asked for.
 * Words over a picture, and what is switched off, are left out.
 */
export async function faint(page: Page, { small = 4.5, big = 3 } = {}): Promise<string[]> {
  await page.evaluate(KIT)
  return page.evaluate(({ small, big }) => {
    const { read, over, ratio, hex, seen, say } = (window as unknown as { paint: any }).paint
    const out = new Set<string>()
    /** What is behind an element, all its layers put together; undefined over a picture. */
    const behind = (e: Element) => {
      const layers: number[][] = []
      let whole = false
      for (let q: Element | null = e; q && !whole; q = q.parentElement) {
        const s = getComputedStyle(q)
        if (/url\(/.test(s.backgroundImage) && !/svg/.test(s.backgroundImage)) return undefined
        if (q.matches('.leaflet-container, .world-cover, .book')) return undefined
        const c = read(s.backgroundColor)
        if (c[3] > 0) layers.push(c)
        whole = c[3] >= 0.99
      }
      let b = over(read(getComputedStyle(document.body).backgroundColor), [255, 255, 255, 1])
      for (const c of layers.reverse()) b = over(c, b)
      return b
    }
    const check = (e: Element, colour: string, words: string) => {
      if (e.closest('[disabled], [aria-disabled="true"], .sr-only')) return
      const b = behind(e)
      if (!b) return
      let o = 1
      for (let q: Element | null = e; q; q = q.parentElement) o *= Number(getComputedStyle(q).opacity)
      const c = read(colour)
      const f = over([c[0], c[1], c[2], c[3] * o], b)
      const s = getComputedStyle(e)
      const px = parseFloat(s.fontSize)
      const need = px >= 24 || (px >= 18.66 && Number(s.fontWeight) >= 700) ? big : small
      const r = ratio(f, b)
      if (r < need - 0.05) out.add(`${r.toFixed(2)} (needs ${need}) ${hex(f)} on ${hex(b)} “${words.trim().slice(0, 30)}” ${say(e)}`)
    }
    const words = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    const done = new Set<Element>()
    for (let n = words.nextNode(); n; n = words.nextNode()) {
      const e = n.parentElement
      if (!e || done.has(e) || !/[\p{L}\p{N}]/u.test(n.textContent ?? '')) continue
      done.add(e)
      if (/^(script|style|option|title|noscript)$/i.test(e.tagName) || !seen(e)) continue
      const range = document.createRange()
      range.selectNode(n)
      const box = range.getBoundingClientRect()
      if (box.width < 2 || box.height < 2) continue
      const s = getComputedStyle(e)
      check(e, e.namespaceURI?.includes('svg') ? s.fill : s.color, n.textContent ?? '')
    }
    for (const e of document.querySelectorAll<HTMLInputElement>('input, textarea')) {
      if (!seen(e) || /checkbox|radio|range|color|file|hidden/.test(e.type)) continue
      if (e.value) check(e, getComputedStyle(e).color, e.value)
      else if (e.placeholder) check(e, getComputedStyle(e, '::placeholder').color, e.placeholder)
    }
    return [...out]
  }, { small, big })
}

/** Buttons and boxes whose edge (or, with none drawn, whose own ground) is under 3 to 1 against what is round them. Bare ones, told by their words alone, are left out. */
export async function faintEdges(page: Page, notOff = false): Promise<string[]> {
  await page.evaluate(KIT)
  return page.evaluate((notOff) => {
    const { read, over, ratio, hex, seen, say } = (window as unknown as { paint: any }).paint
    const out = new Set<string>()
    for (const e of document.querySelectorAll<HTMLElement>('button, .button, select, textarea, input:not([type=checkbox], [type=radio], [type=range], [type=color], [type=file], [type=hidden])')) {
      if (!seen(e) || !e.parentElement || (notOff && e.matches(':disabled')) || e.closest('.leaflet-container, .world-cover, .book, .sr-only, .tag-input, .tonight-answer, .quick-note')) continue
      const s = getComputedStyle(e)
      const edge = read(s.borderTopColor)
      if (parseFloat(s.borderTopWidth) < 1 || s.borderTopStyle === 'none' || edge[3] < 0.02) continue
      const layers: number[][] = []
      for (let q: Element | null = e.parentElement; q; q = q.parentElement) {
        const c = read(getComputedStyle(q).backgroundColor)
        if (c[3] > 0) layers.push(c)
        if (c[3] >= 0.99) break
      }
      let b = over(read(getComputedStyle(document.body).backgroundColor), [255, 255, 255, 1])
      for (const c of layers.reverse()) b = over(c, b)
      const best = Math.max(ratio(over(edge, b), b), ratio(over(read(s.backgroundColor), b), b))
      if (best < 2.95) out.add(`${best.toFixed(2)} ${hex(over(edge, b))} on ${hex(b)} “${(e.textContent ?? '').trim().slice(0, 24)}” ${say(e)}`)
    }
    return [...out]
  }, notOff)
}

/** Turns every colour the looks set to a blue: whatever isn't blue after it is written by hand, and no look can change it. */
export async function paintBlue(page: Page, names: string[]) {
  // (light for the words, dark for the grounds, so the page still reads in a failure's picture)
  const pale = /ink|text|muted|link$|heading|good|warn|danger$|accent$|speaker|cool|bad|sun|moon|here|side-pc|ward/
  const body = names.map((n) => `${n}: ${n === '--shadow' ? '0 8px 24px #0af' : pale.test(n) ? '#9fd4ff' : '#0b3350'} !important;`).join(' ')
  await page.addStyleTag({ content: `:root, [data-theme] { ${body} }` })
  await page.waitForTimeout(300)
}

/** The colours still on the screen that aren't blue, white, grey or black: `kind #colour where`. */
export async function notBlue(page: Page): Promise<string[]> {
  await page.evaluate(KIT)
  return page.evaluate(() => {
    const { read, hex, seen, say } = (window as unknown as { paint: any }).paint
    const out = new Set<string>()
    const look = (e: Element, kind: string, value: string) => {
      for (const m of value.match(/rgba?\([^)]*\)|(?:color|oklab|oklch)\([^)]*\)/g) ?? []) {
        const [r, g, b, a] = read(m)
        const most = Math.max(r, g, b)
        const least = Math.min(r, g, b)
        if (a < 0.02 || most - least < 12) continue
        const hue = 60 * (most === r ? (((g - b) / (most - least)) % 6) + (g < b ? 6 : 0) : most === g ? (b - r) / (most - least) + 2 : (r - g) / (most - least) + 4)
        if (hue < 185 || hue > 235) out.add(`${kind} ${hex([r, g, b])} ${say(e)}`)
      }
    }
    for (const e of document.body.querySelectorAll('*')) {
      if (!seen(e)) continue
      const box = e.getBoundingClientRect()
      if (!box.width || !box.height) continue
      const s = getComputedStyle(e)
      if (e.namespaceURI?.includes('svg') && e.tagName !== 'svg') {
        if (s.fill !== 'none') look(e, 'fill', s.fill)
        if (s.stroke !== 'none') look(e, 'stroke', s.stroke)
        continue
      }
      if ([...e.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim())) look(e, 'words', s.color)
      for (const [of, z] of [['', s], ['::before', getComputedStyle(e, '::before')], ['::after', getComputedStyle(e, '::after')]] as const) {
        if (of && (z.content === 'none' || z.content === 'normal')) continue
        look(e, `ground${of}`, z.backgroundColor)
        look(e, `ground${of}`, z.backgroundImage)
        if (parseFloat(z.borderTopWidth) > 0 && z.borderTopStyle !== 'none') look(e, `edge${of}`, z.borderTopColor)
        if (parseFloat(z.borderLeftWidth) > 0 && z.borderLeftStyle !== 'none') look(e, `edge${of}`, z.borderLeftColor)
        if (z.boxShadow !== 'none') look(e, `shadow${of}`, z.boxShadow)
      }
    }
    return [...out]
  })
}
