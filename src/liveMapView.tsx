import { fitUnit, PinLine, PinRealm, RealmNameAt } from './mapLines'
import { realmNameSpot } from './mapLineKinds'
import L from 'leaflet'
import { partyIcon } from './partyIcon'
import 'leaflet/dist/leaflet.css'
import { RoomForNames } from './mapNames'
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ImageOverlay, MapContainer, Marker, Pane, Polygon, Tooltip, useMap, ZoomControl } from 'react-leaflet'
import type { LivePin, MapPatch } from './cloud/liveMap'
import type { Asset, MapGrid, WorldMap } from './db'
import { GridLines } from './mapGrid'
import { MapPicture } from './mapPicture'
import { HexLines, useHexes } from './hexcrawl'
import { gmIdOf, localIdOf, type MapPing, type MapShape, type TableState } from './cloud/table'
import { Pings, ShapesLayer } from './mapShapes'
import { isTurnOf, TokensLayer, type TokenView } from './mapTokens.tsx'
import { sideOf, sizeOf, type TokenGround } from './mapTokens.ts'
import { DrawCatcher, StoreDrawings, TapCatcher, type CatchDrag, type DrawnOn } from './mapDrawings'
import type { LiveDoor } from './cloud/livePins'
import { PlayersDoors } from './mapDoorsLayer'
import { OwnCover } from './ownCover'
import { WholeMapButton } from './wholeMap'
import { ALL_DARK, frameFor, useAllDark, useSeenGround, type Box } from './seenGround'
import { glide } from './jump'
import type { Cover } from './ownView'

/**
 * A shown map, drawn: the players' picture, the pieces heard live laid over it where they belong,
 * and the pins players may see. `big` (a TV) keeps the whole map in view and can't be moved;
 * otherwise it drags and zooms like any map. Only what it's handed is drawn (see LiveMap).
 */
/** What a player's screen needs to let them move their own tokens (see LiveMapView's `play`). */
export interface TokenPlay {
  mine: (id: string) => boolean
  canMove: (id: string) => boolean
  /** A token put down (already in the middle of its square or hex), and the spots its drag went through. */
  onMove: (id: string, at: [number, number], via: [number, number][]) => void
  /** A touch on a token: one of their own that can't move now (a note says why), or a foe (the strip says how hurt it is). */
  onTap: (id: string) => void
  /** Tokens moved and waiting for the GM's app to say so: where each stands meanwhile. */
  waiting: ReadonlyMap<string, [number, number]>
  /** The feet one of their tokens has already moved this turn, in its own turn in a fight (none: each drag counts on its own). */
  turnFeet: (id: string) => number | undefined
  /** Every token players see may be dragged on this screen (the master screen in the middle of the table, src/masterScreen.tsx), not only one's own. */
  anyToken?: boolean
  /** One of their tokens being moved by Move or the arrow keys (src/mapMove.tsx), and each token's way into the keyboard. */
  carried?: { id: string; at: [number, number]; path: [number, number][] }
  keys?: (t: TokenView) => L.LeafletEventHandlerFnMap
}

export default function LiveMapView({
  url,
  file,
  size,
  patches,
  pins,
  doors = [],
  cover,
  big,
  title,
  grid,
  shapes = [],
  pings = [],
  combat,
  memberOf,
  ground,
  hexMap,
  play,
  fill,
  drawn,
  catcher,
  onTapMap,
  extra,
  zoomButtons = true,
  fillSeen = false,
}: {
  /** The players' picture, once it's on this device. */
  url?: string
  /** Its row, for the small copy this device keeps of a very large one (src/mapPicture.tsx). */
  file?: Asset
  /** The map's height and width, in the units pins are placed in. */
  size: [number, number]
  patches: MapPatch[]
  pins: LivePin[]
  /** Badges for the doors the GM opened or shut, where players can see them (src/mapDoors.ts): only looked at. */
  doors?: LiveDoor[]
  /** Each their own, on a player's own screen (src/ownView.ts): the ground their own character hasn't seen, covered. */
  cover?: Cover
  big?: boolean
  title: string
  /** The map's squares, when its lines are shown (an uploaded battle map). */
  grid?: MapGrid
  /** Spell shapes and pings on this map, from the live table. */
  shapes?: MapShape[]
  pings?: MapPing[]
  /** The turn order players get (the live table), for the ring round whoever's turn it is. */
  combat?: TableState['combat']
  /** A joined world's cloud id: a token's page is looked up by its id on this device. */
  memberOf?: string
  /** Where tokens stand on this map and how big they are (tokenGround in src/mapTokens.ts); none: a map this device doesn't have. */
  ground?: TokenGround
  /** The map, when it has hexes: their lines, numbers and the hexes explored. */
  hexMap?: Pick<WorldMap, 'hexes' | 'width' | 'height' | 'fog'>
  /** A player moving their own tokens (src/liveMapPlay.tsx): which are theirs, which they may drag now, and where one waits. */
  play?: TokenPlay
  /** Fills the box it is in (the full-screen map on a player's phone) instead of taking the map's own shape. */
  fill?: boolean
  /** Lines drawn and rulers on this map (src/tableMarks.ts): which store, which map, and what a ruler says (StoreDrawings hears them itself). */
  drawn?: DrawnOn
  /** A player's Draw or Ruler on: a drag draws or measures instead of moving the map (src/mapDrawings.tsx), a line being drawn in their colour. */
  catcher?: { on: boolean; drag: CatchDrag; colour?: string }
  /** A player's Ping on: a tap on the map lands here. */
  onTapMap?: (at: [number, number]) => void
  /** More layers inside the map (the master screen's: its GM corner's circle as it is dragged, a spell shape's first point). */
  extra?: ReactNode
  /** Leaflet's own + and − (off: the screen has its own, the master screen's corner). */
  zoomButtons?: boolean
  /** The table screen comes in on the ground players can see instead of keeping the whole map in view (World.screen.fillMap, src/seenGround.ts). */
  fillSeen?: boolean
}) {
  const [h, w] = size
  const hx = useHexes(hexMap ?? { width: w, height: h })
  const bounds = useMemo(() => L.latLngBounds([0, 0], [h, w]), [h, w])
  const seen = useSeenGround(fillSeen, url, patches, size)
  const [frame, setFrame] = useState<Box>()
  const nextFrame = fillSeen ? frameFor(seen, pins.flatMap((p): [number, number][] => (p.position ? [[p.position[1] / w, 1 - p.position[0] / h]] : [])), w / h, frame) : undefined
  if (JSON.stringify(nextFrame) !== JSON.stringify(frame)) setFrame(nextFrame)
  const view = useMemo(() => (frame ? L.latLngBounds([(1 - frame[3]) * h, frame[0] * w], [(1 - frame[1]) * h, frame[2] * w]) : bounds), [frame, bounds, h, w])
  const allDark = useAllDark(!pins.length && !doors.length, url, patches, size)
  // Tokens are drawn as tokens, never as pins too: the name under each is what players see.
  const tokens: TokenView[] = useMemo(
    () =>
      pins.flatMap((p) => {
        if (!p.token || !p.position) return []
        // A token this player just moved stands where they put it, faint, until the GM's app says so.
        const waiting = play?.waiting.get(p.id)
        return [
          {
            id: p.id,
            at: waiting ?? p.position,
            name: p.label || 'Token',
            side: sideOf(p.token.side),
            color: p.color,
            size: sizeOf(p.token.size),
            speed: p.token.speed,
            before: play?.mine(p.id) || play?.anyToken ? play.turnFeet(p.id) : undefined,
            health: p.token.health,
            pageId: p.entityId ? localIdOf(memberOf, gmIdOf(p.entityId)) : undefined,
            active: isTurnOf(p, combat),
            mine: !!play?.mine(p.id),
            waiting: !!waiting,
          },
        ]
      }),
    [pins, memberOf, combat, play],
  )
  const marks = useMemo(() => pins.filter((p) => !p.token), [pins])
  // A name the picture writes is not written again (MAPSBUILD-4), unless ground is covered on this screen alone: the name may be under it.
  const twice = (p: LivePin) => !!p.written && !cover
  // a realm's name is written clear of the pins inside it
  const spots = useMemo(() => {
    const others = marks.flatMap((p) => (p.position ? [{ at: p.position, name: p.label || 'Pin' }] : []))
    const unit = fitUnit(w, h)
    return new Map(marks.flatMap((p) => (p.kind === 'region' && p.line === 'border' && p.points && !p.piece ? [[p.id, realmNameSpot(p.points, p.label || 'Pin', others, unit, p.straight)] as const] : [])))
  }, [marks, w, h])
  return (
    <MapContainer
      className={`leaflet-map live-map ${big ? 'big' : ''} ${fill ? 'fill' : ''} ${play ? 'play' : ''} ${play?.anyToken ? 'any-token' : ''}`}
      // On a phone the box takes the map's own shape (as tall as the screen allows), so none of it is wasted.
      style={big || fill ? undefined : { aspectRatio: `${w} / ${h}` }}
      crs={L.CRS.Simple}
      bounds={bounds}
      maxBounds={bounds.pad(0.25)}
      minZoom={-6}
      maxZoom={4}
      zoomSnap={big ? 0 : 0.25}
      zoomDelta={0.5}
      attributionControl={false}
      zoomControl={false}
      dragging={!big}
      touchZoom={!big}
      doubleClickZoom={!big}
      boxZoom={false}
      keyboard={!big}
      // The page behind scrolls with the wheel; the map zooms with its buttons, a pinch or a double tap.
      scrollWheelZoom={false}
    >
      <Fit bounds={view} always={!!big} resize={!!fill} />
      {/* Out of the way of names near the map's top left, and under a thumb. */}
      {!big && zoomButtons && <ZoomControl position="bottomright" />}
      {!big && zoomButtons && <WholeMapButton bounds={bounds} />}
      <RoomForNames />
      {url && <MapPicture file={file} url={url} bounds={bounds} alt={title} className="live-picture" />}
      {patches.map((p) => (
        <ImageOverlay
          key={p.v}
          url={p.url}
          className="live-patch"
          bounds={[
            [(1 - p.box[3]) * h, p.box[0] * w],
            [(1 - p.box[1]) * h, p.box[2] * w],
          ]}
        />
      ))}
      {cover ? (
        // Each their own: the hexes (and those explored) under the cover; over it, as over the fog, the
        // squares' lines and the table's spell shapes.
        <>
          {hx && hexMap && <HexLines map={hexMap} hx={hx} />}
          <OwnCover cover={cover} width={w} />
          <Pane name="own-above" style={{ zIndex: 402 }}>
            {grid && <GridLines grid={grid} width={w} height={h} />}
            <ShapesLayer shapes={shapes} />
          </Pane>
        </>
      ) : (
        <>
          {grid && <GridLines grid={grid} width={w} height={h} />}
          {hx && hexMap && <HexLines map={hexMap} hx={hx} />}
          <ShapesLayer shapes={shapes} />
        </>
      )}
      {drawn && <StoreDrawings {...drawn} size={size} />}
      {catcher && <DrawCatcher on={catcher.on} drag={catcher.drag} colour={catcher.colour} />}
      {onTapMap && <TapCatcher onTap={onTapMap} />}
      {extra}
      <Pings pings={pings} />
      {doors.length > 0 && <PlayersDoors doors={doors} />}
      {allDark && <p className="map-all-dark">{ALL_DARK}</p>}
      {marks.map((p) => {
        const label = p.label || 'Pin'
        if (p.kind === 'line' && p.points)
          return (
            <PinLine key={p.id} pin={p} interactive={false}>
              {null}
            </PinLine>
          )
        if (p.kind === 'region' && p.line === 'border' && p.points && !p.piece)
          return (
            <Fragment key={p.id}>
              <PinRealm pin={p} interactive={false}>
                {null}
              </PinRealm>
              {spots.get(p.id) && !twice(p) && <RealmNameAt pin={p} label={label} at={spots.get(p.id)!} />}
            </Fragment>
          )
        if (p.points && (p.kind === 'region' || p.piece))
          return (
            <Polygon
              key={p.id}
              positions={p.points}
              interactive={false}
              pathOptions={p.piece ? { color: 'var(--pick)', weight: 1.5, opacity: 0.5, fillOpacity: 0 } : { color: colourOf(p.color), weight: 1.5, fillOpacity: 0.15 }}
            >
              {(!twice(p) || !!p.number) && (
                <Tooltip permanent direction="center" className={p.number ? 'pin-number' : 'pin-name'} interactive={false}>
                  {p.number ? Math.round(p.number) : label}
                </Tooltip>
              )}
            </Polygon>
          )
        if (!p.position) return null
        if (p.party)
          return (
            <Marker key={p.id} position={p.position} icon={partyIcon()} title="The party" alt="The party" keyboard={false} interactive={false} zIndexOffset={500}>
              <Tooltip direction="top" offset={[0, -18]} permanent className="pin-name here">
                The party
              </Tooltip>
            </Marker>
          )
        return (
          <Marker key={p.id} position={p.position} icon={pinIcon(p)} title={label} alt={label} keyboard={false} interactive={false}>
            {!twice(p) && (
              <Tooltip direction="top" offset={[0, -34]} permanent className="pin-name">
                {label}
              </Tooltip>
            )}
          </Marker>
        )
      })}
      {tokens.length > 0 &&
        (play ? (
          // A player's own tokens drag (when they may); the rest are only looked at (a foe tapped says how hurt it is).
          <TokensLayer tokens={tokens} ground={ground} onMove={play.onMove} canMove={play.canMove} onPick={play.onTap} carried={play.carried} keys={play.keys} />
        ) : (
          <TokensLayer tokens={tokens} ground={ground} />
        ))}
    </MapContainer>
  )
}

const COLOUR = /^#[0-9a-f]{3,8}$/i
/** Only a plain colour code is used (it goes into the page as it is, and came over the wire). */
const colourOf = (c: string) => (COLOUR.test(c) ? c : '#e0b354')

/** A pin as MapView draws it: its number when the map has a key, else a dot. */
function pinIcon(p: LivePin) {
  const glyph = p.number ? `<b class="pin-no">${Math.round(p.number)}</b>` : '📍'
  return L.divIcon({ className: '', html: `<div class="map-pin" style="--c:${colourOf(p.color)}"><span>${glyph}</span></div>`, iconSize: [30, 30], iconAnchor: [15, 36] })
}

/**
 * Brings the whole map into view when it opens; on a TV, again whenever the window changes size. In a
 * box that can change size under a player's thumb (`resize`: the full-screen map, whose strip comes and
 * goes) the whole map is brought into view each time the box changes only until the player first
 * touches the map; from then on it just keeps up with its box, where they had moved it, and never by
 * a timer (a fit a moment after they took hold of a token would pull it out from under their finger).
 * “Whole map” (src/wholeMap.tsx) puts it back as it opened, so it is fitted again from then on.
 */
function Fit({ bounds, always, resize }: { bounds: L.LatLngBounds; always: boolean; resize?: boolean }) {
  const map = useMap()
  const was = useRef(bounds)
  useEffect(() => {
    const fit = () => {
      map.invalidateSize()
      map.fitBounds(bounds, { animate: false, padding: [0, 0] })
    }
    // The table screen filled with what's seen (`fillSeen`): more of the map comes into view smoothly.
    const moved = always && was.current !== bounds
    was.current = bounds
    if (moved && glide() === 'smooth') {
      const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(() => (first ? (first = false) : fit())) : undefined
      let first = true
      map.flyToBounds(bounds, { duration: 0.9, padding: [0, 0] })
      watch?.observe(map.getContainer())
      return () => {
        watch?.disconnect()
        map.stop()
      }
    }
    fit()
    const watched = typeof ResizeObserver === 'function'
    if (resize && watched) {
      const box = map.getContainer()
      let touched = false
      const touch = () => {
        touched = true
      }
      const HOLDS = ['pointerdown', 'touchstart', 'wheel', 'keydown'] as const
      for (const e of HOLDS) box.addEventListener(e, touch, { capture: true, passive: true })
      const watch = new ResizeObserver(() => (touched ? map.invalidateSize() : fit()))
      watch.observe(box)
      const whole = () => {
        touched = false
      }
      map.on('wholemap', whole)
      return () => {
        watch.disconnect()
        map.off('wholemap', whole)
        for (const e of HOLDS) box.removeEventListener(e, touch, { capture: true })
      }
    }
    // The box it sits in may still be settling (a pop-up opening, a TV window being dragged out).
    const soon = setTimeout(fit, 250)
    if (!always && !resize) return () => clearTimeout(soon)
    const watch = watched ? new ResizeObserver(always ? fit : () => map.invalidateSize()) : undefined
    watch?.observe(map.getContainer())
    return () => {
      clearTimeout(soon)
      watch?.disconnect()
    }
  }, [map, bounds, always, resize])
  return null
}
