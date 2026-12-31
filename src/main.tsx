import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './polish.css'
import './phone.css'
import './textSize.css'
import App from './App.tsx'
import { keepData, startAppUpdates, startOffline } from './appUpdate'
import { startAppShell } from './appShell'
import { watchSystemTheme } from './theme'
import { watchDeviceChoices } from './deviceChoices'
import { startPaths, upgradeHashLink } from './paths'
import { db, settleDbVersion } from './db'
import { watchStart } from './startNote'
import { loadHelpText } from './help'

watchSystemTheme()
watchDeviceChoices()

// An old "#/" link is turned into a plain address, and world names are loaded for short addresses.
async function boot() {
  // If the saved worlds can't be opened yet, the opening page says why (see startNote.ts).
  const started = watchStart()
  // Which version this device's database is: decided before anything reads it (see db.ts, version 11).
  await settleDbVersion()
  upgradeHashLink()
  // The browser refusing to open the saved worlds is said, and the app is not started over nothing
  // (it would say there are no worlds: DATASAFE-3). One more go first: a refusal can be a passing one.
  const opened = await startPaths().then(
    () => true,
    () =>
      new Promise<void>((wait) => setTimeout(wait, 400))
        .then(() => db.open())
        .then(startPaths)
        .then(
          () => true,
          (err: unknown) => (started.failed(err), false),
        ),
  )
  if (!opened) return
  started()
  // The desktop and phone app: links to other sites open in the browser (see appShell.ts).
  startAppShell()
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
  startOffline()
  startAppUpdates()
  keepData()
  // The help tips' words aren't needed to draw the first screen: fetched once the browser has a quiet moment.
  const later = () => void loadHelpText()
  if ('requestIdleCallback' in window) requestIdleCallback(later, { timeout: 3000 })
  else setTimeout(later, 800)
}
void boot()
