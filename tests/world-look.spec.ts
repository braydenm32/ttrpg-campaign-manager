import { lookInWorld, LOOKS, readChoice, tabIcon, wornLook, WORLD_LOOKS, type Look } from '../src/looks'
import { expect, open, setView, test, type Page } from './fixtures'
import { CLOUD_ID, MEMBER_WORLD, memberPayload, memberServer } from './lib/member'
import { getRecord, patchRecord, putBack } from './lib/records'

/**
 * A world's own look, and each device's say in it (src/theme.tsx, src/lookPicker.tsx, src/worldLooks.ts,
 * public/look.js), on a laptop and a phone: the GM gives a world a look and it is worn inside that world
 * only; a player and a reader of a public link wear it too, find the choice where they are, turn it off and
 * wear their own, and that holds; High contrast always wins, also when the device asks for it; the page
 * wears the right look before the app's own code runs, and an old record costs one flash, never more.
 * Each test puts back what it changed.
 */

const html = (page: Page) => page.locator('html')
const wears = async (page: Page, look: Look) => {
  await expect(html(page)).toHaveAttribute('data-theme', look)
  // (the browser tab's icon goes with what is worn, not with what the device chose)
  await expect.poll(async () => (await page.locator('link[rel="icon"]').getAttribute('href'))?.replace(/^\.\//, '/')).toBe(tabIcon(look))
}

/** The device as new: no look chosen, nothing said. */
const asNew = (page: Page) =>
  page.evaluate(() => {
    for (const k of ['theme', 'theme.worlds', 'theme.worlds.said']) localStorage.removeItem(k)
  })
const choose = (page: Page, kept: Record<string, string>) => page.evaluate((kept) => Object.entries(kept).forEach(([k, v]) => localStorage.setItem(k, v)), kept)

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await asNew(page)
})
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await page.goto('/')
  await asNew(page)
})

async function shot(page: Page, name: string) {
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png` })
}

test('the sums: what a choice comes to, and when a world’s look is worn', () => {
  const plain = { light: false, contrast: false }
  expect(wornLook('system', plain)).toBe('candlelit')
  expect(wornLook('system', { light: true, contrast: false })).toBe('parchment')
  expect(wornLook('system', { light: false, contrast: true })).toBe('contrast')
  expect(wornLook('system', { light: true, contrast: true })).toBe('contrast-light')
  // Only “match this device” listens to the device: a look picked by name stays.
  expect(wornLook('candlelit', { light: true, contrast: true })).toBe('candlelit')
  expect(lookInWorld('candlelit', 'moonlit', true)).toBe('moonlit')
  expect(lookInWorld('candlelit', 'moonlit', false)).toBe('candlelit')
  expect(lookInWorld('parchment', undefined, true)).toBe('parchment')
  for (const own of ['contrast', 'contrast-light'] as const) expect(lookInWorld(own, 'moonlit', true)).toBe(own)
  expect(LOOKS.filter((l) => l.contrast).map((l) => l.id)).toEqual(['contrast', 'contrast-light'])
  expect(WORLD_LOOKS.some((l) => l.contrast)).toBe(false)
})

test('the GM gives the world a look: it is worn there and not on the front page, the High contrast ones aren’t offered, and None takes it off', async ({ page, world, device }) => {
  const before = (await getRecord(page, 'worlds', world.id))!
  try {
    await open(page, `/w/${world.slug}/settings?tab=world&at=look`)
    const part = page.locator('#settings-look')
    await expect(part.getByRole('radio')).toHaveCount(WORLD_LOOKS.length + 1)
    await expect(part.getByRole('radio', { name: /High contrast/ })).toHaveCount(0)
    await expect(part.getByRole('radio', { name: /^None/ })).toBeChecked()
    await part.getByRole('radio', { name: /^Illuminated/ }).click()
    await wears(page, 'illuminated')
    await expect.poll(async () => (await getRecord(page, 'worlds', world.id))?.look).toBe('illuminated')
    // (whoever picked it isn't told it is worn: given time to say so, it says nothing, and won't later)
    await page.waitForTimeout(1000)
    expect(await page.locator('.undo-toast').count()).toBe(0)
    expect(await page.evaluate(() => localStorage.getItem('theme.worlds.said'))).toBe('1')
    await shot(page, `world-look-${device}`)
    // The arrows move the choice, as in any set of buttons where one is chosen.
    await page.keyboard.press('ArrowLeft')
    await wears(page, 'greenwood')
    await expect(part.getByRole('radio', { name: /^Greenwood/ })).toBeFocused()

    // Without a reload: out to the front page and back in.
    await page.evaluate(() => history.pushState({}, '', '/'))
    await page.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate')))
    await expect(page.locator('.app-shell')).toHaveCount(0)
    await wears(page, 'candlelit')
    await page.goBack()
    await page.locator('.app-shell').waitFor()
    await wears(page, 'greenwood')
    // Its table screen and its printed pages are the world's too; a sheet of paper stays paper.
    await page.goto(`/screen/${world.slug}`)
    await page.locator('.players-screen').waitFor()
    await wears(page, 'greenwood')
    await page.goto(`/w/${world.id}/print/e/${world.page('Ferrow Gant').id}`)
    await page.locator('.print-sheet').first().waitFor()
    await wears(page, 'greenwood')
    expect(await page.locator('.print-sheet').first().evaluate((el) => getComputedStyle(el).getPropertyValue('--bg').trim())).toBe('#fffdf8')

    await open(page, `/w/${world.slug}/settings?tab=world&at=look`)
    await part.getByRole('radio', { name: /^None/ }).click()
    await wears(page, 'candlelit')
    await expect.poll(async () => (await getRecord(page, 'worlds', world.id))?.look).toBeUndefined()
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('the GM’s own device: the choice in World settings says what this world wears, and turning it off keeps their own', async ({ page, world, device }) => {
  const before = await patchRecord(page, 'worlds', world.id, { look: 'illuminated' })
  try {
    await open(page, `/w/${world.slug}/settings?tab=device&at=theme`)
    await wears(page, 'illuminated')
    const part = page.locator('#settings-theme')
    await expect(part.locator('.look-cards').getByRole('radio')).toHaveCount(LOOKS.length + 1)
    await expect(part.locator('.look-now')).toHaveText('This world wears Illuminated. Untick this to wear your own look here too.')
    await shot(page, `device-look-${device}`)
    // A look picked here is for everywhere else.
    await part.getByRole('radio', { name: /^Moonlit/ }).click()
    await wears(page, 'illuminated')
    await part.getByRole('checkbox', { name: 'Use each world’s own look' }).uncheck()
    await wears(page, 'moonlit')
    await expect(part.locator('.look-now')).toHaveText('This world has the look Illuminated. You keep your own.')
    await page.reload()
    await page.locator('.app-shell').waitFor()
    await wears(page, 'moonlit')
    // And The world says why its look isn't seen here.
    await open(page, `/w/${world.slug}/settings?tab=world&at=look`)
    await expect(page.locator('#settings-look .look-now')).toContainText('this device keeps its own look')
    // Nothing scrolls sideways, and every card is whole.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

/** Takes a player's or a reader's copy off the device again. */
async function forget(page: Page, id: string) {
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await page.goto('/')
  for (const table of ['entities', 'campaigns', 'sessions', 'maps', 'pins', 'assets']) {
    const ids = await page.evaluate(
      ({ table, id }) =>
        new Promise<string[]>((done) => {
          const r = indexedDB.open('ttrpg-campaign-manager')
          r.onsuccess = () => {
            const all = r.result.transaction(table).objectStore(table).getAll()
            all.onsuccess = () => (r.result.close(), done(all.result.filter((x: { worldId: string }) => x.worldId === id).map((x: { id: string }) => x.id)))
          }
        }),
      { table, id },
    )
    await putBack(page, table, ids.map((x) => [x, null]))
  }
  await putBack(page, 'worlds', [[id, null]])
  await page.evaluate(() => Object.keys(localStorage).filter((k) => /^sb-.*-auth-token$/.test(k)).forEach((k) => localStorage.removeItem(k)))
}

const PC = { id: 'pc-1', type: 'pc', name: 'Varra of the Long and Winding Lantern Road' }

test('a joined player wears the world’s look, is told once, keeps their own from Me, and it holds; a new look from the GM arrives with the world', async ({ page, device }) => {
  const server = await memberServer(page)
  let look: unknown = 'moonlit'
  server.answers.member_world = () => ({ body: memberPayload([PC], PC.id, { look }) })
  try {
    // Joined: the copy comes down as it does for a player who opens the world's link.
    await page.goto(`/w/${CLOUD_ID}`)
    await page.locator('.app-shell').waitFor({ timeout: 30_000 })
    await wears(page, 'moonlit')
    expect((await getRecord(page, 'worlds', MEMBER_WORLD))?.look).toBe('moonlit')
    await expect(page.locator('.undo-toast')).toContainText('This world wears Moonlit. You can keep your own look: see “The look on this device” under Me.')
    await shot(page, `player-note-${device}`)
    const there = new URL(page.url()).pathname
    // Told once: the world opened anew, with the note's time over, says nothing more.
    await page.reload()
    await page.locator('.app-shell').waitFor()
    await wears(page, 'moonlit')
    await page.waitForTimeout(1500)
    // (counted this once: a check that waits would wait until a second note had gone by itself)
    expect(await page.locator('.undo-toast').count()).toBe(0)
    // A player has no World settings: the address sends them back.
    await page.goto(`${there}/settings?tab=world&at=look`)
    await expect(page.locator('#own-look, .common-room, main h1').first()).toBeVisible()
    await expect(page.locator('#settings-look')).toHaveCount(0)

    await page.goto(`${there}?tab=me`)
    const mine = page.locator('#own-look')
    await expect(page.locator('.undo-toast')).toHaveCount(0)
    // (the page settles as the world is asked for again)
    await page.waitForTimeout(800)
    await mine.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await shot(page, `player-me-${device}`)
    await mine.getByRole('button', { name: 'Change your own look…' }).click()
    await expect(mine.locator('.look-cards').getByRole('radio')).toHaveCount(LOOKS.length + 1)
    await mine.getByRole('radio', { name: /^Parchment/ }).click()
    await wears(page, 'moonlit')
    await mine.getByRole('checkbox', { name: 'Use each world’s own look' }).uncheck()
    await wears(page, 'parchment')
    await shot(page, `player-own-${device}`)
    await page.reload()
    await page.locator('.app-shell').waitFor()
    await wears(page, 'parchment')
    await mine.getByRole('checkbox', { name: 'Use each world’s own look' }).check()
    await wears(page, 'moonlit')

    // The GM changes it: the next copy of the world brings it, with nothing to press.
    // (a copy fetched a moment ago isn't asked for again: this one is made an hour old)
    const older = async () => {
      const copy = (await getRecord(page, 'worlds', MEMBER_WORLD))!
      await putBack(page, 'worlds', [[MEMBER_WORLD, { ...copy, shared: { ...(copy.shared as object), fetchedAt: Date.now() - 3_600_000 } }]])
    }
    look = 'greenwood'
    await older()
    await page.reload()
    await wears(page, 'greenwood')
    await page.goto('/')
    await wears(page, 'parchment')
    // A word that is no look (a later version's, or somebody's idea of a joke) is none.
    look = 'no-such-look'
    await older()
    await page.goto(there)
    await wears(page, 'parchment')
  } finally {
    await forget(page, MEMBER_WORLD)
  }
})

test('a reader of the public link wears it too, and has the choice at the foot of the front page', async ({ page, device }) => {
  const server = await memberServer(page)
  server.answers.shared_world = () => ({ body: memberPayload([{ id: 'p1', type: 'npc', name: 'Old Wick' }], undefined, { look: 'illuminated' }) })
  const id = 'shared-abcdefabcdefabcdefabcdef'
  try {
    await page.goto('/shared/abcdefabcdefabcdefabcdef')
    await page.waitForURL(/\/w\/[^/]+/)
    await page.locator('.app-shell').waitFor()
    await wears(page, 'illuminated')
    await expect(page.locator('.undo-toast')).toContainText('see the foot of the front page')
    const mine = page.locator('#own-look')
    await mine.scrollIntoViewIfNeeded()
    await shot(page, `reader-${device}`)
    await mine.getByRole('checkbox', { name: 'Use each world’s own look' }).uncheck()
    await wears(page, 'candlelit')
  } finally {
    await forget(page, id)
  }
})

test('the note about the look waits for an Undo on the screen, and is said after it', async ({ page, world, device }) => {
  test.skip(device !== 'laptop', 'the same on a phone')
  const before = await patchRecord(page, 'worlds', world.id, { look: 'greenwood' })
  try {
    // A device in High contrast isn't told of the world's look. An age of history removed puts up an Undo.
    await choose(page, { theme: 'contrast' })
    await open(page, `/w/${world.slug}/timeline?view=list`)
    await wears(page, 'contrast')
    const note = page.locator('.undo-toast')
    await expect(note).toHaveCount(0)
    await page.getByRole('button', { name: 'Ages of history' }).click()
    await page.locator('.ages-list li').nth(2).getByRole('button', { name: 'Remove' }).click()
    await page.locator('.modal, [role=dialog]').getByRole('button', { name: 'Save' }).click()
    const undo = note.getByRole('button', { name: 'Undo' })
    await expect(undo).toBeVisible()
    // High contrast is put off in another tab: from this moment the world's look is worn, and could be told of.
    await page.evaluate(() => {
      localStorage.setItem('theme', 'candlelit')
      window.dispatchEvent(new StorageEvent('storage', { key: 'theme' }))
    })
    await wears(page, 'greenwood')
    await page.waitForTimeout(500)
    await expect(undo).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('theme.worlds.said'))).toBeNull()
    await undo.click()
    await expect(note).toContainText('This world wears Greenwood.', { timeout: 15_000 })
  } finally {
    await page.goto('/')
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('a look picked in one tab is worn in the others, and a table screen open beside it', async ({ page, world, device }) => {
  test.skip(device !== 'laptop', 'the same on a phone')
  await open(page, `/w/${world.slug}/settings?tab=device&at=theme`)
  const tv = await page.context().newPage()
  try {
    await tv.goto(`/screen/${world.slug}`)
    await tv.locator('.players-screen').waitFor()
    await wears(tv, 'candlelit')
    await page.locator('#settings-theme').getByRole('radio', { name: /^Parchment/ }).click()
    await wears(page, 'parchment')
    await wears(tv, 'parchment')
  } finally {
    await tv.close()
  }
})

test('the phone’s status bar keeps the colour the first script gave it while the world is read', async ({ page, world, device }) => {
  test.skip(device !== 'laptop', 'the same script on both')
  const before = await patchRecord(page, 'worlds', world.id, { look: 'greenwood' })
  try {
    await page.goto('/')
    await expect.poll(() => page.evaluate((id) => JSON.parse(localStorage.getItem('atlas.worldLooks') ?? '{}')[id], world.id)).toBe('greenwood')
    // Every colour the bar is given, from the first moment of the page.
    await page.addInitScript(() => {
      const seen: string[] = ((window as unknown as { bars: string[] }).bars = [])
      const look = () => {
        const c = document.querySelector('meta[name="theme-color"]')?.getAttribute('content')
        if (c && seen.at(-1) !== c) seen.push(c)
      }
      new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['content'] })
    })
    await open(page, `/w/${world.slug}`)
    await page.waitForTimeout(500)
    const chrome = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--chrome').trim())
    const bars = await page.evaluate(() => (window as unknown as { bars: string[] }).bars)
    // (the page's own first line has Candlelit's colour in it, for the moment before the script)
    expect(bars.at(-1)).toBe(chrome)
    expect(bars.filter((c) => c !== chrome).length, bars.join(', ')).toBeLessThanOrEqual(1)
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('High contrast on the device always wins, and “Match this device” follows a device that asks for more contrast while the app is open', async ({ page, world, device }) => {
  const before = await patchRecord(page, 'worlds', world.id, { look: 'illuminated' })
  try {
    await choose(page, { theme: 'contrast' })
    await open(page, `/w/${world.slug}/settings?tab=device&at=theme`)
    await wears(page, 'contrast')
    await expect(page.locator('#settings-theme .look-now')).toHaveText('This world has the look Illuminated, but you wear High contrast, which always comes first.')
    await page.locator('#settings-theme').getByRole('radio', { name: /^Match this device/ }).click()
    await wears(page, 'illuminated')
    await page.emulateMedia({ colorScheme: 'dark', contrast: 'more' })
    await wears(page, 'contrast')
    await expect(page.locator('#settings-theme .look-card').first().locator('.look-sample').first()).toHaveAttribute('data-theme', 'contrast')
    await shot(page, `match-more-${device}`)
    await page.emulateMedia({ colorScheme: 'light', contrast: 'more' })
    await wears(page, 'contrast-light')
    await page.emulateMedia({ colorScheme: 'light', contrast: 'no-preference' })
    await wears(page, 'illuminated')
    // (Windows' contrast themes)
    await page.emulateMedia({ colorScheme: 'light', contrast: 'no-preference', forcedColors: 'active' })
    await wears(page, 'contrast-light')
    await page.emulateMedia({ colorScheme: 'light', contrast: 'no-preference', forcedColors: 'none' })
    await page.goto('/')
    await wears(page, 'parchment')
    await page.emulateMedia({ colorScheme: 'light', contrast: 'more' })
    await wears(page, 'contrast-light')
  } finally {
    await page.emulateMedia({ colorScheme: null, contrast: null, forcedColors: null })
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('no flash: a world’s address wears the right look before the app’s own code runs, whatever the device chose', async ({ page, world, device }) => {
  test.skip(device !== 'laptop', 'the same script on both')
  test.slow()
  const before = await patchRecord(page, 'worlds', world.id, { look: 'illuminated' })
  try {
    // The app writes the world's look down the next time it reads its worlds, on any screen.
    await page.goto('/')
    await expect.poll(() => page.evaluate((id) => JSON.parse(localStorage.getItem('atlas.worldLooks') ?? '{}')[id], world.id)).toBe('illuminated')
    // From here on the app itself never arrives: only the page and the little script.
    await page.route(/\/assets\/.*\.js/, (r) => r.abort())
    const at = () => page.evaluate(() => [document.documentElement.getAttribute('data-theme'), document.querySelector('meta[name="theme-color"]')?.getAttribute('content')])
    for (const kept of [null, 'light', 'moonlit', 'contrast', 'contrast-light', 'system', 'no-such-look'])
      for (const switched of [null, 'on', 'off'])
        for (const media of [{ colorScheme: 'dark' as const, contrast: 'no-preference' as const }, { colorScheme: 'light' as const, contrast: 'more' as const }]) {
          if (kept !== 'system' && media.contrast === 'more') continue
          await page.emulateMedia(media)
          await page.evaluate(({ kept, switched }) => {
            for (const [k, v] of [['theme', kept], ['theme.worlds', switched]] as const) if (v === null) localStorage.removeItem(k)
            else localStorage.setItem(k, v)
          }, { kept, switched })
          const own = wornLook(readChoice(kept), { light: media.colorScheme === 'light', contrast: media.contrast === 'more' })
          const inside = lookInWorld(own, 'illuminated', switched !== 'off')
          const say = `${kept} / ${switched} / ${JSON.stringify(media)}`
          // (every kind of address once, then the plain one)
          const more = kept === null && switched === null ? [`/w/${world.id}/maps`, `/w/member-${world.id}`, `/screen/${world.slug}`, `/#/w/${world.slug}/npcs`] : []
          for (const url of [`/w/${world.slug}`, ...more]) {
            await page.goto(url, { waitUntil: 'domcontentloaded' })
            expect((await at())[0], `${url}: ${say}`).toBe(inside)
          }
          await page.goto('/', { waitUntil: 'domcontentloaded' })
          expect((await at())[0], `the front page: ${say}`).toBe(own)
        }
    await page.emulateMedia({ colorScheme: null, contrast: null })

    // Every look a world may have: its colours, its bar's colour and its tab icon are there before the app is.
    for (const { id } of WORLD_LOOKS) {
      await choose(page, { theme: id === 'parchment' ? 'candlelit' : 'parchment', 'theme.worlds': 'on', 'atlas.worldLooks': JSON.stringify({ [world.id]: id }) })
      await page.goto(`/w/${world.slug}`, { waitUntil: 'domcontentloaded' })
      const chrome = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--chrome').trim())
      expect(await at(), id).toEqual([id, chrome])
      await wears(page, id)
    }

    // A record that can't be read, or is gone, never costs the device its own look.
    for (const broken of ['{not json', 'null', '[]', '{"x":7}', null]) {
      await page.evaluate((b) => (b === null ? localStorage.removeItem('atlas.worldLooks') : localStorage.setItem('atlas.worldLooks', b)), broken)
      await choose(page, { theme: 'parchment', 'theme.worlds': 'on' })
      await page.goto(`/w/${world.slug}`)
      expect((await at())[0], String(broken)).toBe('parchment')
    }
    // An old one is put right as soon as the app has read its worlds, and stays right.
    await page.evaluate((id) => localStorage.setItem('atlas.worldLooks', JSON.stringify({ [id]: 'greenwood' })), world.id)
    await page.goto(`/w/${world.slug}`)
    expect((await at())[0]).toBe('greenwood')
    await page.unroute(/\/assets\/.*\.js/)
    await page.goto(`/w/${world.slug}`)
    await wears(page, 'illuminated')
    await page.route(/\/assets\/.*\.js/, (r) => r.abort())
    await page.reload()
    expect((await at())[0]).toBe('illuminated')
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('the GM looking as a player sees the world’s look, and the always dark screens stay dark', async ({ page, world }) => {
  const before = await patchRecord(page, 'worlds', world.id, { look: 'illuminated' })
  try {
    await setView(page, world, 'player')
    await open(page, `/w/${world.slug}`)
    await wears(page, 'illuminated')
    await open(page, `/master/${world.slug}`)
    await wears(page, 'illuminated')
    const scheme = await page.locator('.master-screen').first().evaluate((el) => getComputedStyle(el).colorScheme)
    expect(scheme).toBe('dark')
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})
