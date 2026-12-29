/**
 * The cover on a player's own phone in Each their own (src/ownView.ts): the ground other characters
 * saw that their own didn't, as dark as the fog, laid over the players' picture and the pieces heard
 * live, under the table's marks, the squares' lines and the tokens (LiveMapView). One small picture,
 * made again only when the cover changes: the covered squares or hexes filled, each a hair over its own
 * edge. Laid edge to edge with the fog in the players' picture, a pale line showed between the two, and
 * so the outline of what others had seen (MAPSPLAY-22).
 */
import { useEffect, useMemo, useState } from 'react'
import { ImageOverlay, Pane } from 'react-leaflet'
import { FOG_COLOR } from './fog'
import { coverBounds, coveredHexes, type Cover } from './ownView'
import './ownView.css'

/** The longest side of a hex map's cover picture. */
const HEX_MOST = 1024
/** On a map with squares: the picture's pixels to a square (fewer on a very big map), and the longest side they may add up to. */
const SQUARE_FINE = 16
const SQUARES_MOST = 2048

/** The cover as a picture (a data: address), for the box coverBounds gives. */
function coverPicture(cover: Cover, width: number): string {
  const { lat, mask } = cover
  const canvas = document.createElement('canvas')
  if (lat.k === 'g') {
    const cols = lat.c1 - lat.c0 + 1
    const rows = lat.r1 - lat.r0 + 1
    const fine = Math.max(1, Math.min(SQUARE_FINE, Math.floor(SQUARES_MOST / Math.max(cols, rows))))
    // (a pixel over the edge on every side; none where a square is a single pixel, which would cover its neighbours whole)
    const over = fine >= 4 ? 1 : 0
    canvas.width = cols * fine
    canvas.height = rows * fine
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = FOG_COLOR
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        // (a run of squares along the row in one piece)
        const from = c
        while (c < cols && mask[r * cols + c] === 1) c++
        if (c > from) ctx.fillRect(from * fine - over, r * fine - over, (c - from) * fine + 2 * over, fine + 2 * over)
      }
  } else {
    const scale = Math.min(1, HEX_MOST / Math.max(width, lat.h, 1))
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(lat.h * scale))
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = FOG_COLOR
    // (all in one path, so hexes side by side leave no seam)
    ctx.beginPath()
    for (const hex of coveredHexes(lat, mask)) {
      hex.forEach(([x, y], i) => (i ? ctx.lineTo(x * scale, y * scale) : ctx.moveTo(x * scale, y * scale)))
      ctx.closePath()
    }
    ctx.fill()
    ctx.strokeStyle = FOG_COLOR
    ctx.lineWidth = 2
    ctx.stroke()
  }
  return canvas.toDataURL('image/png')
}

/**
 * A picture (with where it is laid) once the browser has it decoded, the one before meanwhile: handed to
 * the overlay's own img only then, it is drawn in the same frame (a decoded picture is put in place at
 * once), so the ground under a cover never shows for a frame while a new cover takes the old one's place.
 */
function useDecoded<T extends { url: string }>(want: T): T {
  const [ready, setReady] = useState(want)
  useEffect(() => {
    if (want === ready) return
    let gone = false
    const img = new Image()
    img.src = want.url
    // (a picture that can't be decoded is handed on all the same: as before)
    void img
      .decode()
      .catch(() => {})
      .then(() => !gone && setReady(want))
    return () => {
      gone = true
    }
  }, [want, ready])
  return ready
}

/** The cover, in a pane of its own just over the picture (the squares' lines and the table's spell shapes go over it: see LiveMapView). */
export function OwnCover({ cover, width }: { cover: Cover; width: number }) {
  const want = useMemo(() => ({ url: coverPicture(cover, width), bounds: coverBounds(cover.lat, width) }), [cover, width])
  const { url, bounds } = useDecoded(want)
  return (
    <Pane name="own-cover" style={{ zIndex: 401, pointerEvents: 'none' }}>
      <ImageOverlay url={url} bounds={bounds} className="own-cover" interactive={false} />
    </Pane>
  )
}
