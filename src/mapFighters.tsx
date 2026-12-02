import L from 'leaflet'
import { useState } from 'react'
import { Marker, Tooltip, useMapEvents } from 'react-leaflet'
import type { WorldMap } from './db'
import { gridOf } from './mapShapes'
import { squareMiddle } from './mapGrid'

/**
 * Fighters on a battle map (Mithos's tokens, Brayden's 9b): the GM puts the fight's fighters on a map,
 * a round token each, one square across, and a gold ring pulses round whoever's turn it is. It stays
 * off until the GM places someone: the fight itself still runs from the Lectern. Where each stands is
 * kept on the fighter (Combatant.spot, in the session, never sent as it is); players get a spot only
 * through the table's turn order (tableStateFor), on a map they can see and outside the fog.
 */

export interface MapFighter {
  id: string
  name: string
  side: 'pc' | 'ally' | 'foe'
  at: [number, number]
  /** Whose turn it is. */
  active?: boolean
  /** Out of the fight: drawn faded. */
  down?: boolean
}

/** How wide a token is, in map pixels: a square on a map with squares, else a small share of the map. */
export function tokenSize(map: Pick<WorldMap, 'width' | 'height' | 'grid' | 'drawing'>) {
  const g = gridOf(map as WorldMap)
  return g ? g.size : Math.max(map.width, map.height) / 40
}

/** Where a fighter dropped at `at` stands: in the middle of that square, on a map with squares. */
export function fighterSpot(map: WorldMap, at: [number, number]): [number, number] {
  const g = gridOf(map)
  return g ? squareMiddle(g, map.height, at) : at
}

/** "Enemy 2" → "E2", "Wren" → "Wr", "Black Pudding" → "BP". */
export function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (!words.length) return '?'
  const last = words[words.length - 1]
  if (words.length > 1 && /^\d+$/.test(last)) return `${words[0][0]}${last}`.toUpperCase()
  if (words.length > 1) return `${words[0][0]}${words[1][0]}`.toUpperCase()
  return words[0].slice(0, 2).replace(/^./, (c) => c.toUpperCase())
}

const SIDE_COLOUR = { pc: '#4fc3f7', ally: '#81c784', foe: '#e57373' } as const
const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function tokenIcon(f: MapFighter, px: number, picked: boolean) {
  const size = Math.max(22, Math.round(px))
  // Only the three sides: anything else (from a backup or another device) goes as a foe, never into the HTML (SEC-1).
  const side = f.side === 'pc' || f.side === 'ally' ? f.side : 'foe'
  return L.divIcon({
    className: '',
    html: `<div class="map-fighter side-${side}${f.active ? ' active' : ''}${f.down ? ' down' : ''}${picked ? ' picked' : ''}" style="--c:${SIDE_COLOUR[side]};width:${size}px;height:${size}px;font-size:${Math.max(10, Math.round(size * 0.36))}px"><span>${escape(initials(f.name))}</span></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  })
}

/** The fighters' tokens, a square across at any zoom, with their names on hover; the GM can drag them. */
export function FightersLayer({
  fighters,
  square,
  onMove,
  onPick,
  picked,
}: {
  fighters: MapFighter[]
  /** A token's width in map pixels. */
  square: number
  /** The GM's: a token dragged to a new spot. */
  onMove?: (id: string, at: [number, number]) => void
  /** The GM's: a token clicked. */
  onPick?: (id: string) => void
  picked?: string
}) {
  const [zoom, setZoom] = useState<number>()
  const map = useMapEvents({ zoomend: () => setZoom(map.getZoom()) })
  // Map pixels to screen pixels: Leaflet's simple maps double with each zoom step.
  const scale = 2 ** (zoom ?? map.getZoom())
  return (
    <>
      {fighters.map((f) => (
        <Marker
          key={`${f.id}-${f.at.join(',')}`}
          position={f.at}
          icon={tokenIcon(f, square * scale, picked === f.id)}
          title={f.name}
          alt={f.name}
          keyboard={false}
          zIndexOffset={f.active ? 1000 : 0}
          draggable={!!onMove}
          eventHandlers={{
            click: (e) => {
              if (!onPick) return
              L.DomEvent.stopPropagation(e)
              onPick(f.id)
            },
            dragend: (e) => {
              const ll = (e.target as L.Marker).getLatLng()
              onMove?.(f.id, [ll.lat, ll.lng])
            },
          }}
        >
          <Tooltip direction="top" offset={[0, -Math.max(11, (square * scale) / 2)]}>
            {f.name}
            {f.active ? ' · their turn' : ''}
          </Tooltip>
        </Marker>
      ))}
    </>
  )
}
