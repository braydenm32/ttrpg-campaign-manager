/**
 * How every picture the app draws for itself is kept: the drawn maps (src/mapArt/classic.ts) and the
 * example worlds' covers, crests, items and handouts (src/example/art). On its own so that the
 * examples' pictures don't have to fetch the map drawing for it.
 */

/** Whether any of a picture is see-through (a silhouette's edges are): JPEG would paint that black. */
function seeThrough(canvas: HTMLCanvasElement) {
  const px = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data
  if (px) for (let i = 3; i < px.length; i += 4) if (px[i] < 255) return true
  return false
}

/** Save the picture: WebP where the browser can make it, JPEG otherwise (PNG would be huge: the examples' 53 drawings were 29.5 MB as PNG and are about 2 MB like this). With `clear`, one that is see-through stays a PNG there instead. */
export async function classicBlob(canvas: HTMLCanvasElement, clear = false): Promise<Blob> {
  const as = (type: string, q?: number) => new Promise<Blob | null>((res) => canvas.toBlob(res, type, q))
  const webp = await as('image/webp', 0.9)
  if (webp && webp.type === 'image/webp') return webp
  if (clear && seeThrough(canvas)) {
    const png = await as('image/png')
    if (png) return png
  }
  const jpg = await as('image/jpeg', 0.92)
  if (jpg) return jpg
  throw new Error('Could not save the map picture')
}
