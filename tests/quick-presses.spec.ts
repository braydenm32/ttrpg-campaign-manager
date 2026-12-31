import { expect, mapSide, open, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack } from './lib/records'
import type { Pin, WorldCalendar } from '../src/db'
import { playersPin } from '../src/mapTime'

/**
 * Two buttons pressed faster than the screen redraws (a laptop, the same code on a phone): each press
 * starts from what is saved, never from the list the screen was drawn with, so the second can't take
 * back the first. The presses here land in one go, before anything is drawn again, as they do on a
 * slow device. (Fights: tests/fights.spec.ts. The same button pressed twice by mistake: src/onePress.ts.)
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

/** Presses every button found, in one go, with nothing drawn between them. */
const pressAll = (page: Page, selectors: string[]) =>
  page.evaluate((list) => {
    const found = list.map((s) => document.querySelector<HTMLElement>(s))
    const missing = list.filter((_, i) => !found[i])
    if (missing.length) throw new Error(`not on the page: ${missing.join(', ')}`)
    found.forEach((b) => b!.click())
  }, selectors)

test('inspiration given twice is two, and two wants ticked together are both ticked', async ({ page, world }) => {
  const borrin = world.page('Borrin Halt')
  const s1 = world.session(1)
  await open(page, `/w/${world.slug}`)
  const was = (await getRecord(page, 'entities', borrin.id))!
  const w0 = (await getRecord(page, 'worlds', world.id))!
  const gm = w0.gmScreen as { hooks?: Record<string, unknown> }
  await patchRecord(page, 'entities', borrin.id, { inspiration: 1, hooks: [{ id: 'qp-a', text: 'ZZ find the bell', at: 1 }, { id: 'qp-b', text: 'ZZ pay the debt', at: 1 }] })
  await patchRecord(page, 'worlds', world.id, { gmScreen: { ...gm, hooks: { ...gm.hooks, [borrin.id]: [{ id: 'qp-c', text: 'ZZ the secret brother', at: 1 }] } } })
  try {
    await open(page, `/w/${world.slug}/s/${s1.id}/lectern`)
    const give = 'button[aria-label="Give Borrin Halt inspiration"]'
    await expect(page.locator(give)).toBeVisible()
    await pressAll(page, [give, give])
    await expect.poll(async () => (await getRecord(page, 'entities', borrin.id))?.inspiration).toBe(3)

    await open(page, `/w/${world.slug}/p/${borrin.id}`)
    await expect(page.locator('input[aria-label="Done: ZZ the secret brother"]')).toBeVisible()
    await pressAll(page, ['input[aria-label="Done: ZZ find the bell"]', 'input[aria-label="Done: ZZ pay the debt"]', 'input[aria-label="Done: ZZ the secret brother"]'])
    await expect.poll(async () => ((await getRecord(page, 'entities', borrin.id))?.hooks as { id: string; done?: boolean }[]).map((h) => [h.id, !!h.done])).toEqual([['qp-a', true], ['qp-b', true]])
    const own = ((await getRecord(page, 'worlds', world.id))?.gmScreen as { hooks: Record<string, { id: string; done?: boolean }[]> }).hooks[borrin.id]
    // (the GM's own stays the GM's own: never on the page)
    expect(own.map((h) => [h.id, !!h.done])).toEqual([['qp-c', true]])
    expect(JSON.stringify(await getRecord(page, 'entities', borrin.id))).not.toContain('secret brother')
  } finally {
    await putBack(page, 'entities', [[borrin.id, was]])
    await putBack(page, 'worlds', [[world.id, w0]])
  }
})

test('two highlights and two table rules taken off together all go, and Undo brings back the one it names', async ({ page, world }) => {
  const s1 = world.session(1)
  await open(page, `/w/${world.slug}`)
  const s0 = (await getRecord(page, 'sessions', s1.id))!
  const w0 = (await getRecord(page, 'worlds', world.id))!
  await patchRecord(page, 'sessions', s1.id, { highlights: ['ZZ one', 'ZZ two', 'ZZ three'].map((text, i) => ({ id: `qp-${i}`, kind: 'moment', text })) })
  await patchRecord(page, 'worlds', world.id, { safety: { lines: ['ZZ spiders', 'ZZ needles', 'ZZ drowning'], veils: [], notes: '' } })
  const texts = async () => (((await getRecord(page, 'sessions', s1.id))?.highlights ?? []) as { text: string }[]).map((h) => h.text)
  const lines = async () => ((await getRecord(page, 'worlds', world.id))?.safety as { lines: string[] }).lines
  try {
    await open(page, `/w/${world.slug}/s/${s1.id}?end=1`)
    const list = page.locator('.highlight-list li')
    await expect(list).toHaveCount(3)
    await pressAll(page, ['.highlight-list li:nth-child(1) button[aria-label="Remove this highlight"]', '.highlight-list li:nth-child(2) button[aria-label="Remove this highlight"]'])
    await expect.poll(texts).toEqual(['ZZ three'])
    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(texts).toContain('ZZ three')
    expect(await texts()).toHaveLength(2)

    await open(page, `/w/${world.slug}/safety`)
    await expect(page.locator('button[aria-label="Remove ZZ spiders"]')).toBeVisible()
    await pressAll(page, ['button[aria-label="Remove ZZ spiders"]', 'button[aria-label="Remove ZZ needles"]'])
    await expect.poll(lines).toEqual(['ZZ drowning'])
  } finally {
    await putBack(page, 'sessions', [[s1.id, s0]])
    await putBack(page, 'worlds', [[world.id, w0]])
  }
})

test('a map’s hexes moved with quick presses move that many times', async ({ page, world }) => {
  const map = world.map('The Ashenreach')
  await open(page, `/w/${world.slug}`)
  const was = await patchRecord(page, 'maps', map.id, { hexes: { size: 40, x: 10, y: 10, lines: true, numbers: false } })
  try {
    await open(page, `/w/${world.slug}/maps/${map.id}`)
    await mapSide(page, 'Build')
    await page.locator('.map-quick').getByRole('button', { name: 'Map settings', exact: true }).click()
    const right = 'button[aria-label="Move the hexes right"]'
    await expect(page.locator(right)).toBeVisible()
    await pressAll(page, [right, right, right])
    await expect.poll(async () => ((await getRecord(page, 'maps', map.id))?.hexes as { x: number }).x).toBe(16)
  } finally {
    await putBack(page, 'maps', [[map.id, was]])
  }
})

test('a pin’s move ticked GM only stays so when another move is taken off in the same moment, and players never get it', async ({ page, world }) => {
  const map = world.map('The Ashenreach')
  const id = 'qp-pin'
  const at = (year: number, x: number, more = {}) => ({ at: { year }, position: [x, x] as [number, number], ...more })
  const pin = { id, worldId: world.id, mapId: map.id, label: 'ZZ moving camp', kind: 'point', position: [200, 200], color: '#e0b354', visibility: 'players', note: '', stages: [at(2990, 777), at(2995, 300), at(3000, 310)] }
  await open(page, `/w/${world.slug}`)
  await putBack(page, 'pins', [[id, pin]])
  const saved = async () => (await getRecord(page, 'pins', id)) as unknown as Pin
  const calendar = (await getRecord(page, 'worlds', world.id))!.calendar as WorldCalendar
  try {
    await open(page, `/w/${world.slug}/maps/${map.id}?pin=${id}`)
    await page.getByRole('button', { name: 'Edit pin' }).click()
    await expect(page.locator('button[aria-label="Remove the move of 2995 AW"]')).toBeAttached()
    await pressAll(page, ['input[aria-label="GM only: the move of 2990 AW"]', 'button[aria-label="Remove the move of 2995 AW"]', 'input[aria-label="GM only: the move of 3000 AW"]'])
    await expect.poll(async () => (await saved()).stages).toEqual([at(2990, 777, { gm: true }), at(3000, 310, { gm: true })])
    // (what the players' own view of the pin holds: the kept spot is nowhere in it)
    expect(JSON.stringify(playersPin(await saved(), calendar))).not.toContain('777')
  } finally {
    await putBack(page, 'pins', [[id, null]])
  }
})

test('two festivals ticked and two holidays taken off in one moment are all kept', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const w0 = (await getRecord(page, 'worlds', world.id))!
  const c0 = w0.calendar as WorldCalendar
  await patchRecord(page, 'worlds', world.id, { calendar: { ...c0, holidays: ['ZZ one', 'ZZ two', 'ZZ three'].map((name, i) => ({ name, month: 0, day: i + 1 })) } })
  const now = async () => (await getRecord(page, 'worlds', world.id))!.calendar as WorldCalendar
  try {
    await open(page, `/w/${world.slug}/date?calendar=edit`)
    const editor = '.calendar-editor'
    await expect(page.locator(editor)).toBeVisible()
    await page.evaluate((sel) => {
      const ticks = [...document.querySelectorAll<HTMLInputElement>(`${sel} .cal-row input[type=checkbox]`)].filter((b) => !b.checked)
      ticks[0].click()
      ticks[1].click()
      document.querySelector<HTMLElement>('button[aria-label="Remove ZZ one"]')!.click()
      document.querySelector<HTMLElement>('button[aria-label="Remove ZZ two"]')!.click()
    }, editor)
    await expect.poll(async () => (await now()).holidays?.map((h) => h.name)).toEqual(['ZZ three'])
    const before = c0.months.filter((m) => m.festival).length
    expect((await now()).months.filter((m) => m.festival).length).toBe(before + 2)
  } finally {
    await putBack(page, 'worlds', [[world.id, w0]])
  }
})
