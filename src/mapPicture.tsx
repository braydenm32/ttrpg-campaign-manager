import type L from 'leaflet'
import { useEffect, useMemo, useState } from 'react'
import { ImageOverlay, useMap } from 'react-leaflet'
import type { Asset } from './db'
import { makeSmall, wantsSmall } from './makeSmallPicture'
import { markOf, openSmallPictures, readSmall } from './smallPictures'

openSmallPictures()

/** How long the box of small copies may take to answer before the full picture is drawn as if there were none. */
const ANSWER_WITHIN = 400
/** A map that has been still this long may be given the moment's stop that writing a copy takes. */
const STILL = 1200
/** The small copy looks soft once it is drawn this much larger than one of its dots to one of the screen's, and sharp enough again below the second. */
const SOFT = 1.1
const SHARP = 0.8

interface Small {
  url: string
  width: number
}

/** This device's small copy of a picture: undefined while it is being looked for, null when there is none (or none any more). `turn`: look again. */
function useSmall(file: Asset | undefined, turn: number): Small | null | undefined {
  const mark = file && markOf(file)
  const [found, setFound] = useState<{ mark: string; small: Small | null }>()
  useEffect(() => {
    if (!file || !mark) return
    let gone = false
    let url: string | undefined
    const say = (small: Small | null) => !gone && setFound({ mark, small })
    const late = setTimeout(() => say(null), ANSWER_WITHIN)
    void readSmall(file).then((copy) => {
      clearTimeout(late)
      if (gone) return
      if (copy) url = URL.createObjectURL(copy.blob)
      say(copy && url ? { url, width: copy.width } : null)
    })
    return () => {
      gone = true
      clearTimeout(late)
      // (it may still be on the screen until the next picture is ready)
      if (url) setTimeout(() => URL.revokeObjectURL(url!), 3000)
    }
    // By which picture it is, not which reading of its row.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mark, turn])
  return !file ? null : found?.mark === mark ? found?.small : undefined
}

/** Settles once nobody has moved or zoomed the map for a moment (at once when it has left the page). */
const mapStill = (map: L.Map) =>
  new Promise<void>((done) => {
    let timer = setTimeout(end, STILL)
    function end() {
      map.off('move zoom zoomanim', again)
      done()
    }
    function again() {
      clearTimeout(timer)
      timer = setTimeout(end, STILL)
    }
    map.on('move zoom zoomanim', again)
  })

/**
 * A map's own picture, on every map screen (the GM's, a player's, one shown live). A very large one is drawn
 * from the small copy this device keeps of it (src/smallPictures.ts) for as long as that looks as sharp,
 * and from the picture itself once someone zooms in further: that one is laid over the copy, which stays
 * under it, so nothing blinks or moves while it is being opened, and it is let go again on the way out. The
 * first time such a picture is opened it is drawn whole, as any other is, and its copy made meanwhile.
 *
 * `file`: the picture's row, which `url` is of. A picture of an ordinary size is drawn from `url` alone.
 */
export function MapPicture({ file, url, bounds, alt = '', className }: { file?: Asset; url: string; bounds: L.LatLngBounds; alt?: string; className?: string }) {
  const map = useMap()
  const [turn, setTurn] = useState(0)
  const kept = useSmall(file, turn)
  // (one the browser can't open any more counts as none, and is made again)
  const [broken, setBroken] = useState<string>()
  const small = kept && kept.url === broken ? null : kept
  const [soft, setSoft] = useState(false)
  // What the browser has opened: the small copy, and the picture itself, by their addresses.
  const [smallUp, setSmallUp] = useState<string>()
  const [fullUp, setFullUp] = useState<{ url?: string; large: boolean }>()
  // The copy before, on the screen until what comes after it is open (another day's picture, a picture changed).
  const [last, setLast] = useState<Small>()
  const opened = fullUp?.url === url
  if (small ? small !== last : opened && last) setLast(small ?? undefined)
  const under = small ?? (opened ? undefined : last)
  // The picture itself: where there is no copy, where the copy would look soft, and until the copy is open.
  const [full, setFull] = useState(false)
  const wantsFull = small === undefined ? full : small === null || soft || (full && smallUp !== small.url)
  if (wantsFull !== full) setFull(wantsFull)

  // Whether the copy would look soft, asked each time the map comes to rest at another size.
  const width = small?.width
  const wide = bounds.getEast() - bounds.getWest()
  useEffect(() => {
    if (!width) return setSoft(false)
    let timer: ReturnType<typeof setTimeout> | undefined
    const drawn = (zoom: number) => (map.options.crs!.scale(zoom) * wide * Math.min(2, window.devicePixelRatio || 1)) / width
    const look = () => {
      clearTimeout(timer)
      // (a phone's three dots to the point can't be told from two)
      const now = drawn(map.getZoom())
      if (now <= SHARP) setSoft(false)
      // (passing through on the way further in or out opens nothing)
      else if (now > SOFT) timer = setTimeout(() => setSoft(true), 150)
    }
    // On the way out the picture itself goes as the move begins: opening it again at every size between is what made the map stand still.
    const leaving = (zoom: number) => {
      if (drawn(zoom) > SHARP) return
      clearTimeout(timer)
      setSoft(false)
    }
    const stepping = (e: L.ZoomAnimEvent) => leaving(e.zoom)
    const pinching = () => leaving(map.getZoom())
    look()
    map.on('zoomend resize', look)
    map.on('zoomanim', stepping)
    map.on('zoom', pinching)
    return () => {
      clearTimeout(timer)
      map.off('zoomend resize', look)
      map.off('zoomanim', stepping)
      map.off('zoom', pinching)
    }
  }, [map, width, wide])

  const smallReady = useMemo(
    () => ({
      load: (e: L.LeafletEvent) => {
        const img = (e.target as L.ImageOverlay).getElement()
        const at = img?.src
        // (opened, and not only read: the picture itself is taken away on this word)
        void img?.decode().catch(() => {}).then(() => setSmallUp(at))
      },
      error: (e: L.LeafletEvent) => setBroken((e.target as L.ImageOverlay).getElement()?.src),
    }),
    [],
  )
  const fullReady = useMemo(
    () => ({
      load: (e: L.LeafletEvent) => {
        const img = (e.target as L.ImageOverlay).getElement()
        setFullUp({ url: img?.src, large: !!img && wantsSmall(img.naturalWidth, img.naturalHeight) })
      },
    }),
    [],
  )

  // No copy of a very large one yet: made once the picture is up and nobody is moving the map, and drawn from then on.
  const toMake = small === null && opened && fullUp.large && file ? markOf(file) : undefined
  useEffect(() => {
    if (!toMake || !file) return
    let gone = false
    void mapStill(map).then(async () => {
      if (!gone && (await makeSmall(file, () => mapStill(map))) && !gone) setTurn((n) => n + 1)
    })
    return () => {
      gone = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toMake, map])

  return (
    <>
      {under && <ImageOverlay key="small" url={under.url} bounds={bounds} zIndex={0} alt={full ? '' : alt} className={className} eventHandlers={smallReady} />}
      {full && <ImageOverlay key="full" url={url} bounds={bounds} alt={alt} className={className} eventHandlers={fullReady} />}
    </>
  )
}
