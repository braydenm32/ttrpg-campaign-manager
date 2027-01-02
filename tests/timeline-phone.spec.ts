import { expect, open, setView, test, type Page } from './fixtures'
import { getRecord, putBack } from './lib/records'

/**
 * Changing an event's date with a finger, on the timeline's Line (src/timelineLine.tsx), with real
 * touch events: hold an event until it lifts, then slide it. A finger that moves first moves the line
 * or scrolls the page and never changes a date; two fingers pinch; holding near a bar's end moves that
 * end alone; every drag has an Undo; the List says the same; a player can't; and “Change its dates” on
 * the event's card does it with no drag at all.
 */

test.skip(({ device }) => device !== 'phone', 'the laptop’s “Move dates” is in timeline-extras.spec.ts')

const WAR = 'The War of the Empty Throne'
type When = { year: number; month: number; day: number }
const record = (page: Page, id: string) => getRecord(page, 'entities', id) as Promise<Record<string, unknown> & { id: string; eventWhen?: When; eventEnd?: When }>

async function fingers(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ ...p, id })) })
  return {
    send,
    /** One finger from a to b, resting `hold` ms before it moves. */
    async drag(a: { x: number; y: number }, b: { x: number; y: number }, hold: number, held?: () => Promise<void>) {
      await send('touchStart', [a])
      await page.waitForTimeout(hold)
      for (let i = 1; i <= 8; i++) {
        await send('touchMove', [{ x: a.x + ((b.x - a.x) * i) / 8, y: a.y + ((b.y - a.y) * i) / 8 }])
        await page.waitForTimeout(16)
      }
      await held?.()
      await send('touchEnd', [])
    },
  }
}

test('with a finger: hold an event, then drag it, to change its date; a finger that moves first only moves the view', async ({ page, world }) => {
  test.setTimeout(120_000)
  const w = `/w/${world.slug}`
  const war = world.page(WAR)
  await open(page, `${w}/timeline?view=line&event=${war.id}`)
  const before = await record(page, war.id)
  const events = await Promise.all(world.dump.entities.filter((e) => e.type === 'event').map((e) => record(page, e.id)))
  const touch = await fingers(page)
  try {
    const bar = page.locator('.tl-ev.tl-span', { hasText: WAR })
    await expect(bar).toBeVisible()
    // “Show on timeline” opened its card; put away, and the line in the middle of the screen.
    await page.locator('.tl-card').getByRole('button', { name: 'Close' }).click()
    await expect(page.locator('.tl-hint')).toContainText('Hold an event for a moment')
    await expect(page.getByRole('button', { name: 'Move dates' })).toHaveCount(0)
    const at = async () => {
      await page.locator('.tl-box').evaluate((el) => el.scrollIntoView({ block: 'center' }))
      const b = (await bar.boundingBox())!
      return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, left: b.x, right: b.x + b.width }
    }
    // Zoomed in until the bar is long enough to have two ends, and settled.
    for (let i = 0; i < 8 && (await at()).w < 110; i++) {
      await page.getByRole('button', { name: 'Zoom in' }).click()
      await page.waitForTimeout(350)
    }
    let m = await at()
    expect(m.w).toBeGreaterThanOrEqual(110)
    expect(m.left).toBeGreaterThan(0)
    expect(m.right).toBeLessThan(390)
    const showing = page.locator('.tl-showing')

    // Moving at once: the line slides, the war keeps its dates.
    const was = await showing.textContent()
    await touch.drag(m, { x: m.x - 40, y: m.y }, 0)
    await expect(showing).not.toHaveText(was!)
    expect((await record(page, war.id)).eventWhen).toEqual(before.eventWhen)
    await touch.drag({ x: m.x - 40, y: m.y }, m, 0)
    m = await at()

    // Up and down at once: the page scrolls, as anywhere else.
    const scrolled = () => page.evaluate(() => Math.round(document.querySelector('.tl-box')!.getBoundingClientRect().top))
    const top = await scrolled()
    await touch.drag(m, { x: m.x, y: m.y - 120 }, 0)
    await expect.poll(scrolled).toBeLessThan(top - 20)
    m = await at()

    // Two fingers on the line: a pinch, and nothing picked up however long they rest.
    const from = (await at()).w
    await touch.send('touchStart', [{ x: m.x - 30, y: m.y }])
    await touch.send('touchStart', [{ x: m.x - 30, y: m.y }, { x: m.x + 30, y: m.y }])
    await page.waitForTimeout(700)
    await expect(page.locator('.tl-hand-when')).toHaveCount(0)
    for (let i = 1; i <= 6; i++) await touch.send('touchMove', [{ x: m.x - 30 - i * 3, y: m.y }, { x: m.x + 30 + i * 3, y: m.y }])
    await touch.send('touchEnd', [])
    await expect.poll(async () => (await at()).w).toBeGreaterThan(from * 1.15)
    expect((await record(page, war.id)).eventWhen).toEqual(before.eventWhen)
    await page.waitForTimeout(400)
    m = await at()

    // Held, then dragged, also a little upwards: the page keeps still, the date shows as it goes.
    const still = await scrolled()
    const toast = page.locator('.undo-toast')
    await touch.drag(m, { x: Math.min(m.x + 60, 360), y: m.y - 50 }, 700, async () => {
      const tag = page.locator('.tl-hand-when')
      await expect(tag).toContainText('Longnight')
      const [t, box] = [(await tag.boundingBox())!, (await page.locator('.tl-box').boundingBox())!]
      expect(t.x).toBeGreaterThanOrEqual(box.x)
      expect(t.x + t.width).toBeLessThanOrEqual(box.x + box.width + 1)
      expect(t.y).toBeGreaterThanOrEqual(box.y)
      expect(await scrolled()).toBe(still)
    })
    await expect(page.locator('.tl-hand-when')).toHaveCount(0)
    await expect(toast).toContainText(`“${WAR}” is now`)
    const moved = await record(page, war.id)
    expect(moved.eventWhen!.year).toBeGreaterThan(before.eventWhen!.year)
    expect([moved.eventWhen!.month, moved.eventWhen!.day]).toEqual([before.eventWhen!.month, before.eventWhen!.day])
    expect(moved.eventEnd!.year - before.eventEnd!.year).toBe(moved.eventWhen!.year - before.eventWhen!.year)
    await expect(page.locator('.tl-card')).toHaveCount(0)

    // The List says the same as the Line.
    await page.getByRole('button', { name: 'List', exact: true }).click()
    await expect(page.locator('main, .content').first()).toContainText(`${moved.eventWhen!.day} Longnight ${moved.eventWhen!.year} AW`)
    await toast.getByRole('button', { name: /Undo/ }).click()
    await expect.poll(async () => (await record(page, war.id)).eventWhen).toEqual(before.eventWhen)
    expect((await record(page, war.id)).eventEnd).toEqual(before.eventEnd)

    // Held near its end: the war ends earlier and starts when it did.
    await open(page, `${w}/timeline?view=line&event=${war.id}`)
    await page.locator('.tl-card').getByRole('button', { name: 'Close' }).click()
    for (let i = 0; i < 8 && (await at()).w < 110; i++) {
      await page.getByRole('button', { name: 'Zoom in' }).click()
      await page.waitForTimeout(350)
    }
    m = await at()
    await touch.drag({ x: m.right - 6, y: m.y }, { x: m.right - 50, y: m.y }, 700)
    await expect(toast).toContainText(`“${WAR}” is now 3 Longnight 2981 AW to`)
    const ended = await record(page, war.id)
    expect(ended.eventWhen).toEqual(before.eventWhen)
    expect(ended.eventEnd!.year).toBeLessThan(before.eventEnd!.year)
    await toast.getByRole('button', { name: /Undo/ }).click()
    await expect.poll(async () => (await record(page, war.id)).eventEnd).toEqual(before.eventEnd)

    // Held and let go where it was: nothing changes, and its card opens, with the way to type a date.
    await page.waitForTimeout(400)
    m = await at()
    await touch.send('touchStart', [m])
    await expect(page.locator('.tl-hand-when')).toContainText('3 Longnight 2981 AW to 20 Frostcall 3002 AW')
    await touch.send('touchEnd', [])
    await expect(page.locator('.tl-card')).toContainText('3 Longnight 2981 AW to 20 Frostcall 3002 AW')
    expect((await record(page, war.id)).eventWhen).toEqual(before.eventWhen)
    await expect(page.locator('.tl-card').getByRole('link', { name: 'Change its dates' })).toHaveAttribute('href', /\?edit=1$/)

    // A player who holds an event picks nothing up.
    await setView(page, world, 'player')
    await open(page, `${w}/timeline?view=line`)
    await expect(page.locator('.tl-hint')).not.toContainText('Hold an event')
    const theirs = page.locator('.tl-ev').first()
    await theirs.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    const b = (await theirs.boundingBox())!
    await touch.send('touchStart', [{ x: b.x + 6, y: b.y + b.height / 2 }])
    await page.waitForTimeout(700)
    await expect(page.locator('.tl-hand-when')).toHaveCount(0)
    await touch.send('touchEnd', [])
  } finally {
    await setView(page, world, 'gm')
    await putBack(page, 'entities', events.filter(Boolean).map((e) => [e.id, e]))
  }
})
