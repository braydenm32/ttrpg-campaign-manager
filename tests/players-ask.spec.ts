import type { Browser, BrowserContext, Page } from '@playwright/test'
import { expect, open, test, type Device } from './fixtures'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { makePlayerCopy, offline } from './lib/playerCopy'
import { patchRecord } from './lib/records'
import { PORT } from './lib/server'

/**
 * Players ask the Archivist (src/ai/playersAsk.tsx; the server side is supabase/functions/ask-archivist,
 * tested by supabase/tests/ask-archivist.test.mjs and players_archivist.sql). Laptop only:
 *  - the GM's switch, cap and daily share in World settings › Advanced, saved to the server and marked
 *    on the world so players' apps show the box; a note when no key is saved to the account;
 *  - the Archivist is for adults only: before it opens a player says whether they are 18 or over and
 *    whether sending is OK, and until both are yes nothing at all goes out (src/ai/archivistAsk.tsx);
 *  - a player asks from the Journal: the question goes to the server with the cloud world's id and
 *    the conversation so far (never anything else of the world), the answer links pages they can see,
 *    and the server's refusals are said as it says them; Hide AI tools takes the box away.
 */

test.skip(({ device }) => device !== 'laptop', 'laptop only')
const SHOTS = process.env.SHOTS_DIR
/** The signed-in player's account. */
const SAM = '00000000-0000-4000-8000-0000000000b1'

async function freshContext(browser: Browser, device: Device) {
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', viewport: device === 'phone' ? { width: 390, height: 844 } : { width: 1366, height: 860 } })
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  return context
}

test.describe('the GM', () => {
  test.describe.configure({ timeout: 120_000 })
  let context: BrowserContext
  test.afterEach(async () => context?.close())

  test('switches it on in World settings, with a cap and a daily share', async ({ browser, device }) => {
    context = await freshContext(browser, device)
    const state = { worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [], archivist_settings: [], ai_keys: [] } as CloudState
    await fakeCloud(context, state)
    const page = await context.newPage()
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('The Lantern Road')
    await page.getByLabel(/Just building it for now/).check()
    await page.getByRole('button', { name: 'Create world' }).click()
    await page.waitForURL(/\/w\/[^/]+/)
    const worldRow = await worldOf(page)
    state.worldId = worldRow.id as string
    await putRows(page, 'worlds', [{ ...worldRow, cloud: { enabled: true } }])
    // ?at=players-ask opens World settings › Features with the Archivist's settings opened out.
    await open(page, `${new URL(page.url()).pathname.replace(/\/$/, '')}/settings?at=players-ask`)

    const box = page.locator('#settings-players-ask')
    await expect(box).toContainText('Players ask the Archivist')
    await expect(box).toContainText('First save your Anthropic key to your account')
    await box.getByLabel('Most it may spend a month (US dollars)').fill('3')
    await box.getByLabel('Questions each player may ask a day').click()
    await box.getByLabel('Questions each player may ask a day').fill('10')
    await box.getByText('Let players ask the Archivist').click()
    await expect(box).toContainText('Saved.')
    await expect.poll(async () => (await worldOf(page)).playersAsk).toBe(true)
    expect(state.writes.filter((w) => w === 'POST archivist_settings').length).toBeGreaterThanOrEqual(3)
    if (SHOTS) await box.screenshot({ path: `${SHOTS}/players-ask-settings.png` })
    // Off again: the world says so too.
    await box.getByText('Let players ask the Archivist').click()
    await expect.poll(async () => (await worldOf(page)).playersAsk).toBeUndefined()
    // Switching AI tools off hides the section.
    await page.getByRole('switch', { name: 'AI tools' }).click()
    await expect(box).toHaveCount(0)
  })
})

test('a player asks from the Journal: only the question and the conversation go, and the answer links what they can see', async ({ page, world }) => {
  await offline(page)
  await signedIn(page)
  const sent: Record<string, unknown>[] = []
  let reply: { status: number; body: Record<string, unknown> } = { status: 200, body: {} }
  await page.route('**/functions/v1/ask-archivist', async (route) => {
    sent.push({ ...route.request().postDataJSON(), auth: route.request().headers()['authorization'] })
    await route.fulfill({ status: reply.status, contentType: 'application/json', body: JSON.stringify(reply.body) })
  })
  await page.goto('/')
  const copy = await makePlayerCopy(page, world, 'member')
  const shown = world.dump.entities.find((e) => e.type === 'location' && e.visibility === 'players')!
  try {
    // Not switched on: no box.
    await open(page, `/w/${copy.id}?tab=journal`)
    await expect(page.locator('.journal-title', { hasText: 'Ask your GM' })).toBeVisible()
    await expect(page.locator('#archivist')).toHaveCount(0)

    await patchRecord(page, 'worlds', copy.id, { playersAsk: true })
    await open(page, `/w/${copy.id}?tab=journal`)
    const card = page.locator('#archivist')
    await expect(card).toContainText('Ask the Archivist')
    reply = { status: 200, body: { answer: `You visited [[${shown.name}]].`, left: 4 } }
    await openArchivist(page)
    await card.getByLabel('Your question for the Archivist').fill('Where have we been?')
    await expect(card).toContainText('go through the Warded Atlas’s server to Anthropic, the company in the United States that makes Claude')
    await card.getByRole('button', { name: 'Ask', exact: true }).click()
    await expect(card.locator('.ask-a')).toContainText(`You visited ${shown.name}.`)
    await expect(card).toContainText('4 questions left today.')
    await expect(card.locator('.ask-a').getByRole('link', { name: shown.name })).toBeVisible()
    expect(sent[0]).toEqual({ world: 'testcopy', question: 'Where have we been?', history: [], auth: expect.stringMatching(/^Bearer \S+$/) })
    if (SHOTS) await card.screenshot({ path: `${SHOTS}/players-ask-card.png` })
    // An answer can be reported, with what it said only if the box is left ticked (tests/reports.spec.ts has the form itself).
    await card.getByRole('button', { name: 'Report this answer' }).click()
    const form = page.getByRole('dialog', { name: 'Report this answer' })
    await form.getByText('Everything that is sent').click()
    await expect(form.locator('.report-sent')).toContainText(`You visited [[${shown.name}]].`)
    await form.getByRole('checkbox', { name: /Send the answer too/ }).uncheck()
    await expect(form.locator('.report-sent')).not.toContainText('You visited')
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/report-answer.png` })
    await page.keyboard.press('Escape')

    // A follow-up carries the conversation; a refusal is said as the server says it.
    reply = { status: 429, body: { error: 'That’s all your questions for today. Ask again tomorrow.', why: 'daily' } }
    await card.getByLabel('Your question for the Archivist').fill('And before that?')
    await card.getByRole('button', { name: 'Ask', exact: true }).click()
    await expect(card.locator('.error')).toHaveText('That’s all your questions for today. Ask again tomorrow.')
    expect(sent[1]).toMatchObject({ question: 'And before that?', history: [{ q: 'Where have we been?', a: `You visited [[${shown.name}]].` }] })
    expect(Object.keys(sent[1]).sort()).toEqual(['auth', 'history', 'question', 'world'])
    await expect(card.getByLabel('Your question for the Archivist')).toHaveValue('And before that?')

    // Both answers can be taken back on the card, which shuts the box; Undo opens it as it was.
    await card.getByRole('button', { name: 'Take it back' }).click()
    await expect(card.getByLabel('Your question for the Archivist')).toHaveCount(0)
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('codex.ai')!).over18)).toBeUndefined()
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(card.getByLabel('Your question for the Archivist')).toHaveValue('And before that?')
    expect(sent).toHaveLength(2)

    // Hide AI tools: gone.
    await patchRecord(page, 'worlds', copy.id, { hideAi: true })
    await open(page, `/w/${copy.id}?tab=journal`)
    await expect(page.locator('.journal-title', { hasText: 'Ask your GM' })).toBeVisible()
    await expect(page.locator('#archivist')).toHaveCount(0)
  } finally {
    // The next test in this browser is somebody who hasn't answered.
    await page.evaluate(() => localStorage.removeItem('codex.ai'))
    await copy.remove()
  }
})

test('the Archivist is for adults only: until a player says 18 or over and OK to sending, there is nothing to ask in and nothing goes out', async ({ page, world }) => {
  const PLANTED = 'quillwort-question'
  await offline(page)
  await signedIn(page)
  // Everything this browser asks of any server but the one with the app's own files.
  const out: { url: string; body: string }[] = []
  await page.route((url) => url.host !== `localhost:${PORT}`, (route) => {
    out.push({ url: route.request().url(), body: route.request().postData() ?? '' })
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify({ answer: 'A pretend answer.', left: 3 }) })
  })
  const archivist = () => out.filter((r) => /functions\/v1|api\.anthropic/.test(r.url) || r.body.includes(PLANTED))
  await page.goto('/')
  await page.evaluate(() => localStorage.removeItem('codex.ai'))
  const copy = await makePlayerCopy(page, world, 'member')
  await patchRecord(page, 'worlds', copy.id, { playersAsk: true })
  // A question left half written in this tab, by an earlier version say: it must wait too.
  await page.evaluate(([key, q]) => sessionStorage.setItem(key, JSON.stringify(q)), [`codex.kept.players-ask:testcopy:${SAM}:draft`, PLANTED])
  const card = page.locator('#archivist')
  const box = page.getByRole('dialog', { name: 'Before you ask the Archivist' })
  const question = card.getByLabel('Your question for the Archivist')
  const done = box.getByRole('button', { name: 'Done' })
  const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('codex.ai') ?? '{}') as { over18?: Record<string, boolean>; agreed?: { archivist?: number } })
  const shut = async () => {
    await expect(question).toHaveCount(0)
    await page.keyboard.press('Control+Enter')
    await page.waitForTimeout(200)
    expect(archivist()).toEqual([])
  }
  try {
    await open(page, `/w/${copy.id}?tab=journal`)
    // The question waits to be opened: it never comes up by itself.
    await expect(card.getByRole('button', { name: 'Open the Archivist' })).toBeVisible()
    await expect(box).toHaveCount(0)
    await shut()

    // What goes and to whom is in the same box, neither answer is chosen, and Done waits for both.
    await card.getByRole('button', { name: 'Open the Archivist' }).click()
    await expect(box).toContainText('only for people 18 and over')
    await expect(box).toContainText('everything you can read in this world go through the Warded Atlas’s server to Anthropic, the company in the United States that makes Claude')
    await expect(box.getByRole('radio', { checked: true })).toHaveCount(0)
    await expect(done).toBeDisabled()
    await box.getByLabel('Yes, I’m 18 or over').check()
    await expect(done).toBeDisabled()
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/players-ask-question.png` })
    // Closed: off, and says so; nothing is kept.
    await page.keyboard.press('Escape')
    await expect(card).toContainText('The Archivist stays off on this device, and nothing was sent.')
    expect((await kept()).over18).toBeUndefined()
    await shut()

    // 18 or over, but not OK to send: off too.
    await card.getByRole('button', { name: 'Open the Archivist' }).click()
    await box.getByLabel('Yes, I’m 18 or over').check()
    await box.getByLabel('No, don’t send anything').check()
    await done.click()
    await expect(card).toContainText('nothing was sent')
    expect((await kept()).agreed?.archivist).toBeUndefined()
    await shut()

    // Under 18: the second question goes, and the Archivist stays off, kindly, after a reload too.
    await card.getByRole('button', { name: 'Open the Archivist' }).click()
    await box.getByLabel('Yes, that’s OK').check()
    await box.getByLabel('No, I’m under 18').check()
    await expect(box.getByText('Is it OK to send what you ask?')).toHaveCount(0)
    await done.click()
    await expect(card).toContainText('it’s only for people 18 and over. Your GM can still answer your questions')
    expect(await kept()).toMatchObject({ over18: { [SAM]: false } })
    expect((await kept()).agreed?.archivist).toBeUndefined()
    await shut()
    await page.reload()
    await expect(card).toContainText('The Archivist stays off for you on this device.')
    await expect(box).toHaveCount(0)
    if (SHOTS) await card.screenshot({ path: `${SHOTS}/players-ask-under18.png` })
    await shut()
    // The way to the GM is right there.
    await card.getByRole('button', { name: 'Ask your GM' }).click()
    await expect(page.locator('#questions textarea')).toBeFocused()

    // Someone else's yes on this device (a family's tablet) doesn't open it for Sam.
    await page.evaluate((sam) => localStorage.setItem('codex.ai', JSON.stringify({ over18: { [sam]: false, 'a-grown-up': true }, agreed: { archivist: 1 } })), SAM)
    await page.reload()
    await expect(card).toContainText('The Archivist stays off for you on this device.')
    await shut()

    // Changed only by the same question, asked the same way; after two yeses the question goes.
    await card.getByRole('button', { name: 'Answer that question again' }).click()
    await expect(box.getByRole('radio', { checked: true })).toHaveCount(0)
    await box.getByLabel('Yes, I’m 18 or over').check()
    await box.getByLabel('Yes, that’s OK').check()
    expect(archivist()).toEqual([])
    await done.click()
    await expect(question).toHaveValue(PLANTED)
    expect(archivist()).toEqual([])
    await card.getByRole('button', { name: 'Ask', exact: true }).click()
    await expect(card.locator('.ask-a')).toContainText('A pretend answer.')
    expect(archivist()).toHaveLength(1)
    // What the server gets says nothing of the answers.
    expect(archivist()[0].body).not.toMatch(/18|adult|age/i)
    expect(out.filter((r) => /over18/.test(r.url + r.body))).toEqual([])
  } finally {
    await page.evaluate(() => localStorage.removeItem('codex.ai'))
    await copy.remove()
  }
})

/** Answers yes to both questions the Archivist asks before it opens. */
async function openArchivist(page: Page) {
  await page.locator('#archivist').getByRole('button', { name: 'Open the Archivist' }).click()
  const box = page.getByRole('dialog', { name: 'Before you ask the Archivist' })
  await box.getByLabel('Yes, I’m 18 or over').check()
  await box.getByLabel('Yes, that’s OK').check()
  await box.getByRole('button', { name: 'Done' }).click()
}

/** The world the GM just made, from the page's own database. */
function worldOf(page: Page) {
  return page.evaluate(
    () =>
      new Promise<Record<string, unknown>>((resolve) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onsuccess = () => {
          const get = req.result.transaction('worlds').objectStore('worlds').getAll()
          get.onsuccess = () => {
            req.result.close()
            resolve(get.result.find((w: { exampleOf?: string; name?: string }) => w.name === 'The Lantern Road') ?? get.result[0])
          }
        }
      }),
  )
}

/** A signed-in player (a session where the app looks for it); nothing is asked of the real server. */
async function signedIn(page: Page) {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const exp = Math.floor(Date.now() / 1000) + 3600
  const user = { id: SAM, aud: 'authenticated', role: 'authenticated', email: 'sam@example.com', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
  const session = { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, role: 'authenticated', aud: 'authenticated', exp })}.c2ln`, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'r', user }
  await page.addInitScript((value) => {
    try {
      localStorage.setItem('sb-ysrxumagiiaoihlhofqt-auth-token', value)
    } catch {
      /* about:blank */
    }
  }, JSON.stringify(session))
}
