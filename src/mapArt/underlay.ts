/**
 * The uploaded pictures maps are drawn on (Drawing.underlay), decoded and kept in memory by file id.
 * A map is drawn in one go (renderClassic), so its picture has to be loaded first: ensurePackArt
 * does that with the pack pieces. Pictures of maps can be big, so only the last few are kept.
 */
type Picture = ImageBitmap | HTMLImageElement

const pictures = new Map<string, Picture>()
const KEEP = 3

/** The picture under a map, if it's been loaded on this device. */
export const underlayPicture = (id: string) => pictures.get(id)

async function decode(blob: Blob): Promise<Picture> {
  if (typeof createImageBitmap === 'function') return createImageBitmap(blob)
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return img
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Decodes a map's picture and keeps it (false if it couldn't be read: a broken or unsupported file). */
export async function loadUnderlay(id: string, blob: Blob): Promise<boolean> {
  if (pictures.has(id)) return true
  try {
    const pic = await decode(blob)
    pictures.set(id, pic)
    while (pictures.size > KEEP) {
      const [oldest] = pictures.keys()
      const old = pictures.get(oldest)
      if (old && 'close' in old) old.close()
      pictures.delete(oldest)
    }
    return true
  } catch (err) {
    console.warn('Could not read the picture under a map', err)
    return false
  }
}

/** Forget a picture (its file changed). */
export const forgetUnderlay = (id: string) => {
  const old = pictures.get(id)
  if (old && 'close' in old) old.close()
  pictures.delete(id)
}
