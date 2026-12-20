import { expect, open, test } from './fixtures'

/**
 * A help tip's bubble on a phone (src/help.tsx): it opens under its "?" and used to run off the
 * bottom of the screen when the tip was long and the "?" half way down, so its end (and “Hide all
 * tips”) couldn't be read and it lay over the editor's Save bar. Now a tip too long for the room
 * below goes above when there is more room there, and scrolls inside whichever room it gets. A long
 * tip opens on its first two sentences; “More” shows it whole, kept inside the window the same way.
 */

test.skip(({ device }) => device !== 'phone', 'a laptop has the room')

test('a long tip stays inside the window wherever its “?” is on the page', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/p/${world.pageSlug('Ford Street')}?edit=1`)
  const tip = page.locator('.arms-edit .help')
  const bubble = tip.getByRole('tooltip')
  for (const block of ['center', 'end', 'start'] as const) {
    await tip.evaluate((el, block) => el.scrollIntoView({ block }), block)
    await tip.getByRole('button', { name: 'What’s this?' }).click()
    await expect(bubble).toBeVisible()
    const fits = () =>
      bubble.evaluate((el) => {
        const r = el.getBoundingClientRect()
        return r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth
      })
    await expect.poll(fits, block).toBe(true)
    // Its last line can be reached: all of it shows, or it scrolls to the end.
    await bubble.evaluate((el) => el.scrollTo(0, el.scrollHeight))
    await expect(bubble.getByRole('button', { name: 'Hide all tips' }), block).toBeInViewport()
    await page.keyboard.press('Escape')
    await expect(bubble).toHaveCount(0)
  }
  // “More” (the owner's 19a): the whole tip, still inside the window (as wide as the phone allows), its end in reach.
  for (const block of ['center', 'end', 'start'] as const) {
    await tip.evaluate((el, block) => el.scrollIntoView({ block }), block)
    await tip.getByRole('button', { name: 'What’s this?' }).click()
    await bubble.getByRole('button', { name: 'More of this tip' }).click()
    await expect(bubble.getByRole('button', { name: 'More of this tip' })).toHaveCount(0)
    await expect.poll(() => bubble.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth
    }), block).toBe(true)
    await bubble.evaluate((el) => el.scrollTo(0, el.scrollHeight))
    await expect(bubble.getByRole('button', { name: 'Hide all tips' }), block).toBeInViewport()
    await page.keyboard.press('Escape')
    await expect(bubble).toHaveCount(0)
  }
})

test('a tip says a phone’s places and words on a phone: Story › for History ›, tap for click (WORDS-1, WORDS-6)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/date`)
  const tip = page.locator('.help[data-topic="dateAndTime"]').first()
  await tip.getByRole('button', { name: 'What’s this?' }).click()
  const bubble = tip.getByRole('tooltip')
  await expect(bubble).toContainText('Story › Date and time')
  await expect(bubble).not.toContainText('History ›')
  await page.keyboard.press('Escape')
  // Hide all tips says where they come back, with Undo.
  await tip.getByRole('button', { name: 'What’s this?' }).click()
  await bubble.getByRole('button', { name: 'Hide all tips' }).click()
  await expect(page.locator('.undo-toast')).toContainText('Tips at the top of More')
  await page.locator('.undo-toast .undo-button').click()
  await expect(page.locator('.help[data-topic="dateAndTime"]').first().getByRole('button', { name: 'What’s this?' })).toBeVisible()
})
