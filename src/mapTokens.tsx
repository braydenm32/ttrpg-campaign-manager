import L from 'leaflet'
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Marker, useMapEvents } from 'react-leaflet'
import { db, type Pin } from './db'
import { gmIdOf, type TableState } from './cloud/table'
import { initials, nameOnMap, ringOf, sideOf, type TokenSide } from './mapTokens.ts'
import './mapTokens.css'

/**
 * Tokens drawn on a map (sums in src/mapTokens.ts): one layer for every map drawn for anyone in the
 * app, the GM's map, a player's own view of a map, and the shown live map (which the table screen
 * uses too). A round token in its coloured ring, with the page's picture inside when this viewer has
 * that page and it has one (else initials), the name players see under it, a gold ring pulsing round
 * whoever's turn it is, and on the GM's screen a dashed ring for one players can't see.
 */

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
  /** Whose turn it is. */
  active?: boolean
  /** Out of the fight: drawn faded. */
  down?: boolean
  /** This player's own token (a player's screen): a white outline. */
  mine?: boolean
  /** Moved here and waiting for the GM's app to say so: drawn see-through. */
  waiting?: boolean
}

/** The token a pin is, for a screen to draw: the caller decides its name, picture and rings. */
export const tokenView = (p: Pin, extra: Partial<TokenView> = {}): TokenView => ({ id: p.id, at: p.position!, name: p.label, side: sideOf(p.token?.side), color: p.color, ...extra })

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
  return `<div class="${cls}" title="${escape(t.name.slice(0, 60))}" style="--c:${ring};width:${size}px;height:${size}px;font-size:${Math.max(10, Math.round(size * 0.36))}px"><div class="map-token-face">${face}</div>${t.hidden ? `<b class="map-token-hidden">${EYE_SLASH}</b>` : ''}<span class="map-token-name">${escape(nameOnMap(t))}</span></div>`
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

/**
 * The tokens on a map, a square across at any zoom (on a map with squares) or a fixed size (without).
 * The GM's screen picks and drags them; `onMove` and `canMove` are for whoever may move one (the GM's
 * Select and Tokens tools; a player's own tokens on the map shown to them, src/liveMapPlay.tsx).
 */
export function TokensLayer({
  tokens,
  square,
  picked,
  onPick,
  onMove,
  canMove,
  snap,
  interactive = true,
}: {
  tokens: TokenView[]
  /** A token's width in map pixels (a square), or 0 on a map without squares: a fixed size on screen. */
  square: number
  picked?: string
  /** A token clicked (its card opens on the GM's screen). */
  onPick?: (id: string) => void
  /** A token dragged to a new spot (already snapped). */
  onMove?: (id: string, at: [number, number]) => void
  /** Whether this viewer may drag this token (all of them when not given, as long as onMove is). */
  canMove?: (id: string) => boolean
  /** Where a token dropped at a spot stands (the middle of its square). */
  snap?: (at: [number, number]) => [number, number]
  /** Off while another tool is in use, so a click on a token goes through to the map. */
  interactive?: boolean
}) {
  const [zoom, setZoom] = useState<number>()
  const map = useMapEvents({ zoomend: () => setZoom(map.getZoom()) })
  // Map pixels to screen pixels: Leaflet's simple maps double with each zoom step.
  const scale = 2 ** (zoom ?? map.getZoom())
  const size = Math.round(square > 0 ? Math.max(28, square * scale) : 40)
  const pictures = useTokenPictures(tokens.flatMap((t) => (t.pageId ? [t.pageId] : [])))
  const live = interactive && (!!onPick || !!onMove)
  return (
    <>
      {tokens.map((t) => (
        <TokenMarker
          // (Leaflet takes "interactive" only when a marker is made, so a token is made again when that changes)
          key={live ? t.id : `${t.id}:still`}
          t={t}
          size={size}
          picture={t.pageId ? pictures.get(t.pageId) : undefined}
          picked={picked === t.id}
          interactive={live}
          draggable={live && !!onMove && (canMove ? canMove(t.id) : true)}
          onPick={onPick}
          onMove={onMove}
          snap={snap}
        />
      ))}
    </>
  )
}

function TokenMarker({
  t,
  size,
  picture,
  picked,
  interactive,
  draggable,
  onPick,
  onMove,
  snap,
}: {
  t: TokenView
  size: number
  picture?: string
  picked: boolean
  interactive: boolean
  draggable: boolean
  onPick?: (id: string) => void
  onMove?: (id: string, at: [number, number]) => void
  snap?: (at: [number, number]) => [number, number]
}) {
  const html = tokenHtml(t, size, picture, picked)
  // (made again only when it looks different, so a drag isn't broken by a redraw)
  // (a player's own token takes a touch on the map shown to them, where other markers let it through to the map)
  const icon = useMemo(() => L.divIcon({ className: t.mine ? 'map-token-icon mine' : 'map-token-icon', html, iconSize: [size, size], iconAnchor: [size / 2, size / 2] }), [html, size, t.mine])
  return (
    <Marker
      position={t.at}
      icon={icon}
      title={t.name}
      alt={t.name}
      keyboard={false}
      interactive={interactive}
      zIndexOffset={t.active ? 1000 : picked ? 900 : 600}
      draggable={draggable}
      eventHandlers={{
        click: (e) => {
          if (!onPick || !interactive) return
          L.DomEvent.stopPropagation(e)
          onPick(t.id)
        },
        dragend: (e) => {
          const marker = e.target as L.Marker
          const ll = marker.getLatLng()
          const at = snap ? snap([ll.lat, ll.lng]) : ([ll.lat, ll.lng] as [number, number])
          // straight into the middle of its square, before the saved spot comes back
          marker.setLatLng(at)
          onMove?.(t.id, at)
        },
      }}
    />
  )
}
