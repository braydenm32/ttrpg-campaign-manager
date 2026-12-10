import { useSyncExternalStore } from 'react'
import { db } from './db'
import { Ico } from './icons'
import { Sparkle } from '@phosphor-icons/react'
import { inApp } from './saveFile'
import { Help } from './help'

/**
 * Keeping the app safe on this device:
 *  - A new version of the web app waits until you choose to reload, instead of reloading by itself
 *    (which could cut off a recording or an edit in the middle of a session).
 *  - The browser is asked to keep this site's data, so it isn't cleared to save space (Safari, for
 *    one, clears sites you haven't opened for a week unless asked).
 *  - The desktop app has its pages built in, so it updates itself instead: it looks for a newer
 *    version on GitHub (the Desktop workflow publishes them), fetches it quietly, and offers to
 *    restart into it. The phone app says when a newer one is out, with a link to it.
 */

let reload: (() => void) | undefined
/** A newer desktop or phone app: what it is, and what the button does. */
let appUpdate: { version: string; action: 'restart' | 'download'; run: () => Promise<void> } | undefined
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((l) => l())
const updateStore = {
  get: () => (reload ? 'web' : appUpdate ? appUpdate.version : ''),
  subscribe: (l: () => void) => {
    listeners.add(l)
    return () => listeners.delete(l)
  },
}

/** Registers the offline worker for the web version. The desktop app bundles its files, so it doesn't need this. */
export function startOffline() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || '__TAURI_INTERNALS__' in window) return
  import('virtual:pwa-register').then(({ registerSW }) => {
    const update = registerSW({
      immediate: true,
      onNeedRefresh: () => {
        reload = () => update(true)
        changed()
      },
    })
  })
}

/** The releases the Desktop workflow publishes (.github/workflows/desktop.yml). */
const RELEASES = 'https://api.github.com/repos/braydenm32/ttrpg-campaign-manager/releases/latest'
/** How often an app left open looks again. */
const LOOK_EVERY = 6 * 60 * 60_000
const onPhone = () => /android|iphone|ipad/i.test(navigator.userAgent)

/** "1.0.12" is newer than "1.0.9". */
export function newerVersion(a: string, b: string) {
  const parts = (v: string) => v.replace(/^v/, '').split(/[.+-]/).map((x) => Number.parseInt(x, 10) || 0)
  const [x, y] = [parts(a), parts(b)]
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0)
  return false
}

/** The desktop app: a newer version is fetched in the background, then a restart puts it in. */
async function lookOnDesktop() {
  const { check } = await import('@tauri-apps/plugin-updater')
  const update = await check()
  if (!update || appUpdate?.version === update.version) return
  await update.download()
  appUpdate = {
    version: update.version,
    action: 'restart',
    run: async () => {
      await update.install()
      const { relaunch } = await import('@tauri-apps/plugin-process')
      await relaunch()
    },
  }
  changed()
}

/** The phone app (installed from a download, not a store): says when a newer one is out, and links to it. */
async function lookOnPhone() {
  const res = await fetch(RELEASES, { headers: { Accept: 'application/vnd.github+json' } })
  if (!res.ok) return
  const latest = (await res.json()) as { tag_name?: string; html_url?: string; assets?: { name: string; browser_download_url: string }[] }
  const { getVersion } = await import('@tauri-apps/api/app')
  const version = latest.tag_name?.replace(/^v/, '') ?? ''
  if (!version || !newerVersion(version, await getVersion())) return
  const apk = latest.assets?.find((a) => /\.apk$/i.test(a.name))
  const link = apk?.browser_download_url ?? latest.html_url
  if (!link) return
  appUpdate = {
    version,
    action: 'download',
    run: async () => {
      const { openUrl } = await import('@tauri-apps/plugin-opener')
      await openUrl(link)
    },
  }
  changed()
}

/** Starts looking for a newer desktop or phone app (nothing in a browser: the offline worker does that). */
export function startAppUpdates() {
  if (!inApp() || !import.meta.env.PROD) return
  const look = () => (onPhone() ? lookOnPhone() : lookOnDesktop()).catch((err) => console.warn('Looking for a newer version of the app', err))
  // Not straight away: opening the app comes first.
  setTimeout(look, 20_000)
  setInterval(look, LOOK_EVERY)
}

/** Asks the browser to keep this site's data, once there's something worth keeping. */
export async function keepData() {
  try {
    if (!navigator.storage?.persist || (await navigator.storage.persisted())) return
    if ((await db.worlds.count()) > 0) await navigator.storage.persist()
  } catch {
    // Not supported here: the backup reminder still helps.
  }
}

// The first world made on this device is the moment to ask.
db.worlds.hook('creating', () => void setTimeout(keepData, 500))

/** Whether the browser has promised to keep this site's data (undefined while checking or unknown). */
export async function dataIsKept(): Promise<boolean | undefined> {
  try {
    return navigator.storage?.persisted ? await navigator.storage.persisted() : undefined
  } catch {
    return undefined
  }
}

/** "A new version is ready": shown until you reload. */
export function UpdateBanner() {
  const ready = useSyncExternalStore(updateStore.subscribe, updateStore.get)
  if (!ready) return null
  if (ready !== 'web' && appUpdate)
    return (
      <div className="update-banner" role="status">
        <span>
          <Ico as={Sparkle} /> Version {appUpdate.version} of the Warded Atlas app is {appUpdate.action === 'restart' ? 'ready' : 'out'}. <Help topic="appUpdates" />
        </span>
        <button className="small primary" onClick={() => void appUpdate?.run().catch((err) => console.warn('Updating the app', err))}>
          {appUpdate.action === 'restart' ? 'Restart now' : 'Get it'}
        </button>
        <span className="muted small">{appUpdate.action === 'restart' ? 'or carry on: it asks again next time you open the app.' : 'Install it over this one: your worlds stay.'}</span>
      </div>
    )
  return (
    <div className="update-banner" role="status">
      <span><Ico as={Sparkle} /> A new version of the Warded Atlas is ready.</span>
      <button className="small primary" onClick={() => reload?.()}>
        Reload now
      </button>
      <span className="muted small">or carry on: it updates next time you open the app.</span>
    </div>
  )
}
