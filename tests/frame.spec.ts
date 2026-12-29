import { expect, here, open, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack } from './lib/records'

/**
 * The world's frame (src/Sidebar.tsx, from src/nav.ts): the areas (the sidebar on a laptop, the bar
 * along the bottom on a phone) and the open area's tabs. Tabs are steps in Back, each area
 * remembers where you were in it, and on a phone the bottom bar goes where it says.
 */

/** The areas: the sidebar on a laptop, the bottom bar on a phone (whichever is showing). */
const areas = (page: Page) => page.getByRole('navigation', { name: 'Areas' })
/** The open area's tabs, across the top (on a phone, the row under the top bar). */
const tabs = (page: Page, area: string) => page.getByRole('navigation', { name: area, exact: true })

test.describe('GM view', () => {
  test('the bottom bar (phone) or the sidebar (laptop) goes to each area', async ({ page, world, device }) => {
    const w = `/w/${world.slug}`
    await open(page, `${w}/maps`)
    // A laptop has seven areas (Campaign, History and Stories apart, the Toolbox); a phone's bar has five (Story is all three, More).
    await areas(page).getByRole('link', { name: device === 'phone' ? 'Story' : 'Campaign', exact: true }).click()
    await expect.poll(() => here(page)).toBe(`${w}/quests`)
    if (device !== 'phone') {
      await areas(page).getByRole('link', { name: 'History', exact: true }).click()
      await expect.poll(() => here(page)).toBe(`${w}/timeline`)
      await areas(page).getByRole('link', { name: 'Stories', exact: true }).click()
      await expect.poll(() => here(page)).toBe(`${w}/stories`)
    }
    // On a laptop the Toolbox is a line of the sidebar's foot (2a), not in the list of areas.
    await (device === 'phone' ? areas(page) : page.locator('.sidebar-foot')).getByRole('link', { name: device === 'phone' ? 'More' : 'Toolbox', exact: true }).click()
    await expect.poll(() => here(page)).toBe(`${w}/more`)
    await areas(page).getByRole('link', { name: /^Desk/ }).click()
    await expect.poll(() => here(page)).toBe(w)
    await areas(page).getByRole('link', { name: 'Atlas' }).click()
    await expect.poll(() => here(page)).toBe(`${w}/maps`)
    // Session opens the next session to play (its prep), the one being played, or a page to plan one.
    await areas(page).getByRole('link', { name: 'Session', exact: true }).click()
    await expect.poll(() => here(page)).toMatch(new RegExp(`^${w}/(s/[^/?]+(\\?tab=prep|/lectern)|session)$`))
    // The campaign's page is the tab called by the campaign's own name (16a).
    await expect(tabs(page, 'Session').getByRole('link', { name: world.dump.campaigns[0].name })).toBeVisible()
    await expect(tabs(page, 'Session').getByRole('link', { name: 'All sessions' })).toHaveCount(0)
  })

  test('Stories is an area of its own under History on a laptop (22a); on a phone it is the last tab of Story’s row', async ({ page, world, device }) => {
    const w = `/w/${world.slug}`
    await open(page, `${w}/stories`)
    await expect(page.getByRole('heading', { level: 1, name: /Stories/ })).toBeVisible()
    if (device === 'phone') {
      await expect(areas(page).getByRole('link', { name: 'Story', exact: true })).toHaveAttribute('aria-current', 'page')
      const row = tabs(page, 'Story').getByRole('link')
      await expect(row.last()).toHaveText('Stories')
      await expect(row.last()).toHaveAttribute('aria-current', 'page')
      // Arrived at by its address, the lit tab is brought wholly into view (FRAME-1: it was past the edge).
      await expect(row.last()).toBeInViewport({ ratio: 1 })
      await page.reload()
      await expect(row.last()).toBeInViewport({ ratio: 1 })
      await expect(row.filter({ hasText: 'Timeline' })).toHaveCount(1)
      await expect(row.filter({ hasText: 'Quests' })).toHaveCount(1)
      // The top bar says where: Story, then the tab.
      await expect(page.locator('small.phone-only').first()).toHaveText('Story · Stories')
    } else {
      // The area's own line is lit and lists no tabs; History keeps Timeline, Date and time and Relationships.
      const sidebar = page.locator('.sidebar')
      await expect(areas(page).getByRole('link', { name: 'Stories', exact: true })).toHaveAttribute('aria-current', 'page')
      await expect(sidebar.getByRole('navigation', { name: 'Stories', exact: true })).toHaveCount(0)
      await expect(sidebar.getByRole('button', { name: /Stories’s tabs/ })).toHaveCount(0)
      await expect(page.locator('.where-you-are')).toHaveText('Stories')
      await open(page, `${w}/timeline`)
      await expect(sidebar.getByRole('navigation', { name: 'History', exact: true }).getByRole('link')).toHaveText(['Timeline', 'Summary', 'Date and time', 'Relationships'])
      await expect(areas(page).getByRole('link', { name: 'Stories', exact: true })).not.toHaveAttribute('aria-current', 'page')
    }
  })

  test('Back after a tab steps back to the tab before', async ({ page, world }) => {
    const w = `/w/${world.slug}`
    await open(page, `${w}/maps`)
    await tabs(page, 'Atlas').getByRole('link', { name: 'Places' }).click()
    await expect.poll(() => here(page)).toBe(`${w}/locations`)
    await tabs(page, 'Atlas').getByRole('link', { name: 'People' }).click()
    await expect.poll(() => here(page)).toBe(`${w}/npcs`)
    await page.goBack()
    await expect.poll(() => here(page)).toBe(`${w}/locations`)
    await expect(tabs(page, 'Atlas').getByRole('link', { name: 'Places' })).toHaveAttribute('aria-current', 'page')
    await page.goBack()
    await expect.poll(() => here(page)).toBe(`${w}/maps`)
    // The Session tabs too: Prepare, then Wrap up, then Back.
    const s = world.session(1).id
    await open(page, `${w}/s/${s}?tab=prep`)
    await tabs(page, 'Session').getByRole('link', { name: 'Wrap up' }).click()
    await expect.poll(() => here(page)).toBe(`${w}/s/${s}?tab=notes`)
    await page.goBack()
    await expect.poll(() => here(page)).toBe(`${w}/s/${s}?tab=prep`)
    await expect(tabs(page, 'Session').getByRole('link', { name: 'Prepare' })).toHaveAttribute('aria-current', 'page')
  })

  test('each area remembers the page you were last on in it', async ({ page, world, device }) => {
    const w = `/w/${world.slug}`
    const story = device === 'phone' ? 'Story' : 'Campaign'
    await open(page, `${w}/maps`)
    await tabs(page, 'Atlas').getByRole('link', { name: 'Places' }).click()
    await expect.poll(() => here(page)).toBe(`${w}/locations`)
    await areas(page).getByRole('link', { name: story, exact: true }).click()
    await tabs(page, story).getByRole('link', { name: 'Progress clocks' }).click()
    await expect.poll(() => here(page)).toBe(`${w}/clocks`)
    await areas(page).getByRole('link', { name: 'Atlas', exact: true }).click()
    await expect.poll(() => here(page)).toBe(`${w}/locations`)
    await areas(page).getByRole('link', { name: story, exact: true }).click()
    await expect.poll(() => here(page)).toBe(`${w}/clocks`)
    // Pressing the area you're in goes to its start.
    await areas(page).getByRole('link', { name: story, exact: true }).click()
    await expect.poll(() => here(page)).toBe(`${w}/quests`)
  })

  test('the Toolbox (More on a phone) lists its cards and tiles, and each item opens', async ({ page, world, device }) => {
    const w = `/w/${world.slug}`
    await open(page, `${w}/more`)
    for (const group of ['Starred', 'Every screen', 'On their own']) await expect(page.getByRole('heading', { name: group, exact: true })).toBeVisible()
    await page.locator('.toolbox-card[data-screen="kit"]').getByRole('link', { name: 'Generators and tables', exact: true }).click()
    await expect.poll(() => here(page)).toBe(`${w}/generators`)
    // An item lights its own name: next to More in the phone's row, as a line under Toolbox at the sidebar's foot;
    // a starred one (Generators and tables is starred to begin with) lights its star line instead of showing twice.
    if (device === 'phone') await expect(tabs(page, 'More').getByRole('link', { name: 'Generators and tables' })).toHaveAttribute('aria-current', 'page')
    else {
      await expect(page.getByRole('navigation', { name: 'Starred tools' }).getByRole('link', { name: 'Generators and tables' })).toHaveAttribute('aria-current', 'page')
      await expect(page.locator('.sidebar').getByRole('link', { name: /Generators and tables/ })).toHaveCount(1)
      // One that isn't starred is lit under Toolbox, at the foot.
      await open(page, `${w}/assets`)
      await expect(page.locator('.sidebar-foot').getByRole('navigation', { name: 'Toolbox' }).getByRole('link', { name: 'Files' })).toHaveAttribute('aria-current', 'page')
      // World settings lights its own line of the foot; the Toolbox page lights the Toolbox's.
      await open(page, `${w}/settings?tab=players`)
      await expect(page.locator('.sidebar-foot').getByRole('link', { name: 'World settings' })).toHaveAttribute('aria-current', 'page')
      await expect(page.locator('.sidebar-foot').getByRole('navigation', { name: 'Toolbox' })).toHaveCount(0)
      await open(page, `${w}/more`)
      await expect(page.locator('.sidebar-foot').getByRole('link', { name: 'Toolbox', exact: true })).toHaveAttribute('aria-current', 'page')
    }
    // The old tables list is the same place now: /tables lands on Generators and tables.
    await open(page, `${w}/tables`)
    await expect.poll(() => here(page)).toBe(`${w}/generators`)
    await expect(page.getByRole('heading', { name: /Your tables/ })).toBeVisible()
  })
})

test.describe('player view', () => {
  test.use({ view: 'player' })

  test('the bottom bar (phone) or the sidebar and tabs (laptop) go to each part of the Common Room and The World', async ({ page, world, device }) => {
    const w = `/w/${world.slug}`
    await open(page, w)
    // On a phone the Common Room's tabs are the bottom bar; on a laptop, the tabs across the top.
    const room = device === 'phone' ? areas(page) : tabs(page, 'Common Room')
    await room.getByRole('link', { name: 'Me', exact: true }).click()
    await expect.poll(() => here(page)).toBe(`${w}?tab=me`)
    await room.getByRole('link', { name: /^Party/ }).click()
    await expect.poll(() => here(page)).toBe(`${w}?tab=party`)
    await room.getByRole('link', { name: /^Journal/ }).click()
    await expect.poll(() => here(page)).toBe(`${w}?tab=journal`)
    await page.goBack()
    await expect.poll(() => here(page)).toBe(`${w}?tab=party`)
    await areas(page).getByRole('link', { name: /World/ }).click()
    await expect.poll(() => here(page)).toBe(`${w}/maps`)
    await tabs(page, 'The World').getByRole('link', { name: 'Timeline' }).click()
    await expect.poll(() => here(page)).toBe(`${w}/timeline`)
    if (device === 'phone') {
      await areas(page).getByRole('link', { name: 'Now' }).click()
    } else {
      // The Common Room remembers the tab you left it on; pressing it again goes to its first tab.
      await areas(page).getByRole('link', { name: 'Common Room' }).click()
      await expect.poll(() => here(page)).toBe(`${w}?tab=party`)
      await areas(page).getByRole('link', { name: 'Common Room' }).click()
    }
    await expect.poll(() => here(page)).toBe(w)
  })

  test('the old Leads and Notes addresses open the Journal and light it', async ({ page, world, device }) => {
    const w = `/w/${world.slug}`
    const room = device === 'phone' ? areas(page) : tabs(page, 'Common Room')
    for (const old of ['leads', 'notes']) {
      await open(page, `${w}?tab=${old}`)
      await expect(page.getByRole('heading', { level: 1, name: /Journal/ })).toBeVisible()
      await expect(room.getByRole('link', { name: /^Journal/ })).toHaveAttribute('aria-current', 'page')
    }
    // The old Notes address becomes the Journal's, at the notes.
    await expect.poll(() => here(page)).toBe(`${w}?tab=journal&at=notes`)
    await expect(page.locator('#notes')).toBeInViewport()
  })

  test('the More page offers no GM tools', async ({ page, world }) => {
    await open(page, `/w/${world.slug}/more`)
    await expect(page.getByText('Nothing else to open here.', { exact: false })).toBeVisible()
    for (const gm of ['Soundboard', 'Generators', 'Old corkboards', 'Files', 'The Archivist', 'World settings', 'Templates', 'Recently deleted'])
      await expect(page.getByRole('link', { name: new RegExp(`^${gm}`) })).toHaveCount(0)
  })
})

test('the laptop sidebar: the Toolbox and World settings stay at its foot; a short window folds the areas you are not in, a tall one lists every tab (2a)', async ({ page, world, device }) => {
  test.skip(device === 'phone', 'the sidebar is a laptop’s (a phone keeps its bar of five)')
  const w = `/w/${world.slug}`
  const sidebar = page.locator('.sidebar')
  const foot = page.locator('.sidebar-foot')
  const list = page.locator('.sidebar-scroll')
  // Tall: every area's tabs are listed, as before, and the arrow folds one away and back.
  await page.setViewportSize({ width: 1440, height: 1300 })
  await open(page, `${w}/maps`)
  for (const [area, tab] of [['Desk', 'Inbox'], ['Session', 'Wrap up'], ['Campaign', 'Party loot'], ['History', 'Relationships']])
    await expect(sidebar.getByRole('navigation', { name: area, exact: true }).getByRole('link', { name: tab })).toBeVisible()
  await expect(areas(page).getByRole('link', { name: 'Toolbox' })).toHaveCount(0)
  await expect(foot.getByRole('link', { name: 'Toolbox', exact: true })).toBeInViewport()
  await expect(foot.getByRole('link', { name: 'World settings' })).toBeInViewport()
  await sidebar.getByRole('button', { name: 'Fold away History’s tabs' }).click()
  await expect(sidebar.getByRole('navigation', { name: 'History', exact: true })).toHaveCount(0)
  await sidebar.getByRole('button', { name: 'Show History’s tabs' }).click()
  await expect(sidebar.getByRole('navigation', { name: 'History', exact: true })).toBeVisible()
  // Short: only the area you're in keeps its tabs; an arrow opens one more, and the foot stays in view.
  await page.setViewportSize({ width: 1440, height: 640 })
  await expect(sidebar.getByRole('navigation', { name: 'History', exact: true })).toHaveCount(0)
  await expect(sidebar.getByRole('navigation', { name: 'Campaign', exact: true })).toHaveCount(0)
  await expect(sidebar.getByRole('navigation', { name: 'Atlas', exact: true }).getByRole('link', { name: 'Maps' })).toHaveAttribute('aria-current', 'page')
  await expect(foot.getByRole('link', { name: 'Toolbox', exact: true })).toBeInViewport()
  await sidebar.getByRole('button', { name: 'Show History’s tabs' }).click()
  await expect(sidebar.getByRole('navigation', { name: 'History', exact: true }).getByRole('link', { name: 'Timeline' })).toBeVisible()
  await sidebar.getByRole('button', { name: 'Fold away History’s tabs' }).click()
  await expect(sidebar.getByRole('navigation', { name: 'History', exact: true })).toHaveCount(0)
  // The list fades at the edge where there is more to scroll to.
  await page.setViewportSize({ width: 1440, height: 520 })
  await expect.poll(() => list.evaluate((el) => el.scrollHeight > el.clientHeight + 2)).toBe(true)
  await expect(list).toHaveAttribute('data-cut', /below/)
  // The lit line of where you are is scrolled into view.
  await open(page, `${w}/web`)
  await expect(sidebar.getByRole('navigation', { name: 'History', exact: true }).getByRole('link', { name: 'Relationships' })).toBeInViewport({ ratio: 1 })
  await expect(list).toHaveAttribute('data-cut', /above/)
  // Stories, an area of one tab under History (22a), is its own lit line.
  await open(page, `${w}/stories`)
  await expect(areas(page).getByRole('link', { name: 'Stories', exact: true })).toBeInViewport({ ratio: 1 })
  await expect(areas(page).getByRole('link', { name: 'Stories', exact: true })).toHaveAttribute('aria-current', 'page')
  // Back on a tall window, every tab again.
  await page.setViewportSize({ width: 1440, height: 1300 })
  await expect(sidebar.getByRole('navigation', { name: 'Campaign', exact: true }).getByRole('link', { name: 'Quests' })).toBeVisible()
})

test('with two campaigns, the lit campaign tab in the sidebar is the campaign whose page is open, by its name', async ({ page, world, device }) => {
  test.skip(device === 'phone', 'the sidebar is a laptop’s')
  const first = world.dump.campaigns[0]
  const id = 'test-second-campaign'
  await open(page, '/')
  try {
    await putBack(page, 'campaigns', [[id, { ...first, id, name: 'The Second Road', createdAt: Date.now() }]])
    for (const [c, name] of [[id, 'The Second Road'], [first.id, first.name]]) {
      await open(page, `/w/${world.slug}/c/${c}`)
      // The tab is called by the campaign's own name (16a).
      const tab = areas(page).getByRole('navigation', { name: 'Session', exact: true }).getByRole('link', { name, exact: true })
      await expect(tab).toHaveAttribute('href', `/w/${world.slug}/c/${c}`)
      await expect(tab).toHaveAttribute('aria-current', 'page')
    }
  } finally {
    await putBack(page, 'campaigns', [[id, null]])
  }
})

test('menus stay inside the window: a list’s “+ New … ▾” on a phone (PAGES-2) and New › More kinds of page… on a small laptop (FRAME-9)', async ({ page, world, device }) => {
  const w = `/w/${world.slug}`
  if (device === 'phone') {
    await open(page, `${w}/npcs`)
    await page.getByRole('button', { name: /New NPC ▾/ }).click()
    const blank = page.getByRole('menuitem', { name: 'Blank page' })
    await expect(blank).toBeVisible()
    const box = (await page.getByRole('menu').boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(390)
    return
  }
  await page.setViewportSize({ width: 1366, height: 657 })
  await open(page, `${w}/maps`)
  await page.locator('.sidebar-new > button').click()
  await page.getByRole('menuitem', { name: /More kinds of page/ }).click()
  // The lines it opens are scrolled into view inside the menu.
  await expect(page.getByRole('menuitem', { name: /Make your own/ })).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
})

test('a link from the Toolbox opens the People list at its top, not as far down as the Toolbox was (FRAME-5)', async ({ page, world, device }) => {
  const w = `/w/${world.slug}`
  await open(page, `${w}/more`)
  const link = page.locator('main').getByRole('link', { name: 'Table of pages' }).first()
  await link.scrollIntoViewIfNeeded()
  await page.mouse.wheel(0, 400)
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(300)
  await link.click()
  await expect(page).toHaveURL(/\/npcs/)
  await page.waitForTimeout(600)
  expect(await page.evaluate(() => window.scrollY)).toBeLessThan(5)
  void device
})

test('the browser tab and the top bar say where you are: a map by its name, a new page, each settings section (FRAME-12)', async ({ page, world, device }) => {
  const w = `/w/${world.slug}`
  // (a map named as its world is said once: “Vael Ardith · Atlas”, so take one with a name of its own)
  const map = world.dump.maps.find((m) => m.name !== world.world.name)!
  await open(page, `${w}/maps/${map.id}`)
  await expect(page).toHaveTitle(`${map.name} · Atlas · ${world.world.name}`)
  for (const [tab, name] of [['features', 'Features'], ['data', 'Data and backups'], ['device', 'This device']]) {
    await open(page, `${w}/settings?tab=${tab}`)
    await expect(page).toHaveTitle(`${name} · World settings · ${world.world.name}`)
    if (device !== 'phone') await expect(page.locator('.where-you-are')).toHaveText(new RegExp(`^World settings\\s*${name}$`))
  }
  await open(page, `${w}/c/${world.dump.campaigns[0].id}`)
  await expect(page).toHaveTitle(new RegExp(`^${world.dump.campaigns[0].name} · `))
  // A new page in its editor goes by the name it was given.
  await open(page, `${w}/npcs`)
  await page.getByRole('button', { name: /New NPC/ }).click()
  if (await page.getByRole('menuitem', { name: 'Blank page' }).count()) await page.getByRole('menuitem', { name: 'Blank page' }).click()
  await expect(page).toHaveTitle(/^New NPC · /)
  await page.getByRole('button', { name: 'Cancel' }).first().click()
})

test('a starred tool and a bookmark come off from their sidebar line, with Undo (FRAME-14)', async ({ page, world, device }) => {
  test.skip(device === 'phone', 'the sidebar is a laptop’s')
  const w = `/w/${world.slug}`
  const page1 = world.page('Ford Street')
  await open(page, '/')
  const before = await patchRecord(page, 'worlds', world.id, { gmScreen: { ...world.world.gmScreen, pages: [page1.id], rolls: [], tools: ['m:generators', 'm:lookup'] } })
  try {
    await open(page, `${w}/maps`)
    const stars = page.getByRole('navigation', { name: 'Starred tools' })
    await expect(stars.getByRole('link', { name: 'Generators' })).toBeVisible()
    await stars.getByRole('button', { name: 'Unstar Generators' }).click()
    await expect(stars.getByRole('link', { name: 'Generators' })).toHaveCount(0)
    await page.locator('.undo-toast').filter({ hasText: 'off Starred tools' }).getByRole('button', { name: 'Undo' }).click()
    await expect(stars.getByRole('link')).toHaveText([/Generators/, /Look it up/])
    const marks = page.getByRole('navigation', { name: 'Bookmarks' })
    await marks.getByRole('button', { name: 'Remove the bookmark to Ford Street' }).click()
    await expect(marks).toHaveCount(0)
    expect(((await getRecord(page, 'worlds', world.id)) as { gmScreen: { pages: string[] } }).gmScreen.pages).toEqual([])
    await page.locator('.undo-toast').filter({ hasText: 'off Bookmarks' }).getByRole('button', { name: 'Undo' }).click()
    await expect(page.getByRole('navigation', { name: 'Bookmarks' }).getByRole('link', { name: 'Ford Street' })).toBeVisible()
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('a page’s More has “New …” as ordinary lines (FRAME-18), and New › Map… opens the Draw a new map box (FRAME-10)', async ({ page, world, device }) => {
  const w = `/w/${world.slug}`
  await open(page, `/w/${world.slug}/p/${world.pageSlug('Ford Street')}`)
  await page.getByRole('button', { name: 'More', exact: true }).click()
  const more = page.locator('.page-more')
  await expect(more.getByRole('button', { name: 'New place', exact: true })).toBeVisible()
  await expect(more).not.toContainText('▾')
  await expect(more.locator('.menu-wrap')).toHaveCount(0)
  if (device === 'phone') return
  await open(page, `${w}/maps`)
  await page.locator('.sidebar-new > button').click()
  await page.getByRole('menuitem', { name: /Map…/ }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect.poll(() => here(page)).toBe(`${w}/maps`)
  await page.keyboard.press('Escape')
})

test('a map’s tool from the Toolbox says on the Maps list how to reach it, each in a sentence that is true (FRAME-17, FRAME-12)', async ({ page, world, device }) => {
  const w = `/w/${world.slug}`
  const phone = device === 'phone'
  const said = page.locator('.map-tool-asked')
  await open(page, `${w}/maps?for=fog`)
  await expect(said).toHaveText(phone ? 'Open a map to use Fog of war: it is in All tools › What players see.' : 'Open a map to use Fog of war: it is in What players see.')
  // These four are done some other way than “it is in …” (it used to read “it is in click a door on it”).
  for (const [tool, start] of [
    ['doors', `Open a map, then ${phone ? 'tap' : 'click'} a door`],
    ['drawing', 'Open the map you’re showing players to draw on it: press '],
    ['drawon', 'Open an uploaded map to draw on it: press '],
    ['partyview', 'Open a map to use Party’s view, where the map uncovers itself: it is in '],
  ]) {
    await open(page, `${w}/maps?for=${tool}`)
    await expect(said).toContainText(start)
    await expect(said).not.toContainText(/Maps \(|\)|it is in (click|tap)/)
  }
})

test('New in the sidebar offers a kind’s templates as the list’s own New does (WORLDBUILDING-5)', async ({ page, world, device }) => {
  test.skip(device === 'phone', 'the sidebar is a laptop’s')
  const w = `/w/${world.slug}`
  const template = world.dump.entities.find((e) => e.template && e.type === 'npc')!
  await open(page, `${w}/maps`)
  await page.locator('.sidebar-new > button').click()
  const npc = page.getByRole('menuitem', { name: /^NPC/ })
  // Its templates are read with the sidebar; the line says it opens once they are.
  await expect(npc).toHaveAttribute('aria-expanded', 'false')
  await npc.click()
  await expect(npc).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('menuitem', { name: 'Blank page' })).toBeVisible()
  await page.getByRole('menuitem', { name: `From template: ${template.name}` }).click()
  // The editor opens on the template's own words.
  await expect(page.locator('form.editor')).toBeVisible()
  await expect.poll(() => page.locator('form.editor').evaluate((f, want) => [...f.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')].some((x) => x.value === want), template.summary)).toBe(true)
  await page.getByRole('button', { name: 'Cancel' }).first().click()
})

test('starred tools and bookmarks sit fixed above the foot, always in view, and fold to one line remembered on the device (the owner’s 7: FRAME-2, FIRSTRUN-4)', async ({ page, world, device }) => {
  test.skip(device === 'phone', 'the sidebar is a laptop’s')
  const w = `/w/${world.slug}`
  const sidebar = page.locator('.sidebar')
  const kept = sidebar.getByRole('region', { name: 'Starred tools and bookmarks' })
  const stars = sidebar.getByRole('navigation', { name: 'Starred tools' })
  // Not in the list that scrolls: a full-HD window and a small laptop both show the stars and the menus' tip.
  for (const [width, height] of [[1920, 1080], [1440, 900], [1366, 657]]) {
    await page.setViewportSize({ width, height })
    await open(page, `${w}/maps`)
    await expect(page.locator('.sidebar-scroll .sidebar-starred')).toHaveCount(0)
    // Its head is always whole; on a short window its list scrolls inside it, so the first star may be partly under the head.
    await expect(kept.getByRole('button', { name: 'Starred and bookmarks' })).toBeInViewport({ ratio: 1 })
    await expect(stars.getByRole('link').first()).toBeInViewport()
    // The areas above still show, each at least on a line of its own; on a small laptop the list scrolls above the kept part.
    if (height >= 900) for (const area of ['Desk', 'Session', 'Atlas', 'Campaign', 'History', 'Stories']) await expect(areas(page).getByRole('link', { name: area, exact: true })).toBeInViewport({ ratio: 1 })
    else {
      await expect(areas(page).getByRole('link', { name: 'Atlas', exact: true })).toBeInViewport({ ratio: 1 })
      const stories = areas(page).getByRole('link', { name: 'Stories', exact: true })
      await stories.scrollIntoViewIfNeeded()
      await expect(stories).toBeInViewport({ ratio: 0.9 })
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, `${w}/maps`)
  await expect(kept.getByText('How the menus work')).toBeInViewport()
  // Its words are the button, and they answer with Tips off too (FIRSTRUN-12).
  const menus = kept.getByRole('button', { name: 'How the menus work' })
  await menus.click()
  await expect(page.locator('.help-bubble')).toBeVisible()
  await menus.click()
  await page.evaluate(() => localStorage.setItem('codex.help', 'off'))
  try {
    await open(page, `${w}/maps`)
    await menus.click()
    await expect(page.locator('.help-bubble')).toBeVisible()
    await menus.click()
  } finally {
    await page.evaluate(() => localStorage.removeItem('codex.help'))
  }
  await open(page, `${w}/maps`)
  // One arrow folds the part to its one line, and the device remembers it.
  const fold = kept.getByRole('button', { name: 'Starred and bookmarks' })
  await expect(fold).toHaveAttribute('aria-expanded', 'true')
  await fold.click()
  await expect(fold).toHaveAttribute('aria-expanded', 'false')
  await expect(stars).toHaveCount(0)
  await open(page, `${w}/maps`)
  await expect(kept.getByRole('button', { name: 'Starred and bookmarks' })).toHaveAttribute('aria-expanded', 'false')
  await kept.getByRole('button', { name: 'Starred and bookmarks' }).click()
  await expect(stars.getByRole('link').first()).toBeVisible()
})

test('between 801 and 1,100 px the sidebar is a rail of icons with their names, opened over the page by one button (the owner’s 8a: POLISH-1)', async ({ page, world, device }) => {
  test.skip(device === 'phone', 'a tablet’s or a narrow window’s')
  const w = `/w/${world.slug}`
  const sidebar = page.locator('.sidebar')
  const toggle = sidebar.getByRole('button', { name: 'Open the menu' })
  for (const width of [820, 1000, 1100]) {
    await page.setViewportSize({ width, height: 900 })
    await open(page, `${w}/maps`)
    // Narrow: the icons alone, each still named for a screen reader and as a tip, no tabs, the screen wide.
    expect((await sidebar.boundingBox())!.width).toBeLessThan(80)
    const atlas = areas(page).getByRole('link', { name: 'Atlas', exact: true })
    await expect(atlas).toBeVisible()
    await expect(atlas).toHaveAttribute('title', 'Atlas')
    await expect(sidebar.getByRole('navigation', { name: 'Atlas', exact: true })).toBeHidden()
    await expect(sidebar.getByRole('link', { name: 'World settings' })).toHaveAttribute('title', 'World settings')
    // The one button opens it at full width over the page, with the tabs; Escape closes it and keeps the keyboard's place.
    await toggle.click()
    await expect(sidebar.getByRole('button', { name: 'Close the menu' })).toHaveAttribute('aria-expanded', 'true')
    expect((await sidebar.boundingBox())!.width).toBeGreaterThan(200)
    await expect(sidebar.getByRole('navigation', { name: 'Atlas', exact: true }).getByRole('link', { name: 'Maps' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(toggle).toBeFocused()
    expect((await sidebar.boundingBox())!.width).toBeLessThan(80)
  }
  // Going somewhere from the open menu closes it; a click outside does too.
  await toggle.click()
  await sidebar.getByRole('navigation', { name: 'Atlas', exact: true }).getByRole('link', { name: 'Places' }).click()
  await expect.poll(() => here(page)).toBe(`${w}/locations`)
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await toggle.click()
  await page.mouse.click(700, 500)
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  // Above 1,100 px nothing changes: the full sidebar, no button.
  await page.setViewportSize({ width: 1101, height: 900 })
  await expect(toggle).toBeHidden()
  expect((await sidebar.boundingBox())!.width).toBeGreaterThan(200)
})

test('a long world name keeps the top bar on one line, with Search and the date in it, and pushes nothing sideways (FRAME-2, FRAME-3, FIRSTRUN-1)', async ({ page, world, device }) => {
  const w = `/w/${world.slug}`
  await open(page, '/')
  const before = await patchRecord(page, 'worlds', world.id, {})
  try {
    for (const name of ['The Chronicles of the Shattered Coast', 'Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamten']) {
      await patchRecord(page, 'worlds', world.id, { name })
      for (const width of device === 'phone' ? [390, 360, 768] : [820, 1366]) {
        await page.setViewportSize({ width, height: 844 })
        await page.goto(`${w.replace(world.slug, world.id)}/maps`)
        const search = page.locator('.topbar .search-button')
        await expect(search).toBeInViewport({ ratio: 1 })
        const bar = (await page.locator('.topbar').boundingBox())!
        const box = (await search.boundingBox())!
        expect(box.y - bar.y, `${name} at ${width}: Search is on the bar's first line`).toBeLessThan(20)
        const date = (await page.locator('.topbar .world-date').first().boundingBox())!
        expect(Math.abs(date.y + date.height / 2 - (box.y + box.height / 2)), 'the date beside it').toBeLessThan(8)
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
      }
    }
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('what is typed in search is dark on light and light on dark (FRAME-1), and a tip’s words have no glow from the bar', async ({ page, world, device }) => {
  await open(page, `/w/${world.slug}`)
  const was = await page.evaluate(() => localStorage.getItem('theme'))
  try {
    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => localStorage.setItem('theme', t), theme)
      await page.reload()
      await page.locator('.topbar .search-button').click()
      const box = page.locator('input.search')
      await box.fill('candle')
      // Told apart by eye: the letters and the box behind them, as brightness from 0 to 255.
      const gap = await box.evaluate((el) => {
        const lum = (c: string) => {
          const [r, g, b] = c.match(/[\d.]+/g)!.map(Number)
          return 0.299 * r + 0.587 * g + 0.114 * b
        }
        let behind: Element | null = el
        while (behind && /rgba\(.*, 0\)|transparent/.test(getComputedStyle(behind).backgroundColor)) behind = behind.parentElement
        return Math.abs(lum(getComputedStyle(el).color) - lum(getComputedStyle(behind ?? document.body).backgroundColor))
      })
      expect(gap, `${theme}: the letters against the box`).toBeGreaterThan(110)
      await page.keyboard.press('Escape')
    }
  } finally {
    await page.evaluate((t) => (t === null ? localStorage.removeItem('theme') : localStorage.setItem('theme', t)), was)
  }
  void device
})

test('New’s menu and the sidebar’s tip open in front of the World settings list beside them (PAGES-4, LOOK-1)', async ({ page, world, device }) => {
  test.skip(device === 'phone', 'the sidebar is a laptop’s')
  await page.setViewportSize({ width: 1000, height: 800 })
  await open(page, `/w/${world.slug}/settings`)
  /** Whether the whole of it is what a click there would meet: nothing of the page is drawn over it. */
  const onTop = (sel: string) =>
    page.locator(sel).evaluate((el) => {
      const r = el.getBoundingClientRect()
      return [0.1, 0.5, 0.95].every((x) => [0.1, 0.5, 0.9].every((y) => el.contains(document.elementFromPoint(r.left + r.width * x, Math.min(r.top + r.height * y, innerHeight - 2)))))
    })
  await page.locator('.sidebar-new > button').click()
  await expect(page.locator('.sidebar-new .menu')).toBeVisible()
  expect(await onTop('.sidebar-new .menu')).toBe(true)
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1366, height: 800 })
  await page.locator('.sidebar-kept').getByRole('button', { name: 'How the menus work' }).click()
  await expect(page.locator('.sidebar .help-bubble')).toBeVisible()
  expect(await onTop('.sidebar .help-bubble')).toBe(true)
})

test('in a very short window the sidebar scrolls to its foot, and an open starred list is never empty (FRAME-6)', async ({ page, world, device }) => {
  test.skip(device === 'phone', 'the sidebar is a laptop’s')
  for (const height of [500, 560, 600]) {
    await page.setViewportSize({ width: 1280, height })
    await open(page, `/w/${world.slug}/maps`)
    const kept = page.locator('.sidebar-kept-body')
    await expect(kept).toBeVisible()
    expect(await kept.evaluate((el) => el.clientHeight), `at ${height}`).toBeGreaterThanOrEqual(24)
    const last = page.locator('.sidebar .gm-switch')
    await last.scrollIntoViewIfNeeded()
    await expect(last).toBeInViewport({ ratio: 1 })
  }
})

test('Back to the Toolbox comes back to where it was left (FRAME-13)', async ({ page, world, device }) => {
  await open(page, `/w/${world.slug}/more`)
  const link = page.locator('main').getByRole('link', { name: 'Table of pages' }).first()
  await link.scrollIntoViewIfNeeded()
  await page.mouse.wheel(0, 400)
  await page.waitForTimeout(400)
  // (the press itself may bring the link into view first, so where the page was is read as it is pressed)
  await page.evaluate(() => document.addEventListener('click', () => sessionStorage.setItem('was-at', String(window.scrollY)), { capture: true, once: true }))
  await link.click()
  const at = Number(await page.evaluate(() => sessionStorage.getItem('was-at')))
  expect(at).toBeGreaterThan(200)
  await expect(page).toHaveURL(/\/npcs/)
  await page.waitForTimeout(400)
  await page.goBack()
  await expect(page).toHaveURL(/\/more$/)
  await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - at)).toBeLessThan(40)
  void device
})
