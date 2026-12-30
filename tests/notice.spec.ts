import type { Page } from '@playwright/test'
import { readNotice, NOTICE_MOST } from '../src/readNotice'
import { expect, open, test } from './fixtures'

/**
 * The notice for everyone (public/notice.json, src/siteNotice.tsx, docs/NOTICE.md; LAUNCH-11): what is
 * read as a notice, that it shows as plain words, that closing it lasts until the words change, and
 * that the table screens (which the players watch) never show it.
 */

test('what counts as a notice: words, in date, and a link only to a safe address', () => {
  const now = new Date('2027-02-07T20:00:00')
  expect(readNotice({ text: '', link: '', until: '' }, now)).toBeUndefined()
  for (const odd of [null, undefined, 'Sync is down', [], { text: 5 }, { text: '   ' }]) expect(readNotice(odd, now)).toBeUndefined()
  expect(readNotice({ text: ' Sync is down. ', link: '', until: '2027-02-07' }, now)).toEqual({ text: 'Sync is down.' })
  expect(readNotice({ text: 'Sync is down.', until: '2027-02-06' }, now)).toBeUndefined()
  expect(readNotice({ text: 'Hello', link: 'https://wardedatlas.com/support' }, now)).toEqual({ text: 'Hello', link: 'https://wardedatlas.com/support' })
  for (const link of ['javascript:alert(1)', 'http://example.com', 'support', 7]) expect(readNotice({ text: 'Hello', link }, now)).toEqual({ text: 'Hello' })
  expect(readNotice({ text: 'a'.repeat(900) }, now)?.text).toHaveLength(NOTICE_MOST)
})

const says = (page: Page, notice: unknown) =>
  page.route('**/notice.json', (route) => (typeof notice === 'string' ? route.fulfill({ contentType: 'text/html', body: notice }) : route.fulfill({ json: notice })))

test('a notice shows as plain words, stays closed once closed, and new words show again', async ({ page, pageErrors }) => {
  await says(page, { text: 'Sync is down. <b>Your work</b> is safe on this device.', link: 'https://wardedatlas.com/support' })
  await open(page, '/')
  const notice = page.locator('.site-notice')
  await expect(notice).toContainText('Sync is down. <b>Your work</b> is safe on this device.')
  await expect(notice.getByRole('link', { name: 'Read more' })).toHaveAttribute('href', 'https://wardedatlas.com/support')
  await notice.getByRole('button', { name: 'Close this notice' }).click()
  await expect(notice).toHaveCount(0)

  let read = page.waitForResponse('**/notice.json')
  await page.reload()
  await read
  await page.waitForTimeout(500)
  await expect(notice).toHaveCount(0)

  await page.unroute('**/notice.json')
  await says(page, { text: 'Sync is back.' })
  await page.reload()
  await expect(notice).toHaveText(/Sync is back\./)

  // The file the site really has says nothing today, and a broken answer is no notice.
  await page.unroute('**/notice.json')
  await says(page, '<!doctype html><title>Not found</title>')
  read = page.waitForResponse('**/notice.json')
  await page.reload()
  await read
  await page.waitForTimeout(500)
  await expect(notice).toHaveCount(0)
  expect(pageErrors).toEqual([])
  await page.evaluate(() => localStorage.removeItem('atlas.notice.closed'))
})

test('the table screens never show it', async ({ page, world }) => {
  await says(page, { text: 'Sync is down.' })
  const read = page.waitForResponse('**/notice.json')
  await open(page, `/screen/${world.id}`)
  await read
  await page.waitForTimeout(500)
  await expect(page.locator('.site-notice')).toHaveCount(0)
})
