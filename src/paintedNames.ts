import type { Drawing } from './mapDrawing'

/**
 * The names a drawn map's picture writes itself (its Label tool's words), so what the app writes over
 * the picture keeps out of their way (17e, 17h): a linked piece or a realm whose name the picture
 * already has isn't written again, and a realm's name keeps clear of the painted ones.
 */

/** A name as the picture might write it: no capitals, no leading “the”, single spaces. */
export const nameKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ').replace(/^the /, '')

/** The picture's own names, by `nameKey`: the GM's picture has the GM-only labels too, the players' doesn't. */
export function paintedNames(drawing: Drawing | undefined, gm = true): Set<string> {
  return new Set((drawing?.shapes ?? []).flatMap((s) => (s.kind === 'label' && (gm || !s.gm) ? [nameKey(s.text)] : [])))
}

/**
 * The picture's own names where they sit, as boxes for a realm's name to keep clear of
 * (`realmNameSpot`'s `others`, in map units: up from the foot, across). A label's words are about
 * half their size wide a letter (spaced capitals about one), or follow their curve.
 */
export function paintedSpots(drawing: Drawing | undefined, height: number, gm = true): { at: [number, number]; name: string; box: { x0: number; x1: number; y0: number; y1: number } }[] {
  return (drawing?.shapes ?? []).flatMap((s) => {
    const text = s.kind === 'label' ? s.text.trim() : ''
    if (s.kind !== 'label' || (!gm && s.gm) || !text) return []
    const half = (text.length * s.size * (s.font === 'region' || s.font === 'title' ? 0.95 : 0.55)) / 2
    const pts = s.curve?.length ? s.curve : [s.at]
    const xs = pts.map((q) => q[0])
    const ys = pts.map((q) => q[1])
    const [x0, x1] = s.curve?.length ? [Math.min(...xs), Math.max(...xs)] : [s.at[0] - half, s.at[0] + half]
    const [top, foot] = [Math.min(...ys) - s.size * 0.7, Math.max(...ys) + s.size * 0.7]
    return [{ at: [height - s.at[1], s.at[0]] as [number, number], name: text, box: { x0, x1, y0: height - foot, y1: height - top } }]
  })
}

/**
 * Whether the picture writes a realm's name itself: the same name, or a big label (the region or
 * title lettering) that is how the name begins (“The Regency” for the Regency of Ardith).
 */
export function writesRealm(drawing: Drawing | undefined, name: string, gm = true): boolean {
  const key = nameKey(name)
  if (!key) return false
  return (drawing?.shapes ?? []).some((s) => {
    if (s.kind !== 'label' || (!gm && s.gm)) return false
    const k = nameKey(s.text)
    return k === key || ((s.font === 'region' || s.font === 'title') && !!k && key.startsWith(`${k} `))
  })
}
