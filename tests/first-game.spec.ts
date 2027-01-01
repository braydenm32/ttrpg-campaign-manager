import type { Browser } from '@playwright/test'
import { expect, here, test, type Device, type Page } from './fixtures'
import { readDatabase } from './lib/world'
import { putBack } from './lib/records'
import { PORT } from './lib/server'
import { foeOf, foesOf, foeWords, makeWords, progressOf, walkAllowed, WALK_COVERS } from '../src/firstGame/walk'

/**
 * Your first game (the owner's answers 11a to 15b, src/firstGame/): a new game world walks through six
 * steps, full screen first, and waits as one page on the Desk when left. Everything it makes is the
 * app's ordinary things: the campaign and the characters visible at once (12b), the town, its places
 * and people, the session and its plan GM only until step 5, which reveals through What players will
 * see's own review. Each test makes its own world in a fresh browser profile, on a laptop and a phone.
 */

test.describe('the sums (no browser)', () => {
  test('a fight line is read as the Lectern reads it', () => {
    const f = foeOf('4 bandits hp 11 ac 12')!
    expect(f).toMatchObject({ name: 'Bandit', count: 4, hp: 11, ac: '12', side: 'foe' })
    expect(f.hpDice).toBeUndefined()
    expect(foeWords(f)).toBe('4 × Bandit, HP 11, AC 12')
    expect(foeOf('bandit captain hp 65 ac 15')).toMatchObject({ name: 'Bandit captain', count: 1, hp: 65, ac: '15' })
    expect(foeOf('goblin x3 hp 2d6')).toMatchObject({ name: 'Goblin', count: 3, hpDice: '2d6' })
    expect(foeWords(foeOf('goblin x3 hp 2d6')!)).toBe('3 × Goblin, HP 2d6 each, rolled')
    expect(foeOf('2 guards ally')).toMatchObject({ name: 'Guard', count: 2, side: 'ally' })
    expect(foeOf('Ogre')).toMatchObject({ name: 'Ogre', count: 1 })
    expect(foeOf('   ')).toBeNull()
    expect(foeOf('hp 4 ac 2')).toBeNull()
    expect(foesOf(['4 wolves hp 11', '', 'dire wolf']).map((x) => x.name)).toEqual(['Wolf', 'Dire wolf'])
  })

  test('where the walk may be, how far it is and what its buttons say', () => {
    const base = { example: false, joined: false, coGm: false, hideGame: false, sessions: [] as { id: string }[], walk: null }
    expect(walkAllowed(base)).toBe(true)
    expect(walkAllowed({ ...base, example: true })).toBe(false)
    expect(walkAllowed({ ...base, joined: true })).toBe(false)
    expect(walkAllowed({ ...base, coGm: true })).toBe(false)
    expect(walkAllowed({ ...base, hideGame: true })).toBe(false)
    // A world that has a session (a starter kit's, or one made by hand) never gets it; the walk's own doesn't count.
    expect(walkAllowed({ ...base, sessions: [{ id: 's1' }] })).toBe(false)
    expect(walkAllowed({ ...base, sessions: [{ id: 's1' }], walk: { sessionId: 's1' } })).toBe(true)
    expect(walkAllowed({ ...base, sessions: [{ id: 's1' }, { id: 's2' }], walk: { sessionId: 's1' } })).toBe(false)
    expect(progressOf({ game: true, party: true, town: false, session: false, players: false, play: false })).toEqual({ count: 2, next: 'town' })
    expect(progressOf({ game: true, party: true, town: true, session: true, players: true, play: false })).toEqual({ count: 5, next: 'play' })
    expect(makeWords(1)).toBe('Make it')
    expect(makeWords(7)).toBe('Make these 7')
    expect(WALK_COVERS).toEqual(['campaign', 'party', 'session', 'pages', 'reveal'])
  })
})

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

async function newWorld(page: Page, name: string, game = true) {
  await page.goto('/')
  await page.getByRole('button', { name: /New world/ }).click()
  await page.getByLabel('Name').fill(name)
  await page.getByLabel(game ? /Running a game in it/ : /Just building it for now/).check()
  await page.getByRole('button', { name: 'Create world' }).click()
  await page.waitForURL(/\/w\/[^/]+/)
  return here(page).split('?')[0]
}

const toast = (page: Page) => page.locator('.undo-toast')
const walk = (page: Page) => page.getByRole('dialog', { name: /Your first game in/ })
const foot = (page: Page) => page.locator('.fg-foot')
const undo = async (page: Page) => {
  await toast(page).getByRole('button', { name: 'Undo' }).click()
  await expect(toast(page)).toHaveCount(0)
}
async function dump(page: Page, worldName: string) {
  const db = await readDatabase(page)
  const worldId = db.worlds.find((w) => w.name === worldName)!.id
  return {
    worldId,
    campaigns: db.campaigns.filter((c) => c.worldId === worldId),
    pages: db.entities.filter((e) => e.worldId === worldId),
    sessions: db.sessions.filter((s) => s.worldId === worldId),
  }
}
/** What a player gets is what the server's player_view sends: the visible campaign and the visible pages. */
async function playersGet(page: Page, worldName: string) {
  const d = await dump(page, worldName)
  return { campaigns: d.campaigns.filter((c) => c.visibility !== 'gm').map((c) => c.name), pages: d.pages.filter((e) => e.visibility === 'players').map((e) => e.name).sort() }
}
/** The GM's own view as a player: the lists of places, shops, people and characters show `yes` and never `no`. */
async function playerViewShows(page: Page, w: string, worldId: string, yes: string[], no: string[]) {
  await page.evaluate((id) => localStorage.setItem(`viewMode.${id}`, 'player'), worldId)
  let text = ''
  for (const list of ['locations', 'shops', 'npcs', 'characters']) {
    await page.goto(`${w}/${list}`)
    await page.waitForTimeout(400)
    await expect(page.locator('main')).not.toContainText('Loading…')
    await page.waitForTimeout(300)
    text += `\n${await page.locator('main').innerText()}`
  }
  await page.evaluate((id) => localStorage.setItem(`viewMode.${id}`, 'gm'), worldId)
  for (const n of yes) expect(text).toContain(n)
  for (const n of no) expect(text).not.toContain(n)
}

for (const device of ['laptop', 'phone'] as Device[]) {
  test.describe(`on a ${device}`, () => {
    test.skip(({ device: project }) => project !== 'laptop', 'each test opens its own laptop and phone')

    test('the whole walk typed: each step makes ordinary things, each has an Undo, and players get only what is theirs', async ({ browser }) => {
      test.setTimeout(180_000)
      const context = await freshContext(browser, device)
      try {
        const page = await context.newPage()
        const name = `Hollow Marches ${device}`
        const w = await newWorld(page, name)
        // A new game world opens on the walk, not the New campaign box.
        await expect(walk(page)).toBeVisible()
        await expect(walk(page).getByRole('heading', { name: /Your game/ })).toBeVisible()
        await expect(page.getByRole('dialog', { name: 'New campaign' })).toHaveCount(0)

        // 1. The campaign, as New campaign makes it: visible to players at once (12b).
        await walk(page).getByLabel('What’s the campaign called?').fill('The Lantern Road')
        await walk(page).getByLabel('Which game?').selectOption('D&D 5e (2024)')
        await expect(walk(page)).toContainText('Players can see the campaign’s name straight away')
        await foot(page).getByRole('button', { name: /Start the campaign/ }).click()
        await expect(toast(page)).toContainText('Made the campaign “The Lantern Road”. Players can see its name.')
        let d = await dump(page, name)
        expect(d.campaigns).toHaveLength(1)
        expect(d.campaigns[0]).toMatchObject({ name: 'The Lantern Road', system: 'D&D 5e (2024)', visibility: 'players', status: 'planning' })
        await undo(page)
        await expect.poll(async () => (await dump(page, name)).campaigns.length).toBe(0)
        await expect(walk(page).getByRole('heading', { name: /Your game/ })).toBeVisible()
        await foot(page).getByRole('button', { name: /Start the campaign/ }).click()
        await expect(walk(page).getByRole('heading', { name: /The party/ })).toBeVisible()

        // 2. The party, as Add player characters makes them: visible, in the campaign.
        await walk(page).getByRole('textbox').fill('Brannoc the Bold\nIsolde Fenn')
        await foot(page).getByRole('button', { name: /Add 2 characters/ }).click()
        await expect(toast(page)).toContainText('Added 2 player characters to the party.')
        d = await dump(page, name)
        const campaignId = d.campaigns[0].id
        expect(d.pages.filter((e) => e.type === 'pc').map((e) => [e.name, e.visibility, e.campaignId]).sort()).toEqual([
          ['Brannoc the Bold', 'players', campaignId],
          ['Isolde Fenn', 'players', campaignId],
        ])
        await undo(page)
        await expect.poll(async () => (await dump(page, name)).pages.filter((e) => e.type === 'pc').length).toBe(0)
        await walk(page).getByRole('button', { name: /2\. The party/ }).click()
        await walk(page).getByRole('textbox').fill('Brannoc the Bold\nIsolde Fenn')
        await foot(page).getByRole('button', { name: /Add 2 characters/ }).click()
        await expect(walk(page).getByRole('heading', { name: /Where it starts/ })).toBeVisible()

        // 3. The town, two places and two people, each a page, GM only, the people located in their places.
        await walk(page).getByLabel('The town’s name').fill('Thornham')
        await walk(page).getByLabel('The town in a line').fill('A market town on a river crossing')
        await walk(page).getByLabel('Place 1: name').fill('The Prancing Lantern')
        await walk(page).getByLabel('Place 1: in a line').fill('Smoky and loud')
        await walk(page).getByLabel('Place 2: name').fill('Hammerfall Forge')
        await walk(page).getByRole('button', { name: 'Take out place 3' }).click()
        await walk(page).getByLabel('Person 1: name').fill('Wren Ravensworth')
        await walk(page).getByLabel('Person 1: who they are').fill('innkeeper')
        await walk(page).getByLabel('Person 1: where').selectOption({ label: 'At The Prancing Lantern' })
        await walk(page).getByLabel('Person 2: name').fill('Aldric Oakhart')
        await walk(page).getByLabel('Person 2: where').selectOption({ label: 'At Hammerfall Forge' })
        await foot(page).getByRole('button', { name: /Make these 5/ }).click()
        await expect(toast(page)).toContainText('Made Thornham, 2 places and 2 people. All GM only for now.')
        d = await dump(page, name)
        const byName = (n: string) => d.pages.find((e) => e.name === n)!
        expect(byName('Thornham')).toMatchObject({ type: 'location', visibility: 'gm', summary: 'A market town on a river crossing', tags: ['town'] })
        expect(byName('The Prancing Lantern')).toMatchObject({ type: 'shop', visibility: 'gm', parentId: byName('Thornham').id, tags: ['tavern'] })
        expect(byName('Hammerfall Forge')).toMatchObject({ type: 'shop', parentId: byName('Thornham').id })
        expect(byName('Wren Ravensworth')).toMatchObject({ type: 'npc', visibility: 'gm', parentId: byName('The Prancing Lantern').id, fields: [{ key: 'Role', value: 'innkeeper' }] })
        expect(byName('Aldric Oakhart').parentId).toBe(byName('Hammerfall Forge').id)
        await undo(page)
        await expect.poll(async () => (await dump(page, name)).pages.some((e) => e.name === 'Thornham')).toBe(false)
        // Undo puts the step back with nothing made; typing it again is the GM's to do.
        await walk(page).getByRole('button', { name: /3\. Where it starts/ }).click()
        await walk(page).getByLabel('The town’s name').fill('Thornham')
        await walk(page).getByLabel('Place 1: name').fill('The Prancing Lantern')
        await walk(page).getByLabel('Place 1: what it is').selectOption('Inn')
        await walk(page).getByLabel('Person 1: name').fill('Wren Ravensworth')
        await walk(page).getByLabel('Person 1: where').selectOption({ label: 'At The Prancing Lantern' })
        await walk(page).getByLabel('Person 2: name').fill('Aldric Oakhart')
        await foot(page).getByRole('button', { name: /Make these 4/ }).click()
        await expect(walk(page).getByRole('heading', { name: /The first session/ })).toBeVisible()

        // After step 3: players get the campaign and the characters, nothing of the town.
        expect(await playersGet(page, name)).toEqual({ campaigns: ['The Lantern Road'], pages: ['Brannoc the Bold', 'Isolde Fenn'] })
        d = await dump(page, name)
        await playerViewShows(page, w, d.worldId, ['Brannoc the Bold'], ['Thornham', 'The Prancing Lantern', 'Wren Ravensworth'])
        await page.goto(w)
        await expect(walk(page).getByRole('heading', { name: /The first session/ })).toBeVisible()

        // 4. The first session: an opening, scenes with their places, a clue and a fight the Lectern can run.
        await walk(page).getByLabel('How it opens').fill('Rain, and the gates are shutting.')
        await walk(page).getByLabel('Scene 1', { exact: true }).fill('A rumour at the inn')
        await walk(page).getByLabel('Scene 1: where').selectOption({ label: 'The Prancing Lantern' })
        await walk(page).getByLabel('Scene 2', { exact: true }).fill('Ambush at the ford')
        await walk(page).getByLabel('Its name').last().fill('Bandits at the ford')
        await walk(page).getByLabel('In which scene?').selectOption({ label: '2. Ambush at the ford' })
        await walk(page).getByLabel('Foes, line 1').fill('4 bandits hp 11 ac 12')
        await expect(walk(page)).toContainText('4 × Bandit, HP 11, AC 12')
        await walk(page).getByLabel('Foes, line 2').fill('bandit captain hp 65 ac 15')
        await walk(page).getByText('Secrets and clues (optional)').click()
        await walk(page).getByLabel(/A line each: things the players might find out/).fill('The miller pays the bandits')
        await foot(page).getByRole('button', { name: /Make the session/ }).click()
        await expect(toast(page)).toContainText('Planned #1 Session 1.')
        d = await dump(page, name)
        expect(d.sessions).toHaveLength(1)
        const s = d.sessions[0]
        expect(s).toMatchObject({ number: 1, campaignId, visibility: 'gm' })
        const prep = s.prep as { strongStart: string; scenes: { text: string; placeId?: string; presentIds?: string[]; encounterId?: string }[]; clues: { text: string }[]; encounters: { id: string; name: string; foes: { name: string; count: number; hp?: number; ac?: string }[] }[] }
        expect(prep.strongStart).toBe('Rain, and the gates are shutting.')
        expect(prep.scenes.map((x) => x.text)).toEqual(['A rumour at the inn', 'Ambush at the ford'])
        const inn = d.pages.find((e) => e.name === 'The Prancing Lantern')!
        expect(prep.scenes[0]).toMatchObject({ placeId: inn.id, presentIds: [d.pages.find((e) => e.name === 'Wren Ravensworth')!.id] })
        expect(prep.clues.map((x) => x.text)).toEqual(['The miller pays the bandits'])
        expect(prep.encounters).toHaveLength(1)
        expect(prep.encounters[0].name).toBe('Bandits at the ford')
        expect(prep.encounters[0].foes.map((f) => [f.name, f.count, f.hp, f.ac])).toEqual([
          ['Bandit', 4, 11, '12'],
          ['Bandit captain', 1, 65, '15'],
        ])
        expect(prep.scenes[1].encounterId).toBe(prep.encounters[0].id)
        await undo(page)
        await expect.poll(async () => (await dump(page, name)).sessions.length).toBe(0)
        // The typed plan was let go with the session made; a fresh one goes in.
        await walk(page).getByRole('button', { name: /4\. The first session/ }).click()
        await walk(page).getByLabel('Scene 1', { exact: true }).fill('A rumour at the inn')
        await walk(page).getByLabel('Foes, line 1').fill('4 bandits hp 11 ac 12')
        await walk(page).getByLabel('In which scene?').selectOption({ label: '1. A rumour at the inn' })
        await foot(page).getByRole('button', { name: /Make the session/ }).click()
        await expect(walk(page).getByRole('heading', { name: /What players will see/ })).toBeVisible()

        // 5. What players will see: says truly what they get, the town and its places ticked, the people not.
        await expect(walk(page)).toContainText('Players already get the campaign “The Lantern Road” and the party’s 2 characters (Brannoc the Bold, Isolde Fenn).')
        await expect(walk(page).getByLabel('Thornham')).toBeChecked()
        await expect(walk(page).getByLabel('The Prancing Lantern')).toBeChecked()
        await expect(walk(page).getByLabel('Wren Ravensworth')).not.toBeChecked()
        await foot(page).getByRole('button', { name: /Reveal 2 things|Review and reveal 2 things/ }).click()
        const review = page.getByRole('dialog', { name: 'Reveal 2 things to players?' })
        await expect(review).toContainText('Thornham')
        await review.getByRole('button', { name: 'Reveal to players' }).click()
        await expect(toast(page)).toContainText('Revealed 2 things to players.')
        expect(await playersGet(page, name)).toEqual({ campaigns: ['The Lantern Road'], pages: ['Brannoc the Bold', 'Isolde Fenn', 'The Prancing Lantern', 'Thornham'] })
        await undo(page)
        await expect.poll(async () => (await playersGet(page, name)).pages).toEqual(['Brannoc the Bold', 'Isolde Fenn'])
        await walk(page).getByRole('button', { name: /5\. What players will see/ }).click()
        await foot(page).getByRole('button', { name: /Reveal 2 things|Review and reveal 2 things/ }).click()
        await page.getByRole('dialog', { name: 'Reveal 2 things to players?' }).getByRole('button', { name: 'Reveal to players' }).click()
        await expect(walk(page).getByRole('heading', { name: /When do you play\?/ })).toBeVisible()
        // After step 5: the town and the inn too, never the people, the session or its plan.
        d = await dump(page, name)
        expect(d.sessions[0].visibility).toBe('gm')
        expect(await playersGet(page, name)).toEqual({ campaigns: ['The Lantern Road'], pages: ['Brannoc the Bold', 'Isolde Fenn', 'The Prancing Lantern', 'Thornham'] })
        await playerViewShows(page, w, d.worldId, ['Thornham', 'The Prancing Lantern', 'Brannoc the Bold'], ['Wren Ravensworth', 'Aldric Oakhart'])
        await page.goto(w)

        // 6. When do you play? The day is kept as it is picked, players of a visible campaign read it, and Start prep
        // is the way on (JOURNEYS-33); Start playing is there for a game tonight. Go to the Desk ends the walk, and
        // Getting started shows only what is left.
        const day = walk(page).getByLabel('The day you play')
        await expect(day).toHaveValue('')
        const soon = new Date(Date.now() + 5 * 86_400_000).toLocaleDateString('en-CA')
        await day.fill(soon)
        await expect(walk(page)).toContainText('Players see this date as their next game.')
        await expect.poll(async () => (await dump(page, name)).sessions[0].date).toBe(soon)
        await expect(walk(page).getByRole('link', { name: 'Start prep' })).toHaveClass(/primary/)
        await expect(walk(page).getByRole('link', { name: 'Start prep' })).toHaveAttribute('href', /\/s\/[^/]+\?tab=prep$/)
        await expect(walk(page).getByRole('button', { name: 'Start playing', exact: true })).not.toHaveClass(/primary/)
        await walk(page).getByRole('button', { name: 'Go to the Desk' }).click()
        await expect(walk(page)).toHaveCount(0)
        const card = page.locator('.getting-started')
        await expect(card).toBeVisible()
        for (const id of ['campaign', 'party', 'session', 'pages', 'reveal']) await expect(card.locator(`[data-step="${id}"]`)).toHaveCount(0)
        await expect(card.locator('[data-step="map"]')).toHaveCount(1)
        await expect(card).toContainText('left')
      } finally {
        await context.close()
      }
    })

    test('the walk with Surprise me and Suggest scenes: empty rows filled from the generators, typed ones left alone, secrets GM only', async ({ browser }) => {
      test.setTimeout(150_000)
      const context = await freshContext(browser, device)
      try {
        const page = await context.newPage()
        const name = `Surprise World ${device}`
        await newWorld(page, name)
        await foot(page).getByRole('button', { name: /Start the campaign/ }).click()
        await expect(walk(page).getByRole('heading', { name: /The party/ })).toBeVisible()
        await foot(page).getByRole('button', { name: 'Skip for now' }).click()
        await expect(walk(page).getByRole('heading', { name: /Where it starts/ })).toBeVisible()
        await walk(page).getByLabel('Place 2: name').fill('My Own Shop')
        await walk(page).getByRole('button', { name: 'Surprise me', exact: true }).click()
        await expect(walk(page).getByLabel('The town’s name')).not.toHaveValue('')
        await expect(walk(page).getByLabel('Place 1: name')).not.toHaveValue('')
        await expect(walk(page).getByLabel('Place 2: name')).toHaveValue('My Own Shop')
        await expect(walk(page).getByLabel('Person 3: name')).not.toHaveValue('')
        // One row dealt again on its own.
        const before = await walk(page).getByLabel('Person 3: name').inputValue()
        for (let i = 0; i < 5 && (await walk(page).getByLabel('Person 3: name').inputValue()) === before; i++) await walk(page).getByRole('button', { name: 'Surprise me: person 3' }).click()
        await expect(walk(page).getByLabel('Person 3: name')).not.toHaveValue(before)
        const town = await walk(page).getByLabel('The town’s name').inputValue()
        await foot(page).getByRole('button', { name: /Make these/ }).click()
        await expect(toast(page)).toContainText(`Made ${town}`)
        const d = await dump(page, name)
        expect(d.pages.find((e) => e.name === town)!.body).toMatch(/^:::gm\n\*\*Trouble:\*\*/)
        const people = d.pages.filter((e) => e.type === 'npc')
        expect(people.length).toBeGreaterThanOrEqual(3)
        for (const p of people) {
          expect(p.visibility).toBe('gm')
          // How a page was made is for the GM: “generated” is one of their own tags, never one players read (FIRSTRUN-26).
          expect(p.tags).not.toContain('generated')
          expect(p.gmTags).toEqual(['generated'])
          expect(p.body).toContain(':::gm\n**Secret:**')
        }
        expect(d.pages.find((e) => e.name === 'My Own Shop')!.body).toBe('')

        // Suggest scenes: three scenes and a fight from the town and its people.
        await expect(walk(page).getByRole('heading', { name: /The first session/ })).toBeVisible()
        await walk(page).getByLabel('Scene 2', { exact: true }).fill('My own scene')
        await walk(page).getByRole('button', { name: 'Suggest scenes' }).click()
        await expect(walk(page).getByLabel('Scene 1', { exact: true })).not.toHaveValue('')
        await expect(walk(page).getByLabel('Scene 2', { exact: true })).toHaveValue('My own scene')
        await expect(walk(page).getByLabel('Foes, line 1')).not.toHaveValue('')
        await foot(page).getByRole('button', { name: /Make the session/ }).click()
        await expect(walk(page).getByRole('heading', { name: /What players will see/ })).toBeVisible()
        const s = (await dump(page, name)).sessions[0]
        const prep = s.prep as { scenes: { text: string; encounterId?: string }[]; encounters: { id: string; foes: unknown[] }[] }
        expect(prep.scenes).toHaveLength(4)
        expect(prep.scenes[1].text).toBe('My own scene')
        expect(prep.encounters[0].foes.length).toBe(2)
        expect(prep.scenes.some((x) => x.encounterId === prep.encounters[0].id)).toBe(true)
        // Not yet: nothing more is revealed, and the walk goes on.
        await foot(page).getByRole('button', { name: 'Not yet' }).click()
        await expect(walk(page).getByRole('heading', { name: /When do you play\?/ })).toBeVisible()
        // No game was picked in step 1: said here, with the way back to it.
        await expect(walk(page)).toContainText('no game picked, so no rules in particular')
        await walk(page).getByRole('button', { name: 'Pick a game' }).click()
        await expect(walk(page).getByLabel('Which game?')).toBeVisible()
        expect((await playersGet(page, name)).pages).toEqual([])
      } finally {
        await context.close()
      }
    })

    test('left for now it waits as one page on the Desk, keeps what was typed, and carries on in either shape', async ({ browser }) => {
      test.setTimeout(120_000)
      const context = await freshContext(browser, device)
      try {
        const page = await context.newPage()
        const name = `Waiting World ${device}`
        const w = await newWorld(page, name)
        await foot(page).getByRole('button', { name: /Start the campaign/ }).click()
        await expect(walk(page).getByRole('heading', { name: /The party/ })).toBeVisible()
        await walk(page).getByRole('textbox').fill('Wren\nOsk Hallow')
        await walk(page).getByRole('button', { name: 'Leave for now' }).click()
        await expect(walk(page)).toHaveCount(0)
        const one = page.locator('.fg-page')
        await expect(one.getByRole('heading', { name: /Your first game/ })).toBeVisible()
        await expect(one).toContainText('1 of 5 parts done · next: The party')
        // What was typed is still there, and the part's own button keeps it.
        const party = one.getByRole('region', { name: 'The party' })
        await expect(party.getByRole('textbox')).toHaveValue('Wren\nOsk Hallow')
        await party.getByRole('button', { name: 'Add 2 characters' }).click()
        await expect(one).toContainText('2 of 5 parts done · next: Where it starts')
        // Typed in the page, carried into the walk.
        await one.getByRole('region', { name: 'Where it starts' }).getByLabel('The town’s name').fill('Brightcombe')
        await page.reload()
        await expect(one.getByRole('region', { name: 'Where it starts' }).getByLabel('The town’s name')).toHaveValue('Brightcombe')
        await one.getByRole('button', { name: 'One step at a time' }).click()
        await expect(walk(page).getByRole('heading', { name: /Where it starts/ })).toBeVisible()
        await expect(walk(page).getByLabel('The town’s name')).toHaveValue('Brightcombe')
        await walk(page).getByRole('button', { name: 'Leave for now' }).click()
        // The ordinary Desk: Getting started leads with the walk.
        await one.getByRole('button', { name: 'See the ordinary Desk' }).click()
        await expect(one).toHaveCount(0)
        const lead = page.locator('.getting-started [data-step="first-game"]')
        await expect(lead).toContainText('Your first game: Where it starts.')
        await expect(lead).toContainText('2 of 5 parts done')
        await lead.getByRole('button', { name: /Carry on/ }).click()
        await expect(walk(page).getByRole('heading', { name: /Where it starts/ })).toBeVisible()
        await walk(page).getByRole('button', { name: 'Leave for now' }).click()
        await one.getByRole('button', { name: 'See the ordinary Desk' }).click()
        await lead.getByRole('button', { name: 'All on one page' }).click()
        await expect(one).toBeVisible()
        expect(here(page).startsWith(w)).toBe(true)
      } finally {
        await context.close()
      }
    })
  })
}

test('waiting as one page it sits on the Desk: its header, Keep it safe and Needs you stay in view, and the menus say game words before the campaign is made', async ({ browser }) => {
  test.setTimeout(120_000)
  const context = await freshContext(browser, 'laptop')
  try {
    const page = await context.newPage()
    const name = 'Desk Under Walk'
    const w = await newWorld(page, name)
    // The walk is up and no campaign is made yet: the sidebar has the game's areas, not a worldbuilding world's (F13).
    await expect(walk(page).getByRole('heading', { name: /Your game/ })).toBeVisible()
    expect((await dump(page, name)).campaigns).toHaveLength(0)
    const side = page.locator('.sidebar')
    const building = () => page.evaluate(() => document.documentElement.hasAttribute('data-building'))
    await expect(side.locator('.side-label', { hasText: /^Campaign$/ })).toHaveCount(1)
    expect(await building()).toBe(false)
    await walk(page).getByRole('button', { name: 'Leave for now' }).click()
    const one = page.locator('.fg-page')
    await expect(one.getByRole('heading', { name: /Your first game/ })).toBeVisible()
    await expect(side.locator('.side-label', { hasText: /^Campaign$/ })).toHaveCount(1)
    expect(await building()).toBe(false)
    // The Desk's own top (F8): its header, and Keep it safe (a world kept only here), above the walk's page.
    await expect(one.locator('.world-cover')).toContainText(name)
    await expect(one.locator('.keep-safe')).toBeVisible()
    // Needs you only when something waits: nothing yet.
    await expect(one.locator('.needs-you')).toHaveCount(0)
    // Something happened to a person another page still speaks of: Needs you says so above the walk.
    const d = await dump(page, name)
    const now = Date.now()
    const row = (id: string, nm: string, extra: Record<string, unknown> = {}) => ({ id, worldId: d.worldId, type: 'npc', name: nm, summary: '', body: '', gmNotes: '', visibility: 'gm', tags: [], fields: [], createdAt: now, updatedAt: now, ...extra })
    await putBack(page, 'entities', [
      ['desk-marta', row('desk-marta', 'Marta Quill', { status: 'dead' })],
      ['desk-inn', row('desk-inn', 'The Lamp Inn', { type: 'location', body: 'Marta Quill keeps the inn.' })],
    ])
    const world = (await readDatabase(page)).worlds.find((x) => x.id === d.worldId)!
    await putBack(page, 'worlds', [[d.worldId, { ...world, gmScreen: { pages: [], rolls: [], ...(world.gmScreen as object), happened: { 'desk-marta': { kind: 'died', at: now } } } }]])
    await page.goto(w)
    await expect(one.locator('.needs-you')).toContainText('still speaks of Marta Quill')
    // (the walk's own header is drawn a moment after the Desk's top)
    await expect(one.locator('.fg-page-head')).toBeVisible()
    const order = await one.evaluate((el) => [...el.querySelectorAll('.world-cover, .needs-you, .keep-safe, .fg-page-head')].map((x) => ['world-cover', 'needs-you', 'keep-safe', 'fg-page-head'].find((c) => x.classList.contains(c))))
    expect(order).toEqual(['world-cover', 'needs-you', 'keep-safe', 'fg-page-head'])
  } finally {
    await context.close()
  }
})

test('never offered in a worldbuilding world, or in a world that already has a session', async ({ browser }) => {
  test.setTimeout(120_000)
  const context = await freshContext(browser, 'laptop')
  try {
    const page = await context.newPage()
    // A worldbuilding world: its own Desk, no walk and no lead for it.
    await newWorld(page, 'Building Only', false)
    await expect(page.locator('.world-so-far')).toBeVisible()
    await expect(walk(page)).toHaveCount(0)
    // Its menus are a worldbuilding world's (the game world above, with the walk up, was not).
    expect(await page.evaluate(() => document.documentElement.hasAttribute('data-building'))).toBe(true)
    await expect(page.locator('.sidebar .side-label', { hasText: /^Campaign$/ })).toHaveCount(0)
    await expect(page.locator('[data-step="first-game"]')).toHaveCount(0)

    // A game world that has a session (as a starter kit arrives): the walk isn't shown, even if it was on.
    const name = 'Has A Session'
    const w = await newWorld(page, name)
    await foot(page).getByRole('button', { name: /Start the campaign/ }).click()
    await expect(walk(page).getByRole('heading', { name: /The party/ })).toBeVisible()
    const d = await dump(page, name)
    const session = { id: 'kit-session', worldId: d.worldId, campaignId: d.campaigns[0].id, number: 1, title: 'Session 1', date: '', notes: '', happened: '', recap: '', visibility: 'gm', entityIds: [], recordings: [], createdAt: Date.now() }
    await putBack(page, 'sessions', [[session.id, session]])
    await page.goto(w)
    await expect(page.locator('.desk-today')).toBeVisible()
    await expect(walk(page)).toHaveCount(0)
    await expect(page.locator('.fg-page')).toHaveCount(0)
    await expect(page.locator('[data-step="first-game"]')).toHaveCount(0)
  } finally {
    await context.close()
  }
})
