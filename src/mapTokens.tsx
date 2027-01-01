import L from 'leaflet'
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Marker, Pane, Polyline, useMapEvents } from 'react-leaflet'
import { db, type Pin } from './db'
import { gmIdOf, type TableState } from './cloud/table'
import { dragWords, drawnTimes, fanOut, fanRadius, followDrag, HEALTH_WORDS, healthIn, initials, nameOnMap, ringOf, sideOf, sizeOf, unfanned, viaOf, type Health, type TokenGround, type TokenSide, type TokenSize } from './mapTokens.ts'
import './mapTokens.css'

/**
 * Tokens drawn on a map (sums in src/mapTokens.ts): one layer for every map drawn for anyone in the
 * app, the GM's map, a player's own view of a map, and the shown live map (which the table screen
 * uses too). A round token in its coloured ring, with the page's picture inside when this viewer has
 * that page and it has one (else initials), the name players see under it, a gold ring pulsing round
 * whoever's turn it is, and on the GM's screen a dashed ring for one players can't see. A Large, Huge or
 * Gargantuan token is drawn bigger; tokens that share a square or hex are fanned out a little so each can
 * be seen and picked. On players' screens a foe in the fight they are told about has a rough word under
 * its name (Unhurt, Hurt, Bloodied, Down), from the live link alone. While one is dragged (the GM's map, a
 * player's own token), the way it has gone is drawn as a line, with a chip by it saying how far (in its
 * own turn in a fight, all of that turn) and warning past its speed.
 */

type Point = [number, number]

/** A token as one screen draws it. */
export interface TokenView {
  id: string
  at: [number, number]
  /** The name under it: the real name on the GM's screen, what players see on theirs. */
  name: string
  side: TokenSide
  /** Its ring (Pin.color). */
  color: string
  /** The page whose picture it shows, by its id on this device: only a page this viewer has. */
  pageId?: string
  /** Hidden from players (the GM's screen only): a dashed ring, dimmed. */
  hidden?: boolean
  /** Hidden because no character sees it, in Party's view (src/partySight.ts): "out of sight" under it in place of "hidden". */
  outOfSight?: boolean
  /** Whose turn it is. */
  active?: boolean
  /** Out of the fight: drawn faded. */
  down?: boolean
  /** This player's own token (a player's screen): a white outline. */
  mine?: boolean
  /** Moved here and waiting for the GM's app to say so: drawn see-through. */
  waiting?: boolean
  /** Large, Huge or Gargantuan (PinToken.size): drawn bigger, and on a map with squares it covers more of them. */
  size?: TokenSize
  /** Its speed in feet, for the warning while it is dragged (none: DEFAULT_SPEED). */
  speed?: number
  /**
   * The feet it has already moved this turn, in its own turn in a fight (feetThisTurn: the tally this
   * device keeps of its own drags), so the chip counts the whole turn. None: each drag counts on its own.
   */
  before?: number
  /** How hurt a foe is, in a rough word under its name (players' screens: only from the live link, LivePin.token.health). */
  health?: Health
}

/** The token a pin is, for a screen to draw: the caller decides its name, picture and rings. */
export const tokenView = (p: Pin, extra: Partial<TokenView> = {}): TokenView => ({ id: p.id, at: p.position!, name: p.label, side: sideOf(p.token?.side), color: p.color, size: sizeOf(p.token?.size), ...extra })

/**
 * Whose turn it is, on a screen that has the turn order players get (the live table): a token the
 * GM's app says stands for that turn, or one put down for that combatant, or that player character's.
 */
export function isTurnOf(t: Pick<Pin, 'id' | 'entityId' | 'token'>, combat: TableState['combat'] | undefined) {
  const turn = combat?.turnId ? combat.order.find((x) => x.id === combat.turnId) : undefined
  if (!turn) return false
  if (turn.tokens?.includes(gmIdOf(t.id))) return true
  if (t.token?.fighter && t.token.fighter === turn.id) return true
  return t.token?.side === 'pc' && !!turn.entityId && !!t.entityId && gmIdOf(t.entityId) === turn.entityId
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
/** A picture's address goes into the HTML only as one this device made (blob:), escaped. */
const safeUrl = (u: string | undefined) => (u && /^blob:[^"'<>\s]+$/.test(u) ? u : undefined)
const EYE_SLASH =
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.6"/><path d="M4 4l16 16"/></svg>'

function tokenHtml(t: TokenView, size: number, picture: string | undefined, picked: boolean) {
  // Only the three sides, and only a plain colour code (a synced or imported pin, or one heard live, could hold anything: SEC-1).
  const side = sideOf(t.side)
  const ring = ringOf(side, t.color)
  const url = safeUrl(picture)
  const face = url ? `<img src="${escape(url)}" alt="" draggable="false">` : `<span>${escape(initials(t.name))}</span>`
  const cls = ['map-token', `side-${side}`, t.active && 'active', t.down && 'down', t.hidden && 'hidden', picked && 'picked', t.mine && 'mine', t.waiting && 'waiting', url && 'has-picture'].filter(Boolean).join(' ')
  // (a foe's rough health word under its name: one of four fixed words, never anything that came over the wire)
  const health = healthIn(t.health)
  // (on the GM's own map: "hidden" under a token players can't see, where a foe's health word would go;
  // "out of sight" for a foe Party's view hid because no character sees it)
  const word = health ? `<span class="map-token-health health-${health}">${HEALTH_WORDS[health]}</span>` : t.hidden ? `<span class="map-token-health health-hidden">${t.outOfSight ? 'out of sight' : 'hidden'}</span>` : ''
  return `<div class="${cls}" title="${escape(t.name.slice(0, 60))}${health ? ` (${HEALTH_WORDS[health]})` : ''}" style="--c:${ring};width:${size}px;height:${size}px;font-size:${fontOf(size)}px"><div class="map-token-face">${face}</div>${t.hidden ? `<b class="map-token-hidden">${EYE_SLASH}</b>` : ''}<span class="map-token-name">${escape(nameOnMap(t))}</span>${word}</div>`
}

const fontOf = (size: number) => Math.max(10, Math.round(size * 0.36))

/**
 * A token's name (and the word under it) as drawn on screen: in a pane of their own over every token
 * (MAPSPLAY-9), so the token standing below never covers the name of the one above. The same words stay
 * inside the token itself, unseen, for its title and for anything that finds a token by its name.
 */
function labelHtml(t: TokenView, size: number) {
  const health = healthIn(t.health)
  const word = health ? `<span class="token-label-word health-${health}">${HEALTH_WORDS[health]}</span>` : t.hidden ? `<span class="token-label-word health-hidden">${t.outOfSight ? 'out of sight' : 'hidden'}</span>` : ''
  return `<div class="token-label${t.hidden ? ' hidden' : ''}${t.down ? ' down' : ''}${t.mine || t.active ? ' first' : ''}" style="width:${size}px;height:${size}px;font-size:${fontOf(size)}px"><span class="token-label-name">${escape(nameOnMap(t))}</span>${word}</div>`
}

/**
 * The pictures of the pages tokens show, as addresses on this device. An address is kept for as long as
 * its picture is needed and unchanged (by the file's id and version), so a token isn't drawn again (and
 * a drag in progress isn't broken) each time the list is read again; one no longer needed is let go,
 * and all of them when the map closes.
 */
function useTokenPictures(pageIds: string[]) {
  const key = [...new Set(pageIds)].sort().join(',')
  const assets = useLiveQuery(async () => {
    const ids = key ? key.split(',') : []
    const pages = await db.entities.bulkGet(ids)
    const pics = pages.flatMap((e) => (e?.imageId ? [[e.id, e.imageId] as const] : []))
    const files = await db.assets.bulkGet(pics.map(([, a]) => a))
    return pics.flatMap(([page], i) => (files[i]?.blob && files[i]!.mime.startsWith('image/') ? [[page, files[i]!] as const] : []))
  }, [key])
  // file id and version → its address, made here
  const made = useRef(new Map<string, string>())
  const [urls, setUrls] = useState<Map<string, string>>(new Map())
  useEffect(() => {
    if (!assets) return
    const had = made.current
    const now = new Map<string, string>()
    const byPage = new Map<string, string>()
    for (const [page, a] of assets) {
      const id = `${a.id}:${a.updatedAt ?? a.createdAt ?? 0}`
      const url = now.get(id) ?? had.get(id) ?? URL.createObjectURL(a.blob)
      now.set(id, url)
      byPage.set(page, url)
    }
    for (const [id, url] of had) if (!now.has(id)) URL.revokeObjectURL(url)
    made.current = now
    // (the same addresses as before: nothing to draw again)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrls((was) => (was.size === byPage.size && [...byPage].every(([p, u]) => was.get(p) === u) ? was : byPage))
  }, [assets])
  // Leaving the map lets them all go.
  useEffect(() => {
    const all = made
    return () => {
      all.current.forEach((u) => URL.revokeObjectURL(u))
      all.current = new Map()
    }
  }, [])
  return urls
}

/** A drag under way, as drawn: the line of the way it went, and the chip by the token. */
interface DragView {
  line: Point[]
  at: Point
  colour: string
  words: { text: string; over: boolean }
  /** How far above the token's middle the chip sits, in screen pixels. */
  lift: number
}

/** The drag under way, kept apart from the tokens so only its line and chip are drawn again at each step. */
function dragStore() {
  let view: DragView | undefined
  const heard = new Set<() => void>()
  return {
    get: () => view,
    set: (v: DragView | undefined) => {
      view = v
      heard.forEach((l) => l())
    },
    listen: (l: () => void) => {
      heard.add(l)
      return () => void heard.delete(l)
    },
  }
}

/**
 * The tokens on a map: a square across at any zoom on a map with squares (a Large one two, a Huge one
 * three), about 0.6 of a hex on a map with hexes, or a fixed size on a map with neither (`ground`, from
 * tokenGround: none is a map this screen doesn't have, drawn the last way). The GM's screen picks and
 * drags them; `onMove` and `canMove` are for whoever may move one (the GM's Select and Tokens tools; a
 * player's own tokens on the map shown to them, src/liveMapPlay.tsx), and while one is dragged the
 * way it went and how far are drawn (never on the TV or the GM's preview, which drag nothing).
 */
export function TokensLayer({
  tokens,
  ground,
  picked,
  onPick,
  onMove,
  canMove,
  interactive = true,
  carried,
  keys,
}: {
  tokens: TokenView[]
  ground?: TokenGround
  picked?: string
  /** A token clicked (its card opens on the GM's screen). */
  onPick?: (id: string) => void
  /** A token dragged to a new spot (already snapped), and the spots it went through on the way (TokenMove.via). */
  onMove?: (id: string, at: Point, via: Point[]) => void
  /** Whether this viewer may drag this token (all of them when not given, as long as onMove is). */
  canMove?: (id: string) => boolean
  /** Off while another tool is in use, so a click on a token goes through to the map. */
  interactive?: boolean
  /** The token being moved by the arrow keys or Move (src/mapMove.tsx): drawn where it is carried, with its way and how far, as a drag's. */
  carried?: { id: string; at: Point; path: Point[] }
  /** Its name for a screen reader, Enter, and the way it takes the focus (usePinKeys, or a player's own: tokenKeys). */
  keys?: (t: TokenView) => L.LeafletEventHandlerFnMap
}) {
  if (carried) tokens = tokens.map((t) => (t.id === carried.id ? { ...t, at: carried.at } : t))
  const [zoom, setZoom] = useState<number>()
  const map = useMapEvents({ zoomend: () => setZoom(map.getZoom()) })
  // Map pixels to screen pixels: Leaflet's simple maps double with each zoom step.
  const scale = 2 ** (zoom ?? map.getZoom())
  const base = Math.round(ground?.width ? Math.max(28, ground.width * scale) : 40)
  const pxOf = (t: TokenView) => Math.round(base * drawnTimes(t.size, !!ground?.squares))
  const pictures = useTokenPictures(tokens.flatMap((t) => (t.pageId ? [t.pageId] : [])))
  const live = interactive && (!!onPick || !!onMove)
  // Tokens on one spot (the same square or hex, the same size) are fanned out a little round it.
  // Display only; kept by value, so a redraw during a drag never moves a token under the pointer.
  const homeOf = (t: TokenView): Point => (ground ? ground.snap(t.at, t.size) : t.at)
  const out = base / scale
  const homes = tokens.map((t) => {
    const home = homeOf(t)
    return { id: t.id, home, group: `${home.map((n) => n.toFixed(3)).join(',')}|${t.size ?? ''}` }
  })
  const spots = ground?.spots()
  const fanKey = JSON.stringify([...fanOut(homes, (n) => fanRadius(n, out, spots))])
  // (on a map with neither squares nor hexes nothing snaps: a fanned token moves from its own spot)
  const free = !spots || spots.kind === 'free'
  const fanned = useMemo(() => new Map<string, Point>(JSON.parse(fanKey)), [fanKey])
  // The way a dragged token went, from where it stood (its square's middle).
  const dragging = useRef<{ id: string; path: Point[] }>(undefined)
  const [shown] = useState(dragStore)
  const follow = (t: TokenView, path: Point[], at: Point) => (ground ? followDrag(ground.spots(t.size), path, at, ground.size) : path.length ? path : [t.at])
  const drag = {
    start: (t: TokenView) => {
      dragging.current = { id: t.id, path: follow(t, [], t.at) }
    },
    move: (t: TokenView, at: Point) => {
      const d = dragging.current
      if (!d || d.id !== t.id) return
      d.path = follow(t, d.path, at)
      const words = ground && dragWords(ground.way, d.path, at, t.speed, t.mine ? 'your' : 'its', t.before)
      shown.set(words ? { line: ground!.way.kind === 'scale' ? [...d.path, at] : d.path, at, colour: ringOf(t.side, t.color), words, lift: pxOf(t) / 2 + 8 } : undefined)
    },
    end: (t: TokenView, at: Point): Point[] => {
      const d = dragging.current
      dragging.current = undefined
      shown.set(undefined)
      if (!d || d.id !== t.id) return []
      return viaOf(follow(t, d.path, at))
    },
  }
  // The one being carried by the arrow keys: the same line and chip.
  const held = carried && tokens.find((t) => t.id === carried.id)
  const heldWords = held && ground && dragWords(ground.way, carried.path, carried.at, held.speed, held.mine ? 'your' : 'its', held.before)
  const carriedView: DragView | undefined = heldWords && { line: ground.way.kind === 'scale' ? [...carried.path, carried.at] : carried.path, at: carried.at, colour: ringOf(held.side, held.color), words: heldWords, lift: pxOf(held) / 2 + 8 }
  // The names' markers, by token, so a dragged token's name goes with it.
  const labels = useRef(new Map<string, L.Marker>())
  const labelAt = (id: string, at: L.LatLngExpression) => labels.current.get(id)?.setLatLng(at)
  return (
    <>
      <Pane name="token-names" style={{ zIndex: 640, pointerEvents: 'none' }}>
        {tokens.map((t) => (
          <TokenLabel key={t.id} t={t} at={fanned.get(t.id) ?? t.at} size={pxOf(t)} labels={labels} />
        ))}
      </Pane>
      {tokens.map((t) => (
        <TokenMarker
          // (Leaflet takes "interactive" only when a marker is made, so a token is made again when that changes)
          key={live ? t.id : `${t.id}:still`}
          t={t}
          drawnAt={fanned.get(t.id) ?? t.at}
          home={homeOf(t)}
          size={pxOf(t)}
          picture={t.pageId ? pictures.get(t.pageId) : undefined}
          picked={picked === t.id}
          interactive={live}
          draggable={live && !!onMove && (canMove ? canMove(t.id) : true)}
          onPick={onPick}
          onMove={onMove}
          keys={keys?.(t)}
          snap={(at) => (ground ? ground.snap(at, t.size) : at)}
          free={free}
          drag={drag}
          labelAt={labelAt}
        />
      ))}
      {onMove && <DragPath shown={shown} carried={carriedView} />}
    </>
  )
}

const escapeChip = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** The way a dragged token went, and the chip saying how far: drawn by itself, so the tokens aren't drawn again at each step. */
function DragPath({ shown, carried }: { shown: ReturnType<typeof dragStore>; carried?: DragView }) {
  const dragged = useSyncExternalStore(shown.listen, shown.get)
  const view = dragged ?? carried
  const html = view ? `<span class="token-drag-chip${view.words.over ? ' over' : ''}" style="--lift:${Math.round(view.lift)}px">${escapeChip(view.words.text)}</span>` : ''
  const icon = useMemo(() => L.divIcon({ className: 'token-drag-chip-icon', html, iconSize: [0, 0], iconAnchor: [0, 0] }), [html])
  if (!view) return null
  // (the line in a pane of its own over the picture's own layers: over a player's cover in Each their
  // own too, src/ownCover.tsx; the chip is a marker, over everything already)
  return (
    <>
      {view.line.length > 1 && (
        <Pane name="token-drag-line" style={{ zIndex: 460, pointerEvents: 'none' }}>
          <Polyline positions={view.line} className="token-drag-path" pathOptions={{ color: view.colour, weight: 3, opacity: 0.9, dashArray: '2 9', lineCap: 'round' }} interactive={false} />
        </Pane>
      )}
      <Marker position={view.at} icon={icon} interactive={false} keyboard={false} zIndexOffset={3000} />
    </>
  )
}

function TokenMarker({
  t,
  drawnAt,
  home,
  size,
  picture,
  picked,
  interactive,
  draggable,
  onPick,
  onMove,
  snap,
  free,
  drag,
  labelAt,
  keys,
}: {
  t: TokenView
  /** Where it is drawn: its own spot, or a little off it when it shares the spot with others. */
  drawnAt: Point
  /** The spot it stands on (its square's middle). */
  home: Point
  size: number
  picture?: string
  picked: boolean
  interactive: boolean
  draggable: boolean
  onPick?: (id: string) => void
  onMove?: (id: string, at: Point, via: Point[]) => void
  snap: (at: Point) => Point
  /** Nothing snaps on this map: a drop is taken as a move of the token's own spot (unfanned). */
  free: boolean
  drag: { start: (t: TokenView) => void; move: (t: TokenView, at: Point) => void; end: (t: TokenView, at: Point) => Point[] }
  /** Moves its name with it (TokenLabel). */
  labelAt: (id: string, at: L.LatLngExpression) => void
  keys?: L.LeafletEventHandlerFnMap
}) {
  const html = tokenHtml(t, size, picture, picked)
  // (made again only when it looks different, so a drag isn't broken by a redraw)
  // (a player's own token takes a touch on the map shown to them, where other markers let it through to
  // the map, and so does a foe with a health word, to be looked at in the strip)
  const health = !!healthIn(t.health)
  const icon = useMemo(
    () => L.divIcon({ className: ['map-token-icon', t.mine && 'mine', health && 'has-health'].filter(Boolean).join(' '), html, iconSize: [size, size], iconAnchor: [size / 2, size / 2] }),
    [html, size, t.mine, health],
  )
  return (
    <Marker
      position={drawnAt}
      icon={icon}
      title={t.name}
      alt={t.name}
      keyboard={false}
      interactive={interactive}
      zIndexOffset={t.active ? 1000 : picked ? 900 : 600}
      draggable={draggable}
      eventHandlers={{
        ...keys,
        click: (e) => {
          if (!onPick || !interactive) return
          L.DomEvent.stopPropagation(e)
          onPick(t.id)
        },
        dragstart: () => drag.start(t),
        drag: (e) => {
          const ll = (e as L.LeafletMouseEvent).latlng ?? (e.target as L.Marker).getLatLng()
          labelAt(t.id, (e.target as L.Marker).getLatLng())
          drag.move(t, free ? unfanned([ll.lat, ll.lng], drawnAt, home) : [ll.lat, ll.lng])
        },
        dragend: (e) => {
          const marker = e.target as L.Marker
          const ll = marker.getLatLng()
          const dropped: Point = free ? unfanned([ll.lat, ll.lng], drawnAt, home) : [ll.lat, ll.lng]
          const at = snap(dropped)
          const via = drag.end(t, dropped)
          // straight into the middle of its square, before the saved spot comes back (or back where it
          // was drawn, when it was put down on its own spot)
          const still = Math.abs(at[0] - home[0]) < 1e-6 && Math.abs(at[1] - home[1]) < 1e-6
          marker.setLatLng(still ? drawnAt : at)
          labelAt(t.id, still ? drawnAt : at)
          onMove?.(t.id, at, via)
        },
      }}
    />
  )
}

/** A token's name over every token (labelHtml), never taking a click: the token under it does. */
function TokenLabel({ t, at, size, labels }: { t: TokenView; at: Point; size: number; labels: { current: Map<string, L.Marker> } }) {
  const html = labelHtml(t, size)
  const icon = useMemo(() => L.divIcon({ className: 'token-label-icon', html, iconSize: [size, size], iconAnchor: [size / 2, size / 2] }), [html, size])
  const ref = useRef<L.Marker>(null)
  useEffect(() => {
    const m = ref.current
    if (!m) return
    const all = labels.current
    all.set(t.id, m)
    return () => {
      if (all.get(t.id) === m) all.delete(t.id)
    }
  }, [labels, t.id])
  return <Marker ref={ref} position={at} icon={icon} interactive={false} keyboard={false} pane="token-names" />
}
