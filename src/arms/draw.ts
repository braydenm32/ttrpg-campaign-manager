/**
 * A coat of arms as a picture: an SVG written out as text, in flat colour or in hatched ink (the
 * engravers' way of showing tinctures without colour: upright lines for red, level lines for blue,
 * slanting for green and purple, crossed for black, dots for gold, bare paper for silver).
 *
 * Everything in the picture comes from fixed words and numbers (`readArms` and the app's own art),
 * so nothing a page holds is ever written into it as it stands.
 */
import { artOf, canFace } from './charges'
import type { Look } from './look'
import { pathOf, type Poly } from './geometry'
import { planArms, type Item, type Spot } from './layout'
import { baseOf, canCounterchange, tinctureOf, type Arms, type Paint, type Tincture } from './model'

export { LOOKS, LOOK_NAMES, lookOf, type Look } from './look'

const INK = '#2a1b10'
const PAPER = '#efe3c8'
const DARK = '#1b1410'
const PAD = 6

const n2 = (n: number) => Math.round(n * 100) / 100

/** The hatching for each tincture: lines at these angles (degrees from level), or dots. The seven old ones are the engravers'; the rest are the app's own. */
const HATCH: Partial<Record<Tincture, { lines?: number[]; dots?: boolean; broken?: boolean }>> = {
  or: { dots: true },
  gules: { lines: [90] },
  azure: { lines: [0] },
  vert: { lines: [45] },
  purpure: { lines: [-45] },
  sable: { lines: [0, 90] },
  tenne: { lines: [90, -45] },
  sanguine: { lines: [45, -45] },
  murrey: { lines: [0, -45] },
  brown: { lines: [90, 45] },
  celeste: { lines: [0], broken: true },
  rose: { lines: [90], broken: true },
  grey: { dots: true, lines: [0] },
}

export interface DrawOptions {
  look?: Look
  /** How wide it will be shown, in CSS pixels: lines are kept thick enough to see at that size. */
  px?: number
}

/** The picture of a coat of arms as SVG text. */
export function armsSvg(arms: Arms, { look = 'flat', px = 240 }: DrawOptions = {}): string {
  const plan = planArms(arms)
  const sh = plan.shield
  const W = 100 + PAD * 2
  const H = sh.h + PAD * 2
  const unit = px / W
  // Lines never thinner than about a pixel.
  const thick = Math.max(1, Math.min(5, 1.1 / unit))
  const ink = look === 'ink'
  const line = ink ? INK : DARK
  const defs: string[] = []
  const made = new Set<string>()
  let clips = 0
  const gap = Math.max(2.7, 2.6 / unit)
  const pen = Math.max(0.36, Math.min(gap * 0.15, 0.9 * thick))
  const everywhere = `x="-60" y="-60" width="220" height="${n2(sh.h + 120)}"`

  const pattern = (id: string, w: number, h: number, body: string, turn = 0) => {
    if (made.has(id)) return
    made.add(id)
    defs.push(`<pattern id="${id}" width="${n2(w)}" height="${n2(h)}" patternUnits="userSpaceOnUse"${turn ? ` patternTransform="rotate(${turn})"` : ''}>${body}</pattern>`)
  }

  /** The hatch for a plain tincture, as the fills to lay over paper. */
  const hatch = (t: Tincture): string[] => {
    const h = HATCH[t]
    if (!h) return []
    const out: string[] = []
    const g = h.lines && h.lines.length > 1 ? gap * 0.78 : gap
    for (const angle of h.lines ?? []) {
      const id = `h${angle < 0 ? 'm' : ''}${Math.abs(angle)}${h.broken ? 'b' : ''}${h.lines!.length > 1 ? 'x' : ''}`
      pattern(id, h.broken ? g * 2.2 : g, g, `<path d="M0,${n2(g / 2)}H${n2(h.broken ? g * 1.4 : g)}" stroke="${INK}" stroke-width="${n2(pen)}"/>`, angle)
      out.push(`url(#${id})`)
    }
    if (h.dots) {
      const d = gap * 1.5
      pattern('dots', d, d, `<circle cx="${n2(d / 4)}" cy="${n2(d / 4)}" r="${n2(pen * 0.85)}" fill="${INK}"/><circle cx="${n2((d * 3) / 4)}" cy="${n2((d * 3) / 4)}" r="${n2(pen * 0.85)}" fill="${INK}"/>`)
      out.push('url(#dots)')
    }
    return out
  }

  /** What a tincture is painted with, laid one over another. */
  const layers = (t: Tincture): string[] => {
    const info = tinctureOf(t)
    if (!info.fur) return ink ? [PAPER, ...hatch(t)] : [info.hex]
    if (t === 'vair') {
      const bell = 'M0,10L4,7V3L8,0L12,3V7L16,10ZM-8,20L-4,17V13L0,10L4,13V17L8,20ZM8,20L12,17V13L16,10L20,13V17L24,20Z'
      if (ink) pattern('vair', 16, 20, `<path d="${bell}" fill="${PAPER}" stroke="${INK}" stroke-width="${n2(pen)}"/><path d="M5,3H11M4.5,5.5H11.5M3,8H13M-3,13H3M-3.5,15.5H3.5M-5,18H5M13,13H19M12.5,15.5H19.5M11,18H21" stroke="${INK}" stroke-width="${n2(pen * 0.8)}"/>`)
      else pattern('vair', 16, 20, `<path d="${bell}" fill="${tinctureOf('azure').hex}"/>`)
      return [ink ? PAPER : tinctureOf('argent').hex, 'url(#vair)']
    }
    const spot = (x: number, y: number) => `M${x},${y - 2.6}C${x + 1.6},${y} ${x + 1.9},${y + 2.2} ${x + 2.5},${y + 3.8}L${x + 0.7},${y + 2.8}L${x},${y + 4.4}L${x - 0.7},${y + 2.8}L${x - 2.5},${y + 3.8}C${x - 1.9},${y + 2.2} ${x - 1.6},${y} ${x},${y - 2.6}ZM${x - 0.6},${y - 3.9}a.6,.6 0 1,0 1.2,0a.6,.6 0 1,0 -1.2,0ZM${x - 2},${y - 2.9}a.6,.6 0 1,0 1.2,0a.6,.6 0 1,0 -1.2,0ZM${x + 0.8},${y - 2.9}a.6,.6 0 1,0 1.2,0a.6,.6 0 1,0 -1.2,0Z`
    const d = spot(4, 5.5) + spot(12, 16.5)
    const id = `spots-${info.fur.with}`
    if (ink) pattern(id, 16, 22, info.fur.with === 'sable' ? `<path d="${d}" fill="${INK}"/>` : `<path d="${d}" fill="${PAPER}" stroke="${INK}" stroke-width="${n2(pen * 0.7)}"/>`)
    else pattern(id, 16, 22, `<path d="${d}" fill="${tinctureOf(info.fur.with).hex}"/>`)
    return [...layers(info.fur.on), `url(#${id})`]
  }

  const field = arms.field
  const two: [Tincture, Tincture] = [field.t, field.t2 ?? field.t]
  const partsPath = plan.field.parts.map(pathOf).join('')
  let swapReady = false
  /** A thing in the field's two tinctures swapped across its line: each half drawn where the other tincture lies. */
  const swapped = (draw: (t: Tincture) => string) => {
    if (!swapReady) {
      swapReady = true
      defs.push(`<clipPath id="part"><path d="${partsPath}"/></clipPath>`, `<clipPath id="rest"><path clip-rule="evenodd" d="M-60,-60H160V${n2(sh.h + 60)}H-60Z${partsPath}"/></clipPath>`)
    }
    const whole = plan.field.whole
    return `<g clip-path="url(#part)">${draw(two[whole])}</g><g clip-path="url(#rest)">${draw(two[1 - whole])}</g>`
  }
  const painted = (paint: Paint, draw: (t: Tincture) => string) => (paint === 'counterchanged' ? (canCounterchange(field) ? swapped(draw) : draw('sable')) : draw(paint))

  /** A shape filled with a tincture; one that is turned or scaled is cut out of an upright sheet, so hatching always runs true. */
  const fill = (shape: string, t: Tincture, transform?: string) => {
    let clip = ''
    return layers(t)
      .map((f) => {
        if (!transform) return `<${shape} fill="${f}"/>`
        if (!f.startsWith('url(')) return `<${shape} transform="${transform}" fill="${f}"/>`
        if (!clip) {
          clip = `c${clips++}`
          defs.push(`<clipPath id="${clip}"><${shape} transform="${transform}"/></clipPath>`)
        }
        return `<rect ${everywhere} fill="${f}" clip-path="url(#${clip})"/>`
      })
      .join('')
  }

  const dark = (t: Tincture) => baseOf(t) === 'sable'

  /** A drawing is written once and used wherever it stands, so a field strewn with lions isn't the lion forty times over. */
  const drawn = new Map<string, string>()
  const once = (d: string) => {
    let id = drawn.get(d)
    if (!id) {
      id = `a${drawn.size}`
      drawn.set(d, id)
      defs.push(`<path id="${id}" d="${d}"/>`)
    }
    return `use href="#${id}"`
  }

  const charge = (item: Extract<Item, { kind: 'charges' }>, s: Spot): string => {
    const { art } = artOf(item.what, item.posture)
    const k = s.size / 100
    if (k <= 0) return ''
    const transform = `translate(${n2(s.x)},${n2(s.y)})${s.turn ? ` rotate(${n2(s.turn)})` : ''} scale(${n2(item.sinister && canFace(item.what) ? -k : k)},${n2(k)}) translate(-50,-50)`
    const edge = Math.min(0.6 * thick, s.size * 0.05) / k
    const shown = s.size * unit
    const body = painted(item.paint, (t) => {
      const detail = art.lines && shown >= 26 ? `<${once(art.lines)} transform="${transform}" fill="none" stroke="${dark(t) ? (ink ? PAPER : '#a39a8f') : line}" stroke-width="${n2(edge * (dark(t) && ink ? 1.5 : 0.75))}" stroke-linecap="round" stroke-linejoin="round"/>` : ''
      return fill(once(art.d), t, transform) + detail
    })
    return `${body}<${once(art.d)} transform="${transform}" fill="none" stroke="${line}" stroke-width="${n2(edge)}" stroke-linejoin="round"/>`
  }

  const shieldPath = pathOf(sh.outline)
  const thin = 0.45 * thick
  const shapes = (polys: Poly[], paint: Paint) => {
    const d = polys.map(pathOf).join('')
    return `${painted(paint, (t) => fill(`path d="${d}"`, t))}<path d="${d}" fill="none" stroke="${line}" stroke-width="${n2(thin)}" stroke-linejoin="round"/>`
  }

  let body = fill(`path d="M-60,-60H160V${n2(sh.h + 60)}H-60Z"`, two[plan.field.whole])
  if (partsPath) body += `${fill(`path d="${partsPath}"`, two[1 - plan.field.whole])}<path d="${partsPath}" fill="none" stroke="${line}" stroke-width="${n2(thin * 0.8)}"/>`
  for (const item of plan.items) {
    if (item.kind === 'shape') body += shapes(item.polys, item.paint)
    else if (item.kind === 'bordure') {
      const w = item.width * 2
      body += `<path d="${shieldPath}" fill="none" stroke="${line}" stroke-width="${n2(w + thin * 2)}"/>`
      body += painted(item.paint, (t) =>
        layers(t)
          .map((f) => `<path d="${shieldPath}" fill="none" stroke="${f}" stroke-width="${n2(w)}"/>`)
          .join(''),
      )
    } else for (const s of item.spots) body += charge(item, s)
  }

  const wobble = ink && px >= 150
  if (wobble) defs.push('<filter id="hand" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.03" numOctaves="2" seed="4"/><feDisplacementMap in="SourceGraphic" scale="1.5" xChannelSelector="R" yChannelSelector="G"/></filter>')
  defs.push(`<clipPath id="shield"><path d="${shieldPath}"/></clipPath>`)
  const rim = 1.7 * thick
  const outline = `<path d="${shieldPath}" fill="none" stroke="${line}" stroke-width="${n2(ink ? rim * 1.1 : rim)}" stroke-linejoin="round"/>`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-PAD} ${-PAD} ${W} ${n2(H)}" width="${n2(px)}" height="${n2((px * H) / W)}"><defs>${defs.join('')}</defs><g${wobble ? ' filter="url(#hand)"' : ''}><g clip-path="url(#shield)">${body}</g>${outline}</g></svg>`
}

/** The picture as an address an `<img>` can show. */
export const armsUrl = (arms: Arms, opts?: DrawOptions) => `data:image/svg+xml;utf8,${encodeURIComponent(armsSvg(arms, opts))}`

/** How tall a picture of these arms is for its width. */
export function armsHeight(arms: Arms, px: number): number {
  const sh = planArms({ v: 1, shield: arms.shield, field: { kind: 'plain', t: 'argent' } }).shield
  return (px * (sh.h + PAD * 2)) / (100 + PAD * 2)
}
