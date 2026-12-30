import type { Page } from '@playwright/test'
import { expect, open, test } from './fixtures'

/**
 * Asked once on each device before anything goes to an AI service (src/ai/agreed.tsx): what goes, to which
 * company and where it is, OK or Cancel.
 *  - Cancel sends nothing; OK sends, and the next press doesn't ask again;
 *  - each service has its own yes (Claude, ChatGPT);
 *  - World settings › This device › AI tools lists them and takes one back, with Undo.
 * The players' Archivist asks its own question: tests/players-ask.spec.ts.
 */

test.skip(({ device }) => device !== 'laptop', 'laptop only')

const clear = (page: Page) => page.evaluate(() => localStorage.removeItem('codex.ai'))
const question = (page: Page, title: string) => page.getByRole('dialog').filter({ hasText: title })

test('a Claude button asks before it sends: Cancel sends nothing, OK sends, and it is asked once', async ({ page, world }) => {
  const sent: string[] = []
  await page.route('https://api.anthropic.com/**', async (route) => {
    if (route.request().method() === 'POST') sent.push(route.request().postData() ?? '')
    await route.fulfill({ status: 401, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' }, body: JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'pretend' } }) })
  })
  await page.goto('/')
  await page.evaluate(() => localStorage.setItem('codex.ai', JSON.stringify({ anthropicKey: 'sk-ant-pretend' })))
  try {
    await open(page, `/w/${world.slug}/s/${world.session(1).id}?tab=notes`)
    const write = page.locator('.recap-panel').getByRole('button', { name: /Write it now/ })
    await write.click()
    const ask = question(page, 'Send this to Claude?')
    await expect(ask).toContainText('to Anthropic, the company in the United States that makes Claude')
    await expect(ask.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', '/privacy.html')
    await ask.getByRole('button', { name: 'Cancel' }).click()
    await expect(ask).toHaveCount(0)
    await expect(write).toBeVisible()
    await page.waitForTimeout(300)
    expect(sent).toHaveLength(0)

    await write.click()
    await ask.getByRole('button', { name: 'OK, send it' }).click()
    await expect(page.locator('.recap-panel .error')).toContainText('Anthropic didn’t accept the API key')
    expect(sent).toHaveLength(1)
    // Not asked again, after a reload either.
    await page.reload()
    await write.click()
    await expect.poll(() => sent.length).toBe(2)
    await expect(ask).toHaveCount(0)
  } finally {
    await clear(page)
  }
})

test('“Open in…” asks for each company by itself, then opens; settings take a yes back, with Undo', async ({ page, world }) => {
  const context = page.context()
  const chat = /^https:\/\/(claude\.ai|chatgpt\.com)\//
  await context.route(chat, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>A new chat</title>' }))
  await page.goto('/')
  await clear(page)
  const opened: string[] = []
  page.on('popup', (p) => void opened.push(p.url()))
  try {
    await open(page, `/w/${world.slug}/s/${world.session(1).id}?tab=notes`)
    const panel = page.locator('.recap-panel')
    await panel.getByRole('link', { name: 'Open in ChatGPT' }).click()
    const gpt = question(page, 'Send this to ChatGPT?')
    await expect(gpt).toContainText('OpenAI, the company in the United States that makes ChatGPT')
    await gpt.getByRole('button', { name: 'Cancel' }).click()
    await page.waitForTimeout(300)
    expect(opened).toHaveLength(0)

    await panel.getByRole('link', { name: 'Open in ChatGPT' }).click()
    const [tab] = await Promise.all([page.waitForEvent('popup'), gpt.getByRole('button', { name: 'OK, open it' }).click()])
    await tab.close()
    await expect(panel.getByPlaceholder('Paste the reply here')).toBeVisible()
    // Claude is another company: it has its own question.
    await panel.getByRole('link', { name: 'Open in Claude' }).click()
    const claude = question(page, 'Send this to Claude?')
    const [other] = await Promise.all([page.waitForEvent('popup'), claude.getByRole('button', { name: 'OK, send it' }).click()])
    await other.close()

    await open(page, `/w/${world.slug}/settings?tab=device&at=ai-agreed`)
    const list = page.locator('#settings-ai-agreed')
    await expect(list.getByRole('listitem')).toHaveCount(2)
    await list.getByRole('button', { name: 'Take back your OK to ChatGPT' }).click()
    await expect(list).not.toContainText('ChatGPT')
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(list).toContainText('OpenAI, United States')
    await list.getByRole('button', { name: 'Take back your OK to Claude' }).click()
    await expect(list.getByRole('listitem')).toHaveCount(1)

    await open(page, `/w/${world.slug}/s/${world.session(1).id}?tab=notes`)
    await panel.getByRole('link', { name: 'Open in Claude' }).click()
    await expect(claude).toBeVisible()
    await claude.getByRole('button', { name: 'Cancel' }).click()
  } finally {
    await context.unroute(chat)
    await clear(page)
  }
})

test('an “Open in…” link keeps no words in its address once pressed, nor after the yes is taken back (N2)', async ({ page, world }) => {
  const context = page.context()
  const chat = /^https:\/\/(claude\.ai|chatgpt\.com)\//
  await context.route(chat, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>A new chat</title>' }))
  await page.goto('/')
  await page.evaluate(() => localStorage.setItem('codex.ai', JSON.stringify({ agreed: { claude: 1 } })))
  try {
    await open(page, `/w/${world.slug}/p/${world.pageSlug('Tam Sixfingers')}`)
    await page.getByRole('button', { name: 'Lines in character' }).click()
    const lines = page.locator('.npc-lines')
    await lines.getByLabel('What’s happening').fill('ZQ-SECRET is in the cellar')
    const link = lines.getByRole('link', { name: 'Open in Claude' })
    const [tab] = await Promise.all([page.waitForEvent('popup'), link.click()])
    // The press itself still opens the chat with everything filled in.
    await expect.poll(() => tab.url()).toMatch(/^https:\/\/claude\.ai\/new\?q=.*ZQ-SECRET/)
    await tab.close()
    // Taken back while the link is still on the screen (in another tab): a middle click opens an empty chat.
    await page.evaluate(() => localStorage.setItem('codex.ai', '{}'))
    // Read off the link at the moment the browser follows it, once the app has had its say. (The tab a middle
    // click opens has no opener, and Playwright doesn't always get to answer for it: its address can stay empty.)
    const followed = page.evaluate(
      () =>
        new Promise<string>((resolve) =>
          window.addEventListener('auxclick', (e) => {
            e.preventDefault()
            resolve((e.target as Element).closest('a')!.href)
          }, { once: true }),
        ),
    )
    await link.click({ button: 'middle' })
    expect(await followed).toBe('https://claude.ai/new')
    await expect(link).toHaveAttribute('href', 'https://claude.ai/new')
  } finally {
    await context.unroute(chat)
    await page.evaluate(() => sessionStorage.clear())
    await clear(page)
  }
})
