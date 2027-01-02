import { liveQuery } from 'dexie'
import { db } from './db'
import { copyTail, idHere } from './paths'
import { askIfPicturesKept } from './pictures'

/**
 * Shows a picture that stands in a page's text (`![](asset:<id>)`), as soon as this device has its file.
 *
 * The text names it by the GM's own id, everywhere: the server sends a page's words as they were written.
 * A player's copy and a reader's copy keep every file under that id with the copy's own tail (`copyTail`,
 * as every other id of the copy), so that is the id looked for there, and never the bare one: on a device
 * that has both the GM's world and a copy of it, the bare id is the GM's own file, which the server may be
 * keeping from this reader (docs/notes/visibility.md). What a copy holds at all is the server's to say.
 *
 * It waits for the file: a copy opens before its pictures have come down. Returns what stops it.
 */
export function showTextPicture(img: HTMLImageElement, id: string, worldId: string): () => void {
  const words = img.alt
  let url: string | undefined
  let shown = ''
  const sub = liveQuery(async () => {
    try {
      const tail = copyTail((await db.worlds.get(worldId))?.shared)
      const file = await db.assets.get(idHere(id, tail))
      return !tail || file?.worldId === worldId ? file : undefined
    } catch {
      void askIfPicturesKept()
      return undefined
    }
  }).subscribe({
    next: (file) => {
      const now = file ? `${file.size} ${file.updatedAt ?? ''}` : ''
      if (file && now === shown) return
      if (url) URL.revokeObjectURL(url)
      url = file && URL.createObjectURL(file.blob)
      shown = now
      if (url) img.src = url
      else img.removeAttribute('src')
      img.alt = file ? words : words ? `${words} (picture not on this device yet)` : 'Picture not on this device yet'
    },
    error: () => {},
  })
  return () => {
    sub.unsubscribe()
    if (url) URL.revokeObjectURL(url)
  }
}
