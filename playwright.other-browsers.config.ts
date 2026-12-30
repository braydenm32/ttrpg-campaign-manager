import { defineConfig } from '@playwright/test'
import base from './playwright.config'
import type { Device } from './tests/lib/server'

/**
 * The small set in tests/smoke.spec.ts, in Safari's engine (WebKit) and Firefox's (CODE-11). GitHub runs
 * it on every pull request; `npm test` doesn't, as those two browsers have to be put in first:
 *
 *   npx playwright install webkit firefox
 *   npx playwright test -c playwright.other-browsers.config.ts
 */
export default defineConfig<{ device: Device }>({
  ...base,
  // Stops, and says what failed so far, before GitHub's own limit for the job (25 minutes) cuts it off without a word.
  globalTimeout: 18 * 60_000,
  // PW_CHROMIUM names a Chromium, so it means nothing here.
  use: { ...base.use, launchOptions: {} },
  projects: (['webkit', 'firefox'] as const).map((browserName) => ({
    name: browserName,
    testMatch: /smoke\.spec\.ts/,
    use: { browserName, device: 'laptop', viewport: { width: 1366, height: 860 } },
  })),
})
