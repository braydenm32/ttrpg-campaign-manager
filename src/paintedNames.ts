import type { WorldMap } from './db'
import { pointRevealed } from './fogReveal'
import type { Drawing } from './mapDrawing'

/**
 * The names a drawn map's picture writes itself (its Label tool's words), so what the app writes over
 * the picture keeps out of their way (17e, 17h, MAPSBUILD-4): a pin, a place, a road or a realm whose name
 * the picture already has isn't written again, and a realm's name keeps clear of the painted ones.
 */

/** The labels the picture shows (none while the Labels layer is hidden in the builder): the GM's picture has the GM-only ones too. */
const labelsOf = (drawing: Drawing | undefined, gm: boolean) => (drawing?.hidden?.includes('labels') ? [] : (drawing?.shapes ?? []).flatMap((s) => (s.kind === 'label' && (gm || !s.gm) ? [s] : [])))

/** A name as the picture might write it: no capitals, no leading “the”, single spaces, and one kind of apostrophe. */
export const nameKey = (name: string) => name.trim().toLowerCase().replace(/[‘’ʼ`´]/g, "'").replace(/\s+/g, ' ').replace(/^the /, '')

/** The picture's own names, by `nameKey`: the GM's picture has the GM-only labels too, the players' doesn't. */
export function paintedNames(drawing: Drawing | undefined, gm = true): Set<string> {
  return new Set(labelsOf(drawing, gm).map((s) => nameKey(s.text)))
}

/**
 * The picture's own names where they sit, as boxes for a realm's name to keep clear of
 * (`realmNameSpot`'s `others`, in map units: up from the foot, across). A label's words are about
 * half their size wide a letter (spaced capitals about one), or follow their curve.
 */
export function paintedSpots(drawing: Drawing | undefined, height: number, gm = true): { at: [number, number]; name: string; box: { x0: number; x1: number; y0: number; y1: number } }[] {
  return labelsOf(drawing, gm).flatMap((s) => {
    const text = s.text.trim()
    if (!text) return []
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
  return labelsOf(drawing, gm).some((s) => {
    const k = nameKey(s.text)
    return k === key || ((s.font === 'region' || s.font === 'title') && !!k && key.startsWith(`${k} `))
  })
}

/**
 * Whether a map's picture writes a name where it can be read, so a tag beside it would say it twice
 * (MAPSBUILD-4). For the GM (`gm`) that is their own picture. For players it is their copy of it: never a
 * GM-only label, a label must be wholly out of the fog, and on a dim or dark map, or one with a secret room
 * still on it (whose labels their copy leaves out), nothing counts as written, so the tag stays. It only ever
 * takes away a tag they would have had; it is never a way to learn what a label under the fog says.
 * `covered`: pictures lie over the map (src/pictureLayers.ts) and may hide any of its labels, so nothing counts either.
 */
export function writtenOn(map: Pick<WorldMap, 'drawing' | 'fog' | 'height'>, gm = true, covered = false): (name: string, realm?: boolean) => boolean {
  const { drawing, fog } = map
  if (!drawing || covered) return () => false
  let read: Drawing = drawing
  if (!gm) {
    if (drawing.rooms?.some((r) => r.gm) || (fog?.on && (fog.light?.level === 'dim' || fog.light?.level === 'dark'))) return () => false
    if (fog?.on) {
      const clear = (s: Drawing['shapes'][number]) =>
        paintedSpots({ ...drawing, shapes: [s] }, map.height, false).every(({ box: b }) => [0, 0.25, 0.5, 0.75, 1].every((f) => [b.y0, (b.y0 + b.y1) / 2, b.y1].every((y) => pointRevealed(fog.shapes, [y, b.x0 + (b.x1 - b.x0) * f]))))
      read = { ...drawing, shapes: drawing.shapes.filter((s) => s.kind === 'label' && clear(s)) }
    }
  }
  const names = paintedNames(read, gm)
  return (name, realm) => !!nameKey(name) && (names.has(nameKey(name)) || (!!realm && writesRealm(read, name, gm)))
}
