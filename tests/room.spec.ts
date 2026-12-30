import { expect, here, open, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { makePlayerCopy, offline } from './lib/playerCopy'

/**
 * The players' Common Room (src/pages/CommonRoom.tsx), on a laptop and a phone, in the player view:
 * Now answers when the party plays next, what happened last time and what it's doing, in that
 * order and on the first screen, and changes with the stage (before, during and after a game
 * night); "Leads" is one list wherever it shows; the Journal holds leads, notes, handouts and Ask your GM; Table rules is a tap away; previewing as one
 * character shows them on Me; the purse shows once, on Party.
 *
 * Each test puts back what it changed (straight in the database), since tests in one worker share
 * the world.
 */

test.use({ view: 'player' })

const answers = (page: Page) => page.getByRole('region', { name: 'Next session and last time' })
const doing = (page: Page) => page.locator('.room-doing')
const day = (n: number) => {
  const d = new Date(Date.now() + n * 86_400_000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const RECAP = 'The muster bell rang for pay that never came, and the drowned walked out of the ford.\n\n:::gm\nROOM-TEST-GM-SECRET: the Seventh sent them.\n:::\n\nThey ended the night in the Last Candle.'

test('Now answers next session, last time and what we’re doing first, and changes after a game night', async ({ page, world, device }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  const campaign = world.dump.campaigns[0]
  await open(page, w)
  await expect(page.getByRole('heading', { level: 1, name: /Before next session/ })).toBeVisible()
  // Nothing booked and no recap revealed in the example: it says so rather than showing an empty box.
  await expect(answers(page)).toContainText('Next session')
  await expect(answers(page)).toContainText('Not set yet')
  await expect(answers(page)).toContainText('Recap')
  await expect(answers(page)).toContainText('Nothing yet')
  // Leads (5a): the leads under way first, three of them, and a way to the rest.
  await expect(doing(page).locator('.lead-row')).toHaveCount(3)
  await expect(doing(page).locator('.lead-row').first()).toContainText('In play')
  await expect(doing(page).getByRole('link', { name: /^All \d+ leads$/ })).toBeVisible()
  // In that order, and on a phone all on the first screen (above the bottom bar).
  const a = (await answers(page).boundingBox())!
  const d = (await doing(page).getByRole('heading').boundingBox())!
  expect(a.y).toBeLessThan(d.y)
  if (device === 'phone') expect(d.y + d.height).toBeLessThan(844 - 64)
  // The purse is on Party, not here.
  await expect(page.locator('.common-room')).not.toContainText('Purse')
  // A small Dice card sits at the foot of Now even when nothing is live, and rolls on the spot.
  const dice = page.locator('.room-dice-foot')
  await expect(dice).toBeVisible()
  await dice.getByRole('button', { name: 'd20', exact: true }).click()
  await expect(dice.locator('.table-rolls li').first()).toBeVisible()

  // A recap revealed ten days ago and a date booked in three days: the recap stays first until the next game.
  const at = new Date(Date.now() + 3 * 86_400_000)
  at.setHours(19, 0, 0, 0)
  const before = {
    session: await patchRecord(page, 'sessions', s1.id, { visibility: 'players', recap: RECAP, date: day(-10) }),
    campaign: await patchRecord(page, 'campaigns', campaign.id, { booked: { id: 'room-test', at: at.toISOString().slice(0, 16), utc: at.toISOString(), note: 'Bring snacks' } }),
  }
  try {
    await open(page, w)
    await expect(page.getByRole('heading', { level: 1, name: /After the game/ })).toBeVisible()
    await expect(answers(page)).toContainText('in 3 days')
    await expect(answers(page)).toContainText('Bring snacks')
    await expect(page.locator('.room-recap')).toContainText('The muster bell rang')
    await expect(page.locator('body')).not.toContainText('ROOM-TEST-GM-SECRET')

    // The next game is later today: getting ready comes first, with last time just under it.
    const soon = new Date(Date.now() + 12 * 3_600_000)
    await patchRecord(page, 'campaigns', campaign.id, { booked: { id: 'room-test', at: soon.toISOString().slice(0, 16), utc: soon.toISOString() } })
    await open(page, w)
    await expect(page.getByRole('heading', { level: 1, name: /Before next session/ })).toBeVisible()
    await expect(answers(page)).toContainText(`Session 1: ${s1.title}`)
    await expect(answers(page)).toContainText('The muster bell rang')
    await expect(answers(page).getByRole('link', { name: 'Read it all' })).toHaveAttribute('href', new RegExp(`/s/${s1.id}$`))
    await expect(page.locator('body')).not.toContainText('ROOM-TEST-GM-SECRET')

    // Played yesterday, nothing booked: the recap comes first.
    await patchRecord(page, 'sessions', s1.id, { date: day(-1) })
    await patchRecord(page, 'campaigns', campaign.id, { booked: undefined })
    await open(page, w)
    await expect(page.getByRole('heading', { level: 1, name: /After the game/ })).toBeVisible()
    const recap = page.locator('.room-recap')
    await expect(recap).toContainText('They ended the night in the Last Candle')
    // Asked until it holds: the two cards settle into their order a moment after the heading changes.
    await expect.poll(async () => (await recap.boundingBox())!.y - (await answers(page).boundingBox())!.y).toBeLessThan(0)
    await expect(page.locator('body')).not.toContainText('ROOM-TEST-GM-SECRET')
  } finally {
    await putBack(page, 'sessions', [[s1.id, before.session]])
    await putBack(page, 'campaigns', [[campaign.id, before.campaign]])
  }
})

test('while the GM runs a session live, the scene, dice and a word to the GM come first', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await open(page, w)
  // The GM's own world, synced and live with session 1 (nothing is sent: the tests run offline).
  const was = await patchRecord(page, 'worlds', world.id, { cloud: { enabled: true } })
  await page.evaluate(([id, sid]) => sessionStorage.setItem(`codex.liveSession.${id}`, sid), [world.id, s1.id])
  try {
    await open(page, w)
    await expect(page.getByRole('heading', { level: 1, name: /Playing now/ })).toBeVisible()
    const live = page.locator('.room-live')
    await expect(live).toContainText(`Session ${s1.number}`)
    await expect(page.getByRole('heading', { name: 'Dice' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Tell your GM' })).toBeVisible()
    expect((await live.boundingBox())!.y).toBeLessThan((await answers(page).boundingBox())!.y)
    // Your own numbers sit right under the live card, before the answers.
    const you = (await page.getByRole('heading', { name: 'You', exact: true }).boundingBox())!
    expect(you.y).toBeGreaterThan((await live.boundingBox())!.y)
    expect(you.y).toBeLessThan((await answers(page).boundingBox())!.y)
    // Dice: a quick die rolls at once; Roll waits for something typed.
    await expect(page.getByRole('button', { name: 'Roll', exact: true })).toBeDisabled()
    await page.getByRole('button', { name: 'd20', exact: true }).click()
    await expect(page.locator('.table-rolls li').first()).toBeVisible()
  } finally {
    await page.evaluate((id) => {
      sessionStorage.removeItem(`codex.liveSession.${id}`)
      localStorage.removeItem(`codex.room.liveSeen.${id}`)
    }, world.id)
    await putBack(page, 'worlds', [[world.id, was]])
  }
})

test('what the GM puts up is said to a screen reader by its title alone; what waits behind the curtain or goes to one player is never said', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  await open(page, w)
  const was = await patchRecord(page, 'worlds', world.id, {})
  const said = page.locator('[role=status]', { hasText: 'On the table now' })
  try {
    await open(page, w)
    await expect(answers(page)).toBeVisible()
    await expect(said).toHaveCount(0)
    const card = { kind: 'text', text: 'Three rings, then silence.', at: Date.now() }
    await patchRecord(page, 'worlds', world.id, {
      showing: { ...card, id: 'a11y-shown', title: 'The drowned bell' },
      showingFor: { ...card, id: 'a11y-one', title: 'Quillsecret for one', to: ['someone-else'] },
      gmScreen: { ...(was.gmScreen as object | undefined), held: { showing: { ...card, id: 'a11y-held', title: 'Quillsecret behind the curtain' } } },
    })
    // Written behind the app's back, so it is told the way another tab tells it.
    await page.evaluate(() => {
      const all = { from: -Infinity, to: [[]] }
      dispatchEvent(new CustomEvent('x-storagemutated-1', { detail: { 'idb://ttrpg-campaign-manager/worlds/': all } }))
    })
    await expect(said).toHaveText('On the table now: The drowned bell')
    expect((await page.locator('[role=status]').allTextContents()).join(' ')).not.toContain('Quillsecret')
  } finally {
    await putBack(page, 'worlds', [[world.id, was]])
  }
})

test('“Leads” is one list: Now, the Journal and the leads page agree, and Back steps back', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  await open(page, `${w}?tab=journal`)
  const names = async () => page.locator('.leads-view > .lead-list .lead-name').allTextContents()
  // The list fills in once the world has loaded, so wait for it rather than reading it at once.
  await expect.poll(async () => (await names()).length).toBeGreaterThan(3)
  const tab = await names()
  await open(page, `${w}/threads`)
  await expect.poll(names).toEqual(tab)
  // Now's card says how many there are and leads to the same list; Back comes back to Now.
  await open(page, w)
  await expect(doing(page).locator('.lead-name')).toHaveText(tab.slice(0, 3))
  await doing(page).getByRole('link', { name: `All ${tab.length} leads` }).click()
  await expect.poll(() => here(page)).toBe(`${w}?tab=journal`)
  await page.goBack()
  await expect.poll(() => here(page)).toBe(w)
})

test('the Journal holds Leads, Notes, Handouts and Ask your GM, with a row to jump between them', async ({ page, world, device }) => {
  const w = `/w/${world.slug}`
  await open(page, w)
  const was = await getRecord(page, 'worlds', world.id)
  await patchRecord(page, 'worlds', world.id, { handouts: [{ id: 'jn-1', kind: 'text', title: 'ZZA letter from the harbourmaster', text: 'Come alone.', at: Date.now() }] })
  try {
    await open(page, `${w}?tab=journal`)
    await expect(page.getByRole('heading', { level: 1, name: /Journal/ })).toBeVisible()
    const parts = page.getByRole('navigation', { name: 'Parts of the Journal' })
    if (device === 'phone') {
      // On a phone the parts are tabs, one at a time, all four in view at once (18a, PLAYERS-6).
      await expect(parts.getByRole('button')).toHaveText(['Leads', 'Notes', 'Handouts', 'Ask your GM'])
      for (const b of await parts.getByRole('button').all()) await expect(b).toBeInViewport({ ratio: 1 })
      await expect(page.getByRole('heading', { level: 2, name: /^Leads/ })).toBeVisible()
      await expect(page.getByRole('heading', { level: 2, name: /^Ask your GM/ })).toHaveCount(0)
      for (const part of ['Notes', 'Handouts', 'Ask your GM', 'Leads']) {
        await parts.getByRole('button', { name: part }).click()
        await expect(page.getByRole('heading', { level: 2, name: new RegExp(`^${part}`) })).toBeVisible()
        await expect(page.locator('.journal-part')).toHaveCount(1)
      }
      await parts.getByRole('button', { name: 'Handouts' }).click()
    } else for (const part of ['Leads', 'Notes', 'Handouts', 'Ask your GM']) await expect(page.getByRole('heading', { level: 2, name: new RegExp(`^${part}`) })).toBeVisible()
    if (device !== 'phone') await expect(page.locator('#leads .lead-name').first()).toBeVisible()
    await expect(page.getByRole('link', { name: 'ZZA letter from the harbourmaster' })).toHaveAttribute('href', `${w}/handouts`)
    if (process.env.SHOTS_DIR) {
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({ path: `${process.env.SHOTS_DIR}/journal-${device}.png` })
    }
    // The row at the top jumps to a part (on a phone, opens it), and the address keeps it.
    await parts.getByRole('button', { name: 'Ask your GM' }).click()
    await expect.poll(() => here(page)).toBe(`${w}?tab=journal&at=ask`)
    await expect(page.locator('#ask')).toBeInViewport()
    await expect(page.locator('#ask').getByRole('heading', { name: /Questions for your GM/ })).toBeVisible()
    await expect(page.locator('#ask').getByRole('heading', { name: /Downtime/ })).toBeVisible()
    // A link to a place inside a part (Downtime, from Now) opens that part on a phone too.
    await open(page, `${w}?tab=journal&at=downtime`)
    await expect(page.locator('#ask').getByRole('heading', { name: /Downtime/ })).toBeVisible()
    // On a phone it's on the bar, in place of Leads (Notes isn't under Me any more).
    if (device === 'phone') {
      const bar = page.getByRole('navigation', { name: 'Areas' })
      await expect(bar.getByRole('link')).toHaveText(['Now', 'Me', 'Party', 'Journal', 'World'])
      await expect(bar.getByRole('link', { name: 'Journal' })).toHaveAttribute('aria-current', 'page')
    }
  } finally {
    await putBack(page, 'worlds', [[world.id, was as Row]])
  }
})

test('Table rules: from the foot of Now and from the frame', async ({ page, world, device }) => {
  const w = `/w/${world.slug}`
  await open(page, w)
  await page.getByRole('navigation', { name: 'More in the Common Room' }).getByRole('link', { name: 'Table rules' }).click()
  await expect.poll(() => here(page)).toBe(`${w}/safety`)
  await expect(page.getByRole('heading', { level: 1, name: /Table rules/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: /Lines/ })).toBeVisible()
  await page.goBack()
  await expect.poll(() => here(page)).toBe(w)
  const areas = page.getByRole('navigation', { name: 'Areas' })
  if (device === 'phone') {
    // On a phone the foot of Now is the way in; The World has no More tab for a player now (34a, 18h; "Go to" search still finds it).
    await areas.getByRole('link', { name: /World/ }).click()
    await expect(page.getByRole('navigation', { name: 'The World', exact: true }).getByRole('link', { name: 'Maps' })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'The World', exact: true }).getByRole('link', { name: 'More' })).toHaveCount(0)
  } else {
    await areas.getByRole('link', { name: 'Table rules' }).click()
    await expect.poll(() => here(page)).toBe(`${w}/safety`)
  }
})

test('Notes: the downtime card is called Downtime, whether or not you have a character', async ({ page, world }) => {
  // (On a phone the Journal shows one part at a time: Downtime is in Ask your GM.)
  await open(page, `/w/${world.slug}?tab=journal&at=downtime`)
  const card = page.locator('#downtime')
  await expect(card.getByRole('heading')).toContainText('Downtime')
  await expect(card).not.toContainText('Between sessions')
})

test('the preview opens as the first character until “Every player” is picked, and remembers the pick', async ({ page, world }) => {
  await page.addInitScript((key) => localStorage.removeItem(key), `previewAs.${world.id}`)
  await open(page, `/w/${world.slug}?tab=me`)
  const picker = page.locator('.preview-as select')
  await expect(picker).not.toHaveValue('')
  await expect(page.locator('.room-me').first()).toBeVisible()
  await picker.selectOption({ label: 'Every player' })
  await expect(page.locator('.common-room')).toContainText('Previewing as every player')
  expect(await page.evaluate((key) => localStorage.getItem(key), `previewAs.${world.id}`)).toBe('')
})

test('Me: previewing as one character shows them, and nothing GM-only', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  await open(page, `${w}?tab=me`)
  await expect(page.locator('.common-room')).toContainText('Previewing as every player')
  await page.locator('.preview-as select').selectOption({ label: 'Varra Nine-Knuckles' })
  await expect(page.locator('.room-me')).toContainText('Varra Nine-Knuckles')
  await expect(page.locator('.room-me .number-tiles')).toContainText('Level')
  await expect(page.getByRole('heading', { name: 'Just for you' })).toBeVisible()
  // Look it up lives on Me (it left the More page).
  await expect(page.locator('.room-lookup').getByRole('link', { name: 'Look it up' })).toHaveAttribute('href', `${w}/lookup`)
  // Her GM-only details (armour, hit points) stay out.
  await expect(page.locator('body')).not.toContainText('chain mail')
  // Now's You card is her too.
  await page.getByRole('navigation', { name: /Areas|Common Room/ }).getByRole('link', { name: 'Now', exact: true }).first().click()
  await expect(page.locator('.room-side')).toContainText('Varra Nine-Knuckles')
})

test('Party: everyone in it, and the purse', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  await open(page, `${w}?tab=party`)
  await expect(page.getByRole('heading', { level: 1, name: /The party/ })).toBeVisible()
  const pcs = world.dump.entities.filter((e) => e.type === 'pc' && e.visibility === 'players' && !e.template)
  await expect(page.locator('.party-list > li')).toHaveCount(pcs.length)
  const coin = ((world.world.partyCoin as Row[] | undefined) ?? []).find((c) => Number(c.amount) > 0)
  if (coin) await expect(page.locator('.party-shared')).toContainText(`${coin.amount} ${coin.name}`)
})

test('the owner previewing a game world whose campaign is GM only gets the whole room (only their own no-game world is cut down)', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const campaign = world.dump.campaigns[0]
  await open(page, w)
  // The owner previewing, with the campaign kept GM only: the world still has a game, so the room is whole.
  const before = await patchRecord(page, 'campaigns', campaign.id, { visibility: 'gm' })
  try {
    await open(page, w)
    await expect(page.getByRole('heading', { level: 1, name: /Before next session/ })).toBeVisible()
    await expect(answers(page)).toContainText('Next session')
    await expect(page.locator('.room-dice-foot')).toBeVisible()
  } finally {
    await putBack(page, 'campaigns', [[campaign.id, before]])
  }
})

test('a joined player whose copy has no campaign in it keeps the whole room: their device can’t know the world has no game', async ({ page, world }) => {
  // A joined player's copy with no campaign in it (as player_view sends one the GM keeps hidden, or one
  // none of their characters plays in): their device can't know the world has no game, so nothing is cut.
  await offline(page)
  await page.goto('/')
  const copy = await makePlayerCopy(page, world, 'member')
  try {
    await open(page, `/w/${copy.id}`)
    await expect(page.getByRole('heading', { level: 1, name: /Before next session/ })).toBeVisible()
    await expect(answers(page)).toContainText('Next session')
    await expect(answers(page)).toContainText('Recap')
    await expect(page.locator('.room-dice-foot')).toBeVisible()
  } finally {
    await copy.remove()
  }
})

test('a joined player: a welcome once (and back on asking), the X-card in reach, Leave this world on Me away from it (18d, 18e)', async ({ page, world, device }) => {
  await offline(page)
  await page.goto('/')
  const copy = await makePlayerCopy(page, world, 'member')
  try {
    await patchRecord(page, 'worlds', copy.id, { safety: { ...((world.dump.worlds[0] as Row & { safety?: object }).safety ?? {}), xcard: true } })
    await open(page, `/w/${copy.id}`)
    const welcome = page.getByRole('region', { name: /Welcome to/ })
    await expect(welcome).toContainText('Journal: leads, notes, handouts and questions for your GM.')
    await welcome.getByRole('button', { name: 'Got it' }).click()
    await expect(welcome).toHaveCount(0)
    await open(page, `/w/${copy.id}`)
    await expect(page.getByRole('heading', { level: 1, name: /Before next session/ })).toBeVisible()
    await expect(welcome).toHaveCount(0)
    await page.getByRole('button', { name: 'What’s in the Common Room?' }).click()
    await expect(welcome).toBeVisible()
    await welcome.getByRole('button', { name: 'Close the welcome' }).click()
    // The X-card: on a phone at the top of Now, on a laptop in the sidebar, with no Leave beside it.
    const xcard = page.getByRole('button', { name: 'X-card' })
    if (device === 'phone') {
      await page.evaluate(() => window.scrollTo(0, 0))
      await expect(page.locator('.room-head').getByRole('button', { name: 'X-card' })).toBeInViewport()
    } else {
      await expect(page.locator('.sidebar-foot').getByRole('button', { name: 'X-card' })).toBeVisible()
      await expect(page.locator('.sidebar-foot').getByRole('button', { name: 'Leave this world' })).toHaveCount(0)
    }
    await expect(xcard.first()).toBeVisible()
    // The Archivist's own address says whose it is, and names no GM view a player hasn't got (LIVE-10).
    await open(page, `/w/${copy.id}/archivist`)
    await expect(page.locator('main')).toContainText('The Archivist is a tool for the GM, so there’s nothing here for you.')
    await open(page, `/w/${copy.id}?tab=me`)
    await expect(page.getByRole('button', { name: 'Leave this world' })).toBeVisible()
    // With no connection (as here) leaving is refused, and the world stays (PLAYERS-4). A real leave, which ends on the
    // front page saying it is done (LIVE-12), is in campaign-repairs.spec.ts, where a pretend server lets the player go.
    await page.getByRole('button', { name: 'Leave this world' }).click()
    await page.getByRole('dialog', { name: 'Leave this world?' }).getByRole('button', { name: 'Leave the world' }).click()
    await expect(page.locator('.leave-error')).toContainText('you’re still in this world')
    expect(await getRecord(page, 'worlds', copy.id)).toBeTruthy()
  } finally {
    await copy.remove()
  }
})
