import { db, worldColor, type Campaign, type Entity, type Session, type SessionHighlight, type World } from './db'
import { presentCharacters } from './attendance'
import { formatDate } from './calendar'
import { splitSecrets } from './secretText'
import { plainLinks, showDay } from './text'

/**
 * A session card: one picture of a session for the group chat (src/sessionCardButton.tsx). The
 * world's cover, the session's number, title and dates, the players' recap, a few highlights and
 * who was at the table, drawn on a canvas as a PNG of 1080 × 1350 (the shape phones show whole).
 *
 * It only ever holds what the whole table may read: the recap without GM-only or just-for-you
 * passages (stripForTable), links as plain names, and characters players can see.
 */

export const CARD_W = 1080
export const CARD_H = 1350

export interface SessionCardData {
  world: string
  campaign?: string
  number: number
  title: string
  /** "Sat, 5 Dec 2026 · in the world: 3 Ashfall 1203" */
  when: string
  recap: string
  highlights: Pick<SessionHighlight, 'kind' | 'text' | 'who'>[]
  party: { name: string; picture?: ImageBitmap }[]
  cover?: ImageBitmap
  color: string
}

/** Markdown as words to read: no headings' hashes, bold marks, link addresses, pictures or rolls. */
export function plainMarkdown(md: string) {
  return plainLinks(md)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`roll:\s*([^`]+)`/g, '$1')
    .replace(/(?<![\w`])roll:(\S+)/g, '$1')
    .replace(/\{\{([^{}\n]+)\}\}/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '• ')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(?<![\w*])\*(?!\s)(.+?)\*(?![\w*])/g, '$1')
    .replace(/(?<![\w_])_(?!\s)(.+?)_(?![\w_])/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*(---|\*\*\*|___)\s*$/gm, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** The highlights a card has room for: a quote, an award and a moment first, then whatever is left, three at most. */
export function cardHighlights(list: SessionHighlight[] = []) {
  const firsts = (['quote', 'award', 'moment'] as const).map((k) => list.find((h) => h.kind === k)).filter((h): h is SessionHighlight => !!h && !!h.text.trim())
  const rest = list.filter((h) => h.text.trim() && !firsts.includes(h))
  return [...firsts, ...rest].slice(0, 3).map((h) => ({ kind: h.kind, text: plainMarkdown(forTable(h.text)), who: h.who ? plainLinks(h.who) : undefined }))
}

/** Only what the whole table may read: no GM-only passages, and none for one player (as stripForTable in src/Markdown.tsx). */
export const forTable = (text: string) =>
  splitSecrets(text)
    .filter((seg) => seg.kind === 'text')
    .map((seg) => seg.body)
    .join('\n')

async function picture(assetId: string | undefined) {
  if (!assetId) return undefined
  try {
    const a = await db.assets.get(assetId)
    return a ? await createImageBitmap(a.blob) : undefined
  } catch {
    return undefined
  }
}

/**
 * Everything the card shows, from what this viewer has: `entities` are the pages they can see. The
 * party is the characters at the table players can see (never one revealed to one player only).
 */
export async function sessionCardData(world: World, campaign: Campaign | null | undefined, session: Session, entities: Entity[]): Promise<SessionCardData> {
  const seen = entities.filter((e) => e.visibility === 'players' && !e.secretForYou && !e.template)
  const here = presentCharacters(session, seen).slice(0, 6)
  const dates = [session.date ? showDay(session.date) : '', session.worldDate && world.calendar ? `in the world: ${formatDate(world.calendar, session.worldDate, false)}` : ''].filter(Boolean)
  return {
    world: world.name,
    campaign: campaign?.name,
    number: session.number,
    title: session.title,
    when: dates.join(' · '),
    recap: plainMarkdown(forTable(session.recap ?? '')),
    highlights: cardHighlights(session.highlights),
    party: await Promise.all(here.map(async (e) => ({ name: e.name, picture: await picture(e.imageId) }))),
    cover: await picture(world.coverId),
    color: worldColor(world),
  }
}

/** All the words on a card, for the GM's check for GM-only names. */
export const cardWords = (d: SessionCardData) => [d.title, d.recap, ...d.highlights.flatMap((h) => [h.text, h.who ?? '']), ...d.party.map((p) => p.name)].join('\n')

const DISPLAY = "'Cinzel', Georgia, 'Times New Roman', serif"
const BOOK = "'EB Garamond', Garamond, Georgia, 'Times New Roman', serif"
const GOLD = '#c9a24a'
const INK = '#2b2016'
const PAPER = '#f4e9d2'

/** Waits (briefly) for the app's fonts; the card is drawn with the fallbacks if they don't come. */
async function fontsReady() {
  try {
    if (!('fonts' in document)) return
    const want = [`600 30px ${DISPLAY}`, `400 30px ${BOOK}`, `italic 400 30px ${BOOK}`, `600 30px ${BOOK}`]
    await Promise.race([Promise.all(want.map((f) => document.fonts.load(f))), new Promise((r) => setTimeout(r, 2500))])
  } catch {
    // Drawn with the fallbacks.
  }
}

type Ctx = CanvasRenderingContext2D

function font(ctx: Ctx, size: number, o: { display?: boolean; italic?: boolean; weight?: number; tracking?: number } = {}) {
  ctx.font = `${o.italic ? 'italic ' : ''}${o.weight ?? 400} ${size}px ${o.display ? DISPLAY : BOOK}`
  if ('letterSpacing' in ctx) (ctx as unknown as { letterSpacing: string }).letterSpacing = `${o.tracking ?? 0}px`
}

/** Words wrapped to a width; a word too long for a line is broken. */
export function wrap(ctx: Pick<Ctx, 'measureText'>, text: string, width: number) {
  const lines: string[] = []
  for (const para of text.split('\n')) {
    let line = ''
    for (const raw of para.split(/\s+/).filter(Boolean)) {
      let word = raw
      while (ctx.measureText(word).width > width) {
        let cut = word.length - 1
        while (cut > 1 && ctx.measureText(word.slice(0, cut)).width > width) cut--
        if (line) lines.push(line)
        lines.push(word.slice(0, cut))
        line = ''
        word = word.slice(cut)
      }
      const next = line ? `${line} ${word}` : word
      if (line && ctx.measureText(next).width > width) {
        lines.push(line)
        line = word
      } else line = next
    }
    lines.push(line)
  }
  return lines
}

/** At most `max` lines, the last ending in "…" when some were left out. */
function fit(ctx: Ctx, lines: string[], max: number, width: number) {
  if (lines.length <= max) return { lines, cut: false }
  const kept = lines.slice(0, Math.max(0, max))
  if (!kept.length) return { lines: kept, cut: true }
  let last = kept[kept.length - 1].replace(/[\s,;:.]+$/, '')
  // Whole words off the end; a single word too long loses letters instead.
  while (last && ctx.measureText(`${last}…`).width > width) last = /\s/.test(last) ? last.replace(/\s*\S+$/, '') : last.slice(0, -1)
  kept[kept.length - 1] = `${last}…`
  return { lines: kept, cut: true }
}

/** One line, shortened with "…" to fit. */
function one(ctx: Ctx, text: string, width: number) {
  if (ctx.measureText(text).width <= width) return text
  let t = text
  while (t.length > 1 && ctx.measureText(`${t}…`).width > width) t = t.slice(0, -1)
  return `${t.trimEnd()}…`
}

function drawCover(ctx: Ctx, img: ImageBitmap, x: number, y: number, w: number, h: number) {
  const scale = Math.max(w / img.width, h / img.height)
  const sw = w / scale
  const sh = h / scale
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h)
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

const initials = (name: string) =>
  name
    .replace(/^(the|a|an)\s+/i, '')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .filter((_, i, a) => i === 0 || i === a.length - 1)
    .join('')
    .toUpperCase() || '?'

const KIND_WORDS = { moment: 'A moment', quote: 'Said at the table', award: 'Award' }

/** Draws the card. `more` is said under a recap too long for the card ("Read it all in the Common Room"). */
export async function drawSessionCard(d: SessionCardData, more?: string) {
  await fontsReady()
  const canvas = document.createElement('canvas')
  canvas.width = CARD_W
  canvas.height = CARD_H
  const ctx = canvas.getContext('2d')!
  ctx.textBaseline = 'alphabetic'

  // The world's colour behind everything, with a fine weave.
  ctx.fillStyle = d.color
  ctx.fillRect(0, 0, CARD_W, CARD_H)
  ctx.fillStyle = 'rgb(0 0 0 / .35)'
  ctx.fillRect(0, 0, CARD_W, CARD_H)

  // The banner: the cover picture (or the colour), darkened for the words on it.
  const pad = 64
  const inner = CARD_W - pad * 2
  font(ctx, 62, { weight: 600 })
  const titleLines = fit(ctx, wrap(ctx, d.title || 'Untitled session', inner), 2, inner).lines
  const bannerH = 300 + titleLines.length * 70 + (d.when ? 44 : 0)
  if (d.cover) {
    drawCover(ctx, d.cover, 0, 0, CARD_W, bannerH)
    const shade = ctx.createLinearGradient(0, 0, 0, bannerH)
    shade.addColorStop(0, 'rgb(10 8 12 / .45)')
    shade.addColorStop(1, 'rgb(10 8 12 / .88)')
    ctx.fillStyle = shade
    ctx.fillRect(0, 0, CARD_W, bannerH)
  } else {
    ctx.save()
    ctx.strokeStyle = 'rgb(255 255 255 / .05)'
    ctx.lineWidth = 2
    for (let i = -bannerH; i < CARD_W; i += 22) {
      ctx.beginPath()
      ctx.moveTo(i, bannerH)
      ctx.lineTo(i + bannerH, 0)
      ctx.stroke()
    }
    ctx.restore()
  }
  ctx.fillStyle = GOLD
  ctx.fillRect(pad, bannerH - 6, inner, 2)

  let y = 104
  ctx.textAlign = 'left'
  font(ctx, 30, { display: true, weight: 600, tracking: 5 })
  ctx.fillStyle = GOLD
  ctx.fillText(one(ctx, d.world.toUpperCase(), inner), pad, y)
  if (d.campaign) {
    y += 48
    font(ctx, 32, { italic: true })
    ctx.fillStyle = 'rgb(255 248 235 / .85)'
    ctx.fillText(one(ctx, d.campaign, inner), pad, y)
  }
  y = 260
  font(ctx, 28, { display: true, weight: 600, tracking: 4 })
  ctx.fillStyle = GOLD
  ctx.fillText(`SESSION ${d.number}`, pad, y)
  font(ctx, 62, { weight: 600 })
  ctx.fillStyle = '#fff8eb'
  for (const l of titleLines) {
    y += 70
    ctx.fillText(l, pad, y)
  }
  if (d.when) {
    y += 46
    font(ctx, 28)
    ctx.fillStyle = 'rgb(255 248 235 / .75)'
    ctx.fillText(one(ctx, d.when, inner), pad, y)
  }

  // The parchment: the recap, then the highlights, then who was there.
  const footH = 74
  const px = 40
  const py = bannerH + 28
  const pw = CARD_W - px * 2
  const ph = CARD_H - py - footH
  ctx.save()
  ctx.shadowColor = 'rgb(0 0 0 / .4)'
  ctx.shadowBlur = 24
  roundRect(ctx, px, py, pw, ph, 18)
  ctx.fillStyle = PAPER
  ctx.fill()
  ctx.restore()
  roundRect(ctx, px + 10, py + 10, pw - 20, ph - 20, 12)
  ctx.strokeStyle = GOLD
  ctx.lineWidth = 2
  ctx.stroke()

  const tx = px + 48
  const tw = pw - 96
  const bottom = py + ph - 40
  // Who was there sits at the foot of the parchment.
  const partyH = d.party.length ? 190 : 0
  // The highlights above it: each a small heading and up to two lines.
  font(ctx, 28, { italic: true })
  const lights = d.highlights.map((h) => {
    const words = h.kind === 'quote' ? `“${h.text}”${h.who ? ` — ${h.who}` : ''}` : h.kind === 'award' ? `${h.text}${h.who ? ` — ${h.who}` : ''}` : h.text
    return { h, lines: fit(ctx, wrap(ctx, words, tw), 2, tw).lines }
  })
  const lightsH = lights.reduce((n, l) => n + 34 + l.lines.length * 38 + 16, lights.length ? 20 : 0)

  y = py + 70
  font(ctx, 22, { display: true, weight: 600, tracking: 4 })
  ctx.fillStyle = '#8a6418'
  if (d.recap) {
    ctx.fillText('THE RECAP', tx, y)
    y += 18
    font(ctx, 30)
    const room = bottom - partyH - lightsH - y - (more ? 40 : 0)
    const max = Math.max(1, Math.floor(room / 41))
    const { lines, cut } = fit(ctx, wrap(ctx, d.recap, tw), max, tw)
    ctx.fillStyle = INK
    for (const l of lines) {
      y += 41
      if (l) ctx.fillText(l, tx, y)
    }
    if (cut && more) {
      y += 40
      font(ctx, 24, { italic: true })
      ctx.fillStyle = '#6e5943'
      ctx.fillText(more, tx, y)
    }
    y += 20
  }
  if (lights.length) {
    y = Math.max(y, bottom - partyH - lightsH)
    ctx.strokeStyle = 'rgb(138 100 24 / .35)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(tx, y)
    ctx.lineTo(tx + tw, y)
    ctx.stroke()
    y += 20
    for (const { h, lines } of lights) {
      y += 30
      font(ctx, 20, { display: true, weight: 600, tracking: 3 })
      ctx.fillStyle = '#8a6418'
      ctx.fillText(KIND_WORDS[h.kind].toUpperCase(), tx, y)
      y += 4
      font(ctx, 28, { italic: h.kind !== 'award', weight: h.kind === 'award' ? 600 : 400 })
      ctx.fillStyle = INK
      for (const l of lines) {
        y += 38
        ctx.fillText(l, tx, y)
      }
      y += 16
    }
  }
  if (d.party.length) {
    const size = 96
    const gap = Math.min(64, (tw - d.party.length * size) / Math.max(1, d.party.length - 1))
    const rowW = d.party.length * size + (d.party.length - 1) * gap
    let x = px + (pw - rowW) / 2
    const top = bottom - partyH + 18
    for (const p of d.party) {
      const cx = x + size / 2
      const cy = top + size / 2
      ctx.save()
      ctx.beginPath()
      ctx.arc(cx, cy, size / 2, 0, Math.PI * 2)
      ctx.clip()
      if (p.picture) drawCover(ctx, p.picture, x, top, size, size)
      else {
        ctx.fillStyle = d.color
        ctx.fillRect(x, top, size, size)
        font(ctx, 36, { display: true, weight: 600 })
        ctx.fillStyle = '#fff8eb'
        ctx.textAlign = 'center'
        ctx.fillText(initials(p.name), cx, cy + 13)
        ctx.textAlign = 'left'
      }
      ctx.restore()
      ctx.beginPath()
      ctx.arc(cx, cy, size / 2, 0, Math.PI * 2)
      ctx.strokeStyle = GOLD
      ctx.lineWidth = 3
      ctx.stroke()
      // The name under it, on two lines if it needs them.
      font(ctx, 21, { weight: 600 })
      ctx.fillStyle = INK
      ctx.textAlign = 'center'
      const slot = Math.max(size, size + gap - 8)
      fit(ctx, wrap(ctx, p.name, slot), 2, slot).lines.forEach((l, i) => ctx.fillText(one(ctx, l, slot), cx, top + size + 32 + i * 25))
      ctx.textAlign = 'left'
      x += size + gap
    }
  }

  // The foot.
  font(ctx, 22, { display: true, weight: 600, tracking: 4 })
  ctx.fillStyle = 'rgb(201 162 74 / .9)'
  ctx.textAlign = 'center'
  ctx.fillText('THE WARDED ATLAS', CARD_W / 2, CARD_H - 30)
  ctx.textAlign = 'left'
  return canvas
}

/** A file name for the card: "session-4-the-drowned-man.png". */
export const cardFileName = (d: Pick<SessionCardData, 'number' | 'title'>) =>
  `session-${d.number}-${
    d.title
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'card'
  }.png`
