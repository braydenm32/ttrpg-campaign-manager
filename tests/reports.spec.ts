import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Browser, BrowserContext, Page } from '@playwright/test'
import { expect, open, test, type Device } from './fixtures'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { makePlayerCopy, offline } from './lib/playerCopy'
import { patchRecord, putBack } from './lib/records'
import { PORT } from './lib/server'
import { deviceOf, mailLink, reportText, screenOf, type Report } from '../src/reportWords'
import { COARSE, FINE_AFTER, softener } from '../src/softWordList'

/**
 * Reports, “Remove and block”, and the filter on what players write (the owner's 3a and 1a), on a laptop
 * and a phone. The server's side is supabase/tests/reports.sql and block_players.sql; here a pretend
 * cloud answers, both as the server will be with those two changes and as it is without them, when
 * everything has to fall back (an email to read and send; a new invite link in place of a block).
 */

const SHOTS = process.env.SHOTS_DIR
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` })
}
const MISSING = { status: 404, body: { code: 'PGRST202', message: 'Could not find the function in the schema cache' } }
/** A slur, never spelled out here: the first in the list. */
const SLUR = COARSE[0]
const DOTS = `${SLUR[0]}${'•'.repeat(SLUR.length - 1)}`
const emptyCloud = (more: Partial<CloudState> = {}): CloudState => ({ worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [], ...more })
const form = (page: Page) => page.getByRole('dialog', { name: /^Report / })
const byMail = (page: Page) => page.getByRole('dialog', { name: 'Send it by email' })
const mailBody = async (page: Page) => new URL((await byMail(page).getByRole('link', { name: 'Open the email' }).getAttribute('href'))!).searchParams.get('body')!

test.describe('without a browser', () => {
  test.skip(({ device }) => device !== 'laptop', 'once is enough')

  test('the screen a fault was on never names a world, a page or a link', () => {
    expect(screenOf('/')).toBe('the front page')
    expect(screenOf('/w/the-kings-murder/p/lord-varr-did-it')).toBe('/w/…/p/…')
    expect(screenOf('/w/the-kings-murder/settings', '?tab=players&at=secret-thing')).toBe('/w/…/settings?tab=players')
    expect(screenOf('/w/x', '?tab=Lord%20Varr')).toBe('/w/…')
    expect(screenOf('/join/AbC123-secret')).toBe('/join/…')
    expect(screenOf('/shared/tokentoken')).toBe('/shared/…')
  })

  test('the device is said in a few words', () => {
    expect(deviceOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1', 390, 844, true, false)).toBe('Safari 17 on an iPhone, 390 by 844, touch')
    expect(deviceOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15', 820, 1180, true, false)).toBe('Safari 17 on an iPad, 820 by 1180, touch')
    expect(deviceOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0', 1366, 768, false, false)).toBe('Edge 140 on Windows, 1366 by 768')
    expect(deviceOf('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36', 412, 915, true, true)).toBe('The app on an Android phone, 412 by 915, touch')
  })

  test('the email holds the whole report, or says it was cut when it is too long for a link', () => {
    const r: Report = { kind: 'page', reason: 'Sexual', words: 'Look at this.\nPlease.', world: 'w1', worldName: 'Vael & Ardith', page: 'p1', pageName: 'A page', version: '1 January 2027 (abc)' }
    const short = mailLink(r)
    expect(short.cut).toBe(false)
    const u = new URL(short.href)
    expect(u.pathname).toBe('support@wardedatlas.com')
    expect(u.searchParams.get('body')!.replace(/\r\n/g, '\n')).toBe(reportText(r))
    expect(reportText(r)).toContain('World: Vael & Ardith')
    const long = mailLink({ ...r, words: 'ünïcode 😀 '.repeat(500), quote: 'x'.repeat(1500) })
    expect(long.cut).toBe(true)
    expect(long.href.length).toBeLessThanOrEqual(1900)
    expect(decodeURIComponent(long.href)).toContain('cut short: paste the rest here')
  })

  test('the filter hides slurs however they are dressed up, and leaves every other word alone', () => {
    const soft = softener(COARSE, FINE_AFTER)
    expect(soft(`You ${SLUR}!`)).toBe(`You ${DOTS}!`)
    expect(soft(SLUR.toUpperCase())).toBe(`${SLUR[0].toUpperCase()}${'•'.repeat(SLUR.length - 1)}`)
    expect(soft(`${SLUR}, and ${SLUR}`)).toBe(`${DOTS}, and ${DOTS}`)
    // A number for a letter, a letter drawn out, an accent.
    expect(soft(SLUR.replace('i', '1'))).toBe(DOTS)
    expect(soft(SLUR.replace('e', 'eee'))).toBe(`${SLUR[0]}${'•'.repeat(SLUR.length + 1)}`)
    expect(soft(SLUR.replace('i', 'ï'))).toBe(DOTS)
    for (const fine of [
      'A chink in the armour by the dyke, where a gypsy caravan met a spook.',
      'The Maine Coon sat with the raccoon on Scunthorpe pier.',
      'Damn it all to hell, you bloody bastard. Shit!',
      'Snigger if you must, but the niggardly king was a retardant to progress.',
      'Hebe pours the wine. Meet @sam at 5! 10 gp, 1d4+1, [[The Lantern Gutters]]',
      '',
    ])
      expect(soft(fine)).toBe(fine)
  })

  test('the list of words is a file of its own, fetched only when it is needed', () => {
    const dist = join(import.meta.dirname, '..', 'dist')
    const first = [...readFileSync(join(dist, 'index.html'), 'utf8').matchAll(/assets\/([\w-]+\.js)/g)].map((m) => m[1])
    const files = readdirSync(join(dist, 'assets')).filter((f) => f.endsWith('.js'))
    const holding = files.filter((f) => /avttre|nigger/.test(readFileSync(join(dist, 'assets', f), 'utf8')))
    expect(holding).toHaveLength(1)
    expect(first).not.toContain(holding[0])
    // And nowhere in the app is one spelled out.
    expect(files.filter((f) => readFileSync(join(dist, 'assets', f), 'utf8').includes(SLUR))).toEqual([])
  })
})

/** A browser of its own, signed in as a GM with a world in the pretend cloud. */
async function gm(browser: Browser, device: Device, state: CloudState): Promise<{ context: BrowserContext; page: Page; w: string }> {
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', ...(device === 'phone' ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1366, height: 860 } }) })
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  await fakeCloud(context, state)
  const page = await context.newPage()
  await page.goto('/')
  await page.getByRole('button', { name: /New world/ }).click()
  await page.getByLabel('Name').fill('The Lantern Road')
  await page.getByLabel(/Just building it for now/).check()
  await page.getByRole('button', { name: 'Create world' }).click()
  await page.waitForURL(/\/w\/[^/]+/)
  const w = new URL(page.url()).pathname.replace(/\/$/, '')
  const row = await theWorld(page)
  state.worldId = String(row.id)
  for (const m of state.world_members) m.world_id = row.id
  await putRows(page, 'worlds', [{ ...row, cloud: { enabled: true } }])
  return { context, page, w }
}
const theWorld = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<Record<string, unknown>>((resolve) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onsuccess = () => {
          const get = req.result.transaction('worlds').objectStore('worlds').getAll()
          get.onsuccess = () => {
            req.result.close()
            resolve(get.result.find((w: { name?: string }) => w.name === 'The Lantern Road'))
          }
        }
      }),
  )
const member = (user_id: string, display_name: string) => ({ user_id, display_name, role: 'player', created_at: '2026-01-01T00:00:00Z' })

test.describe('the GM', () => {
  test.describe.configure({ timeout: 120_000 })
  let context: BrowserContext | undefined
  test.afterEach(async () => {
    await context?.close()
    context = undefined
  })

  test('removes and blocks a player, finds them under Blocked and unblocks them', async ({ browser, device }) => {
    const state = emptyCloud({ world_members: [member('u-sam', 'Sam'), member('u-grizzle', 'Grizzle')], links: { invite_token: 'old-link' } })
    const blocked: Record<string, unknown>[] = []
    Object.assign(state, { world_blocks: blocked })
    const asked: unknown[] = []
    state.rpc = {
      block_player: (body) => {
        asked.push(body)
        state.world_members = state.world_members.filter((m) => m.user_id !== body.uid)
        blocked.push({ world_id: body.wid, user_id: body.uid, display_name: 'Grizzle', created_at: '2026-01-02T00:00:00Z' })
        return { status: 200, body: null }
      },
    }
    const g = await gm(browser, device, state)
    context = g.context
    const { page, w } = g
    await open(page, `${w}/settings?tab=players`)
    const row = page.locator('.player-list li', { hasText: 'Grizzle' })
    await expect(page.locator('#settings-blocked')).toHaveCount(0)
    await row.getByRole('button', { name: 'Remove and block' }).click()
    const ask = page.getByRole('dialog', { name: 'Remove and block Grizzle?' })
    await expect(ask).toContainText('Their account can’t join this world again')
    await expect(ask).toContainText('They aren’t told they are blocked')
    await expect(ask).toContainText('This also makes a new invite link: the one you sent stops working for everyone')
    // Cancel does nothing.
    await ask.getByRole('button', { name: 'Cancel' }).click()
    expect(asked).toEqual([])
    expect(state.links!.invite_token).toBe('old-link')
    await row.getByRole('button', { name: 'Remove and block' }).click()
    await shot(page, `block-asked-${device}`)
    await ask.getByRole('button', { name: 'Remove and block, and make a new link' }).click()
    await expect(page.getByText('Grizzle is out, that account can’t join this world again, and the old invite link no longer works.')).toBeVisible()
    expect(asked).toEqual([{ wid: state.worldId, uid: 'u-grizzle' }])
    // The old link is dead for everyone (signed out, it would still have named the world), and the new one is shown.
    expect(state.links!.invite_token).toMatch(/^.{20,}$/)
    await expect(page.locator(`input[value$="/join/${String(state.links!.invite_token)}"]`)).toBeVisible()
    await expect(page.locator('#settings-blocked')).toContainText('Blocked')
    await shot(page, `blocked-${device}`)
    await page.getByRole('button', { name: 'Unblock' }).click()
    await expect(page.getByText('Grizzle can join again with an invite link.')).toBeVisible()
    expect(state.writes).toContain('DELETE world_blocks')
    await expect(page.getByRole('button', { name: 'Unblock' })).toHaveCount(0)
  })

  test('with invites off a block makes no link; a link that can’t be changed is said, and the block stands', async ({ browser, device }) => {
    const state = emptyCloud({ world_members: [member('u-sam', 'Sam'), member('u-grizzle', 'Grizzle')] })
    state.rpc = { block_player: (body) => ((state.world_members = state.world_members.filter((m) => m.user_id !== body.uid)), { status: 200, body: null }) }
    const g = await gm(browser, device, state)
    context = g.context
    const { page, w } = g
    await open(page, `${w}/settings?tab=players`)
    const ask = page.getByRole('dialog', { name: /^Remove and block/ })
    await page.locator('.player-list li', { hasText: 'Grizzle' }).getByRole('button', { name: 'Remove and block' }).click()
    await expect(ask).toContainText('Invites are off, so there is no old link to worry about.')
    await ask.getByRole('button', { name: 'Remove and block', exact: true }).click()
    await expect(page.getByText('Grizzle is out, and that account can’t join this world again.')).toBeVisible()
    // (sync writes to the world's row too, before this)
    expect(state.writes.slice(state.writes.indexOf('RPC block_player'))).not.toContain('PATCH cloud_worlds')
    expect(state.links?.invite_token).toBeUndefined()

    // Now with a link that the server won't change.
    state.links = { invite_token: 'old-link' }
    await page.reload()
    await context.route('**/rest/v1/cloud_worlds*', (route) => (route.request().method() === 'PATCH' ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"no"}' }) : route.fallback()))
    await page.locator('.player-list li', { hasText: 'Sam' }).getByRole('button', { name: 'Remove and block' }).click()
    await ask.getByRole('button', { name: 'Remove and block, and make a new link' }).click()
    await expect(page.getByText('The invite link couldn’t be changed just now, so the old one still works for others: press “New link” above.')).toBeVisible()
    expect(state.world_members).toEqual([])
  })

  test('on a server that can’t block yet, the same button removes them and makes a new invite link, and says so', async ({ browser, device }) => {
    const state = emptyCloud({ world_members: [member('u-sam', 'Sam'), member('u-grizzle', 'Grizzle')], links: { invite_token: 'old-link' }, noTables: ['world_blocks'], rpc: { block_player: () => MISSING } })
    const g = await gm(browser, device, state)
    context = g.context
    const { page, w } = g
    await open(page, `${w}/settings?tab=players`)
    await page.locator('.player-list li', { hasText: 'Grizzle' }).getByRole('button', { name: 'Remove and block' }).click()
    const ask = page.getByRole('dialog', { name: 'Remove and block Grizzle?' })
    await expect(ask).toContainText('Blocking an account isn’t switched on yet, so this makes a new invite link instead')
    await expect(ask).not.toContainText('Their account can’t join')
    await ask.getByRole('button', { name: 'Remove and block' }).click()
    await expect(page.getByText('Grizzle is out, and the invite link they had no longer works.')).toBeVisible()
    expect(state.links!.invite_token).not.toBe('old-link')
    expect(state.world_members.map((m) => m.user_id)).toEqual(['u-sam'])
    // The new link comes before the removal, so a failure in between never leaves the old one working.
    expect(state.writes.indexOf('PATCH cloud_worlds')).toBeLessThan(state.writes.indexOf('DELETE world_members'))
    await expect(page.locator('.share-heading', { hasText: 'Players' }).first()).toBeVisible()
    await expect(page.locator(`input[value$="/join/${String(state.links!.invite_token)}"]`)).toBeVisible()
    await expect(page.locator('#settings-blocked')).toHaveCount(0)
  })

  test('reports a player: only what the form lists goes, and nothing from the world', async ({ browser, device }) => {
    const sent: Record<string, unknown>[] = []
    const state = emptyCloud({ world_members: [member('u-grizzle', 'Grizzle')], rpc: { send_report: (body) => (sent.push(body), { body: { ok: true } }) } })
    const g = await gm(browser, device, state)
    context = g.context
    const { page, w } = g
    const row = await theWorld(page)
    await putRows(page, 'worlds', [{ ...row, cloud: { enabled: true }, description: 'PLANTED-SECRET', gmNotes: 'PLANTED-SECRET', gmScreen: { notes: 'PLANTED-SECRET' } }])
    await open(page, `${w}/settings?tab=players`)
    await page.locator('.player-list li', { hasText: 'Grizzle' }).getByRole('button', { name: 'Report' }).click()
    await expect(form(page)).toContainText('About Grizzle, in The Lantern Road.')
    await expect(form(page).getByRole('button', { name: 'Send the report' })).toBeDisabled()
    await form(page).getByLabel('What is wrong?').selectOption('A child may be in danger')
    await expect(form(page)).toContainText('call the police or your emergency number first')
    await form(page).getByLabel('In your own words').fill('  Dreadful things.  ')
    await form(page).getByText('Everything that is sent').click()
    await expect(form(page)).toContainText('gm@example.com')
    await shot(page, `report-player-${device}`)
    // It ends as every window does: the way out, then the main button.
    expect(await form(page).locator('.row.end button').allInnerTexts()).toEqual(['Cancel', 'Send the report'])
    await form(page).getByRole('button', { name: 'Send the report' }).click()
    await expect(page.getByRole('dialog', { name: 'Your report is in' })).toContainText('who can answer you at gm@example.com')
    expect(sent).toHaveLength(1)
    expect(sent[0]).toEqual({
      report: { kind: 'player', reason: 'A child may be in danger', words: 'Dreadful things.', world: state.worldId, worldName: 'The Lantern Road', about: 'u-grizzle', aboutName: 'Grizzle', version: expect.stringMatching(/^\d+ \w+ \d{4}/) },
    })
    expect(JSON.stringify(sent)).not.toContain('PLANTED-SECRET')
  })

  test('About says the version, and a problem goes to the server or, without a place for it there, opens as an email', async ({ browser, device }) => {
    const sent: Record<string, unknown>[] = []
    let answer: { status?: number; body?: unknown } = { body: { ok: true } }
    const state = emptyCloud({ rpc: { send_report: (body) => (sent.push(body.report as Record<string, unknown>), answer) } })
    const g = await gm(browser, device, state)
    context = g.context
    const { page, w } = g
    await open(page, `${w}/settings?tab=about`)
    await expect(page.locator('.settings-main, main').first()).toContainText(/Version: \d+ \w+ \d{4}/)
    const report = async (words: string) => {
      await page.getByRole('button', { name: 'Report a problem' }).click()
      await form(page).getByLabel('What went wrong?').fill(words)
      await form(page).getByRole('button', { name: 'Send the report' }).click()
    }
    await report('The map went blank.')
    await page.getByRole('dialog', { name: 'Your report is in' }).getByRole('button', { name: 'Done' }).click()
    expect(sent[0]).toEqual({ kind: 'problem', reason: '', words: 'The map went blank.', screen: '/w/…/settings?tab=about', device: expect.stringMatching(/ by /), version: expect.any(String) })
    expect(JSON.stringify(sent)).not.toMatch(/lantern/i)

    // Ten in a day: the server says so, and the words aren't lost.
    answer = { body: { ok: false, why: 'limit' } }
    await report('And again.')
    await expect(byMail(page)).toContainText('You’ve sent 10 reports in a day')
    await byMail(page).getByRole('button', { name: 'Change it' }).click()
    await expect(form(page).getByLabel('What went wrong?')).toHaveValue('And again.')
    await page.keyboard.press('Escape')

    // Today's server: no such function. The email has it all, and the next one doesn't ask again.
    answer = MISSING
    await report('No place for this.')
    await expect(byMail(page)).toContainText('it goes from your own email instead')
    await shot(page, `report-mail-${device}`)
    const body = await mailBody(page)
    expect(body).toContain('No place for this.')
    expect(body).toMatch(/Screen: \/w\/…\/settings\?tab=about/)
    expect(body).toMatch(/Device: .+ by \d+/)
    expect(body).toMatch(/App version: \d+ \w+ \d{4}/)
    await page.keyboard.press('Escape')
    const before = sent.length
    await report('Nor this.')
    await expect(byMail(page)).toBeVisible()
    expect(sent.length).toBe(before)
  })

  test('sees coarse words as dots in names and questions, until they switch the filter off', async ({ browser, device }) => {
    const state = emptyCloud({
      world_members: [member('u-rude', `Rude ${SLUR}`)],
      player_questions: [{ id: 'q1', world_id: '', user_id: 'u-rude', entity_id: '', body: `Who is that ${SLUR}?`, answer: '', created_at: '2026-01-03T00:00:00Z', answered_at: null }],
    })
    const g = await gm(browser, device, state)
    context = g.context
    const { page, w } = g
    state.player_questions[0].world_id = state.worldId
    await open(page, `${w}/settings?tab=players&at=coarse-words`)
    const box = page.getByRole('checkbox', { name: /^Filter coarse words in what (players|they) write$/ })
    await expect(box).toBeChecked()
    await expect(page.locator('.player-list')).toContainText(`Rude ${DOTS}`)
    await shot(page, `coarse-${device}`)
    await open(page, `${w}/questions`)
    await expect(page.locator('main')).toContainText(`Who is that ${DOTS}?`)
    await expect(page.locator('main')).not.toContainText(SLUR)

    await open(page, `${w}/settings?tab=players&at=coarse-words`)
    await box.click()
    await expect.poll(async () => (await theWorld(page)).coarseWords).toBe(true)
    await open(page, `${w}/questions`)
    await expect(page.locator('main')).toContainText(`Who is that ${SLUR}?`)
    await open(page, `${w}/settings?tab=players&at=coarse-words`)
    await expect(box).not.toBeChecked()
    await box.click()
    await expect.poll(async () => 'coarseWords' in (await theWorld(page)) && (await theWorld(page)).coarseWords !== undefined).toBe(false)
  })
})

test.describe('the GM renames', () => {
  test.skip(({ device }) => device !== 'laptop', 'the same on a phone')
  test('a name shown with dots: the box starts from the real one, so the dots are never saved over it (N1)', async ({ browser, device }) => {
    test.setTimeout(120_000)
    const state = emptyCloud({ world_members: [member('u-rude', `Rude ${SLUR}`), { ...member('u-co', `Co ${SLUR}`), role: 'gm' }] })
    const g = await gm(browser, device, state)
    try {
      const { page, w } = g
      await open(page, `${w}/settings?tab=players&at=coarse-words`)
      for (const [real, shown] of [[`Rude ${SLUR}`, `Rude ${DOTS}`], [`Co ${SLUR}`, `Co ${DOTS}`]]) {
        const row = page.locator('.player-list li', { hasText: shown }).first()
        await expect(row).toBeVisible()
        await row.getByRole('button', { name: 'Rename' }).click()
        // (the row's words are now in a box: find it by that)
        const box = page.getByLabel('New name')
        await expect(box).toHaveValue(real)
        await box.fill(`${await box.inputValue()} B`)
        await box.press('Enter')
        await expect(box).toHaveCount(0)
      }
      expect(state.world_members.map((m) => m.display_name)).toEqual([`Rude ${SLUR} B`, `Co ${SLUR} B`])
      expect(JSON.stringify(state.world_members)).not.toContain('•')
      // Still dots on the screen.
      await expect(page.locator('.player-list').first()).toContainText(`${DOTS} B`)
      await expect(page.locator('main')).not.toContainText(SLUR)
    } finally {
      await g.context.close()
    }
  })
})

test.describe('a player and a reader', () => {
  test('a joined player reports the world, a page and what someone wrote; signed out and offline it is an email', async ({ page, world, device }) => {
    await offline(page)
    await page.goto('/')
    const copy = await makePlayerCopy(page, world, 'member')
    const shown = world.dump.entities.find((e) => e.type === 'location' && e.visibility === 'players')!
    try {
      await open(page, `/w/${copy.id}?tab=me`)
      await page.getByRole('button', { name: 'Report this world' }).click()
      await expect(form(page)).toContainText('not to your GM or anyone in the world')
      await form(page).getByLabel('What is wrong?').selectOption('Threats or bullying')
      await form(page).getByLabel('In your own words').fill('It is cruel.')
      await form(page).getByRole('button', { name: /Write it as an email|Send the report/ }).click()
      await expect(byMail(page)).toContainText('You’re offline')
      const said = await mailBody(page)
      // The world as its GM's cloud knows it, not this device's name for its copy.
      expect(said).toContain('Reference: world testcopy')
      expect(said).not.toContain('member-testcopy')
      await page.keyboard.press('Escape')

      await open(page, `/w/${copy.id}/e/${shown.id}@mtestcop`)
      await page.getByRole('button', { name: /^More/ }).first().click()
      await page.getByRole('button', { name: 'Report this page' }).or(page.getByRole('menuitem', { name: 'Report this page' })).click()
      await expect(form(page)).toContainText(shown.name)
      await form(page).getByLabel('What is wrong?').selectOption('Something else')
      await form(page).getByLabel('In your own words').fill('This one.')
      await shot(page, `report-page-${device}`)
      await form(page).getByRole('button', { name: /Write it as an email|Send the report/ }).click()
      const about = await mailBody(page)
      expect(about).toContain(`Page: ${shown.name}`)
      expect(about).toContain(`page ${shown.id}`)
      expect(about).not.toContain('@mtestcop')
      await page.keyboard.press('Escape')

      await open(page, `/w/${copy.id}?tab=journal`)
      if (device === 'phone') await page.getByRole('button', { name: /^Notes/ }).or(page.getByRole('tab', { name: /^Notes/ })).first().click()
      await page.getByRole('button', { name: 'Group notes' }).or(page.getByRole('tab', { name: 'Group notes' })).first().click()
      await page.getByRole('button', { name: 'Report what someone wrote' }).first().click()
      const who = form(page).getByLabel('Who is it about?')
      await expect(who.locator('option')).toHaveText(['Not sure, or more than one person', 'Ash', 'The GM'])
      await who.selectOption('Ash')
      await shot(page, `report-notes-${device}`)
    } finally {
      await copy.remove()
    }
  })

  test('a wiki reader reports the world by the link they hold', async ({ page, world, device }) => {
    await offline(page)
    await page.goto('/')
    const copy = await makePlayerCopy(page, world, 'wiki')
    try {
      await open(page, `/w/${copy.id}`)
      await page.locator('.wiki-footer').getByRole('button', { name: 'Report this world' }).click()
      await form(page).getByLabel('What is wrong?').selectOption('Copied work (copyright)')
      await form(page).getByLabel('In your own words').fill('This is my map.')
      await shot(page, `report-wiki-${device}`)
      await form(page).getByRole('button', { name: 'Write it as an email…' }).click()
      expect(await mailBody(page)).toMatch(/Wiki link: \S+\/shared\/testcopy/)
    } finally {
      await copy.remove()
    }
  })

  test('group notes show coarse words as dots to the others, and as typed once the GM allows them', async ({ page, world, device }) => {
    test.skip(device === 'phone', 'the same notes as on a laptop')
    await offline(page)
    await page.goto('/')
    const copy = await makePlayerCopy(page, world, 'member')
    const shared = await page.evaluate(
      (id) =>
        new Promise<Record<string, unknown>>((resolve) => {
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onsuccess = () => {
            const get = req.result.transaction('worlds').objectStore('worlds').get(id)
            get.onsuccess = () => (req.result.close(), resolve(get.result.shared))
          }
        }),
      copy.id,
    )
    try {
      await patchRecord(page, 'worlds', copy.id, { shared: { ...shared, notes: [{ entityId: '', shared: true, body: `- **Ash:** That ${SLUR} again.`, updatedBy: 'u-ash', updatedAt: new Date().toISOString() }] } })
      const notes = async () => {
        await open(page, `/w/${copy.id}?tab=journal`)
        await page.getByRole('button', { name: 'Group notes' }).or(page.getByRole('tab', { name: 'Group notes' })).first().click()
      }
      await notes()
      await expect(page.locator('main')).toContainText(`That ${DOTS} again.`)
      await expect(page.locator('main')).not.toContainText(SLUR)
      // The box to rewrite the notebook has what is really there, or dots would be saved over it.
      await page.getByRole('button', { name: 'Edit the whole notebook' }).click()
      await expect(page.locator('main textarea').filter({ hasText: SLUR }).or(page.locator('main textarea')).first()).toHaveValue(new RegExp(SLUR))
      await patchRecord(page, 'worlds', copy.id, { coarseWords: true })
      await notes()
      await expect(page.locator('main')).toContainText(`That ${SLUR} again.`)
    } finally {
      await copy.remove()
    }
  })
})

test('the GM reports an answer from the Archivist, told that it can hold secrets, and it goes only while it is ticked', async ({ page, world, device }) => {
  await page.addInitScript(({ id }) => sessionStorage.setItem(`codex.kept.ask:${id}`, JSON.stringify({ turns: [{ q: 'Who did it?', a: 'The reeve did it.' }], history: [], spent: 0 })), { id: world.id })
  await page.addInitScript(() => localStorage.setItem('ai.anthropicKey', 'sk-ant-test'))
  await open(page, `/w/${world.slug}/archivist`)
  await page.locator('.ask-a', { hasText: 'The reeve did it.' }).locator('xpath=ancestor-or-self::*[.//button[normalize-space()="Report"]][1]').getByRole('button', { name: 'Report', exact: true }).click()
  const tick = form(page).getByRole('checkbox', { name: /Send the answer too/ })
  await expect(tick).toBeChecked()
  await expect(form(page)).toContainText('It can hold secrets of your world')
  await form(page).getByLabel('What is wrong?').selectOption('Wrong or made up')
  await form(page).getByLabel('In your own words').fill('It was the miller.')
  await shot(page, `report-answer-gm-${device}`)
  await tick.uncheck()
  await form(page).getByRole('button', { name: 'Write it as an email…' }).click()
  expect(await mailBody(page)).not.toContain('The reeve did it')
  await byMail(page).getByRole('button', { name: 'Change it' }).click()
  await tick.check()
  await form(page).getByRole('button', { name: 'Write it as an email…' }).click()
  expect(await mailBody(page)).toContain('The answer: The reeve did it.')
})

test('the front page and the error screen both take a report, signed out as an email', async ({ page, world, device }) => {
  await open(page, '/')
  await page.getByRole('button', { name: 'Report a problem' }).click()
  await expect(form(page)).toContainText('You aren’t signed in')
  await form(page).getByLabel('What went wrong?').fill('The shelf is bare.')
  await form(page).getByRole('button', { name: 'Write it as an email…' }).click()
  await expect(byMail(page)).toContainText('You aren’t signed in')
  expect(await mailBody(page)).toContain('Screen: the front page')

  const now = Date.now()
  const broken = { id: 'report-test-broken', worldId: world.id, type: 'location', name: 'Report Test Broken', summary: '', body: '', gmNotes: 'PLANTED-SECRET', visibility: 'gm', tags: [], fields: 'not a list', createdAt: now, updatedAt: now }
  await putBack(page, 'entities', [[broken.id, broken]])
  try {
    await open(page, `/w/${world.slug}/p/report-test-broken`)
    await expect(page.locator('.error-screen')).toContainText('Something went wrong')
    await page.locator('.error-screen').getByRole('button', { name: 'Report a problem' }).click()
    await form(page).getByLabel('What went wrong?').fill('It broke.')
    await expect(form(page).getByRole('checkbox', { name: 'Send the error’s own words too' })).toBeChecked()
    await shot(page, `report-crash-${device}`)
    await form(page).getByRole('button', { name: 'Write it as an email…' }).click()
    const said = await mailBody(page)
    expect(said).toMatch(/The error: \w*Error/)
    expect(said).toContain('Screen: /w/…/p/…')
    expect(said).not.toContain('PLANTED-SECRET')
    expect(said).not.toMatch(/report.test.broken/i)
  } finally {
    await putBack(page, 'entities', [[broken.id, null]])
  }
})
