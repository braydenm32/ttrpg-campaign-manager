import { expect, type Page } from '@playwright/test'

/**
 * A new game world opens on Your first game (src/firstGame/, tests/first-game.spec.ts). Tests about
 * other things leave it as a person does: Leave for now, then See the ordinary Desk, which in a world
 * with no campaign yet opens the New campaign box, as a new game world did before the walk.
 */
export async function leaveFirstGame(page: Page) {
  const walk = page.getByRole('dialog', { name: /Your first game in/ })
  await walk.getByRole('button', { name: 'Leave for now' }).click()
  await page.locator('.fg-page').getByRole('button', { name: 'See the ordinary Desk' }).click()
  await expect(page.locator('.fg-page')).toHaveCount(0)
}
