import type { Browser } from '@playwright/test'
import { expect, go, here, open, setView, test, type Device, type Page } from './fixtures'
import { checkScreen } from './lib/checks'
import { fakeCloud } from './lib/cloud'
import { CLOUD_ID, memberPayload, memberServer } from './lib/member'
import { makePlayerCopy, offline } from './lib/playerCopy'
import { patchRecord, putBack } from './lib/records'
import { PORT } from './lib/server'

/**
 * The last eight screens, on a laptop and a phone: the invite and wiki links, the wiki's front
 * page, Print, the players' TV screen, the scratchpad, "Not found" and players' Questions. Joined
 * players and wiki readers get a pretend player copy of the example world (tests/lib/playerCopy.ts),
 * with nothing GM-only in it, the way the server sends one. Each test puts back what it changed.
 * SHOTS_DIR=<folder> saves screenshots of these screens.
 */

async function shot(page: Page, name: string) {
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage: true })
}

/** Nothing new wrong: no error, no sideways scroll, and (on a phone) nothing too small to tap. */
async function tidy(page: Page, device: Device, notFound = false) {
  const found = await checkScreen(page, { phone: device === 'phone', notFound, errors: [] })
  expect(found.problems).toEqual([])
  if (device === 'phone') expect(found.smallExamples).toEqual([])
}

async function freshContext(browser: Browser, device: Device) {
  const phone = device === 'phone'
  const context = await browser.newContext({
    baseURL: `http://localhost:${PORT}`,
    serviceWorkers: 'block',
    viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 860 },
    ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}),
  })
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  return context
}

test.describe('Not found', () => {
  for (const view of ['gm', 'player'] as const)
    test(`an address that goes nowhere says so, with a way home (${view === 'gm' ? 'GM' : 'player'})`, async ({ page, world, device }) => {
      await setView(page, world, view)
      const w = `/w/${world.slug}`
      for (const address of [`${w}/no-such-section`, `${w}/no/such/place`]) {
        await open(page, address)
        await expect(page.getByRole('heading', { name: 'Not found' })).toBeVisible()
        await expect(page.getByText('There’s nothing at this address')).toBeVisible()
        await tidy(page, device, true)
      }
      await shot(page, `notfound-${view}-${device}`)
      await page.getByRole('link', { name: view === 'gm' ? 'Back to the Desk' : 'Back to the Common Room' }).click()
      await expect.poll(() => here(page)).toBe(w)
    })
})

test.describe('Not found, for a thing that isn’t there (FRAME-6)', () => {
  test('a missing page, map, session, campaign or story gets the one card: what, a way home, Recently deleted and search', async ({ page, world, device }) => {
    await setView(page, world, 'gm')
    const w = `/w/${world.slug}`
    for (const [address, heading] of [
      [`${w}/p/no-such-page`, 'This page isn’t here'],
      [`${w}/maps/nope`, 'This map isn’t here'],
      [`${w}/s/nope`, 'This session isn’t here'],
      [`${w}/c/nope`, 'This campaign isn’t here'],
      [`${w}/stories/nope`, 'This story isn’t here'],
    ]) {
      await open(page, address)
      await expect(page.getByRole('heading', { name: heading })).toBeVisible()
      await expect(page).toHaveTitle(`Not found · ${world.world.name}`)
      await expect(page.locator('.nothing-here').getByRole('link', { name: 'Recently deleted' })).toHaveAttribute('href', `${w}/settings?tab=data&at=deleted`)
      await expect(page.locator('.nothing-here').getByRole('link', { name: 'Back to the Desk' })).toBeVisible()
      await tidy(page, device, true)
    }
    await page.locator('.nothing-here').getByRole('button', { name: 'Search' }).click()
    await expect(page.getByRole('dialog', { name: 'Search' })).toBeVisible()
    await page.keyboard.press('Escape')
    // A world that isn't on this device.
    await open(page, '/w/no-such-world')
    await expect(page.getByRole('heading', { name: 'This world isn’t here' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Go to your worlds' })).toHaveAttribute('href', '/')
  })
})

test.describe('Print', () => {
  test('the controls are fingertip-sized, the paper has no links, and Back from a fresh tab opens the page', async ({ page, world, device }) => {
    const ford = world.page('Ford Street')
    await open(page, `/w/${world.id}/print/e/${ford.id}`)
    await expect(page.locator('.print-sheet h1')).toHaveText('Ford Street')
    // Page names in the text are words on paper, not links into the app.
    await expect(page.locator('.print-sheet a')).toHaveCount(0)
    await expect(page.locator('.print-sheet .wikilink').first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Your copy' })).toHaveAttribute('aria-pressed', 'true')
    await tidy(page, device)
    await shot(page, `print-page-gm-${device}`)
    await page.getByRole('button', { name: 'Players’ copy' }).click()
    await expect(page.locator('.print-note')).toContainText('GM-only passages, GM notes and GM-only pages are left out')
    await shot(page, `print-page-players-${device}`)
    // Opened straight from its address, there's no step to go back to: Back opens the page itself.
    await page.getByRole('button', { name: 'Back' }).click()
    await expect.poll(() => here(page)).toBe(`/w/${world.slug}/p/${world.pageSlug('Ford Street')}`)
  })

  test('a GM-only session’s player copy says why it’s empty, with the way back', async ({ page, world, device }) => {
    await open(page, `/w/${world.id}/print/s/${world.session(1).id}?copy=players`)
    await expect(page.getByText('This session is GM only, so a players’ copy would be empty')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Back to the world' })).toBeVisible()
    await tidy(page, device, true)
    await shot(page, `print-session-players-${device}`)
  })
})

test('the players’ TV screen: a calm waiting screen, then what the GM shows, with no links to wander off by', async ({ page, world, device }) => {
  await open(page, `/screen/${world.slug}`)
  await expect(page.getByRole('heading', { name: world.world.name })).toBeVisible()
  await expect(page.getByText('What your GM shows the table appears here')).toBeVisible()
  await shot(page, `tv-idle-${device}`)
  const before = await patchRecord(page, 'worlds', world.id, {
    showing: { id: 'sh', kind: 'text', title: 'A letter sealed in red wax', text: 'Meet me on [[Ford Street]] at moonrise. Come alone.', at: Date.now() },
  })
  try {
    await open(page, `/screen/${world.slug}`)
    await expect(page.getByRole('heading', { name: 'A letter sealed in red wax' })).toBeVisible()
    await expect(page.locator('.players-screen').getByText('Ford Street')).toBeVisible()
    await expect(page.locator('.players-screen a')).toHaveCount(0)
    await tidy(page, device)
    await shot(page, `tv-showing-${device}`)
  } finally {
    await putBack(page, 'worlds', [[world.id, before!]])
  }
})

test('the scratchpad without players says what it is for, and the GM’s way to invite them', async ({ page, world, device }) => {
  await open(page, `/w/${world.slug}/scratchpad`)
  await expect(page.getByRole('heading', { name: 'Group notes' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Players and sharing' })).toHaveAttribute('href', /settings\?tab=players/)
  await tidy(page, device)
  await shot(page, `scratchpad-gm-${device}`)
})

test.describe('invite and wiki links', () => {
  test('an invite link signed out: Create an account first, “I already have one” beside it, and where the email went (question 5)', async ({ page, device }) => {
    await open(page, '/join/test-token')
    const card = page.locator('.join-card')
    await expect(card).toContainText('First, a free account, so your GM knows it’s you.')
    await tidy(page, device)
    await shot(page, `join-signed-out-${device}`)
    // Either button opens the box on its own side.
    await card.getByRole('button', { name: 'I already have one' }).click()
    await expect(page.getByRole('dialog', { name: 'Sign in' })).toBeVisible()
    await page.keyboard.press('Escape')
    await card.getByRole('button', { name: 'Create an account' }).click()
    const box = page.getByRole('dialog', { name: 'Create an account' })
    await expect(box.getByRole('button', { name: 'I already have one' })).toBeVisible()
    // The account needs its email confirmed: the box says where it went and what the link does.
    const asked: { path: string; body: { email?: string }; to: string | null }[] = []
    await page.route('https://ysrxumagiiaoihlhofqt.supabase.co/auth/v1/**', (route) => {
      const url = new URL(route.request().url())
      asked.push({ path: url.pathname, body: route.request().postDataJSON() as { email?: string }, to: url.searchParams.get('redirect_to') })
      return route.fulfill({ json: { id: 'u-new', email: 'sam@example.com', identities: [{}], user_metadata: {} } })
    })
    await box.getByLabel('Email').fill('sam@example.com')
    await box.getByLabel('Password', { exact: true }).fill('a long password 1')
    await box.getByRole('button', { name: 'Create account' }).click()
    const sent = page.getByRole('dialog', { name: 'Check your email' })
    await expect(sent).toContainText(`We’ve sent a link to sam@example.com. Open it on this ${device === 'phone' ? 'phone' : 'device'} and you’ll land in the game.`)
    await expect(sent.getByRole('button', { name: /Send it again \(in \d+ s\)/ })).toBeDisabled()
    // The email's link comes back to this very invite.
    expect(asked.find((a) => a.path.endsWith('/signup'))?.to).toContain('/join/test-token')
    await tidy(page, device)
    // A co-GM isn't a player: no GM to know it's them, and no game to land in.
    await open(page, '/join/test-token?as=gm')
    await expect(page.getByRole('heading', { name: /co-GM a world/ })).toBeVisible()
    await expect(page.getByText('First, you need a free account.')).toBeVisible()
    await expect(page.getByText('knows it’s you')).toHaveCount(0)
    await tidy(page, device)
  })

  test('the invite’s heading flows as words: its icon at the first line, its “?” after the last word, however long the world’s name', async ({ browser, device }) => {
    const context = await freshContext(browser, device)
    try {
      const page = await context.newPage()
      const server = await memberServer(page)
      for (const world of ['Io', 'The Long and Terrible Winter of the Nine Drowned Kings and Bells', 'The Winter of Nine Drowned Kings']) {
        server.answers.invite_preview = () => ({ body: { world } })
        await page.goto('/join/test-token')
        const heading = page.getByRole('heading', { name: new RegExp(`You’re invited to ${world}`) })
        await expect(heading).toBeVisible()
        const at = await heading.evaluate((h) => {
          const words = [...h.childNodes].filter((n) => n.nodeType === 3 && n.textContent!.trim())
          const lines = (n: Node) => { const r = document.createRange(); r.selectNodeContents(n); return [...r.getClientRects()] }
          const [icon, help] = [h.querySelector('svg')!.getBoundingClientRect(), h.querySelector('.help-button')!.getBoundingClientRect()]
          const last = words.flatMap(lines).at(-1)!
          // By its middle: on a phone the 44 px a finger gets reaches a little over the word beside it.
          const middle = { x: (help.left + help.right) / 2, y: (help.top + help.bottom) / 2 }
          return { icon: icon.top < lines(words.find((w) => /You/.test(w.textContent!))!)[0].bottom && icon.bottom > lines(words.find((w) => /You/.test(w.textContent!))!)[0].top, help: middle.y > last.top && middle.y < last.bottom && middle.x > last.right }
        })
        expect(at, world).toEqual({ icon: true, help: true })
      }
    } finally {
      await context.close()
    }
  })

  test('joining says what is missing, warns about an email address, says Joining…, and offers the way in to someone already in it (question 5)', async ({ browser, device }) => {
    const context = await freshContext(browser, device)
    try {
      const page = await context.newPage()
      const server = await memberServer(page)
      server.answers.invite_preview = () => ({ body: { world: 'The Test Marches', from: 'Robin' } })
      server.answers.member_world = () => ({ body: memberPayload([]) })
      await page.goto('/join/test-token')
      const name = page.getByLabel('What should the table call you?')
      await page.getByRole('button', { name: 'Join the world' }).click()
      await expect(page.getByRole('alert')).toHaveText('Type the name the table should call you.')
      await name.fill('sam@example.com')
      await expect(page.getByText('That’s an email address, and everyone in the world will see it.')).toBeVisible()
      expect(server.asked.map((a) => a.what)).not.toContain('join_world')
      await name.fill('Sam')
      let answer = () => {}
      await page.route('**/rest/v1/rpc/join_world', async (route) => {
        await new Promise<void>((done) => (answer = done))
        await route.fulfill({ status: 400, json: { message: 'This invite link has been turned off' } })
      })
      await page.getByRole('button', { name: 'Join the world' }).click()
      await expect(page.getByRole('button', { name: 'Joining…' })).toBeDisabled()
      await expect(page.getByText('Joining The Test Marches. Bringing it to this device can take a few seconds.')).toBeVisible()
      await tidy(page, device)
      answer()
      await expect(page.getByRole('alert').first()).toBeVisible()
      // Someone who is in that world already: straight in, with nothing sent to join it again.
      server.answers.my_memberships = () => ({ body: [{ cloudId: CLOUD_ID, name: 'The Test Marches' }] })
      await page.goto('/join/test-token')
      await expect(page.getByRole('heading', { name: 'You’re already in The Test Marches' })).toBeVisible()
      await tidy(page, device)
      await page.getByRole('button', { name: 'Open the world' }).click()
      await expect(page).toHaveURL(/\/w\//)
      await expect(page.getByRole('heading', { level: 1, name: /Welcome/ })).toBeVisible()
      // Two worlds of that name: it can't tell which, so it says nothing of it.
      server.answers.my_memberships = () => ({ body: [{ cloudId: CLOUD_ID, name: 'The Test Marches' }, { cloudId: 'other', name: 'The Test Marches' }] })
      await page.goto('/join/test-token')
      await expect(page.getByRole('heading', { name: /You’re invited to The Test Marches/ })).toBeVisible()
      await page.waitForTimeout(500)
      await expect(page.getByText('You’re already in')).toHaveCount(0)
    } finally {
      await context.close()
    }
  })

  test('an invite link signed in: say what to call you (a real name, not the link), then join', async ({ browser, device }) => {
    const context = await freshContext(browser, device)
    try {
      const state = { worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] as string[] }
      await fakeCloud(context, state)
      const page = await context.newPage()
      await page.goto('/join/test-token')
      const box = page.getByLabel('What should the table call you?')
      await expect(box).toBeVisible()
      await expect(page.getByRole('button', { name: 'Join the world' })).toBeVisible()
      await tidy(page, device)
      await shot(page, `join-signed-in-${device}`)
      // A name is needed, and the invite link pasted into the box isn't one: nothing is sent.
      await expect(box).toHaveAttribute('required', '')
      await box.fill('https://wardedatlas.com/join/test-token')
      await expect(page.getByRole('alert')).toContainText('looks like the invite link')
      await page.getByRole('button', { name: 'Join the world' }).click()
      // (Asking which world the link is for only reads: 18g.)
      expect(state.writes.filter((w) => w !== 'RPC invite_preview')).toEqual([])
      await box.fill('Sam')
      await expect(page.getByText('Others in the world will see you as “Sam”')).toBeVisible()
      await page.getByRole('button', { name: 'Join the world' }).click()
      await expect.poll(() => state.writes).toContain('RPC join_world')
    } finally {
      await context.close()
    }
  })

  test('an invite link signed in names its world and who sent it, and reads as before while the server can’t say (18g)', async ({ browser, device }) => {
    const context = await freshContext(browser, device)
    try {
      const state = { worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] as string[] }
      await fakeCloud(context, state)
      const page = await context.newPage()
      // The server before 20261220000000_invite_preview.sql: no such function. The screen is as it was.
      await page.route('**/rest/v1/rpc/invite_preview', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ code: 'PGRST202', message: 'Could not find the function' }) }))
      await page.goto('/join/test-token-0123456789abcdef')
      await expect(page.getByLabel('What should the table call you?')).toBeVisible()
      await expect(page.getByRole('heading', { name: /You’re invited to a world/ })).toBeVisible()
      await expect(page.getByText('Your GM has invited you to play.')).toBeVisible()
      // With it: the world's name and who sent the link, before joining.
      await page.unroute('**/rest/v1/rpc/invite_preview')
      await page.route('**/rest/v1/rpc/invite_preview', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ world: 'Vael Ardith', from: 'Brayden' }) }))
      await page.reload()
      await expect(page.getByRole('heading', { name: /You’re invited to Vael Ardith/ })).toBeVisible()
      await expect(page.getByText('Brayden, your GM, has invited you to play.')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Join the world' })).toBeVisible()
    } finally {
      await context.close()
    }
  })

  test('an invite opened and left without joining never traps Back on the invite page', async ({ browser, device }) => {
    const context = await freshContext(browser, device)
    try {
      const state = { worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] as string[] }
      await fakeCloud(context, state)
      const page = await context.newPage()
      // An invite remembered by an older version (no date on it) is let go, not followed.
      await page.goto('/')
      await page.evaluate(() => localStorage.setItem('codex.pendingInvite', 'old-token'))
      await page.goto('/')
      await expect(page.getByRole('heading', { name: /Your worlds/ })).toBeVisible()
      expect(page.url()).not.toContain('/join/')
      // Signed in, looking at an invite and going back: the front page stays put, and so does Back.
      await page.goto('/join/test-token')
      await expect(page.getByLabel('What should the table call you?')).toBeVisible()
      await page.goBack()
      await expect(page.getByRole('heading', { name: /Your worlds/ })).toBeVisible()
      await page.waitForTimeout(500)
      expect(page.url()).not.toContain('/join/')
      // There's always a way out that doesn't need Back.
      await page.goto('/join/test-token')
      await page.getByRole('link', { name: 'Not now, go to your worlds' }).click()
      await expect(page.getByRole('heading', { name: /Your worlds/ })).toBeVisible()
      expect(page.url()).not.toContain('/join/')
    } finally {
      await context.close()
    }
  })

  test('a wiki link that can’t be opened says so, with Try again and the way to your worlds', async ({ page, device }) => {
    await open(page, '/shared/test-token')
    await expect(page.getByRole('heading', { name: 'Couldn’t open this wiki' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Go to your worlds' })).toBeVisible()
    await tidy(page, device)
    await shot(page, `shared-error-${device}`)
  })
})

test.describe('a joined player and a wiki reader (pretend player copies)', () => {
  // Screenshots of the long wiki page (SHOTS_DIR) can take a while to save.
  test.describe.configure({ timeout: 120_000 })

  test('a joined player’s old Questions address opens Ask your GM in the Journal: ask, then what they asked with the answers', async ({ page, world, device }) => {
    await offline(page)
    await page.goto('/')
    const copy = await makePlayerCopy(page, world, 'member')
    try {
      await open(page, `/w/${copy.id}/questions`)
      await expect(page.getByRole('heading', { name: /Questions for your GM/ })).toBeVisible()
      expect(new URL(page.url()).search).toBe('?tab=journal&at=questions')
      const box = page.locator('#questions')
      await expect(box).toBeInViewport()
      await expect(box.getByPlaceholder(/^Ask your GM anything/)).toBeVisible()
      // Everything they asked is there, answered or not.
      await expect(box.getByText('Did we ever learn who hired the thugs?')).toBeVisible()
      await expect(box.getByText('Not yet. Ask around the docks.')).toBeVisible()
      await expect(box.getByText('Can my character spend the week studying the old map?')).toBeVisible()
      await expect(box.getByText('Waiting for an answer.')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Take it back' })).toBeVisible()
      await tidy(page, device)
      await shot(page, `questions-player-${device}`)
      await open(page, `/w/${copy.id}/no/such/place`)
      await expect(page.getByRole('link', { name: 'Back to the Common Room' })).toBeVisible()
    } finally {
      await copy.remove()
    }
  })

  test('a joined player changes their own name from Me', async ({ page, world, device }) => {
    await offline(page)
    const sent: { uid: string; name: string }[] = []
    await page.route('**/rest/v1/rpc/rename_member', async (route) => {
      sent.push(route.request().postDataJSON())
      await route.fulfill({ status: 204, body: '' })
    })
    await page.goto('/')
    const copy = await makePlayerCopy(page, world, 'member')
    try {
      await open(page, `/w/${copy.id}?tab=me`)
      await expect(page.getByText('Everyone here sees you as')).toContainText('Sam')
      await page.getByRole('button', { name: 'Change my name' }).click()
      const box = page.getByLabel('Your name', { exact: true })
      await box.fill('https://wardedatlas.com/join/abc')
      await page.getByRole('button', { name: 'Save' }).click()
      await expect(page.getByRole('alert')).toContainText('looks like the invite link')
      expect(sent).toEqual([])
      await box.fill('Samwise')
      await page.getByRole('button', { name: 'Save' }).click()
      await expect(page.getByText('Everyone here sees you as')).toContainText('Samwise')
      expect(sent).toEqual([expect.objectContaining({ uid: 'u-sam', name: 'Samwise' })])
      // Big enough for a fingertip on a phone (the rest of Me is checked by the screens test).
      if (device === 'phone') expect((await page.getByRole('button', { name: 'Change my name' }).boundingBox())!.height).toBeGreaterThanOrEqual(44)
    } finally {
      await copy.remove()
    }
  })

  test('the scratchpad saves what a player typed when they leave without clicking away', async ({ page, world, device }) => {
    await offline(page)
    const sent: { body: string; shared: boolean }[] = []
    await page.route('**/rest/v1/rpc/save_player_note', async (route) => {
      sent.push(route.request().postDataJSON())
      await route.fulfill({ status: 200, contentType: 'application/json', body: 'null' })
    })
    await page.goto('/')
    const copy = await makePlayerCopy(page, world, 'member')
    try {
      await open(page, `/w/${copy.id}/scratchpad`)
      await expect(page.getByRole('heading', { name: /Group notes/ })).toBeVisible()
      await tidy(page, device)
      await shot(page, `scratchpad-player-${device}`)
      await page.getByPlaceholder('Anything you want to remember…').fill('Ask the fence about the red wax.')
      // Off to another screen inside the app, the box still focused.
      await go(page, `/w/${copy.id}?tab=party`)
      await expect.poll(() => sent.length).toBe(1)
      expect(sent[0]).toMatchObject({ body: 'Ask the fence about the red wax.', shared: false })
    } finally {
      await copy.remove()
    }
  })

  test('the wiki’s front page and its “Not found”', async ({ page, world, device }) => {
    await offline(page)
    await page.goto('/')
    const copy = await makePlayerCopy(page, world, 'wiki')
    try {
      await open(page, `/w/${copy.id}`)
      await expect(page.getByText('Public wiki · read only')).toBeVisible()
      await expect(page.getByRole('heading', { name: 'Browse' })).toBeVisible()
      await tidy(page, device)
      await shot(page, `wiki-home-${device}`)
      await page.getByRole('searchbox', { name: 'Search this world' }).fill('Ford')
      await expect(page.locator('.wiki-home .entity-list').first().getByRole('link').first()).toBeVisible()
      await tidy(page, device)
      await open(page, `/w/${copy.id}/no-such-section`)
      await expect(page.getByRole('heading', { name: 'Not found' })).toBeVisible()
      await page.getByRole('link', { name: 'Back to the front page' }).click()
      await expect.poll(() => here(page)).toMatch(/^\/w\/[^/]+$/)
    } finally {
      await copy.remove()
    }
  })

  test('a link the GM copied opens in a player’s copy, and a GM-only page still doesn’t', async ({ page, world }) => {
    await offline(page)
    await page.goto('/')
    const copy = await makePlayerCopy(page, world, 'wiki')
    try {
      // The copy keeps every id with a tail of its own; the GM's address has the id without it.
      const shown = world.playerPages.find((e) => e.type === 'npc')!
      await open(page, `/w/${copy.id}/p/${shown.id}`)
      await expect(page.getByRole('heading', { name: shown.name, level: 1 })).toBeVisible()
      const secret = world.dump.entities.find((e) => e.visibility === 'gm' && e.type === 'npc' && !e.template)!
      await open(page, `/w/${copy.id}/p/${secret.id}`)
      await expect(page.getByRole('heading', { name: 'This page isn’t here' })).toBeVisible()
      // (this copy has no campaign, so it reads as a wiki: no GM to share anything, JOURNEYS-32)
      await expect(page.getByText('It may have been removed, or it hasn’t been made public.')).toBeVisible()
      await expect(page.locator('body')).not.toContainText(secret.name)
    } finally {
      await copy.remove()
    }
  })

  test('a wiki reader opening the table’s own screens by address gets a plain note instead', async ({ page, world }) => {
    await offline(page)
    await page.goto('/')
    const copy = await makePlayerCopy(page, world, 'wiki')
    try {
      await open(page, `/w/${copy.id}/questions`)
      await expect(page.getByText('Questions are for players who have joined this world with an invite.')).toBeVisible()
      await expect(page.getByText('Switch back to the GM view')).toHaveCount(0)
      for (const [where, note] of [
        ['loot', 'Party loot is for the players at the table.'],
        ['threads', 'Leads are for the players at the table.'],
        ['clocks', 'Clocks are for the players at the table.'],
        // The GM's tools say whose they are, with no GM view to “switch back” to (PLAYERS-17).
        ['sounds', 'The music page is a tool for'],
        ['assets', 'Files are tools for'],
      ]) {
        await open(page, `/w/${copy.id}/${where}`)
        await expect(page.getByText(note)).toBeVisible()
        await expect(page.getByText('Switch back to the GM view')).toHaveCount(0)
      }
    } finally {
      await copy.remove()
    }
  })
})

test.describe('Dialogs on small screens', () => {
  // A tall dialog fits the window and scrolls inside itself, so its buttons can always be reached (a phone held sideways, a very short laptop window).
  for (const [label, size] of [['a phone sideways', { width: 390, height: 380 }], ['a very short laptop window', { width: 1366, height: 400 }]] as const)
    test(`a tall dialog’s buttons can be scrolled to and pressed on ${label}`, async ({ page, world }) => {
      await page.setViewportSize(size)
      await open(page, `/w/${world.slug}/maps`)
      await page.getByRole('button', { name: 'Draw a new map' }).first().click()
      const dialog = page.getByRole('dialog', { name: 'Draw a new map' })
      await expect(dialog).toBeVisible()
      const box = (await dialog.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(size.width)
      expect(box.y + box.height).toBeLessThanOrEqual(size.height)
      // The dialog itself scrolls...
      expect(await dialog.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
      await dialog.getByLabel('Name').fill('Dialog test')
      const start = dialog.getByRole('button', { name: 'Start drawing' })
      await start.scrollIntoViewIfNeeded()
      // ...and the button is what you hit at its middle (not something behind the dialog).
      expect(
        await start.evaluate((el) => {
          const r = el.getBoundingClientRect()
          const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
          return hit === el || el.contains(hit)
        }),
      ).toBe(true)
      await dialog.getByRole('button', { name: 'Cancel' }).click()
      await expect(dialog).toBeHidden()
    })
})
