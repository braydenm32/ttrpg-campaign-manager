import type { Page } from '@playwright/test'

/**
 * Waits until the page has drawn what it has: two frames, so anything that follows a change of
 * layout by a frame (a map fitting itself to a box that just changed size) is done before a test
 * measures where something is. Never longer than half a second (a page kept from drawing).
 */
export async function drawn(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        const late = setTimeout(done, 500)
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            clearTimeout(late)
            done()
          }),
        )
      }),
  )
}
