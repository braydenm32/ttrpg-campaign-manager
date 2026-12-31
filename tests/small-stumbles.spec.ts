import { expect, open, setView, test } from './fixtures'
import { CLOUD_ID, memberPayload, memberServer } from './lib/member'
import { makePlayerCopy, offline } from './lib/playerCopy'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { firstName } from '../src/firstName'
import { askAfresh, oneAnswer } from '../src/cloud/oneAnswer'

/**
 * Small stumbles and sharing repairs of question 23 (December 2026) that no other file has: what someone is
 * called for short, an inn in the tree of places, templates for a place made by its name, the shop's Buy near
 * the top of a phone, the line over tools written for D&D, who reads a character's About; worlds waiting in
 * the cloud above the examples, a turned-off link's copy going, one question to the server instead of a dozen,
 * and help words that wait until a world is open. (Damage and healing in the Table kit: playing-bar.spec.ts.)
 */

const page0 = (id: string, type: string, name: string, more: Row = { id: '' }) => ({ summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [], createdAt: 1, updatedAt: 1, type, name, ...more, id }) as Row

test.describe('sums', () => {
  test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

  test('someone is called by their name, not by what stands before it (JOURNEYS-36)', () => {
    expect(['Brother Oswin', 'Sister Imma Vey', 'Captain Hale', 'Old Wick', 'Varra Quill', 'The Old King', 'Oswin'].map(firstName)).toEqual(['Oswin', 'Imma', 'Hale', 'Wick', 'Varra', 'The', 'Oswin'])
  })

  test('a question asked by many at once goes to the server once, one asked just after goes once more, and never hears an older answer (LIVE-13)', async () => {
    let at = 0
    const ask = () => oneAnswer('players', 'w1', async () => ++at)
    expect(await Promise.all([ask(), ask(), ask(), ask()])).toEqual([1, 1, 1, 1])
    await new Promise((r) => setTimeout(r, 200))
    expect(await Promise.all([ask(), ask(), ask()])).toEqual([2, 2, 2])
    expect(at).toBe(2)
    // After a change made here, the next one goes at once.
    askAfresh('w1')
    expect(await ask()).toBe(3)
    await new Promise((r) => setTimeout(r, 200))
    // A clock a moment behind the timer changes nothing: the waiting question is still asked.
    const real = Date.now
    try {
      const waits = ask()
      Date.now = () => real() - 40
      expect(await waits).toBe(4)
    } finally {
      Date.now = real
    }
    // Another world's is its own.
    expect(await oneAnswer('players', 'w2', async () => 'other')).toBe('other')
  })
})

test('the front page fetches no help words; an open world does (SPEED-10)', async ({ page, world, device }) => {
  test.skip(device !== 'laptop', 'the same on a phone')
  const asked: string[] = []
  page.on('request', (r) => /helpText-[\w-]+\.js/.test(r.url()) && asked.push(r.url()))
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Examples to explore' })).toBeVisible()
  await page.waitForTimeout(4000)
  expect(asked).toEqual([])
  // A "?" there still opens with its words.
  await page.locator('.help-button').first().click()
  await expect(page.locator('.help-bubble')).toContainText(/\w{3,} \w+/)
  expect(asked.length).toBe(1)
  await page.reload()
  await open(page, `/w/${world.slug}`)
  await expect.poll(() => asked.length).toBeGreaterThan(1)
})

test('worlds waiting in the cloud stand above the examples (LIVE-9)', async ({ page }) => {
  const server = await memberServer(page)
  server.answers.my_memberships = () => ({ body: [{ cloudId: CLOUD_ID, name: 'The Test Marches' }] })
  server.answers['GET cloud_worlds'] = () => ({ body: [{ id: 'abcdef12-0000-4000-8000-0000000000c1', name: 'The Lantern Road', share_token: null, updated_at: '2026-12-01T00:00:00Z' }] })
  await page.goto('/')
  await expect(page.getByText('The Test Marches')).toBeVisible()
  const top = async (name: string) => (await page.getByText(name, { exact: true }).first().boundingBox())!.y
  const examples = await top('Examples to explore')
  expect(await top('The Lantern Road')).toBeLessThan(examples)
  expect(await top('The Test Marches')).toBeLessThan(examples)
  await expect(page.getByText('No worlds of your own yet')).toHaveCount(0)
})

test('a public link the GM turned off takes its kept copy with it (LIVE-8)', async ({ page, device }) => {
  test.skip(device !== 'laptop', 'the same on a phone')
  const token = 'abcdefabcdefabcdefabcdee'
  const server = await memberServer(page)
  let on = true
  server.answers.shared_world = () => ({ body: on ? memberPayload([{ id: 'p1', type: 'npc', name: 'Old Wick' }]) : null })
  await page.goto(`/shared/${token}`)
  await page.waitForURL(/\/w\/[^/]+/)
  await page.locator('.app-shell').waitFor()
  const at = page.url()
  expect(await getRecord(page, 'worlds', `shared-${token}`)).toBeTruthy()
  on = false
  await page.goto(`/shared/${token}`)
  await expect(page.getByText('The link to this world has been turned off or replaced.')).toBeVisible()
  expect(await getRecord(page, 'worlds', `shared-${token}`)).toBeUndefined()
  expect(await getRecord(page, 'entities', `p1@${token.slice(0, 8)}`)).toBeUndefined()
  // Its old address holds nothing of it either.
  await page.goto(at)
  await expect(page.getByText('Old Wick')).toHaveCount(0)
})

test('an inn hangs in the tree of places; one players don’t know stays out of theirs (JOURNEYS-36)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const town = world.dump.entities.find((e) => e.type === 'location' && e.visibility === 'players' && !(e as { template?: boolean }).template)!
  const inn = (id: string, name: string, visibility: string) => [id, page0(id, 'shop', name, { id, worldId: world.id, parentId: town.id, visibility } as Row)] as [string, Row]
  await putBack(page, 'entities', [inn('ss-inn', 'The Test Tankard', 'players'), inn('ss-den', 'ZZSecret Smugglers’ Den', 'gm')])
  try {
    await open(page, `/w/${world.slug}/locations`)
    const tree = page.locator('ul.tree').first()
    await expect(tree.getByRole('link', { name: 'The Test Tankard' })).toBeVisible()
    await expect(tree.getByRole('link', { name: 'ZZSecret Smugglers’ Den' })).toBeVisible()
    await setView(page, world, 'player')
    await open(page, `/w/${world.slug}/locations`)
    await expect(page.locator('ul.tree').getByRole('link', { name: 'The Test Tankard' })).toBeVisible()
    await expect(page.getByText('ZZSecret')).toHaveCount(0)
  } finally {
    await setView(page, world, 'gm')
    await putBack(page, 'entities', [['ss-inn', null], ['ss-den', null]])
  }
})

test('a place made inside another can start from your template (JOURNEYS-36)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const town = world.dump.entities.find((e) => e.type === 'location' && !(e as { template?: boolean }).template)!
  await putBack(page, 'entities', [['ss-tpl', page0('ss-tpl', 'location', 'ZZHarbour town', { id: '', worldId: world.id, template: true, body: 'What the docks smell of:', visibility: 'gm' } as Row)]])
  let made = ''
  try {
    await open(page, `/w/${world.slug}/p/${world.pageSlug(town.name)}`)
    await page.getByRole('textbox', { name: `Add a place inside ${town.name}` }).fill('ZZTest Quay')
    await page.locator('.add-inside').getByRole('combobox', { name: 'Start from' }).selectOption({ label: 'Start from ZZHarbour town' })
    await page.getByRole('button', { name: '+ New place inside' }).click()
    await expect(page.getByRole('heading', { name: 'ZZTest Quay' })).toBeVisible()
    await expect(page.getByText('What the docks smell of:')).toBeVisible()
    made = await page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onsuccess = () => {
            const all = req.result.transaction('entities').objectStore('entities').getAll()
            all.onsuccess = () => (req.result.close(), resolve((all.result as { id: string; name: string }[]).find((e) => e.name === 'ZZTest Quay')?.id ?? ''))
          }
        }),
    )
    expect(await getRecord(page, 'entities', made)).toMatchObject({ parentId: town.id, visibility: 'gm' })
    expect((await getRecord(page, 'entities', made))!.template).toBeFalsy()
  } finally {
    await putBack(page, 'entities', [['ss-tpl', null], ...(made ? [[made, null] as [string, null]] : [])])
  }
})

test('tools written for D&D say so in another game, and say nothing in D&D (WORDS-16)', async ({ page, world, device }) => {
  test.skip(device !== 'laptop', 'the same on a phone')
  const line = page.getByText('written for D&D 5e, change to suit.')
  await open(page, `/w/${world.slug}/generators`)
  await expect(page.getByRole('heading', { name: /Generators/ }).first()).toBeVisible()
  await expect(line).toHaveCount(0)
  const was = world.dump.campaigns.map((c) => [c.id, (c as { system?: string }).system] as const)
  const system = (world.dump.worlds[0] as { system?: string }).system
  try {
    await patchRecord(page, 'worlds', world.id, { system: 'Daggerheart' })
    for (const [id] of was) await patchRecord(page, 'campaigns', id, { system: 'Daggerheart' })
    await open(page, `/w/${world.slug}/generators`)
    await expect(line).toBeVisible()
  } finally {
    await patchRecord(page, 'worlds', world.id, { system })
    for (const [id, s] of was) await patchRecord(page, 'campaigns', id, { system: s })
  }
})

test('a player in an open shop on a phone reaches Buy without scrolling, and About says who reads it (JOURNEYS-36, LEAKS-9)', async ({ page, world, device }) => {
  await offline(page)
  await page.goto('/')
  const copy = await makePlayerCopy(page, world, 'member')
  const shop = world.dump.entities.find((e) => e.type === 'shop' && e.visibility === 'players')!
  const shopHere = `${shop.id}@mtestcop`
  try {
    await patchRecord(page, 'entities', shopHere, { shopOpen: true })
    await patchRecord(page, 'worlds', copy.id, { partyCoin: [{ name: 'gp', amount: 12 }] })
    await putBack(page, 'entities', [['ss-lantern@mtestcop', page0('ss-lantern@mtestcop', 'item', 'A Test Lantern', { id: '', worldId: copy.id, heldBy: shopHere, summary: 'Hooded, brass, and heavier than it looks', fields: [{ key: 'Price', value: '5 gp' }] } as Row)]])
    await open(page, `/w/${copy.id}/p/${shopHere}`)
    const buy = page.locator('#page-stock').getByRole('button', { name: 'Buy A Test Lantern' })
    await expect(buy).toBeVisible()
    const box = (await buy.boundingBox())!
    const view = page.viewportSize()!
    expect(box.x + box.width).toBeLessThanOrEqual(view.width)
    if (device === 'phone') {
      expect(box.y + box.height).toBeLessThan(view.height - 70)
      expect(box.height).toBeGreaterThanOrEqual(44)
    }
    // Who reads what a player writes about their character, the world's public link too (LEAKS-9).
    await open(page, `/w/${copy.id}?tab=me`)
    await page.getByRole('button', { name: 'Edit my character' }).click()
    await expect(page.getByText('and so does anyone with the world’s public link')).toBeVisible()
  } finally {
    await putBack(page, 'entities', [['ss-lantern@mtestcop', null]])
    await copy.remove()
  }
})
