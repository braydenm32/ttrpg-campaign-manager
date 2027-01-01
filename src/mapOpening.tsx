import L from 'leaflet'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { useMap, useMapEvents } from 'react-leaflet'

/** Where the map was looking last time, for this tab: Back to a map comes back to the same spot. */
const viewKey = (mapId: string) => `atlas.mapView.${mapId}`
type View = { lat: number; lng: number; zoom: number }

/** A phone held upright: only there does a map open filling its box. A tablet has room for the whole of it. */
const PHONE_WIDTH = 600
/** A picture wider than this for its height opens whole on a phone too: filled, less than a third of it would show (MAPSBUILD-26). */
const VERY_WIDE = 2

const wholeView = (map: L.Map, bounds: L.LatLngBounds): View => ({ lat: bounds.getCenter().lat, lng: bounds.getCenter().lng, zoom: map.getBoundsZoom(bounds) })

/**
 * Where a map looks as it opens: the whole of it, on every screen but a phone's. On a phone held upright
 * a wide map fills the height instead of sitting in a strip with empty space above and below, centred on
 * the party when it is on the map (and the whole map when the party doesn't fit that way), so no one is
 * cut off at the edge. It goes only by the box and the picture, so the same map opens the same every time.
 */
export function openingView(map: L.Map, bounds: L.LatLngBounds, party: [number, number][]): View {
  const size = map.getSize()
  const high = bounds.getNorth() - bounds.getSouth()
  const wide = (bounds.getEast() - bounds.getWest()) / Math.max(1, high)
  const whole = wholeView(map, bounds)
  if (size.x > PHONE_WIDTH || wide > VERY_WIDE || size.y / Math.max(1, size.x) <= 1.25 / wide) return whole
  const zoom = map.getBoundsZoom(bounds, true)
  if (!party.length) return { ...whole, zoom }
  // how much of the map's width the screen holds at that zoom, less room for a token at each side
  const across = size.x / map.options.crs!.scale(zoom)
  const box = L.latLngBounds(party)
  if (box.getEast() - box.getWest() > across - 2 * Math.min(across / 4, 60)) return whole
  const half = across / 2
  return { lat: whole.lat, lng: Math.min(Math.max(box.getCenter().lng, bounds.getWest() + half), bounds.getEast() - half), zoom }
}

/**
 * How the map opens, and how it keeps up with its box. It opens where it was last time in this tab (Back
 * lands on the same spot), else as `openingView` says. The pins (`party` is undefined until they are read)
 * and the screen's own bars arrive in any order: whatever comes last, a map nobody has moved ends up the
 * same, because each change of its box fits it again by the same sum.
 *
 * The side panel, a tool's bar and the time bar change the map's size; Leaflet needs telling or clicks
 * land in the wrong place. The map stays where it is on the screen as a panel opens or closes beside
 * it (the panel takes the map's edge), and as a tool's bar comes or goes above it (the bar takes its
 * top edge, MAPSPLAY-26), so nothing jumps from under the pointer. When other room is taken
 * off its height (the time bar), a map still showing as it opened is fitted again into the room left, so
 * its foot isn't cut off; one that was dragged or zoomed stays put, and so does any map while a pin or a
 * token is picked (`picked`: that was a click on the map itself).
 */
export function MapOpens({ mapId, bounds, party, picked, tool }: { mapId: string; bounds: L.LatLngBounds; party?: [number, number][]; picked: boolean; /** A tool with a bar of its own above the map is in hand. */ tool: boolean }) {
  const map = useMap()
  // How it was last fitted by the app: as it opens, or whole (its “Whole map” button). Nothing once the person has moved it.
  const fitted = useRef<{ whole: boolean; view: View }>(undefined)
  const pins = useRef(party)
  const steadying = useRef(false)
  const opened = useRef(false)
  const fit = (whole: boolean) => {
    const view = whole ? wholeView(map, bounds) : openingView(map, bounds, pins.current ?? [])
    fitted.current = { whole, view }
    map.setView([view.lat, view.lng], view.zoom, { animate: false })
  }
  const now = useRef(fit)
  useLayoutEffect(() => {
    now.current = fit
  })
  // (what the map was fitted to is still what shows: a wheel or a pinch changes how near it is)
  const asFitted = () => !!fitted.current && Math.abs(map.getZoom() - fitted.current.view.zoom) < 0.01
  useEffect(() => {
    if (opened.current || !party) return
    opened.current = true
    pins.current = party
    map.invalidateSize({ pan: false })
    let saved: View | undefined
    try {
      saved = JSON.parse(sessionStorage.getItem(viewKey(mapId)) ?? 'null') ?? undefined
    } catch {
      // Storage blocked: open as new.
    }
    // (one far smaller than the whole map was kept by an older version as the map left the page: not a view anyone chose)
    if (saved && !(saved.zoom >= map.getBoundsZoom(bounds) - 2)) saved = undefined
    if (saved) {
      fitted.current = undefined
      map.setView([saved.lat, saved.lng], saved.zoom, { animate: false })
    } else now.current(false)
    // Once, as the map opens and its pins are read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [party])
  useMapEvents({
    dragstart: () => {
      fitted.current = undefined
    },
    moveend: () => {
      // Kept only once it is open, and only a view someone chose: one the app fitted before the pins were
      // read came back as "last time" a moment later, and the same map opened now whole, now filled.
      const { x, y } = map.getSize()
      if (!opened.current || steadying.current || !x || !y) return
      const c = map.getCenter()
      const f = fitted.current
      const same = f && !f.whole && asFitted() && Math.hypot(c.lat - f.view.lat, c.lng - f.view.lng) * map.options.crs!.scale(f.view.zoom) < 2
      try {
        if (same) sessionStorage.removeItem(viewKey(mapId))
        else sessionStorage.setItem(viewKey(mapId), JSON.stringify({ lat: c.lat, lng: c.lng, zoom: map.getZoom() }))
      } catch {
        // Not remembered this time.
      }
    },
  })
  // (“Whole map”, src/wholeMap.tsx, has just brought all of it into view: it keeps up with its box again)
  useEffect(() => {
    const whole = () => {
      const c = map.getCenter()
      fitted.current = { whole: true, view: { lat: c.lat, lng: c.lng, zoom: map.getZoom() } }
    }
    map.on('wholemap', whole)
    return () => void map.off('wholemap', whole)
  }, [map])
  // (a layout effect: the pick has to be known before the size change it comes with is seen; and just
  // after it too, since the bar closing as the pick is let go is the same click on the map)
  const pickedNow = useRef(picked)
  const pickedBefore = useRef(picked)
  useLayoutEffect(() => {
    pickedBefore.current = pickedNow.current
    pickedNow.current = picked
  }, [picked])
  const toolNow = useRef(tool)
  useLayoutEffect(() => {
    toolNow.current = tool
  })
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return
    let top = map.getContainer().getBoundingClientRect().top
    let hadTool = toolNow.current
    // (Leaflet moves by whole pixels: the part of one left over is owed to the next bar, or the map creeps)
    let owed = 0
    const told = () => {
      // (as the map leaves the page its box closes down to nothing: fitted to that, it came back as a speck, MAPSBUILD-1)
      const box = map.getContainer()
      if (!box.isConnected || !box.clientWidth || !box.clientHeight) return
      // (told of its new size, Leaflet sets off gliding back inside the map's edges, reckoned from where it
      // stood before the steadying below: the glide went on after it and left the map elsewhere)
      const edges = map.options.maxBounds
      map.setMaxBounds(undefined)
      try {
        steady()
      } finally {
        if (edges) map.setMaxBounds(edges)
      }
    }
    const steady = () => {
      const box = map.getContainer()
      // (until it's told, the map still reckons with its old size)
      const was = map.getSize()
      const mine = asFitted()
      map.invalidateSize({ pan: false })
      const is = map.getSize()
      const down = box.getBoundingClientRect().top - top
      const byTool = hadTool || toolNow.current
      top += down
      hadTool = toolNow.current
      if (is.equals(was)) return
      // still opening: whatever it is now, it is fitted once the pins are read
      if (!opened.current) return void map.fitBounds(bounds, { animate: false })
      const onMap = pickedNow.current || pickedBefore.current
      pickedBefore.current = pickedNow.current
      // (a tool that brings a panel beside the map too, as Tokens does: a map still as it opened is fitted into
      // the room left, or half the tokens lie under the list of them)
      const panel = mine && !onMap && is.x !== was.x
      if (byTool && down && !panel) {
        // (not a view anyone chose, so it isn't kept as "last time": the bar goes, and the map is back)
        steadying.current = true
        const by = Math.round(down + owed)
        owed += down - by
        map.panBy([0, by], { animate: false })
        steadying.current = false
        return
      }
      if (mine && !onMap && is.y !== was.y) now.current(fitted.current!.whole)
    }
    const watch = new ResizeObserver(told)
    watch.observe(map.getContainer())
    return () => watch.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map])
  return null
}
