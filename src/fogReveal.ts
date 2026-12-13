import type { FogShape, MapFog, Pin } from './db'

/**
 * Whether players get a pin under a map's fog, the sums alone (src/fog.ts says them again for everything
 * else). Apart so the light's sums (src/mapLight.ts) can ask "do players get this token now?" with the
 * very test the live pins make, without loading the fog's pictures or the tokens' module.
 */

/** Whether a point [y, x] is uncovered: the last shape that contains it decides. */
export function pointRevealed(shapes: FogShape[], [y, x]: [number, number]) {
  let revealed = false
  for (const s of shapes) if (inPolygon(s.points, y, x)) revealed = s.mode === 'reveal'
  return revealed
}

function inPolygon(pts: [number, number][], y: number, x: number) {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [yi, xi] = pts[i]
    const [yj, xj] = pts[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Whether players would see a pin on a fogged map: a point pin under the fog is hidden, a region shows if any corner is uncovered. */
export function pinRevealed(fog: MapFog | undefined, pin: { position?: [number, number]; points?: [number, number][] }) {
  if (!fog?.on) return true
  if (pin.position) return pointRevealed(fog.shapes, pin.position)
  return !!pin.points?.some((p) => pointRevealed(fog.shapes, p))
}

/**
 * Whether players get this token as it stands: marked for them, not one player's alone, and not under the
 * fog. The one test (pinsForPlayers in src/cloud/liveMap.ts makes it for every pin it sends, the referee
 * for a token it moves, and a token carries its light only while it holds: carriesForPlayers in
 * src/mapLight.ts).
 */
export const tokenForPlayers = (t: Pick<Pin, 'visibility' | 'secretForYou' | 'position' | 'points'>, fog: MapFog | undefined) =>
  t.visibility === 'players' && !t.secretForYou && pinRevealed(fog?.on ? fog : undefined, t)
