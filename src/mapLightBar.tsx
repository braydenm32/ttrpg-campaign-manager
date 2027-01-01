/**
 * The GM's light tools on a map (item 35): how dark it is, lights to put down and drag, the light the
 * party carries, and the dark drawn see-through over the map so the GM can work under it. Everything
 * is kept in the map's fog (MapFog.light), which never reaches players; they get the picture with
 * the dark painted on, made on this device (renderPlayerFog in src/fog.ts).
 */
import L from 'leaflet'
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState, type ReactNode } from 'react'
import { ImageOverlay, Marker, Tooltip } from 'react-leaflet'
import { CircleHalf, Moon, Sun, type Icon } from '@phosphor-icons/react'
import { db, newId, type FogShape, type MapLight, type WorldMap } from './db'
import { darkOverlay, fogChangedHere, GM_DARK } from './fog'
import { Help } from './help'
import { Ico } from './icons'
import { LIGHT_KINDS, carriedLights, carriedOf, isLightKind, lightOf, lightsOf, lit, TINT_DEEPENS, type LightKind } from './mapLight'
import { partyView } from './mapSight'
import { eyesNow } from './partyEyes'
import { changeLook, LightLookRow } from './lightLook'
import { colourOf, isLightColour, lightName, lookOf, type LightLook } from './lightColour'
import { toast } from './undo'
import { forDevice } from './onPhone'

const LEVELS: { id: MapLight['level']; icon: Icon; label: string; note: string }[] = [
  { id: 'day', icon: Sun, label: 'Daylight', note: 'No lighting: players see the whole picture (what the fog lets them)' },
  { id: 'dim', icon: CircleHalf, label: 'Dim', note: 'Dusk, a dim hall: half dark outside the lights' },
  { id: 'dark', icon: Moon, label: 'Dark', note: 'Night, a dungeon: players see only what the lights reach' },
]

/** The id of the fog shape that uncovers the whole map when the fog is switched on only for the lighting. */
const LIGHT_ALL = 'light:all'

/**
 * Changes the map's lighting (and, for the first dim or dark, switches the fog on with everything
 * uncovered). Returns Undo, which puts back the lighting (and the fog's switch) as they were, and
 * nothing else: the players' picture is then made again from them.
 */
async function setLight(map: WorldMap, change: (light: MapLight) => MapLight) {
  let before: { light?: MapLight; on: boolean; all: boolean } | undefined
  fogChangedHere(map.id)
  await db.maps
    .where('id')
    .equals(map.id)
    .modify((m) => {
      before = { light: m.fog?.light, on: !!m.fog?.on, all: !!m.fog?.shapes.some((s) => s.id === LIGHT_ALL) }
      let light = change({ level: 'day', lights: [], ...m.fog?.light })
      let fog = m.fog ?? { on: false, shapes: [] }
      const on = light.level !== 'day'
      if (on && !fog.on) {
        // players saw the whole picture before: the fog only carries the dark, so nothing new is uncovered
        const all: FogShape = { id: LIGHT_ALL, mode: 'reveal', points: [[0, 0], [0, m.width], [m.height, m.width], [m.height, 0]] }
        fog = { ...fog, on: true, shapes: [...fog.shapes.filter((s) => s.id !== LIGHT_ALL), all] }
        light = { ...light, fogForLight: true }
      } else if (!on && light.fogForLight) {
        // back to daylight: the fog that came only with the lighting goes again, unless it's been used since
        if (fog.shapes.at(-1)?.id === LIGHT_ALL) fog = { ...fog, on: false, shapes: fog.shapes.filter((s) => s.id !== LIGHT_ALL) }
        light = { ...light, fogForLight: undefined }
      }
      m.fog = { ...fog, light }
    })
  return () => {
    fogChangedHere(map.id)
    const was = before
    if (!was) return
    return db.maps
      .where('id')
      .equals(map.id)
      .modify((m) => {
        if (!m.fog) return
        m.fog.light = was.light
        if (m.fog.on !== was.on) {
          m.fog.on = was.on
          const all: FogShape = { id: LIGHT_ALL, mode: 'reveal', points: [[0, 0], [0, m.width], [m.height, m.width], [m.height, 0]] }
          const rest = m.fog.shapes.filter((s) => s.id !== LIGHT_ALL)
          m.fog.shapes = was.all ? [...rest, all] : rest
        }
      })
  }
}

/** What the long note under More says about light on this map (What players see, src/mapToolbar.tsx). */
export const lightNote = (hasWalls: boolean) =>
  hasWalls ? 'Walls, closed doors and solid pieces stop light. Torches, braziers and campfires drawn on the map give light too.' : 'This map has no walls drawn, so light reaches all round.'

/** The Light part of What players see (src/mapToolbar.tsx): how dark it is, the lights, the party's light. */
export function LightBar({
  map,
  placing,
  setPlacing,
  kind,
  setKind,
  look,
  setLook,
  selected,
  setSelected,
  hasParty,
  partyTokens = false,
  darkSight,
}: {
  map: WorldMap
  placing: boolean
  setPlacing: (on: boolean) => void
  kind: LightKind
  setKind: (k: LightKind) => void
  /** The colour and flicker of the next light put down. */
  look: LightLook
  setLook: (l: LightLook) => void
  selected?: string
  setSelected: (id?: string) => void
  hasParty: boolean
  /** The party stands on the map as the characters' own tokens (no marker): each token carries its own light. */
  partyTokens?: boolean
  /** On a dark map: who sees in the dark, and how far (DarkSight in src/partyView.tsx). */
  darkSight?: ReactNode
}) {
  const light = map.fog?.light
  const level = lit(map.fog) ? map.fog.light.level : 'day'
  const lights = lightsOf(light)
  const picked = lights.find((l) => l.id === selected)
  const party = light?.party && isLightKind(light.party.kind) ? light.party.kind : ''
  return (
    <section className="see-part light-bar">
      <h3>
        Light <Help topic="mapLight" />
      </h3>
      <div className="segmented" role="radiogroup" aria-label="How dark it is">
        {LEVELS.map((l) => (
          <button
            key={l.id}
            role="radio"
            aria-checked={level === l.id}
            className={level === l.id ? 'on' : ''}
            title={l.note}
            onClick={async () => {
              if (level === l.id) return
              const undo = await setLight(map, (x) => ({ ...x, level: l.id }))
              toast(l.id === 'day' ? 'Daylight: players see the map without the dark.' : `The map is ${l.id} now: players see only what the lights reach${l.id === 'dim' ? ' clearly' : ''}.`, undo)
            }}
          >
            <Ico as={l.icon} /> {l.label}
          </button>
        ))}
      </div>
      {level !== 'day' && (
        <>
          <label className="see-row small">
            Light
            <select value={kind} onChange={(e) => setKind(e.target.value as LightKind)} aria-label="Kind of light to put down">
              {(Object.keys(LIGHT_KINDS) as LightKind[]).map((k) => (
                <option key={k} value={k}>
                  {LIGHT_KINDS[k].label} ({LIGHT_KINDS[k].bright} ft + {LIGHT_KINDS[k].dim} ft dim)
                </option>
              ))}
            </select>
          </label>
          <span className="see-row">
            <button className={placing ? 'on' : ''} aria-pressed={placing} onClick={() => setPlacing(!placing)}>
              {placing ? forDevice('Click the map…') : 'Put down a light'}
            </button>
            {picked ? (
              <span className="row small">
                <span>Picked: {nameOf(picked)}</span>
                <button
                  className="small"
                  onClick={async () => {
                    const undo = await setLight(map, (x) => ({ ...x, lights: lightsOf(x).filter((l) => l.id !== picked.id) }))
                    setSelected(undefined)
                    toast('The light is gone.', undo)
                  }}
                >
                  Take it away
                </button>
              </span>
            ) : (
              lights.length > 0 && (
                <button
                  className="small"
                  onClick={async () => {
                    const undo = await setLight(map, (x) => ({ ...x, lights: [] }))
                    toast(`${lights.length === 1 ? 'The light is' : `All ${lights.length} lights are`} gone.`, undo)
                  }}
                >
                  Take all lights away
                </button>
              )
            )}
          </span>
          {picked ? (
            <LightLookRow key={picked.id} look={lookOf(picked)} label="Its colour" whose="the picked light" set={(c) => changeLook(map.id, { light: picked.id }, c, `The ${kindOf(picked.kind).toLowerCase()}`)} />
          ) : (
            <LightLookRow look={look} whose="the next light you put down" set={(c) => setLook(lookOf({ ...look, ...c }))} />
          )}
          {placing && <span className="muted small">{forDevice('Click where the light is. Drag a light to move it.')}</span>}
          {!hasParty && !party && partyTokens ? (
            <p className="see-row small muted party-own-light">{forDevice('The party are on their own tokens, so each carries its own light: click a token and set Carries on its card.')}</p>
          ) : (
            <label className="see-row small" title={hasParty ? undefined : 'Put the party on the map first (the Party button)'}>
              The party carries
              <select
                value={party}
                disabled={!hasParty && !party}
                onChange={async (e) => {
                  const k = e.target.value
                  const undo = await setLight(map, (x) => {
                    if (!isLightKind(k)) return { ...x, party: undefined }
                    const l = lightOf(k, [0, 0], map, 'party')
                    return { ...x, party: { kind: k, bright: l.bright, dim: l.dim, ...lookOf(x.party) } }
                  })
                  toast(isLightKind(k) ? `The party carries a ${LIGHT_KINDS[k].label.toLowerCase()}: its light goes where the marker goes.` : 'The party carries no light.', undo)
                }}
              >
                <option value="">No light</option>
                {(Object.keys(LIGHT_KINDS) as LightKind[]).map((k) => (
                  <option key={k} value={k}>
                    {LIGHT_KINDS[k].label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {party && <LightLookRow look={lookOf(light?.party)} label="Its colour" whose="the party’s light" set={(c) => changeLook(map.id, { party: true }, c, 'The party’s light')} />}
          {level === 'dark' && darkSight}
        </>
      )}
    </section>
  )
}

const kindOf = (kind: string) => (isLightKind(kind) ? LIGHT_KINDS[kind].label : 'Light')
/** A light's name, its colour with it, so it is never told by colour alone: “Torch, forge red”. */
const nameOf = (l: { kind: string } & LightLook) => lightName(kindOf(l.kind), lookOf(l))

/** Puts a light down where the GM clicked. */
export async function addLight(map: WorldMap, kind: LightKind, at: [number, number], look: LightLook = {}) {
  const l = { ...lightOf(kind, at, map, newId()), ...lookOf(look) }
  const undo = await setLight(map, (x) => ({ ...x, lights: [...lightsOf(x), l] }))
  toast(`${nameOf(l)}: put down.`, undo)
  return l.id
}

/** (`name`: nameOf, the app's own words, for a screen reader; `colour`: cleaned by colourOf, a named colour's id or #rrggbb, so it is safe in the page as it is) */
const lightIcon = (on: boolean, name: string, colour?: string) =>
  L.divIcon({
    className: '',
    html: `<div class="light-marker${on ? ' active' : ''}" style="--lamp:${colour ? (isLightColour(colour) ? `var(--light-${colour})` : colour) : 'var(--light-plain)'}" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M12 2c1.5 3 5 5.2 5 9.5A5 5 0 0 1 7 11.5c0-2 1-3.4 2-4.6.2 1.6 1 2.8 2.2 3.3C11 7.8 11 4.6 12 2z"/></svg></div><span class="sr-only">${name}</span>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  })

/** Each mark made once for its name and colour (Leaflet draws a new one again). */
const icons = new Map<string, L.DivIcon>()
function iconFor(on: boolean, l: { kind: string } & LightLook) {
  const colour = colourOf(l.colour)
  const name = nameOf(l)
  const key = `${on} ${name} ${colour ?? ''}`
  let icon = icons.get(key)
  if (!icon) icons.set(key, (icon = lightIcon(on, name, colour)))
  return icon
}

/** The GM's lights on the map: click one to pick it, drag one to move it. */
export function LightMarkers({ map, selected, setSelected }: { map: WorldMap; selected?: string; setSelected: (id?: string) => void }) {
  const lights = lightsOf(map.fog?.light)
  if (!lit(map.fog)) return null
  return (
    <>
      {lights.map((l) => (
        <Marker
          key={l.id}
          position={l.at}
          icon={iconFor(l.id === selected, l)}
          draggable
          eventHandlers={{
            click: () => setSelected(l.id === selected ? undefined : l.id),
            dragend: async (e) => {
              const p = (e.target as L.Marker).getLatLng()
              const at: [number, number] = [Math.round(p.lat * 10) / 10, Math.round(p.lng * 10) / 10]
              const undo = await setLight(map, (x) => ({ ...x, lights: lightsOf(x).map((y) => (y.id === l.id ? { ...y, at } : y)) }))
              toast('The light moved.', undo)
            },
          }}
        >
          <Tooltip direction="top" offset={[0, -12]}>
            {nameOf(l)}
          </Tooltip>
        </Marker>
      ))}
    </>
  )
}

/** The addresses of the pictures laid over the map for the dark (darkOverlay). */
interface Laid {
  dark: string
  tint?: string
  grey?: string
}

/** The dark as the GM sees it: see-through over the map, so what's under it can still be worked on. */
export function DarkLayer({ map, bounds, party }: { map: WorldMap; bounds: L.LatLngBounds; party?: [number, number] }) {
  const [urls, setUrls] = useState<Laid>()
  const on = lit(map.fog)
  // by what they hold, not which copy of them this is (the map is read again on every change)
  // (a flicker is no part of it: src/flames.tsx draws that)
  const light = JSON.stringify(map.fog?.light ?? null, (k, v: unknown) => (k === 'flicker' ? undefined : v))
  // (with a .dd2vtt map's doors and the doors the GM opened or shut: they stop light or let it through)
  const walls = JSON.stringify([map.fog?.walls ?? null, map.fog?.portals ?? null, map.fog?.doors ?? null])
  const drawing = map.drawing
  const partyKey = party ? `${party[0]},${party[1]}` : ''
  // In Party's view on a dark map, where the characters see in the dark shows dim (as on players' picture).
  const dark = on && map.fog?.light?.level === 'dark' && partyView(map)
  const seeing = useLiveQuery(async () => (dark ? JSON.stringify((await eyesNow(map)).filter((e) => e.dark > 0).map((e) => [e.x, e.y, e.dark])) : ''), [dark, map]) ?? ''
  // The lights tokens carry that players get, where their carriers stand now (read only when a token carries one).
  const carries = on && carriedOf(map.fog?.light).size > 0
  const carried = useLiveQuery(async () => (carries ? JSON.stringify(carriedLights(map, map.fog?.light, await db.pins.where({ mapId: map.id }).toArray())) : ''), [carries, map]) ?? ''
  useEffect(() => {
    if (!on) return setUrls(undefined)
    let gone = false
    let made: Laid | undefined
    const t = setTimeout(() => {
      darkOverlay(map)
        .then((b) => {
          if (gone || !b) return
          made = { dark: URL.createObjectURL(b.dark), ...(b.tint ? { tint: URL.createObjectURL(b.tint) } : {}), ...(b.grey ? { grey: URL.createObjectURL(b.grey) } : {}) }
          setUrls(made)
        })
        .catch(() => {})
    }, 150)
    return () => {
      gone = true
      clearTimeout(t)
      if (made) setTimeout(() => Object.values(made!).forEach((u) => u && URL.revokeObjectURL(u)), 2000)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, light, walls, drawing, partyKey, seeing, carried, map.width, map.height])
  if (!on || !urls) return null
  return (
    <>
      {/* the light's colours, and none where someone sees only in the dark, laid as on players' picture (src/index.css); all four over the fog (60) and so over any picture laid over the map */}
      {urls.grey && <ImageOverlay url={urls.grey} bounds={bounds} className="light-hue" zIndex={61} />}
      {urls.tint && <ImageOverlay url={urls.tint} bounds={bounds} className="light-hue" zIndex={61} />}
      {urls.tint && <ImageOverlay url={urls.tint} bounds={bounds} opacity={TINT_DEEPENS} className="light-deep" zIndex={61} />}
      <ImageOverlay url={urls.dark} bounds={bounds} opacity={GM_DARK} className="dark-layer" zIndex={61} />
    </>
  )
}
