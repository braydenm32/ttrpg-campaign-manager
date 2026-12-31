/**
 * A light's colour and flicker (src/lightColour.ts): the row of controls under a light in What players
 * see and on a token's card, and the writes. Everything is kept in the map's fog (MapFog.light), which
 * never reaches players.
 */
import { useEffect, useRef, useState } from 'react'
import { setFlames, useFlames, useStill } from './deviceChoices'
import { db, type MapLight } from './db'
import { fogChangedHere, lightInk } from './fog'
import { Help } from './help'
import { carriedLooksOf, colourOf, colourWords, isLightColour, LIGHT_COLOURS, lookOf, withCarriedLook, type LightColour, type LightLook } from './lightColour'
import { toast } from './undo'
import './lightLook.css'

/** Which light: one the GM put down, the one on the party marker, or the one a token carries (by its pin). */
export type WhichLight = { light: string } | { party: true } | { token: string }

/** Lays a look on a light (or takes it off), leaving the rest of the light as it is. */
function laid<T extends LightLook>(l: T, look: LightLook): T {
  const { colour: _c, flicker: _f, ...rest } = l
  return { ...rest, ...lookOf(look) } as T
}

/** The look a light has in a map's lighting as saved, and the lighting with another laid on it (undefined: that light isn't there any more). */
function withLook(light: MapLight, which: WhichLight, change: (was: LightLook) => LightLook, alive: (id: string) => boolean): { was: LightLook; light: MapLight } | undefined {
  if ('token' in which) {
    const was = carriedLooksOf(light).get(which.token) ?? {}
    const { carriedLook: _l, ...rest } = light
    const looks = withCarriedLook(light, which.token, change(was), alive)
    return { was, light: { ...rest, ...(looks ? { carriedLook: looks } : {}) } }
  }
  if ('party' in which) {
    if (!light.party) return undefined
    const was = lookOf(light.party)
    return { was, light: { ...light, party: laid(light.party, change(was)) } }
  }
  const l = Array.isArray(light.lights) ? light.lights.find((x) => x?.id === which.light) : undefined
  if (!l) return undefined
  const was = lookOf(l)
  return { was, light: { ...light, lights: light.lights.map((x) => (x === l ? laid(x, change(was)) : x)) } }
}

/**
 * Changes one light's colour or flicker, from what is saved, inside the write. Returns Undo, which puts
 * back that one thing on that one light and nothing else.
 */
export async function setLightLook(mapId: string, which: WhichLight, change: LightLook | { colour?: undefined } | { flicker?: undefined }) {
  const keys = Object.keys(change) as (keyof LightLook)[]
  const write = async (next: LightLook) => {
    let was: LightLook | undefined
    // (the picture players get goes by the colour, so this device keeps a shown map live from now on, as with any change of light)
    if (keys.includes('colour')) fogChangedHere(mapId)
    await db.transaction('rw', db.maps, db.pins, async () => {
      const alive = 'token' in which ? new Set(await db.pins.where({ mapId }).primaryKeys()) : undefined
      await db.maps
        .where('id')
        .equals(mapId)
        .modify((m) => {
          if (!m.fog?.light) return
          const r = withLook(m.fog.light, which, (had) => ({ ...had, ...next }), (id) => !!alive?.has(id))
          if (!r) return
          was = r.was
          m.fog.light = r.light
        })
    })
    return was
  }
  const was = await write(change)
  return () => was && write(Object.fromEntries(keys.map((k) => [k, was[k]])))
}

/** The colour a picker starts from: the light's own, or the look's variable for the named one it had. */
const startAt = (colour: string | undefined) => {
  const hex = lightInk(colour ?? 'plain') || lightInk('plain')
  return /^#[0-9a-f]{6}$/i.test(hex) ? hex.toLowerCase() : ''
}

/**
 * The row of controls for a light's look: its colour (the named ones, and More for one of the GM's own),
 * and whether it flickers. `set` says what was changed; `whose` names the light for a screen reader
 * (“the picked light”, “the party’s light”).
 */
export function LightLookRow({ look, set, whose, label = 'Colour' }: { look: LightLook; set: (change: LightLook) => unknown; whose: string; label?: string }) {
  const colour = colourOf(look.colour)
  const own = colour && !isLightColour(colour) ? colour : undefined
  const flames = useFlames()
  const still = useStill()
  return (
    <div className="light-look">
      <span className="light-look-line">
        <label className="light-look-colour small">
          <span>
            {label} <Help topic="lightColour" />
          </span>
          <select
            value={own ? 'own' : (colour ?? '')}
            aria-label={`Colour of ${whose}`}
            onChange={(e) => {
              const v = e.target.value
              void set({ colour: v === 'own' ? startAt(colour) || startAt('arcane') : v || undefined })
            }}
          >
            <option value="">Plain</option>
            {(Object.keys(LIGHT_COLOURS) as LightColour[]).map((c) => (
              <option key={c} value={c}>
                {LIGHT_COLOURS[c]}
              </option>
            ))}
            <option value="own">{own ? `More: your own (${colourWords(own)})` : 'More: your own…'}</option>
          </select>
        </label>
        {own ? <OwnColour value={own} set={(c) => set({ colour: c })} whose={whose} /> : colour && <span className="light-swatch" style={{ background: `var(--light-${colour})` }} aria-hidden="true" />}
      </span>
      <span className="light-look-line">
        <label className="inline-check small">
          <input type="checkbox" checked={!!look.flicker} onChange={(e) => void set({ flicker: e.target.checked || undefined })} aria-label={`Flicker: ${whose}`} /> Flickers <Help topic="lightFlicker" />
        </label>
      </span>
      {look.flicker &&
        (still ? (
          <span className="muted small light-look-still">This device asks for less motion, so flames stand still on it.</span>
        ) : (
          <label className="inline-check small light-look-here">
            <input type="checkbox" checked={flames} onChange={(e) => setFlames(e.target.checked)} /> Show flicker on this device
          </label>
        ))}
    </div>
  )
}

/** The box for a colour of the GM's own. It is written once it is chosen (the browser's “change”), not at every colour passed on the way. */
function OwnColour({ value, set, whose }: { value: string; set: (c: string) => unknown; whose: string }) {
  const box = useRef<HTMLInputElement>(null)
  const latest = useRef({ value, set })
  const [shown, setShown] = useState(value)
  useEffect(() => setShown(value), [value])
  useEffect(() => {
    latest.current = { value, set }
  })
  useEffect(() => {
    const el = box.current
    if (!el) return
    const chosen = () => {
      if (el.value !== latest.current.value) void latest.current.set(el.value)
    }
    el.addEventListener('change', chosen)
    return () => el.removeEventListener('change', chosen)
  }, [])
  return <input ref={box} type="color" className="light-own-colour" value={shown} onInput={(e) => setShown(e.currentTarget.value)} onChange={() => {}} aria-label={`Your own colour for ${whose}`} />
}

/** Says what a change of look did, with Undo. `name`: the light as a sentence starts with it (“The torch”). */
export async function changeLook(mapId: string, which: WhichLight, change: LightLook, name: string) {
  const undo = await setLightLook(mapId, which, change)
  const words = colourWords(change.colour)
  toast('colour' in change ? `${name} is ${words ? `${words} now` : 'plain again'}.` : change.flicker ? `${name} flickers now, on your screens.` : `${name} burns steadily now.`, undo)
}
