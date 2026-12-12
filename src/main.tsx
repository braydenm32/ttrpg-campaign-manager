import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './polish.css'
import './phone.css'
import App from './App.tsx'
import { keepData, startAppUpdates, startOffline } from './appUpdate'
import { startAppShell } from './appShell'
import { watchSystemTheme } from './theme'
import { startPaths, upgradeHashLink } from './paths'
import { settleDbVersion } from './db'
import { watchStart } from './startNote'

watchSystemTheme()

// An old "#/" link is turned into a plain address, and world names are loaded for short addresses.
async function boot() {
  // If the saved worlds can't be opened yet, the opening page says why (see startNote.ts).
  const started = watchStart()
  // Which version this device's database is: decided before anything reads it (see db.ts, version 11).
  await settleDbVersion()
  upgradeHashLink()
  await startPaths().catch(() => {})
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
}
void boot()
