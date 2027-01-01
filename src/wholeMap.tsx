import { FrameCorners } from '@phosphor-icons/react'
import type L from 'leaflet'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useMap } from 'react-leaflet'
import { Ico } from './icons'

/**
 * “Whole map” (the owner's 7.1a, JOURNEYS-23, MAPSPLAY-15): the third button of a map's + and −, on every
 * map screen (the GM's, a player's phone, the touch table screen's card), which brings all of the map back
 * into view. A map told so is as good as just opened: it is fitted again when its box changes size, until
 * it is dragged or zoomed again (the 'wholemap' event, heard by ResizeWatcher in src/pages/MapView.tsx and
 * Fit in src/liveMapView.tsx).
 */
export const WHOLE_MAP = 'Whole map'

/** Brings all of the map into view. */
export function showWholeMap(map: L.Map, bounds: L.LatLngBoundsExpression) {
  map.fitBounds(bounds, { animate: false, padding: [0, 0] })
  map.fire('wholemap')
}

/** The button itself, put under + and −, so it looks and grows as they do. Drawn inside the map, after its zoom buttons. */
export function WholeMapButton({ bounds }: { bounds: L.LatLngBounds }) {
  const map = useMap()
  const [at, setAt] = useState<HTMLAnchorElement>()
  useEffect(() => {
    const bar = map.getContainer().querySelector('.leaflet-control-zoom')
    if (!bar) return
    const a = document.createElement('a')
    a.href = '#'
    a.className = 'map-whole'
    a.title = 'Whole map: bring all of it into view'
    a.setAttribute('role', 'button')
    a.setAttribute('aria-label', WHOLE_MAP)
    const press = (e: Event) => {
      e.preventDefault()
      e.stopPropagation()
      showWholeMap(map, bounds)
    }
    a.addEventListener('click', press)
    bar.appendChild(a)
    // (its icon is drawn by React, inside it)
    setAt(a)
    return () => {
      a.removeEventListener('click', press)
      a.remove()
    }
  }, [map, bounds])
  return at ? createPortal(<Ico as={FrameCorners} />, at) : null
}
