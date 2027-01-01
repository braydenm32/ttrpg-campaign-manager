import { memo, useMemo, useState } from 'react'
import { SVGOverlay } from 'react-leaflet'
import { Footprints, Eye, EyeSlash, Flag, Hexagon, NotePencil, X } from '@phosphor-icons/react'
import { db, newId, type Entity, type FogShape, type Hexcrawl, type MapFog, type MapHexes, type Pin, type World, type WorldMap } from './db'
import { fogChangedHere, pointRevealed } from './fog'
import { useWords, wordsFor } from './building'
import { passTime } from './gameClock'
import { Help } from './help'
import { Ico } from './icons'
import { partyPinOf, putParty } from './partyMarker'
import { moveTokensTo, partyMiddle, partyTokensOf, tokensOf } from './mapTokens.ts'
import { rollDie } from './dice'
import { rollOnTable } from './tables'
import { toast } from './undo'
import { toPicture } from './mapGrid'
import {
  acrossFor,
  cornerStart,
  guessHexes,
  hexAt,
  hexCorners,
  hexDistance,
  hexIndex,
  hexMiddle,
  hexNeighbours,
  hexPath,
  hoursFor,
  readHexes,
  sizeFor,
  terrainOf,
  TERRAINS,
  toPoint,
  travelSecs,
  type Hex,
} from './hexGrid'
import './hexcrawl.css'

/**
 * A hexcrawl (item 40b): numbered hexes over any map (Map settings › Hexes, `WorldMap.hexes`, which
 * players get to see the lines), and the GM's Hexes tool on the map: tap a hex to see its number,
 * ground and whether players have seen it, uncover or cover it (ordinary fog shapes, so the fog's own
 * Undo and the players' fogged picture work as ever), write its key note (a GM-only pin on the hex,
 * on the layer "Hex key"), and move the party into it. A move does the bookkeeping of a step in the
 * wilds at once: the party marker goes there (or, on a map where the party is on its own tokens and
 * has no marker, every player character's token), the hex and the six around it are uncovered (seen),
 * the hex is marked explored, the clock moves on by the time the ground takes (and the date past
 * midnight), and the encounter roll is made. One Undo takes it all back. The ground of each hex and
 * the encounter table are the GM's own (`gmScreen.hexcrawl[mapId]`), never on the map.
 */

export const HEX_KEY_LAYER = 'Hex key'

/**
 * The hexes of a map, numbered. Worked out again only when the hexes themselves move (not when a hex is
 * explored or the fog changes); nothing when there are none, or too many to draw.
 */
export function useHexes(map: Pick<WorldMap, 'hexes' | 'width' | 'height'>) {
  const raw = map.hexes
  const h = useMemo(() => readHexes(raw), [raw])
  const geo = h ? `${h.size}|${h.x}|${h.y}|${!!h.pointy}` : ''
  const { width, height } = map
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const index = useMemo(() => (h ? hexIndex(h, width, height) : undefined), [geo, width, height])
  return useMemo(() => (h && index?.list.length ? { h, ...index } : undefined), [h, index])
}
export type HexesOn = NonNullable<ReturnType<typeof useHexes>>

/** The hex a map point is in, with its number (none off the picture). */
export function hexOfPoint(hx: HexesOn, height: number, at: [number, number]): { hex: Hex; id: string } | undefined {
  const hex = hexAt(hx.h, toPicture(at, height))
  const id = hx.id(hex)
  return id ? { hex, id } : undefined
}

/** A hex's middle as a map point. */
export const hexPoint = (hx: HexesOn, hex: Hex, height: number) => toPoint(hexMiddle(hx.h, hex), height)

/** Whether players can see a hex: no fog, or its middle uncovered. */
export const hexSeen = (fog: MapFog | undefined, hx: HexesOn, hex: Hex, height: number) => !fog?.on || pointRevealed(fog.shapes, hexPoint(hx, hex, height))

/**
 * The hex lines and numbers over the picture, for everyone. Explored hexes are shaded
 * (in the GM's view as a player only the uncovered ones; a player's own device has no fog to check, so
 * the Hexes tool keeps explored to uncovered hexes: Explored needs the hex uncovered, Cover clears it). The GM also gets the
 * ground's colours when they ask for them, and the picked hex outlined.
 */
export const HexLines = memo(function HexLines({ map, hx, gm, crawl, picked }: { map: Pick<WorldMap, 'width' | 'height' | 'fog'>; hx: HexesOn; gm?: boolean; crawl?: Hexcrawl; picked?: string }) {
  const { h, list } = hx
  const fog = map.fog?.on ? map.fog : undefined
  const explored = h.explored
  const showLines = h.lines
  // (the hexes' shapes change only with the list, which changes only when they move)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const lines = useMemo(() => (showLines ? hexPath(h, list) : ''), [list, showLines])
  const shaded = useMemo(() => {
    const ids = new Set(explored ?? [])
    return hexPath(
      h,
      list.filter((x) => ids.has(x.id) && (gm || hexSeen(fog, hx, x.hex, map.height))),
    )
  }, [h, list, explored, gm, fog, hx, map.height])
  const tints = useMemo(() => {
    if (!gm || !crawl?.tint || !crawl.terrain) return []
    const by = new Map<string, { hex: Hex }[]>()
    for (const x of list) {
      const t = terrainOf(crawl.terrain[x.id])
      if (t) by.set(t.colour, [...(by.get(t.colour) ?? []), x])
    }
    return [...by].map(([colour, xs]) => ({ colour, d: hexPath(h, xs) }))
  }, [gm, crawl, list, h])
  const showNumbers = h.numbers && list.length <= 4000
  const font = h.size * 0.32
  const numbers = useMemo(
    () =>
      showNumbers
        ? list.map(({ hex, id }) => {
            const [cx, cy] = hexMiddle(h, hex)
            const top = h.pointy ? h.size : (Math.sqrt(3) / 2) * h.size
            return (
              <text key={id} className="hex-number" x={cx} y={cy - top + font * 1.15} fontSize={font} textAnchor="middle">
                {id}
              </text>
            )
          })
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [list, showNumbers],
  )
  const pickedHex = picked ? hx.byId.get(picked) : undefined
  if (!lines && !shaded && !numbers && !tints.length && !pickedHex) return null
  return (
    <SVGOverlay
      bounds={[
        [0, 0],
        [map.height, map.width],
      ]}
      attributes={{ viewBox: `0 0 ${map.width} ${map.height}`, preserveAspectRatio: 'none', class: 'hex-lines', 'aria-hidden': 'true' }}
      interactive={false}
    >
      {tints.map((t) => (
        <path key={t.colour} className="hex-tint" d={t.d} style={{ fill: t.colour }} />
      ))}
      {shaded && <path className="hex-explored" d={shaded} />}
      {lines && <path className="hex-line" d={lines} />}
      {numbers}
      {pickedHex && <path className="hex-picked" d={hexPath(h, [{ hex: pickedHex }])} />}
    </SVGOverlay>
  )
})

/**
 * Map settings › Hexes: on or off, how many across, flat or pointy, nudge them into line, lines and
 * numbers, miles. “Start exploring” under the tick turns the Hexes tool on (`onExplore`, the owner's 18a).
 * A worldbuilding world has no party to move hex by hex, so it isn't offered there (6a), unless the map
 * has hexes already (then they can still be set or taken off).
 */
export function HexesSetting({ map, crawl, onExplore }: { map: WorldMap; /** The GM's hexcrawl on this map, to warn before the hexes are renumbered. */ crawl?: Hexcrawl; onExplore?: () => void }) {
  const words = useWords()
  const h = readHexes(map.hexes)
  const hx = useHexes(map)
  if (!h && words.building) return null
  // Ground, explored hexes and key notes are kept by number: moving the hexes gives them other numbers.
  const keyed = !!h?.explored?.length || Object.keys(crawl?.terrain ?? {}).length > 0
  const set = (hexes: MapHexes | undefined) => db.maps.update(map.id, { hexes })
  // From what is saved, so the arrows pressed quickly each count.
  const change = (patch: Partial<MapHexes> | ((now: MapHexes) => Partial<MapHexes>)) =>
    db.maps
      .where('id')
      .equals(map.id)
      .modify((m) => {
        if (m.hexes) m.hexes = { ...m.hexes, ...(typeof patch === 'function' ? patch(m.hexes) : patch) }
      })
  const across = h ? Math.round(acrossFor(h.size, map.width, !!h.pointy) * 10) / 10 : 0
  const nudge = Math.max(1, (h?.size ?? 10) / 20)
  return (
    <div className="label squares-setting hexes-setting">
      <label className="inline-check">
        <input
          type="checkbox"
          checked={!!h}
          onChange={async (e) => {
            if (e.target.checked) return set(guessHexes(map.width))
            const was = map.hexes
            await set(undefined)
            toast('Hexes taken off this map.', () => set(was))
          }}
        />{' '}
        Hexes (a hexcrawl) <Help topic="mapHexes" />
      </label>
      {h && hx && onExplore && !words.building && (
        <button type="button" className="small hexes-explore" onClick={onExplore}>
          <Ico as={Hexagon} /> Start exploring
        </button>
      )}
      {!h ? (
        <small className="muted">Tick it to put numbered hexes over the map: the Hexes tool then uncovers them, keeps their notes and moves the party hex by hex.</small>
      ) : (
        <>
          <span className="row wrap">
            <span className="small">Hexes across</span>
            <input
              key={`${h.size}${h.pointy}`}
              className="hp-input"
              type="number"
              min={1}
              step="any"
              defaultValue={across}
              aria-label="Hexes across"
              onBlur={(e) => {
                const n = Number(e.target.value)
                if (n >= 1 && n <= 300 && Math.abs(n - across) > 0.05) {
                  const size = sizeFor(n, map.width, !!h.pointy)
                  void change({ size, ...cornerStart(size, !!h.pointy) })
                }
              }}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            />
            <select value={h.pointy ? 'pointy' : 'flat'} aria-label="Which way the hexes stand" onChange={(e) => {
                const pointy = e.target.value === 'pointy'
                const size = sizeFor(Math.round(across), map.width, pointy)
                void change({ pointy: pointy || undefined, size, ...cornerStart(size, pointy) })
              }}>
              <option value="flat">Flat tops</option>
              <option value="pointy">Pointy tops</option>
            </select>
          </span>
          <span className="row wrap squares-nudge" role="group" aria-label="Line the hexes up">
            <span className="small">Line them up</span>
            <button type="button" className="small" onClick={() => change((now) => ({ size: Math.max(3, now.size * 0.98) }))} aria-label="Smaller hexes">
              −
            </button>
            <button type="button" className="small" onClick={() => change((now) => ({ size: now.size * 1.02 }))} aria-label="Bigger hexes">
              +
            </button>
            <button type="button" className="small" onClick={() => change((now) => ({ x: now.x - nudge }))} aria-label="Move the hexes left">
              ←
            </button>
            <button type="button" className="small" onClick={() => change((now) => ({ x: now.x + nudge }))} aria-label="Move the hexes right">
              →
            </button>
            <button type="button" className="small" onClick={() => change((now) => ({ y: now.y - nudge }))} aria-label="Move the hexes up">
              ↑
            </button>
            <button type="button" className="small" onClick={() => change((now) => ({ y: now.y + nudge }))} aria-label="Move the hexes down">
              ↓
            </button>
          </span>
          <small className={keyed ? 'hex-warn' : 'muted'}>
            {keyed
              ? 'Careful: these hexes already have ground or explored marks, kept by number. Moving or resizing them gives every hex a new number, and those stay with the old numbers.'
              : 'Line them up before you start: the numbers come from where the hexes sit.'}
          </small>
          {!hx && <small className="hex-warn">Too many hexes to draw: make them fewer across.</small>}
          <label className="inline-check small">
            <input type="checkbox" checked={h.lines} onChange={(e) => change({ lines: e.target.checked })} /> Show the lines ({words.them} see them too)
          </label>
          <label className="inline-check small">
            <input type="checkbox" checked={h.numbers} onChange={(e) => change({ numbers: e.target.checked })} /> Show the hex numbers (0304)
          </label>
          <span className="row wrap">
            <span className="small">Each hex is</span>
            <input
              key={`mi${h.miles ?? 6}`}
              className="hp-input"
              type="number"
              min={0.1}
              step="any"
              defaultValue={h.miles ?? 6}
              aria-label="Miles across a hex"
              onBlur={(e) => {
                const n = Number(e.target.value)
                if (n > 0 && n < 1e4 && n !== (h.miles ?? 6)) void change({ miles: n })
              }}
            />
            <span className="small">miles across</span>
          </span>
        </>
      )}
    </div>
  )
}

/** A hex's outline a touch bigger than the hex, so two uncovered side by side leave no seam of fog. */
function hexShape(hx: HexesOn, hex: Hex, height: number, mode: FogShape['mode'], group: string, i: number): FogShape {
  const [cx, cy] = hexMiddle(hx.h, hex)
  const pts = hexCorners(hx.h, hex).map(([x, y]) => toPoint([cx + (x - cx) * 1.03, cy + (y - cy) * 1.03], height))
  return { id: `${group}:${i}`, mode, points: pts }
}

/** Uncovers (or covers) hexes with fog shapes; returns how to take them away again. */
export async function fogHexes(map: WorldMap, hx: HexesOn, hexes: Hex[], mode: FogShape['mode']) {
  const group = newId()
  const shapes = hexes.map((hex, i) => hexShape(hx, hex, map.height, mode, group, i))
  const ids = new Set(shapes.map((s) => s.id))
  fogChangedHere(map.id)
  await db.maps
    .where('id')
    .equals(map.id)
    .modify((m) => {
      m.fog = { on: true, ...m.fog, shapes: [...(m.fog?.shapes ?? []), ...shapes] }
    })
  return () => {
    fogChangedHere(map.id)
    return db.maps
      .where('id')
      .equals(map.id)
      .modify((m) => {
        if (m.fog) m.fog.shapes = m.fog.shapes.filter((s) => !ids.has(s.id))
      })
  }
}

/** Marks a hex explored (or not); returns how to put it back. Reads the map as it is now, so a change from another device stays. */
async function setExplored(mapId: string, id: string, on: boolean): Promise<() => Promise<unknown>> {
  let changed = false
  await db.maps
    .where('id')
    .equals(mapId)
    .modify((m) => {
      const h = readHexes(m.hexes)
      if (!h) return
      const list = h.explored ?? []
      if (list.includes(id) === on) return
      changed = true
      m.hexes = { ...m.hexes!, explored: on ? [...list, id] : list.filter((x) => x !== id) }
    })
  return changed ? () => setExplored(mapId, id, !on) : async () => undefined
}

/** Changes the GM's hexcrawl for a map (in gmScreen, so it syncs and never reaches players). */
export async function editCrawl(worldId: string, mapId: string, fn: (c: Hexcrawl) => Hexcrawl) {
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      const all = w.gmScreen?.hexcrawl ?? {}
      w.gmScreen = { pages: [], rolls: [], ...w.gmScreen, hexcrawl: { ...all, [mapId]: fn({ ...all[mapId] }) } }
      w.updatedAt = Date.now()
    })
}

const hoursText = (secs: number) => {
  const h = secs / 3600
  if (h < 1) return `${Math.round(h * 60)} minutes`
  const r = Math.round(h * 4) / 4
  return `${r} hour${r === 1 ? '' : 's'}`
}

/**
 * Moves the party into a hex: marker (or, with no marker, the player characters' own tokens), fog (the
 * hex and the six around it), explored, the clock, the encounter roll. Says what happened in one note
 * with one Undo. Returns the encounter, if one came.
 */
export async function stepInto(o: { map: WorldMap; world: World; hx: HexesOn; hex: Hex; id: string; tables: Entity[] }) {
  const { world, hx, hex, id, tables } = o
  // The map and its pins as they are now (not as the screen last drew them), so two quick taps can't step from the same place.
  const map = (await db.maps.get(o.map.id)) ?? o.map
  const crawl = (await db.worlds.get(world.id))?.gmScreen?.hexcrawl?.[map.id] ?? world.gmScreen?.hexcrawl?.[map.id] ?? {}
  const pins = await db.pins.where({ mapId: map.id }).toArray()
  const party = partyPinOf(pins)
  // No marker, but the party on its own tokens: every player character's token goes into the hex, and
  // the party sets out from the hex where their middle is.
  const own = party ? [] : partyTokensOf(tokensOf(pins))
  const start = party?.position ?? partyMiddle(map, own)
  // (a marker on a sliver at the edge, with no number of its own, still counts from where it stands)
  const from = start ? hexAt(hx.h, toPicture(start, map.height)) : undefined
  const steps = from ? hexDistance(hx.h, from, hex) : 0
  const allHere = own.every((t) => hexDistance(hx.h, hexAt(hx.h, toPicture(t.position!, map.height)), hex) === 0)
  if (from && steps === 0 && allHere) return undefined
  const ground = terrainOf(crawl.terrain?.[id])
  const secs = travelSecs(crawl.hours ?? hoursFor(hx.h.miles), steps, ground)
  const undo: (() => unknown)[] = []
  const takeBack = async () => {
    for (const u of [...undo].reverse()) {
      try {
        await u()
      } catch (e) {
        console.error(e)
      }
    }
  }
  let midnight: string | undefined
  try {
    undo.push(own.length ? await moveTokensTo(map, own, hexPoint(hx, hex, map.height)) : await putParty(map, hexPoint(hx, hex, map.height)))
    if (map.fog?.on) {
      const around = [hex, ...hexNeighbours(hx.h, hex)].filter((x) => hx.id(x) && !hexSeen(map.fog, hx, x, map.height))
      if (around.length) undo.push(await fogHexes(map, hx, around, 'reveal'))
    }
    undo.push(await setExplored(map.id, id, true))
    if (secs > 0) {
      const passed = await passTime(world.id, secs)
      undo.push(passed.undo)
      midnight = passed.text
    }
  } catch (e) {
    // Half a step is worse than none: what was done is taken back, and the GM is told.
    await takeBack()
    toast('The party couldn’t move there just now; nothing was changed. Try again.')
    console.error(e)
    return undefined
  }
  const table = tables.find((t) => t.id === crawl.tableId)
  const chance = Math.max(1, crawl.chance ?? 6)
  const met = steps > 0 && table && rollDie(chance) === 1 ? rollOnTable(table, tables) : undefined
  const parts = [
    `The party is in hex ${id}${ground ? ` (${ground.label.toLowerCase()})` : ''}.`,
    secs > 0 ? `${hoursText(secs)} passed${steps > 1 ? ` over ${steps} hexes` : ''}.` : !from ? 'No time passed: that’s where they start.' : '',
    midnight ?? '',
    met ? `Encounter: ${met}` : table && steps > 0 ? 'No encounter.' : '',
  ]
  toast(parts.filter(Boolean).join(' '), takeBack)
  return met
}

/** The Hexes tool's bar on the GM's map: the picked hex, and what can be done with it. */
export function HexBar({
  map,
  world,
  hx,
  picked,
  onPick,
  pins,
  tokens = [],
  tables,
  building,
  uncoverOnTap,
  setUncoverOnTap,
  onOpenPin,
}: {
  map: WorldMap
  world: World
  hx: HexesOn | undefined
  picked?: string
  onPick: (id?: string) => void
  pins: Pin[]
  /** The tokens on the map (the party on its own tokens, when it has no marker). */
  tokens?: Pin[]
  tables: Entity[]
  /** A worldbuilding world: no party, no clock. */
  building: boolean
  uncoverOnTap: boolean
  setUncoverOnTap: (on: boolean) => void
  onOpenPin: (id: string) => void
}) {
  const words = wordsFor(building)
  const crawl = world.gmScreen?.hexcrawl?.[map.id] ?? {}
  const [met, setMet] = useState<{ id: string; text: string }>()
  const [more, setMore] = useState(false)
  // A step under way: a second tap waits for it (on a phone a double tap would be two steps).
  const [busy, setBusy] = useState(false)
  if (!hx)
    return (
      <div className="map-toolbar measure-bar hex-bar">
        <span className="small">This map has no hexes yet: put them on in Map settings › Hexes.</span> <Help topic="hexcrawl" keep />
      </div>
    )
  const hex = picked ? hx.byId.get(picked) : undefined
  const fog = map.fog?.on ? map.fog : undefined
  const seen = hex ? hexSeen(fog, hx, hex, map.height) : false
  const explored = !!picked && !!hx.h.explored?.includes(picked)
  const ground = picked ? crawl.terrain?.[picked] : undefined
  const keyPin = hex ? pins.find((p) => p.category === HEX_KEY_LAYER && p.kind === 'point' && p.position && hexOfPoint(hx, map.height, p.position)?.id === picked) : undefined
  const hoursOpen = crawl.hours ?? hoursFor(hx.h.miles)
  // The party is here: its marker, or (no marker) every player character's own token.
  const marker = pins.find((p) => p.party && p.position)
  const own = marker ? [] : partyTokensOf(tokens).filter((t) => t.position)
  const partyHere = !!hex && (marker ? hexOfPoint(hx, map.height, marker.position!)?.id === picked : own.length > 0 && own.every((t) => hexOfPoint(hx, map.height, t.position!)?.id === picked))

  const keyNote = async () => {
    if (!hex || !picked) return
    if (keyPin) return onOpenPin(keyPin.id)
    const id = newId()
    await db.pins.add({ id, worldId: map.worldId, mapId: map.id, label: picked, kind: 'point', position: hexPoint(hx, hex, map.height), color: '#c9a34a', visibility: 'gm', note: '', category: HEX_KEY_LAYER })
    toast(`Hex ${picked} has a key note now (${words.hidden}).`, () => db.pins.delete(id))
    onOpenPin(id)
  }
  const fogIt = async (mode: FogShape['mode']) => {
    if (!hex) return
    const undoFog = await fogHexes(map, hx, [hex], mode)
    // A hex covered again isn't shown explored either: players' devices have no fog to check it against.
    const wasExplored = mode === 'hide' && explored
    const undoExplored = wasExplored ? await setExplored(map.id, picked!, false) : undefined
    const undo = async () => {
      await undoExplored?.()
      await undoFog()
    }
    toast(mode === 'reveal' ? `Hex ${picked} is uncovered.` : `Hex ${picked} is covered again${wasExplored ? ', and isn’t marked explored now' : ''}.`, undo)
  }
  const step = async () => {
    if (!hex || !picked) return
    if (busy) return
    setBusy(true)
    try {
      const text = await stepInto({ map, world, hx, hex, id: picked, tables })
      setMet(text ? { id: picked, text } : undefined)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="map-toolbar measure-bar hex-bar">
      {!hex ? (
        <span className="small">Tap a hex. <Help topic="hexcrawl" keep /></span>
      ) : (
        <>
          <strong className="hex-name">Hex {picked}</strong>
          <select
            value={ground ?? ''}
            aria-label="The ground in this hex"
            onChange={(e) => {
              const v = e.target.value
              void editCrawl(world.id, map.id, (c) => {
                const terrain = { ...c.terrain }
                if (v) terrain[picked!] = v
                else delete terrain[picked!]
                return { ...c, terrain }
              })
            }}
          >
            <option value="">Ground…</option>
            {TERRAINS.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </select>
          <span className={`hex-state small ${seen ? 'seen' : ''}`}>{!fog ? 'No fog on this map' : seen ? 'Uncovered' : 'Under the fog'}</span>
          {fog && (seen ? (
            <button type="button" className="small" onClick={() => fogIt('hide')}>
              <Ico as={EyeSlash} /> Cover
            </button>
          ) : (
            <button type="button" className="small" onClick={() => fogIt('reveal')}>
              <Ico as={Eye} /> Uncover
            </button>
          ))}
          <label className="inline-check small" title={fog && !seen && !explored ? 'Uncover it first: an explored hex is shaded for everyone' : 'Explored: the party has been through it. It is shaded for everyone.'}>
            <input
              type="checkbox"
              checked={explored}
              disabled={!!fog && !seen && !explored}
              onChange={async (e) => {
                const on = e.target.checked
                const undo = await setExplored(map.id, picked!, on)
                toast(on ? `Hex ${picked} is marked explored.` : `Hex ${picked} isn’t marked explored now.`, undo)
              }}
            />{' '}
            Explored
          </label>
          <button type="button" className="small" onClick={keyNote} title={keyPin?.note ? keyPin.note.slice(0, 200) : `A note for this hex: what is here (${words.hidden})`}>
            <Ico as={NotePencil} /> {keyPin ? 'Key note' : 'Add a key note'}
          </button>
          {!building && (
            <button type="button" className="small primary" disabled={partyHere || busy} onClick={step} title="The party goes into this hex: the marker (or each character’s token) moves, the fog lifts around it, the clock moves on, and the encounter roll is made">
              <Ico as={Footprints} /> {partyHere ? 'The party is here' : 'Move the party here'}
            </button>
          )}
          <button type="button" className="small icon-button" onClick={() => onPick(undefined)} aria-label="Put the hex down">
            <Ico as={X} />
          </button>
        </>
      )}
      <button type="button" className={`small ${more ? 'on' : ''}`} aria-expanded={more} onClick={() => setMore(!more)}>
        Hexcrawl settings
      </button>
      {met && met.id === picked && <p className="hex-met small">Encounter: {met.text}</p>}
      {keyPin?.note && hex && <p className="hex-note small muted">{keyPin.note.length > 160 ? `${keyPin.note.slice(0, 160)}…` : keyPin.note}</p>}
      {more && (
        <div className="hex-settings row wrap">
          <label className="inline-check small">
            <input type="checkbox" checked={uncoverOnTap} onChange={(e) => setUncoverOnTap(e.target.checked)} /> A tap uncovers the hex
          </label>
          <label className="inline-check small">
            <input type="checkbox" checked={!!crawl.tint} onChange={(e) => {
                const on = e.target.checked
                void editCrawl(world.id, map.id, (c) => ({ ...c, tint: on || undefined }))
              }} /> Show the ground’s colours (you only)
          </label>
          {!building && (
            <>
              <span className="row wrap small">
                A hex of open ground takes
                <input
                  key={`h${hoursOpen}`}
                  className="hp-input"
                  type="number"
                  min={0.25}
                  step="any"
                  defaultValue={hoursOpen}
                  aria-label="Hours to cross a hex of open ground"
                  onBlur={(e) => {
                    const n = Number(e.target.value)
                    if (n > 0 && n <= 240 && n !== hoursOpen) void editCrawl(world.id, map.id, (c) => ({ ...c, hours: n }))
                  }}
                />
                hours
              </span>
              <span className="row wrap small">
                Encounters from
                <select value={crawl.tableId ?? ''} aria-label="Encounter table" onChange={(e) => {
                  const tableId = e.target.value || undefined
                  void editCrawl(world.id, map.id, (c) => ({ ...c, tableId }))
                }}>
                  <option value="">No table</option>
                  {tables.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                {crawl.tableId && (
                  <>
                    on a 1 in
                    <input
                      key={`c${crawl.chance ?? 6}`}
                      className="hp-input"
                      type="number"
                      min={1}
                      max={100}
                      defaultValue={crawl.chance ?? 6}
                      aria-label="Encounter chance, 1 in"
                      onBlur={(e) => {
                        const n = Math.round(Number(e.target.value))
                        if (n >= 1 && n <= 100) void editCrawl(world.id, map.id, (c) => ({ ...c, chance: n }))
                      }}
                    />
                  </>
                )}
              </span>
              <small className="muted">
                <Ico as={Flag} /> Slower ground takes longer: forest and hills half as long again, mountains, swamp and snow twice as long, a road three quarters.
              </small>
            </>
          )}
        </div>
      )}
    </div>
  )
}
