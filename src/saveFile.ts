/**
 * Saving a file the app made (a backup, a map picture, a book, a spreadsheet…).
 *
 * In a browser that is a download: a link to the file, clicked. The desktop and phone apps are a web
 * page inside the computer's or phone's own web view, and a web view quietly ignores a download
 * (on a Mac nothing at all happens), so there the app asks where to save it, the way any program
 * does, and writes it there itself (the dialog and file plugins in src-tauri).
 */

/** Whether the app is running as the desktop or phone app rather than in a browser. */
export const inApp = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

/** The ending of a file's name ("zip" for "Atlas-2026-12-10.warded-atlas.zip"), for the save dialog's list of kinds. */
const endingOf = (name: string) => /\.([a-z0-9]{1,8})$/i.exec(name)?.[1]?.toLowerCase()

/** The name a file system takes: no characters any of them refuse, and never empty. */
export const fileSafe = (name: string, fallback = 'file') => name.replace(/\p{Cc}+/gu, '').replace(/[\\/:*?"<>|]+/g, '-').trim() || fallback

/**
 * Saves a file. Resolves true once it is saved (in a browser: once it is handed over, which is all a
 * page can know) and false when the person closed the app's save dialog without saving.
 */
export async function saveFile(file: Blob, name: string): Promise<boolean> {
  const safe = fileSafe(name)
  if (inApp()) return saveInApp(file, safe)
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = safe
  // In the page while it's clicked: some browsers ignore a click on a link that isn't.
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Long enough for a big file to be handed over before its link goes.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return true
}

/**
 * How much of a file goes to an Android phone's app at a time. Android's web view hands bytes to the
 * app as text (a list of numbers), many times their size, so a big backup in one go could run the
 * phone out of memory; a computer's hands them over as they are, in one go.
 */
const PHONE_PIECE = 512 * 1024
const onAndroid = () => /android/i.test(navigator.userAgent)

async function saveInApp(file: Blob, name: string) {
  const [{ save }, { writeFile, open }] = await Promise.all([import('@tauri-apps/plugin-dialog'), import('@tauri-apps/plugin-fs')])
  const ending = endingOf(name)
  let path: string | null
  try {
    path = await save({ defaultPath: name, filters: ending ? [{ name: `.${ending} file`, extensions: [ending] }] : undefined })
  } catch (err) {
    // A phone says "cancelled" by refusing rather than by answering with nothing.
    if (/cancel/i.test(String((err as Error)?.message ?? err))) return false
    throw err
  }
  if (!path) return false
  if (!onAndroid()) {
    await writeFile(path, new Uint8Array(await file.arrayBuffer()))
    return true
  }
  const out = await open(path, { write: true, create: true, truncate: true })
  try {
    for (let at = 0; at < file.size; at += PHONE_PIECE) await out.write(new Uint8Array(await file.slice(at, at + PHONE_PIECE).arrayBuffer()))
  } finally {
    await out.close()
  }
  return true
}

/**
 * For a link that downloads a file (`<a href={url} download={name}>`): in the app, a click saves it
 * through saveFile instead, since the app's web view would ignore the link.
 */
export function saveOnClick(getFile: () => Blob | Promise<Blob | undefined> | undefined, name: string) {
  return (ev: { preventDefault: () => void }) => {
    if (!inApp()) return
    ev.preventDefault()
    void (async () => {
      const file = await getFile()
      if (file) await saveFile(file, name)
    })().catch((err) => console.warn('Saving the file', err))
  }
}
