/**
 * The cover on a player's own phone in Each their own (src/ownView.ts): the ground other characters
 * saw that their own didn't, as dark as the fog, laid over the players' picture and the pieces heard
 * live, under the table's marks, the squares' lines and the tokens (LiveMapView). One small picture,
 * made again only when the cover changes: a pixel a cell on a map with squares (drawn sharp), the
 * covered hexes filled on one with hexes.
 */
import { useEffect, useMemo, useState } from 'react'
import { ImageOverlay, Pane } from 'react-leaflet'
import { FOG_COLOR } from './fog'
import { coverBounds, coveredHexes, type Cover } from './ownView'
import './ownView.css'

/** The longest side of a hex map's cover picture. */
const HEX_MOST = 1024

/** A colour code's red, green and blue. */
const rgbOf = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))

/** The cover as a picture (a data: address), for the box coverBounds gives. */
function coverPicture(cover: Cover, width: number): string {
  const { lat, mask } = cover
  const canvas = document.createElement('canvas')
  if (lat.k === 'g') {
    const cols = lat.c1 - lat.c0 + 1
    const rows = lat.r1 - lat.r0 + 1
    canvas.width = cols
    canvas.height = rows
    const ctx = canvas.getContext('2d')!
    const img = ctx.createImageData(cols, rows)
    const [r, g, b] = rgbOf(FOG_COLOR)
    for (let i = 0; i < mask.length; i++) {
      if (mask[i] !== 1) continue
      img.data[4 * i] = r
      img.data[4 * i + 1] = g
      img.data[4 * i + 2] = b
      img.data[4 * i + 3] = 255
    }
    ctx.putImageData(img, 0, 0)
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
