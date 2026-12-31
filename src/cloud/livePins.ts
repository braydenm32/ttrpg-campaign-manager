import type { LineKind, WorldMap } from '../db'
import { lightOn, pinRevealed } from '../fog'
import { doorEntry, doorsOf } from '../mapDoors'
import { inside, lit, litAt } from '../mapLight'
import { healthIn, hpIn, sideOf, sizeOf, type Health, type TokenHp, type TokenSide, type TokenSize } from '../mapTokens.ts'

/**
 * A pin as it travels on the live link (src/cloud/liveMap.ts), and how one is read when it arrives,
 * and the same for a door's badge: the sums alone, with nothing that talks to the cloud, so they can be
 * checked on their own.
 */

/**
 * A door's badge on players' screens (src/mapDoors.ts): where it is (a map point [y, x]) and whether
 * the GM has it open. Never the door's key: only a spot and a yes or no.
 */
export interface LiveDoor {
  at: [number, number]
  open: boolean
}

/** The most door badges a "map" message carries. */
export const MOST_DOORS = 200

const tenth = (n: number) => Math.round(n * 10) / 10

/**
 * The door badges players get on a shown map, worked out on the GM's device as it sends: only doors the
 * GM opened or shut with a click whose state differs from what the players' picture shows (an opened
 * door drawn shut, a shut one drawn open, an opened secret door), and only where players can see the
 * door, at most MOST_DOORS. A door's middle lies on its wall, where a room's uncovered edge usually runs,
 * so two spots are looked at, a tenth of a square either side of it across its wall: the badge goes when
 * either is uncovered (pinRevealed with the map's fog, as tokens are) and, on a dark map, lit for
 * players too (inside what a light reaches, walls stopping it: the lights and walls players' picture is
 * painted with, `lightNow`, lightOn in src/fog.ts, or within what the party sees in the dark in Party's
 * view, which their picture shows dim; a dim map hides nothing). None of a map players can't
 * see, as no pins go with one. Never a door nobody clicked (a secret door stays a wall), never one under
 * the fog or in the dark, never its key.
 */
export async function doorsForPlayers(
  map: WorldMap | null | undefined,
  lightNow: (map: WorldMap) => Promise<Awaited<ReturnType<typeof lightOn>>> = lightOn,
): Promise<LiveDoor[]> {
  if (!map || map.visibility !== 'players') return []
  const fog = map.fog?.on ? map.fog : undefined
  const step = (map.grid?.size || map.drawing?.gridSize || 70) / 10
  const sides = (d: { at: [number, number]; across: [number, number] }): [number, number][] => [
    [d.at[0] + d.across[0] * step, d.at[1] + d.across[1] * step],
    [d.at[0] - d.across[0] * step, d.at[1] - d.across[1] * step],
  ]
  const clicked = doorsOf(map).filter((d) => !!doorEntry(map.fog?.doors, d.key) && d.open !== d.drawnOpen)
  let seen = (spot: [number, number]) => pinRevealed(fog, { position: spot })
  if (clicked.length && lit(map.fog) && map.fog.light.level === 'dark') {
    // (a map point is [y up from the bottom, x]; light is worked out in picture pixels)
    const on = await lightNow(map)
    // (lit, or where the party sees in the dark in Party's view: their picture shows it dim)
    const litThere = on ? litAt(on.lights, on.walls) : () => false
    const dim = on?.dim ?? []
    const lightThere = (x: number, y: number) => litThere(x, y) || dim.some((p) => p.length >= 3 && inside(p, x, y))
    const uncovered = seen
    seen = (spot) => uncovered(spot) && lightThere(spot[1], map.height - spot[0])
  }
  return clicked
    .filter((d) => sides(d).some(seen))
    .slice(0, MOST_DOORS)
    .map((d) => ({ at: [tenth(d.at[0]), tenth(d.at[1])], open: d.open }))
}

/**
 * Door badges as they arrived (from the GM's room only, and still not taken on trust): at most
 * MOST_DOORS, each two finite numbers and a yes or no, and, once the picture's size ([height, width]) is
 * known, only those inside it.
 */
export function readDoors(x: unknown, size?: [number, number]): LiveDoor[] {
  if (!Array.isArray(x)) return []
  return x.slice(0, MOST_DOORS).flatMap((d): LiveDoor[] => {
    if (!d || typeof d !== 'object' || Array.isArray(d) || typeof (d as LiveDoor).open !== 'boolean') return []
    const at = point((d as LiveDoor).at)
    if (!at || Math.abs(at[0]) > 1e7 || Math.abs(at[1]) > 1e7) return []
    if (size && (at[0] < 0 || at[1] < 0 || at[0] > size[0] || at[1] > size[1])) return []
    return [{ at, open: (d as LiveDoor).open }]
  })
}

/** A pin as players see it on a shown map: only what's drawn. Never a GM-only pin or one under the fog. */
export interface LivePin {
  id: string
  label: string
  kind: 'point' | 'region' | 'line'
  position?: [number, number]
  points?: [number, number][]
  color: string
  /** How a line is drawn, or 'border' on a region drawn as a realm (src/mapLines.tsx). */
  line?: LineKind
  /** A line's own width (Pin.width). */
  width?: number
  /** A realm's outline runs straight from corner to corner (Pin.straight). */
  straight?: boolean
  number?: number
  /** A linked piece of a drawn map: only its outline is drawn. */
  piece?: boolean
  /** Its name is on the players' picture already (writtenOn in src/paintedNames.ts), so no tag is written beside it. */
  written?: boolean
  /** The party marker (Pin.party). */
  party?: boolean
  /**
   * A token (Pin.token, src/mapTokens.ts): drawn as one, its label the name players see, its size from
   * the pin. `movers` is who may move it (players' user ids: its character's players and anyone the GM
   * lent it to), worked out by the GM's app as it sends it (moversOf), never read from the pin; `speed`
   * (feet, a whole number from 0 to 1000) goes only with a token that has movers, from its page's "Speed"
   * detail (not a GM-only one), and only when players can see that page or it is the character one of its
   * movers plays (pinsForPlayers), never kept on the pin. In the fight players are told about (liveHealth):
   * a foe's token carries `health`, one of four rough words (a foe's numbers never leave the GM's device),
   * and a player character's token with players carries `hp` (whole numbers): it is sent with the live map
   * to every player's device in the room and drawn only on the devices of the players who play it. Neither
   * is ever on the pin.
   */
  token?: { side: TokenSide; fighter?: string; size?: TokenSize; movers?: string[]; speed?: number; health?: Health; hp?: TokenHp }
  /** A token's page, by the GM's id, only when it is a page players can see (for its picture). */
  entityId?: string
}

const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined)
const text = (x: unknown, max: number) => (typeof x === 'string' ? x.slice(0, max) : '')
const point = (x: unknown): [number, number] | undefined => (Array.isArray(x) && x.length === 2 && num(x[0]) !== undefined && num(x[1]) !== undefined ? [x[0], x[1]] : undefined)

const LINES: LineKind[] = ['road', 'trail', 'river', 'border', 'route', 'wall']

/** A speed as it may go out or be read: a whole number of feet from 0 to 1000, or none. */
const speedIn = (x: unknown) => (typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 1000 ? x : undefined)

/**
 * A token's part of a pin, as it goes out and as it arrives: one of the three sides, a short id, one of
 * the sizes, a few movers, a speed only with movers, a health word only on a foe's token, and hit points
 * (whole numbers) only on a player character's token with movers. Going out, the movers are the ones the
 * GM's app worked out (`movers`), never any kept on the pin, the speed is read from its page (`speed`),
 * and the health word and hit points are the fight's (`live`, liveHealth); arriving, the ones the message
 * says (from the GM's room only).
 */
export function tokenOut<P>(t: unknown, movers: unknown, speed?: (page: P | undefined) => unknown, page?: P, live?: { health?: unknown; hp?: unknown }): NonNullable<LivePin['token']> {
  const o = (t && typeof t === 'object' ? t : {}) as Record<string, unknown>
  const side = sideOf(o.side)
  const fighter = text(o.fighter, 80)
  const size = sizeOf(o.size)
  const who = Array.isArray(movers) ? [...new Set(movers.slice(0, 12).map((m) => text(m, 64)).filter(Boolean))] : []
  const feet = who.length ? speedIn(speed ? speed(page) : o.speed) : undefined
  const health = side === 'foe' ? healthIn(live ? live.health : o.health) : undefined
  const hp = side === 'pc' && who.length ? hpIn(live ? live.hp : o.hp) : undefined
  return {
    side,
    ...(fighter ? { fighter } : {}),
    ...(size ? { size } : {}),
    ...(who.length ? { movers: who } : {}),
    ...(feet !== undefined ? { speed: feet } : {}),
    ...(health ? { health } : {}),
    ...(hp ? { hp } : {}),
  }
}

/** A pin as it arrived: nothing is taken on trust, not even from the GM's room. */
export function readPin(p: Record<string, unknown>): LivePin | undefined {
  if (!p || typeof p !== 'object' || !text(p.id, 80)) return undefined
  const position = point(p.position)
  const points = Array.isArray(p.points) ? p.points.slice(0, 400).map(point).filter((x): x is [number, number] => !!x) : undefined
  const kind = p.kind === 'region' ? 'region' : p.kind === 'line' ? 'line' : 'point'
  // a line needs two points, an outline three
  const least = kind === 'line' ? 2 : 3
  if (!position && !(points && points.length >= least)) return undefined
  return {
    id: text(p.id, 80),
    label: text(p.label, 120),
    kind,
    position,
    points: points && points.length >= least ? points : undefined,
    color: text(p.color, 12),
    line: LINES.includes(p.line as LineKind) ? (p.line as LineKind) : undefined,
    width: num(p.width),
    straight: p.straight === true || undefined,
    number: num(p.number),
    piece: p.piece === true || undefined,
    written: p.written === true || undefined,
    party: (p.party === true && !!position) || undefined,
    ...(p.token && kind === 'point' && position ? { token: tokenOut(p.token, (p.token as Record<string, unknown>).movers), ...(text(p.entityId, 80) ? { entityId: text(p.entityId, 80) } : {}) } : {}),
  }
}
