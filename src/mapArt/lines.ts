import type { Pin } from '../db'
import { haloOf, isRealm, lineDash, lineLook, linePath, lineWeight, realmNameSpot, realmPath, realmWeight, safeColour } from '../mapLineKinds'

/** A road, river, border or realm to draw on a map's picture, with the name written on a realm. */
export interface DrawnLine {
  pin: Pick<Pin, 'kind' | 'points' | 'line' | 'color' | 'width' | 'straight'>
  name: string
}

/**
 * Draws the map's lines and realms onto its picture, the way the map screen and Print show them:
 * realms first (a light wash, a dashed outline), then the lines over them, then each realm's name.
 * `height` is the map's as drawn and `scale` how many times bigger the picture is (pins are kept
 * [y up, x] in the map's own pixels). Pass only what the copy may show.
 */
export function drawLines(art: HTMLCanvasElement, lines: DrawnLine[], width: number, height: number, scale: number) {
  const g = art.getContext('2d')
  if (!g || !lines.length) return
  // a line's weight is in screen pixels on the map; on the picture it is a share of its longer side
  const unit = (Math.max(width, height) / 900) * scale
  const trace = (pts: [number, number][], closed: boolean) => {
    g.beginPath()
    pts.forEach(([y, x], i) => (i ? g.lineTo(x * scale, (height - y) * scale) : g.moveTo(x * scale, (height - y) * scale)))
    if (closed) g.closePath()
  }
  const dashes = (dash: string | undefined) => (dash ? dash.split(' ').map((n) => Number(n) * unit) : [])
  g.save()
  g.lineJoin = 'round'
  const realms = lines.filter((l) => isRealm(l.pin) && (l.pin.points?.length ?? 0) >= 3)
  for (const { pin } of realms) {
    const c = safeColour(pin.color, '#e0b354')
    trace(realmPath(pin), true)
    g.globalAlpha = 0.12
    g.fillStyle = c
    g.fill()
    g.globalAlpha = 1
    g.lineCap = 'butt'
    g.strokeStyle = c
    g.lineWidth = realmWeight(pin) * unit
    g.setLineDash(dashes(lineDash(pin, '9 6')))
    g.stroke()
  }
  g.lineCap = 'round'
  for (const { pin } of lines) {
    if (pin.kind !== 'line' || (pin.points?.length ?? 0) < 2) continue
    const c = safeColour(pin.color, lineLook(pin.line).colour)
    trace(linePath(pin), false)
    g.setLineDash([])
    g.globalAlpha = 0.45
    g.strokeStyle = haloOf(c)
    g.lineWidth = (lineWeight(pin) + 3) * unit
    g.stroke()
    g.globalAlpha = 1
    g.strokeStyle = c
    g.lineWidth = lineWeight(pin) * unit
    g.setLineDash(dashes(lineDash(pin)))
    g.stroke()
  }
  g.setLineDash([])
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const size = Math.round(17 * unit)
  g.font = `600 ${size}px Cinzel, Georgia, serif`
  for (const { pin, name } of realms) {
    const at = name.trim() && realmNameSpot(pin.points!, name, [], 1, pin.straight)
    if (!at) continue
    const c = safeColour(pin.color, '#e0b354')
    // spaced capitals, as on the map (set out letter by letter: not every browser spaces canvas text)
    const text = name.trim().toUpperCase()
    const gap = size * 0.28
    const widths = [...text].map((ch) => g.measureText(ch).width)
    let x = at[1] * scale - (widths.reduce((n, w) => n + w, 0) + gap * (widths.length - 1)) / 2
    const y = (height - at[0]) * scale
    g.lineWidth = Math.max(1.5, size / 8)
    g.strokeStyle = haloOf(c)
    g.globalAlpha = 0.7
    const spots = [...text].map((ch, i) => {
      const cx = x + widths[i] / 2
      x += widths[i] + gap
      return [ch, cx] as const
    })
    for (const [ch, cx] of spots) g.strokeText(ch, cx, y)
    g.globalAlpha = 1
    g.fillStyle = c
    for (const [ch, cx] of spots) g.fillText(ch, cx, y)
  }
  g.restore()
}
