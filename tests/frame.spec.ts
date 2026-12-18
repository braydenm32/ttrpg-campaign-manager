import { expect, here, open, test, type Page } from './fixtures'
import { putBack } from './lib/records'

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
      await expect(sidebar.getByRole('navigation', { name: 'History', exact: true }).getByRole('link')).toHaveText(['Timeline', 'Date and time', 'Relationships'])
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
    await expect(page.getByRole('heading', { name: 'The world' })).toBeVisible()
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
