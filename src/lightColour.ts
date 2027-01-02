/**
 * How a light looks (the owner's “coloured light, flicker”): its colour, and whether it flickers. The
 * sums and the names alone; the writes and the controls are in src/lightLook.tsx, the painting in
 * src/mapLight.ts (paintTint) and src/fog.ts, the flicker in src/flames.tsx.
 *
 * Both are kept with the light, in MapFog.light, inside the fog, which player_view never sends. The
 * colour reaches players only as paint in their picture; the flicker doesn't reach them at all. Neither
 * ever changes what a light reaches or what counts as seen (lightForSight leaves them out).
 */
import type { LightLook, LightSource, MapLight } from './db'

export type { LightLook }

/** The named colours, in the order they are offered. Each is a variable in src/looks.css (`--light-<id>`), the same in every look. */
export const LIGHT_COLOURS = {
  warm: 'Warm',
  candle: 'Candle',
  moon: 'Moon',
  green: 'Sickly green',
  arcane: 'Arcane blue',
  forge: 'Forge red',
} as const
export type LightColour = keyof typeof LIGHT_COLOURS
export const isLightColour = (c: unknown): c is LightColour => typeof c === 'string' && Object.hasOwn(LIGHT_COLOURS, c)

const OWN = /^#[0-9a-f]{6}$/
/** A light's colour as it may be used: a named one, or a colour of the GM's own (#rrggbb); anything else (a fog from a backup or another device) is plain. */
export const colourOf = (c: unknown): string | undefined => {
  if (isLightColour(c)) return c
  const own = typeof c === 'string' ? c.toLowerCase() : ''
  return OWN.test(own) ? own : undefined
}

/** A light's look, cleaned: only what is set. */
export function lookOf(l: { colour?: unknown; flicker?: unknown } | null | undefined): LightLook {
  const colour = colourOf(l?.colour)
  return { ...(colour ? { colour } : {}), ...(l?.flicker === true ? { flicker: true as const } : {}) }
}

/** The plain word for a colour of the GM's own, so its name says what it looks like. */
function hueWord(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const most = Math.max(r, g, b)
  const span = most - Math.min(r, g, b)
  if (span < 0.08) return 'white'
  const h = 60 * (most === r ? ((g - b) / span + 6) % 6 : most === g ? (b - r) / span + 2 : (r - g) / span + 4)
  const words: [number, string][] = [[15, 'red'], [45, 'orange'], [70, 'yellow'], [165, 'green'], [195, 'teal'], [255, 'blue'], [290, 'purple'], [345, 'pink'], [361, 'red']]
  return words.find(([to]) => h < to)![1]
}

/** A colour in words ("forge red", "purple"), or undefined when the light is plain: a light's name always says its colour, so it is never told by colour alone. */
export const colourWords = (c: unknown) => {
  const colour = colourOf(c)
  return colour && (isLightColour(colour) ? LIGHT_COLOURS[colour].toLowerCase() : hueWord(colour))
}

/** A light's whole name: "Torch", "Torch, forge red", "Campfire, warm, flickering". */
export const lightName = (kind: string, look: LightLook | undefined) => [kind, colourWords(look?.colour), look?.flicker ? 'flickering' : ''].filter(Boolean).join(', ')

/** The most looks read for carried lights (as MOST_CARRIED in src/mapLight.ts). */
const MOST = 400

/** What each token's carried light looks like (MapLight.carriedLook, pin id → look), read with care; only entries that say something. */
export function carriedLooksOf(light: Pick<MapLight, 'carriedLook'> | undefined): Map<string, LightLook> {
  const out = new Map<string, LightLook>()
  const c = light?.carriedLook
  if (!c || typeof c !== 'object' || Array.isArray(c)) return out
  for (const id of Object.keys(c)) {
    if (out.size >= MOST) break
    const look = lookOf(c[id])
    if (id.length > 0 && id.length <= 80 && Object.keys(look).length) out.set(id, look)
  }
  return out
}

/** The looks kept with one token's set (an empty look: no entry), and only for tokens still on the map (`alive`). None left: undefined. */
export function withCarriedLook(light: Pick<MapLight, 'carriedLook'> | undefined, pinId: string, look: LightLook | undefined, alive: (pinId: string) => boolean): Record<string, LightLook> | undefined {
  const out: Record<string, LightLook> = {}
  for (const [id, l] of carriedLooksOf(light)) if (id !== pinId && alive(id)) out[id] = l
  const clean = lookOf(look)
  if (Object.keys(clean).length && pinId && alive(pinId)) out[pinId] = clean
  return Object.keys(out).length ? out : undefined
}

const plainLight = <T extends object>(l: T): T => {
  if (!l || typeof l !== 'object' || (!('colour' in l) && !('flicker' in l))) return l
  const { colour: _c, flicker: _f, ...rest } = l as T & LightLook
  return rest as T
}

/**
 * The light as the party's sight reads it (inputsKey in src/sightNow.ts): without any colour or flicker,
 * so a light coloured or set flickering changes nothing the party sees and has nothing worked out again.
 * A light with neither is given back as it was.
 */
export function lightForSight(light: MapLight | undefined): MapLight | undefined {
  if (!light) return light
  const { carriedLook: _l, ...rest } = light
  const lights: LightSource[] = Array.isArray(light.lights) ? light.lights.map(plainLight) : light.lights
  return { ...rest, ...('lights' in light ? { lights } : {}), ...(light.party ? { party: plainLight(light.party) } : {}) }
}
