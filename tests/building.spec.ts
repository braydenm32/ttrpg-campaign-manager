import type { Browser } from '@playwright/test'
import { expect, here, open, test, type Device, type Page } from './fixtures'
import { PORT } from './lib/server'
import { leaveFirstGame } from './lib/firstGame'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { putBack, type Row } from './lib/records'

/**
 * Worldbuilding worlds, on a laptop and a phone: a world with no campaign shows no game tools
 * (no Session area, no Campaign area, History stays, pages say Private and Public, an NPC is a
 * Person); starting a campaign brings the game back; "Hide game tools" in World settings tucks it
 * away again. And text boxes: the grip along the bottom edge drags a box taller, the height is
 * remembered, and "Write full screen" gives the box the whole window.
 */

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

const areas = (page: Page, device: Device) => page.locator(device === 'phone' ? '.bottom-bar' : '.areas')

async function newWorld(page: Page, name: string, game = false) {
  await page.goto('/')
  await page.getByRole('button', { name: /New world/ }).click()
  await page.getByLabel('Name').fill(name)
  await page.getByLabel(game ? /Running a game in it/ : /Just building it for now/).check()
  await page.getByRole('button', { name: 'Create world' }).click()
  await page.waitForURL(/\/w\/[^/]+/)
  // A game world opens on Your first game (tests/first-game.spec.ts): left for the ordinary way, the New campaign box.
  if (game) await leaveFirstGame(page)
  return here(page).split('?')[0]
}

test('a world with no campaign is a worldbuilding world; a campaign brings the game back, and the switch hides it again', async ({ browser, device }) => {
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    const w = await newWorld(page, 'Quiet Marches')
    // The menus: no Session or Campaign, and History is there (on a phone, the bar's Story is called History,
    // and holds Stories too; on a laptop Stories is an area of its own under History, 22a).
    await expect(areas(page, device).getByRole('link', { name: /Atlas/ })).toBeVisible()
    await expect(areas(page, device).getByRole('link', { name: /Session/ })).toHaveCount(0)
    await expect(areas(page, device).getByRole('link', { name: /Story/ })).toHaveCount(0)
    await expect(areas(page, device).getByRole('link', { name: 'History', exact: true })).toBeVisible()
    await expect(areas(page, device).getByRole('link', { name: 'Stories', exact: true })).toHaveCount(device === 'phone' ? 0 : 1)
    await expect(areas(page, device).getByRole('link', { name: 'Campaign', exact: true })).toHaveCount(0)
    // The Desk is about the world.
    await expect(page.locator('.world-so-far')).toBeVisible()
    await expect(page.locator('.needs-you')).toHaveCount(0)
    // A new person: "Person", not "NPC", and Private or Public, with nothing about players.
    await page.getByRole('button', { name: 'New page', exact: true }).click()
    await expect(page.getByRole('menuitem', { name: /NPC/ })).toHaveCount(0)
    await expect(page.getByRole('menuitem', { name: /Quest/ })).toHaveCount(0)
    await page.getByRole('menuitem', { name: /Person/ }).click()
    const vis = page.locator('.vis-choice')
    await expect(vis.getByRole('button', { name: 'Private' })).toBeVisible()
    await expect(vis.getByRole('button', { name: 'Public' })).toBeVisible()
    await expect(page.locator('form.editor')).not.toContainText('GM only')
    await expect(page.locator('form.editor')).not.toContainText('GM notes')
    await expect(page.locator('form.editor')).toContainText('Private notes')
    await expect(page.locator('form.editor')).not.toContainText('Secret for')
    // Everything has no empty tiles for the game's kinds (PAGES-22 d: “Random tables 0”).
    await open(page, `${w}/everything`)
    await expect(page.locator('main')).not.toContainText(/Random tables|Shops|Player characters/)
    // With no campaign, World settings says the game tools are off, with the way to bring them in (WORLDBUILDING-10).
    await open(page, `${w}/settings?tab=features`)
    await expect(page.locator('#settings-game .feature-status')).toHaveText('Off')
    await expect(page.locator('#settings-game').getByRole('link', { name: /Start a campaign/ })).toHaveAttribute('href', `${w}?campaign=start`)
    // The timeline is one history.
    await open(page, `${w}/timeline`)
    await expect(page.locator('main')).not.toContainText('campaign')
    // The story writer: its own area on a laptop, the last tab of History's row on a phone.
    await open(page, `${w}/stories`)
    await expect(areas(page, device).getByRole('link', { name: device === 'phone' ? 'History' : 'Stories', exact: true })).toHaveAttribute('aria-current', 'page')
    if (device === 'phone') await expect(page.locator('.area-tabs a').last()).toHaveText('Stories')

    // A campaign: the game is back, in its own words.
    await open(page, w)
    await page.getByRole('button', { name: 'Start a campaign in this world' }).click()
    await page.getByRole('dialog').getByLabel('Name').fill('The Long Road')
    await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click()
    await page.waitForURL(/\/c\//)
    await open(page, w)
    await expect(areas(page, device).getByRole('link', { name: 'Session', exact: true })).toBeVisible()
    await expect(areas(page, device).getByRole('link', { name: device === 'phone' ? 'Story' : 'Campaign', exact: true })).toBeVisible()
    await expect(page.locator('.world-so-far')).toHaveCount(0)
    await page.getByRole('button', { name: 'New page', exact: true }).click()
    await expect(page.getByRole('menuitem', { name: /NPC/ })).toBeVisible()
    await page.keyboard.press('Escape')

    // The switch in World settings › Features tucks the game away without deleting anything.
    await open(page, `${w}/settings?tab=features`)
    const box = page.locator('#settings-game').getByRole('switch', { name: 'Game tools' })
    await expect(box).toHaveAttribute('aria-checked', 'true')
    // The change is saved first and shows a moment later.
    await box.click()
    await expect(box).toHaveAttribute('aria-checked', 'false')
    await expect(areas(page, device).getByRole('link', { name: /Session/ })).toHaveCount(0)
    await open(page, w)
    await expect(page.locator('.world-so-far')).toBeVisible()
    // Under the world's name, nothing of the campaign while its tools are hidden (JOURNEYS-18).
    if (device !== 'phone') await expect(page.locator('.world-tile')).not.toContainText('The Long Road')
    await page.getByRole('button', { name: 'Show game tools' }).click()
    await expect(areas(page, device).getByRole('link', { name: 'Session', exact: true })).toBeVisible()
  } finally {
    await context.close()
  }
})

test('“Running a game in it” on the new-world form goes straight on to the first campaign', async ({ browser, device }) => {
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    await newWorld(page, 'Table World', true)
    await expect(page.getByRole('dialog').getByLabel('Name')).toBeVisible()
  } finally {
    await context.close()
  }
})

test('“What’s this world for?” starts with neither answer, and Create world waits for one (the owner’s answer 5a)', async ({ browser, device }) => {
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('Undecided World')
    const building = page.getByLabel(/Just building it for now/)
    const game = page.getByLabel(/Running a game in it/)
    await expect(building).not.toBeChecked()
    await expect(game).not.toBeChecked()
    const create = page.getByRole('button', { name: 'Create world' })
    await expect(create).toBeDisabled()
    await expect(page.getByText('Pick one of the two answers above to create the world.')).toBeVisible()
    // Enter in the name box doesn't make it either.
    await page.getByLabel('Name').press('Enter')
    await expect(page.getByRole('dialog', { name: 'New world' })).toBeVisible()
    await game.check()
    await expect(create).toBeEnabled()
    await expect(page.getByText('Pick one of the two answers above to create the world.')).toHaveCount(0)
  } finally {
    await context.close()
  }
})

test('the campaign box cancelled: the address forgets it, the Desk asks with a full-size Start a campaign, and before the first session the table tools say Plan a session first', async ({ browser, device }) => {
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    // A small laptop (1366 × 657): the button must be there without scrolling.
    if (device !== 'phone') await page.setViewportSize({ width: 1366, height: 657 })
    const w = await newWorld(page, 'Put Off World', true)
    expect(new URL(page.url()).search).toBe('?campaign=1')
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
    // Cancel clears ?campaign=1, so a reload doesn't open the box again (challenge-facts-c).
    await expect.poll(() => new URL(page.url()).search).toBe('')
    await page.reload()
    await expect(page.locator('.world-so-far')).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const start = page.getByRole('button', { name: 'Start a campaign', exact: true })
    await expect(start).toBeInViewport()
    await expect(page.getByRole('button', { name: 'Start a campaign in this world' })).toHaveCount(0)
    await start.click()
    await page.getByRole('dialog').getByLabel('Name').fill('The Long Road')
    await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click()
    await page.waitForURL(/\/c\//)

    // A campaign and no session yet: the table tools are still in the Toolbox and in search, saying what to do first.
    await open(page, `${w}/more`)
    // (On the Lectern's card, which says it once; each link says it too, to a screen reader, and has no star yet.)
    const lectern = page.locator('.toolbox-card[data-screen="lectern"]')
    await expect(lectern.locator('.tool-plan-first')).toHaveText('Plan a session first: these open where one is planned.')
    await expect(lectern.locator('.toolbox-open')).toHaveAttribute('href', `${w}/session`)
    const dice = lectern.locator('a[data-id="dice"]')
    await expect(dice).toContainText('Plan a session first')
    await expect(dice).toHaveAttribute('href', `${w}/session`)
    await expect(page.getByRole('button', { name: 'Star Dice' })).toHaveCount(0)
    for (const id of ['initiative', 'sceneart', 'speaking', 'cards']) await expect(page.locator(`main a[data-id="${id}"]`)).toContainText('Plan a session first')
    await page.keyboard.press('Control+k')
    const box = page.getByRole('dialog', { name: 'Search' }).getByRole('textbox')
    await box.fill('initiative')
    const hit = page.getByRole('dialog', { name: 'Search' }).getByRole('button', { name: /^Initiative Plan a session first$/ })
    await expect(hit).toBeVisible()
    await expect(hit).toContainText('Plan a session first')
    await hit.click()
    await expect.poll(() => here(page)).toBe(`${w}/session`)
  } finally {
    await context.close()
  }
})

test('a world made “Just building it for now” isn’t nagged: the quiet line at the foot, no table tools, and no Party button on its maps', async ({ browser, device }) => {
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    const w = await newWorld(page, 'Quiet Building World')
    await expect(page.locator('.world-so-far')).toBeVisible()
    // Its people are people every time it opens, never “npcs” while the app is still counting campaigns (FRAME-4).
    for (let i = 0; i < 6; i++) {
      await page.reload()
      await expect(page.locator('.world-so-far .statline')).toContainText(/0 people/)
      await expect(page.locator('.world-so-far .statline')).not.toContainText(/npc/i)
    }
    await expect(page.getByRole('button', { name: 'Start a campaign in this world' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start a campaign', exact: true })).toHaveCount(0)
    // The Toolbox keeps its game tools out of sight here (no “Plan a session first”).
    await open(page, `${w}/more`)
    await expect(page.locator('main [data-id="dice"]')).toHaveCount(0)
    await expect(page.locator('.toolbox-card[data-screen="lectern"]')).toHaveCount(0)
    await expect(page.getByText('Plan a session first')).toHaveCount(0)
    // A map: no Party button among its tools (a `hidden` mark used to lose to the button's own style, MAP-4).
    const png = await page.evaluate(() => {
      const c = document.createElement('canvas')
      c.width = 700
      c.height = 500
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#6b5a45'
      ctx.fillRect(0, 0, 700, 500)
      return c.toDataURL('image/png').replace(/^data:[^,]*,/, '')
    })
    await open(page, `${w}/maps`)
    await page.locator('input[type=file][accept*="dd2vtt"]').setInputFiles({ name: 'Vale.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
    await page.getByRole('dialog').getByRole('button', { name: 'Add the map' }).click()
    await page.waitForURL(/\/maps\/[^/]+$/)
    await expect(page.locator('.map-tools button', { hasText: 'Region' })).toBeVisible()
    await expect(page.locator('.map-tools button', { hasText: /^\s*Party\s*$/ })).toHaveCount(0)
    // No Shapes (a fight's spell shapes) and no hexcrawl tick in Map settings (the owner's 6a); the Ruler stays.
    await expect(page.locator('.map-tools button', { hasText: /^\s*Shapes\s*$/ })).toHaveCount(0)
    await expect(page.locator('.map-tools button', { hasText: /^\s*Ruler\s*$/ })).toBeVisible()
    // The building tools come first, the Ruler after Map settings (17i).
    const names = (await page.locator('.map-tools button').allInnerTexts()).map((t) => t.trim())
    expect(names.findIndex((t) => /^Ruler$/.test(t))).toBeGreaterThan(names.findIndex((t) => /Map settings/.test(t)))
    await page.getByRole('button', { name: 'Map settings' }).first().click()
    await expect(page.locator('.map-panel h2', { hasText: 'Map settings' })).toBeVisible()
    await expect(page.getByRole('checkbox', { name: /Hexes \(a hexcrawl\)/ })).toHaveCount(0)
  } finally {
    await context.close()
  }
})

test('a world with no game, swept (the owner’s 6a, 7b, 8a): no clock, empty game kinds, Conditions or One-shot; Public and readers; More kinds of page; You | A reader', async ({ browser, device }) => {
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    const w = await newWorld(page, 'Swept World')
    const kinds = () => page.evaluate(async (name) => {
      const req = indexedDB.open('ttrpg-campaign-manager')
      const db: IDBDatabase = await new Promise((ok) => (req.onsuccess = () => ok(req.result)))
      const all: { name: string; customTypes?: { one: string }[] }[] = await new Promise((ok) => {
        const r = db.transaction('worlds').objectStore('worlds').getAll()
        r.onsuccess = () => ok(r.result)
      })
      db.close()
      return (all.find((x) => x.name === name)?.customTypes ?? []).map((c) => c.one)
    }, 'Swept World')

    // Date and time is the world's Calendar: no time-of-day card for a table.
    await open(page, `${w}/date`)
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Calendar')
    await expect(page.getByRole('heading', { name: /Time of day/ })).toHaveCount(0)
    // No player characters or quests offered while there are none.
    await open(page, `${w}/npcs`)
    await expect(page.locator('.people-switch')).toHaveCount(0)
    await open(page, `${w}/everything`)
    await expect(page.locator('main').getByRole('link', { name: /Places/ }).first()).toBeVisible()
    await expect(page.locator('main').getByRole('link', { name: /Player characters/ })).toHaveCount(0)
    await expect(page.locator('main').getByRole('link', { name: /^\s*Quests/ })).toHaveCount(0)
    // World settings: no Conditions (a fight's), no One-shot reset; “Readers and sharing”.
    await open(page, `${w}/settings`)
    await expect(page.locator('main')).toContainText('Readers and sharing')
    await expect(page.locator('main')).not.toContainText('Players and sharing')
    await open(page, `${w}/settings?tab=sheets`)
    await expect(page.locator('#settings-kinds, #settings-sheets').first()).toBeAttached()
    await expect(page.locator('#settings-conditions')).toHaveCount(0)
    await open(page, `${w}/settings?tab=advanced`)
    await expect(page.locator('#settings-oneshot')).toHaveCount(0)
    // The Archivist's examples are a worldbuilder's questions.
    await open(page, `${w}/archivist`)
    await expect(page.getByRole('button', { name: 'Which places have no ruler written down?' })).toBeVisible()
    await expect(page.getByRole('button', { name: /the party dead/ })).toHaveCount(0)

    if (device !== 'phone') {
      // New › More kinds of page…: opening it adds nothing; Beast adds the kind and opens a page of it, with Undo; Make your own goes to Kinds of page.
      const newButton = page.locator('.sidebar-new > button')
      await newButton.click()
      const more = page.getByRole('menuitem', { name: /More kinds of page/ })
      await expect(more).toHaveAttribute('aria-expanded', 'false')
      await expect(page.getByRole('menuitem', { name: /Beast/ })).toHaveCount(0)
      await more.click()
      await expect(more).toHaveAttribute('aria-expanded', 'true')
      await expect(page.getByRole('menuitem', { name: /Beast/ })).toBeVisible()
      await expect(page.getByRole('menuitem', { name: /Family/ })).toBeVisible()
      await page.keyboard.press('Escape')
      expect(await kinds()).toEqual([])
      await newButton.click()
      await expect(page.getByRole('menuitem', { name: /Beast/ })).toHaveCount(0)
      await page.getByRole('menuitem', { name: /More kinds of page/ }).click()
      await page.getByRole('menuitem', { name: /Beast/ }).click()
      await expect.poll(kinds).toEqual(['Beast'])
      const toast = page.locator('.undo-toast').filter({ hasText: 'Added Beasts' }).first()
      await expect(toast).toContainText('This is your first one')
      // In one step a new Beast is open to write in, with its sheet (WORLDBUILDING-20). It isn't kept until it is saved.
      await expect(page.locator('.entity-editor, form').filter({ hasText: 'Stands for' }).first()).toBeVisible()
      const pageAt = new URL(page.url()).pathname
      // Now it's one of New's kinds, and More kinds of page… offers only Family.
      await newButton.click()
      await expect(page.getByRole('menuitem', { name: /Beast/ })).toHaveCount(1)
      await page.getByRole('menuitem', { name: /More kinds of page/ }).click()
      await expect(page.getByRole('menuitem', { name: /Beast/ })).toHaveCount(1)
      await expect(page.getByRole('menuitem', { name: /Family/ })).toBeVisible()
      await page.keyboard.press('Escape')
      await toast.getByRole('button', { name: 'Undo' }).click()
      await expect.poll(kinds).toEqual([])
      // Undo takes the unsaved page away too, back to where New was pressed.
      await expect.poll(() => new URL(page.url()).pathname).not.toBe(pageAt)
      await newButton.click()
      await page.getByRole('menuitem', { name: /More kinds of page/ }).click()
      await page.getByRole('menuitem', { name: /Make your own/ }).click()
      await expect.poll(() => new URL(page.url()).search).toContain('tab=sheets')
    }

    // Viewing as You | A reader: what a person with the link gets (FRAME-36), the wiki's front page and tabs, not a
    // Common Room. Nothing private is in it: a private page, a private passage, private notes and tags, a private map.
    const id = await page.evaluate(async (name) => {
      const req = indexedDB.open('ttrpg-campaign-manager')
      const db: IDBDatabase = await new Promise((ok) => (req.onsuccess = () => ok(req.result)))
      const all: { id: string; name: string }[] = await new Promise((ok) => {
        const r = db.transaction('worlds').objectStore('worlds').getAll()
        r.onsuccess = () => ok(r.result)
      })
      db.close()
      return all.find((x) => x.name === name)!.id
    }, 'Swept World')
    const base = { worldId: id, summary: '', body: '', gmNotes: '', tags: [], fields: [], createdAt: Date.now(), updatedAt: Date.now() }
    await putBack(page, 'entities', [
      ['open-page', { ...base, id: 'open-page', type: 'location', name: 'Weirstead', visibility: 'players', summary: 'A mill town.', body: 'The wheel turns.\n\n:::gm\nQUILLSECRET runs the mill.\n:::', gmNotes: 'QUILLSECRET again', gmTags: ['quillsecret'], fields: [{ key: 'Owner', value: 'QUILLSECRET', gm: true }] } as Row],
      ['shut-page', { ...base, id: 'shut-page', type: 'npc', name: 'QUILLSECRET', visibility: 'gm', summary: 'QUILLSECRET' } as Row],
      ['shut-event', { ...base, id: 'shut-event', type: 'event', name: 'QUILLSECRET falls', visibility: 'gm' } as Row],
    ])
    await open(page, device === 'phone' ? `${w}/more` : w)
    const foot = page.locator('.mode-switch')
    await expect(foot.getByRole('button', { name: 'You', exact: true })).toBeVisible()
    await foot.getByRole('button', { name: 'A reader', exact: true }).click()
    await open(page, w)
    await expect(page.locator('.wiki-home')).toBeVisible()
    await expect(page.locator('.room-head')).toHaveCount(0)
    await expect(page.locator('.wiki-home')).toContainText('Weirstead')
    for (const at of ['', '/p/open-page', '/p/shut-page', '/timeline', '/everything', '/npcs', '/loot', '/questions', '/quests', '/safety', '/clocks', '/more']) {
      await open(page, `${w}${at}`)
      expect((await page.content()).toLowerCase(), at).not.toContain('quillsecret')
    }
    await open(page, w)
    await expect(page.getByRole('button', { name: 'Back to your view' })).toBeVisible()
    await page.getByRole('button', { name: 'Back to your view' }).click()
    await expect(page.locator('.world-so-far')).toBeVisible()
  } finally {
    await context.close()
  }
})

test('a worldbuilding world with sync on says Private, Public and readers in Readers and sharing', async ({ browser, device }) => {
  const context = await freshContext(browser, device)
  try {
    const state: CloudState = { worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [], links: { share_token: 'share', invite_token: 'invite' } }
    await fakeCloud(context, state)
    const page = await context.newPage()
    const w = await newWorld(page, 'Quiet Fens')
    const row = await page.evaluate(
      () =>
        new Promise<Record<string, unknown> & { id: string }>((ok) => {
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onsuccess = () => {
            const get = req.result.transaction('worlds').objectStore('worlds').getAll()
            get.onsuccess = () => (req.result.close(), ok(get.result.find((x: { name: string }) => x.name === 'Quiet Fens')))
          }
        }),
    )
    state.worldId = row.id
    await putRows(page, 'worlds', [{ ...row, cloud: { enabled: true } }])
    await open(page, `${w}/settings?tab=players`)
    await expect(page.getByRole('button', { name: 'Copy invite' })).toBeVisible()
    const main = page.locator('main')
    await expect(main).toContainText('It shows only what is Public.')
    await expect(main).toContainText('see everything Public (never anything Private)')
    await expect(main).not.toContainText(/GM[- ]only|GM notes|your players|whole table/i)
    // The tips by the headings too.
    for (const id of ['#settings-wiki-link', '#settings-invites', '#settings-co-gm']) {
      await page.locator(`${id} .help-button`).click()
      await expect(page.locator('.help-bubble')).toBeVisible()
      await expect(page.locator('.help-bubble')).not.toContainText(/GM[- ]only|GM notes|your players|whole table/i)
      await page.keyboard.press('Escape')
    }
  } finally {
    await context.close()
  }
})

test('text boxes: the grip drags a box taller and remembers it, and Write full screen fills the window', async ({ browser, device }) => {
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    const w = await newWorld(page, 'Tall Boxes')
    await page.getByRole('button', { name: 'New page', exact: true }).click()
    await page.getByRole('menuitem', { name: /Place/ }).click()
    const editor = page.locator('.text-editor').first()
    await editor.getByRole('button', { name: 'Markdown' }).click()
    const text = editor.locator('textarea')
    const grip = editor.locator('.grip')
    await grip.scrollIntoViewIfNeeded()
    const before = (await text.boundingBox())!.height
    // Dragged by hand: down 160, as a mouse or a finger would.
    await grip.dispatchEvent('pointerdown', { clientY: 300, pointerId: 1, bubbles: true })
    await grip.dispatchEvent('pointermove', { clientY: 460, pointerId: 1, bubbles: true })
    await grip.dispatchEvent('pointerup', { clientY: 460, pointerId: 1, bubbles: true })
    const after = (await text.boundingBox())!.height
    expect(Math.round(after - before)).toBe(160)
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('box.height.')).length)).toBe(1)
    // Double-click fits the text: an empty box goes back to a small one.
    await grip.dblclick()
    expect((await text.boundingBox())!.height).toBeLessThan(after)

    // Full screen and back.
    await editor.getByRole('button', { name: 'Write full screen' }).click()
    await expect(editor).toHaveClass(/full/)
    const size = page.viewportSize()!
    expect((await editor.boundingBox())!.height).toBeGreaterThan(size.height - 4)
    await page.keyboard.press('Escape')
    await expect(editor).not.toHaveClass(/full/)
    // The formatted editor has the grip too.
    await editor.getByRole('button', { name: 'Formatted' }).click()
    await expect(editor.locator('.pm-editor .grip')).toBeVisible()
    expect(w).toBeTruthy()
  } finally {
    await context.close()
  }
})
