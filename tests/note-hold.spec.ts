import type { Browser, Request } from '@playwright/test'
import { expect, test } from './fixtures'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { PORT } from './lib/server'

/**
 * How long a note with Undo keeps players waiting (src/undo.tsx): half a minute at most, whatever keeps the
 * note itself on screen, a mouse left lying on it, the focus, or “Keep notes until I close them”. Then what
 * it held back goes, and the note says so: a reveal goes to players and Undo takes it back again, an answer
 * is carried out and its Undo goes. With a pretend cloud (tests/lib/cloud.ts), on a laptop.
 */

test.skip(({ device }) => device !== 'laptop', 'a mouse and a keyboard; the same timer on a phone')

type Sent = { id: string; data: { visibility?: string } | null }

/** A new world that syncs, with two people only the GM sees and a player's question waiting. */
async function start(browser: Browser, stay: boolean) {
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', viewport: { width: 1366, height: 860 } })
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  const sam = '00000000-0000-4000-8000-000000000001'
  const state: CloudState = { worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] }
  await fakeCloud(context, state)
  if (stay) await context.addInitScript(() => location.protocol.startsWith('http') && localStorage.setItem('notes.stay', 'on'))
  const sent: Sent[] = []
  context.on('request', (r: Request) => {
    if (r.method() === 'POST' && r.url().includes('/rest/v1/records')) sent.push(...(r.postDataJSON() as Sent[]))
  })
  const page = await context.newPage()
  await page.goto('/')
  await page.getByRole('button', { name: /New world/ }).click()
  await page.getByLabel('Name').fill('The Lantern Road')
  await page.getByLabel(/Just building it for now/).check()
  await page.getByRole('button', { name: 'Create world' }).click()
  await page.waitForURL(/\/w\/[^/]+/)
  const w = new URL(page.url()).pathname.split('/').slice(0, 3).join('/')
  const row = await page.evaluate(
    () =>
      new Promise<Record<string, unknown>>((resolve) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onsuccess = () => {
          const get = req.result.transaction('worlds').objectStore('worlds').getAll()
          get.onsuccess = () => (req.result.close(), resolve(get.result[0]))
        }
      }),
  )
  const worldId = (state.worldId = row.id as string)
  state.world_members.push({ world_id: worldId, user_id: sam, display_name: 'Sam', role: 'player', joined_at: '2026-10-20T19:00:00Z' })
  state.player_questions.push({ id: 'q1', world_id: worldId, entity_id: '', user_id: sam, body: 'Can we rest here?', answer: null, answered_at: null, created_at: '2026-10-20T19:00:00Z' })
  const now = Date.now()
  await putRows(page, 'campaigns', [{ id: 'hold-campaign', worldId, name: 'Test road', description: '', system: '', status: 'active', createdAt: now }])
  await putRows(page, 'worlds', [{ ...row, cloud: { enabled: true } }])
  await putRows(page, 'entities', ['Ferryman', 'Miller'].map((name) => ({ id: `hold-${name}`, worldId, type: 'npc', name, visibility: 'gm', summary: '', body: '', gmNotes: '', tags: [], fields: [], createdAt: now, updatedAt: now })))
  const note = page.locator('.undo-toast')
  const reveal = async (name: string) => {
    await page.goto(`${w}/npcs?view=table`)
    await expect(page.locator('.sync-badge')).toHaveText(/Synced/, { timeout: 20_000 })
    await page.getByRole('checkbox', { name: `Tick ${name}` }).check()
    await page.getByRole('group', { name: 'The ticked pages' }).getByRole('button', { name: 'Reveal' }).click()
    await page.getByRole('dialog').getByRole('button', { name: /^Reveal/ }).click()
    await expect(note).toContainText('revealed to players')
  }
  const has = (name: string, visibility: string) => sent.some((r) => r.id === `hold-${name}` && r.data?.visibility === visibility)
  return { context, page, w, state, note, reveal, has }
}

for (const stay of [true, false])
  test(`a reveal reaches players after half a minute though the mouse or the focus stays on its note, which says so (“Keep notes until I close them” ${stay ? 'on' : 'off'})`, async ({ browser }) => {
    test.setTimeout(240_000)
    const { context, page, note, reveal, has } = await start(browser, stay)
    const SAYS = 'This goes to players now, and Undo still takes it back.'
    try {
      for (const [name, by] of [['Ferryman', 'mouse'], ['Miller', 'keyboard']] as const) {
        await reveal(name)
        const from = Date.now()
        if (by === 'mouse') await note.hover()
        else {
          await page.mouse.move(5, 5)
          await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
          await page.keyboard.press('Alt+u')
          await expect(note.getByRole('button', { name: 'Undo' })).toBeFocused()
        }
        await page.waitForTimeout(Math.max(0, 20_000 - (Date.now() - from)))
        await expect(note).toBeVisible()
        await expect(note).not.toContainText(SAYS)
        expect(has(name, 'players'), 'sent while it could still be taken back unseen').toBe(false)
        await expect.poll(() => has(name, 'players'), { timeout: 25_000 }).toBe(true)
        // Still there, under the mouse or the focus, with its words and its Undo.
        await expect(note).toContainText(SAYS)
        if (by === 'keyboard') await expect(note.getByRole('button', { name: 'Undo' })).toBeFocused()
        if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/note-${stay ? 'stay' : 'go'}-${by}.png` })
        if (by === 'mouse') await note.getByRole('button', { name: 'Undo' }).click()
        else await page.keyboard.press('Enter')
        await expect(note).toHaveCount(0)
        await expect.poll(() => has(name, 'gm') && has(name, 'players'), { timeout: 15_000 }).toBe(true)
      }
    } finally {
      await context.close()
    }
  })

test('an answer that can’t be taken back is carried out after half a minute under the mouse and the focus: the note says so, its Undo goes, and the keyboard keeps its place', async ({ browser }) => {
  test.setTimeout(150_000)
  const { context, page, w, state, note } = await start(browser, false)
  try {
    await page.goto(`${w}/questions`)
    await page.getByRole('button', { name: /Delete/ }).first().click()
    await expect(note).toContainText('Question deleted.')
    await page.keyboard.press('Alt+u')
    await expect(note.getByRole('button', { name: 'Undo' })).toBeFocused()
    await note.hover()
    await page.waitForTimeout(20_000)
    expect(state.writes).not.toContain('DELETE player_questions')
    await expect.poll(() => state.writes, { timeout: 20_000 }).toContain('DELETE player_questions')
    await expect(note).toContainText('This has gone through now, so it can’t be undone.')
    await expect(note.getByRole('button', { name: 'Undo' })).toHaveCount(0)
    await expect(note.getByRole('button', { name: 'Close' })).toBeFocused()
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/note-done.png` })
  } finally {
    await context.close()
  }
})
