import { expect, open, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { mergeFields } from '../src/cloud/mergeFields'

/**
 * Faster fights (laptop): one HP number for a player character (the tracker and their page agree,
 * both ways, unless the GM unticks it), the damage helper (temporary hit points, half and double
 * damage, "Hit several" with one Undo), and fights that wait (a fight never fought and a fight still
 * going carry on to the next session when this one is marked played; Undo takes them back; hit
 * point dice roll for each one). Plus the sync's detail-by-detail merge of a page's details.
 * Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

const toast = (page: Page) => page.locator('.undo-toast')
type Combatant = { id: string; name: string; hp?: number | null; maxHp?: number | null; tempHp?: number; side: string; defeated?: boolean; init: number | null; conditions: string[]; entityId?: string }
type Fight = { id: string; name: string; fought?: boolean; foes: { name: string }[] }
type Sess = Row & { lectern: { combat: { round: number; activeId?: string; combatants: Combatant[] }; scratchHp?: boolean }; prep?: { encounters: Fight[]; scenes: { id: string; text: string; encounterId?: string; done: boolean }[] } }
const sessionOf = async (page: Page, id: string) => (await getRecord(page, 'sessions', id)) as Sess
const fighter = (s: Sess, id: string) => s.lectern.combat.combatants.find((c) => c.id === id)!
const hpDetail = async (page: Page, id: string) => ((await getRecord(page, 'entities', id)) as unknown as { fields: { key: string; value: string }[] }).fields.find((f) => f.key === 'HP')?.value

test('one HP number, temporary hit points, half and double damage, and Hit several', async ({ page, world }) => {
  const s1 = world.session(1)
  const borrin = world.page('Borrin Halt')
  const lectern = `/w/${world.slug}/s/${s1.id}/lectern`
  await open(page, `/w/${world.slug}`)
  const session = (await getRecord(page, 'sessions', s1.id))!
  const page0 = (await getRecord(page, 'entities', borrin.id))!
  const noHp = (page0.fields as { key: string }[]).filter((f) => f.key !== 'HP')
  await patchRecord(page, 'entities', borrin.id, { fields: [...noHp, { key: 'HP', value: '13' }] })
  await patchRecord(page, 'sessions', s1.id, {
    lectern: {
      ...(session.lectern as object),
      combat: {
        round: 0,
        combatants: [
          { id: 'oh-pc', name: 'Borrin Halt', init: 15, hp: 13, maxHp: 13, side: 'pc', conditions: [], entityId: borrin.id },
          { id: 'oh-a', name: 'ZZSpider A', init: 12, hp: 10, maxHp: 10, side: 'foe', conditions: [] },
          { id: 'oh-b', name: 'ZZSpider B', init: 11, hp: 10, maxHp: 10, side: 'foe', conditions: [] },
          // Its hit points are kept on paper.
          { id: 'oh-c', name: 'ZZOgre', init: 10, side: 'foe', conditions: [] },
        ],
      },
    },
  })
  try {
    await open(page, lectern)
    const panel = page.locator('#lectern-initiative')
    const row = panel.locator('.combatant', { hasText: 'Borrin Halt' })
    await row.locator('.fighter-name').click()

    // Damage on the tracker is written to the page, keeping the most.
    await row.getByRole('textbox', { name: 'Damage or healing for Borrin Halt' }).fill('4')
    await row.getByRole('button', { name: 'Damage Borrin Halt', exact: true }).click()
    await expect.poll(() => hpDetail(page, borrin.id)).toBe('9 / 13')

    // A change on the page (the player's phone) is what the tracker shows next time.
    await patchRecord(page, 'entities', borrin.id, { fields: [...noHp, { key: 'HP', value: '11 / 13' }] })
    await open(page, lectern)
    await expect.poll(async () => fighter(await sessionOf(page, s1.id), 'oh-pc').hp).toBe(11)

    // Temporary hit points take damage first.
    await row.locator('.fighter-name').click()
    await row.getByRole('textbox', { name: 'Temporary HP of Borrin Halt' }).fill('5')
    await row.getByRole('textbox', { name: 'Temporary HP of Borrin Halt' }).press('Enter')
    await expect(row.locator('.temp-chip')).toContainText('+5')
    await row.getByRole('textbox', { name: 'Damage or healing for Borrin Halt' }).fill('7')
    await row.getByRole('button', { name: 'Damage Borrin Halt', exact: true }).click()
    await expect.poll(async () => fighter(await sessionOf(page, s1.id), 'oh-pc')).toMatchObject({ hp: 9 })
    expect(fighter(await sessionOf(page, s1.id), 'oh-pc').tempHp ?? 0).toBe(0)

    // Half and double damage.
    await row.getByRole('textbox', { name: 'Damage or healing for Borrin Halt' }).fill('7')
    await row.getByRole('button', { name: 'Half damage to Borrin Halt' }).click()
    await expect.poll(async () => fighter(await sessionOf(page, s1.id), 'oh-pc').hp).toBe(6)
    await row.getByRole('textbox', { name: 'Damage or healing for Borrin Halt' }).fill('2')
    await row.getByRole('button', { name: 'Double damage to Borrin Halt' }).click()
    await expect.poll(async () => fighter(await sessionOf(page, s1.id), 'oh-pc').hp).toBe(2)
    await expect.poll(() => hpDetail(page, borrin.id)).toBe('2 / 13')

    // Unticked, the tracker is a scratch copy: the page keeps its number.
    await panel.getByRole('checkbox', { name: /HP is the same number as on their page/ }).click()
    await expect.poll(async () => (await sessionOf(page, s1.id)).lectern.scratchHp).toBe(true)
    await row.getByRole('textbox', { name: 'Damage or healing for Borrin Halt' }).fill('1')
    await row.getByRole('button', { name: 'Damage Borrin Halt', exact: true }).click()
    await expect.poll(async () => fighter(await sessionOf(page, s1.id), 'oh-pc').hp).toBe(1)
    await page.waitForTimeout(400)
    expect(await hpDetail(page, borrin.id)).toBe('2 / 13')

    // Hit several: both spiders at once; foes at 0 go Down; one Undo puts both back. The ogre,
    // whose hit points aren't kept here, is left alone (never knocked out).
    await panel.getByRole('button', { name: 'Hit several' }).click()
    await panel.getByRole('checkbox', { name: 'Hit ZZSpider A too' }).check()
    await panel.getByRole('checkbox', { name: 'Hit ZZSpider B too' }).check()
    await panel.getByRole('checkbox', { name: 'Hit ZZOgre too' }).check()
    await panel.getByRole('group', { name: 'Hit several' }).getByRole('textbox').fill('10')
    await panel.getByRole('group', { name: 'Hit several' }).getByRole('button', { name: 'Damage', exact: true }).click()
    await expect(toast(page)).toContainText('Hit 2 for 10')
    await expect(toast(page)).toContainText('ZZOgre has no hit points here')
    await expect.poll(async () => [fighter(await sessionOf(page, s1.id), 'oh-a').defeated, fighter(await sessionOf(page, s1.id), 'oh-b').defeated]).toEqual([true, true])
    expect(fighter(await sessionOf(page, s1.id), 'oh-c').hp).toBeUndefined()
    expect(fighter(await sessionOf(page, s1.id), 'oh-c').defeated ?? false).toBe(false)
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => fighter(await sessionOf(page, s1.id), 'oh-a')).toMatchObject({ hp: 10 })
    expect(fighter(await sessionOf(page, s1.id), 'oh-b').defeated ?? false).toBe(false)
  } finally {
    await putBack(page, 'sessions', [[s1.id, session]])
    await putBack(page, 'entities', [[borrin.id, page0]])
  }
})

test('fights that wait: never fought and still going carry on to the next session, with Undo; hit point dice roll for each', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  const s2 = world.session(2)
  await open(page, w)
  const one = (await getRecord(page, 'sessions', s1.id))!
  const two = (await getRecord(page, 'sessions', s2.id))!
  const prep = (one.prep ?? {}) as Record<string, unknown>
  await patchRecord(page, 'sessions', s1.id, {
    startedAt: Date.now() - 3_600_000,
    prep: {
      ...prep,
      encounters: [
        { id: 'fw-1', name: 'ZZAmbush', notes: '', foes: [{ id: 'fw-f1', name: 'ZZBandit', count: 2, hpDice: '2d6+2', side: 'foe' }] },
        { id: 'fw-2', name: 'ZZDone', notes: '', fought: true, foes: [{ id: 'fw-f2', name: 'ZZWolf', count: 1, hp: 11, side: 'foe' }] },
      ],
      scenes: [{ id: 'fw-s', text: 'ZZRoad scene', done: false, encounterId: 'fw-1' }],
    },
    lectern: { ...(one.lectern as object), combat: { round: 3, activeId: 'fw-c', combatants: [{ id: 'fw-c', name: 'ZZOgre', init: 9, hp: 20, maxHp: 30, side: 'foe', conditions: [] }] } },
  })
  await patchRecord(page, 'sessions', s2.id, { lectern: { ...((two.lectern as object) ?? {}), combat: { round: 0, combatants: [] } } })
  try {
    await open(page, `${w}/s/${s1.id}?end=1`)
    await page.getByRole('button', { name: 'Mark as played' }).first().click()
    await expect(toast(page)).toContainText('1 fight not yet fought')
    await expect(toast(page)).toContainText('the fight still going')
    let next = await sessionOf(page, s2.id)
    const copy = next.prep!.encounters.find((e) => e.name === 'ZZAmbush (from #1)')!
    expect(copy).toBeTruthy()
    expect(copy.id).not.toBe('fw-1')
    expect(next.prep!.encounters.some((e) => e.name.startsWith('ZZDone'))).toBe(false)
    expect(next.prep!.scenes.find((x) => x.text === 'ZZRoad scene (from #1)')?.encounterId).toBe(copy.id)
    expect(next.lectern.combat).toMatchObject({ round: 3, combatants: [{ name: 'ZZOgre', hp: 20 }] })

    // Undo takes it all back.
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await sessionOf(page, s2.id)).prep?.encounters.some((e) => e.name.startsWith('ZZAmbush'))).toBe(false)
    next = await sessionOf(page, s2.id)
    expect(next.lectern.combat.combatants).toEqual([])
    expect(next.prep?.scenes.some((x) => x.text.startsWith('ZZRoad scene'))).toBe(false)

    // Hit point dice roll for each one, and the fight is marked fought.
    await patchRecord(page, 'sessions', s1.id, { lectern: { ...(one.lectern as object), combat: { round: 0, combatants: [] } } })
    await open(page, `${w}/s/${s1.id}/lectern`)
    await page.locator('#lectern-prep').getByRole('button', { name: /ZZAmbush/ }).click()
    await expect.poll(async () => (await sessionOf(page, s1.id)).lectern.combat.combatants.filter((c) => c.name.startsWith('ZZBandit')).length).toBe(2)
    for (const c of (await sessionOf(page, s1.id)).lectern.combat.combatants) {
      expect(c.hp).toBeGreaterThanOrEqual(4)
      expect(c.hp).toBeLessThanOrEqual(14)
    }
    expect((await sessionOf(page, s1.id)).prep!.encounters.find((e) => e.id === 'fw-1')?.fought).toBe(true)
  } finally {
    await putBack(page, 'sessions', [
      [s1.id, one],
      [s2.id, two],
    ])
  }
})

test('a page’s details merge one by one when two devices changed them', () => {
  const base = [
    { key: 'HP', value: '13' },
    { key: 'AC', value: '15' },
    { key: 'Level', value: '3' },
  ]
  // The GM's tracker wrote HP; the player changed Level and added a detail.
  const mine = [
    { key: 'HP', value: '9 / 13' },
    { key: 'AC', value: '15' },
    { key: 'Level', value: '3' },
  ]
  const theirs = [
    { key: 'HP', value: '13' },
    { key: 'AC', value: '15' },
    { key: 'Level', value: '4' },
    { key: 'Inspiration', value: 'yes' },
  ]
  expect(mergeFields(base, mine, theirs)).toEqual({
    value: [
      { key: 'HP', value: '9 / 13' },
      { key: 'AC', value: '15' },
      { key: 'Level', value: '4' },
      { key: 'Inspiration', value: 'yes' },
    ],
    clash: false,
  })
  // Both changed HP: this device's number stays, and it's a clash.
  const both = mergeFields(base, mine, [{ key: 'HP', value: '11' }, ...base.slice(1)])
  expect(both.clash).toBe(true)
  expect(both.value[0].value).toBe('9 / 13')
  // A detail removed here and untouched there stays removed.
  expect(mergeFields(base, base.slice(1), base).value.map((d) => d.key)).toEqual(['AC', 'Level'])
})

test('a hit is on the fight and on the page in one write, so nothing can come between them; hits as fast as keys go all count', async ({ page, world }) => {
  const s1 = world.session(1)
  const borrin = world.page('Borrin Halt')
  await open(page, `/w/${world.slug}`)
  const session = (await getRecord(page, 'sessions', s1.id))!
  const page0 = (await getRecord(page, 'entities', borrin.id))!
  const fields = [...(page0.fields as { key: string }[]).filter((f) => f.key !== 'HP'), { key: 'HP', value: '13' }]
  await patchRecord(page, 'entities', borrin.id, { fields })
  await patchRecord(page, 'sessions', s1.id, {
    lectern: { ...(session.lectern as object), combat: { round: 0, combatants: [{ id: 'fh-pc', name: 'Borrin Halt', init: 15, hp: 13, maxHp: 13, side: 'pc', conditions: [], entityId: borrin.id }] } },
  })
  // Which saves were made together: each hit point number written, with the number of the write it was part of.
  await page.addInitScript(() => {
    const w = window as unknown as { __hp: { write: number; what: string; hp: unknown }[] }
    w.__hp = []
    const writes = new WeakMap<IDBTransaction, number>()
    let n = 0
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...a: Parameters<typeof put>) {
      const v = a[0] as { lectern?: { combat?: { combatants?: { id: string; hp?: number }[] } }; fields?: { key: string; value: string }[] }
      const hp = this.name === 'sessions' ? v.lectern?.combat?.combatants?.find((c) => c.id === 'fh-pc')?.hp : this.name === 'entities' ? v.fields?.find((f) => f.key === 'HP')?.value : undefined
      if (hp !== undefined) {
        if (!writes.has(this.transaction)) writes.set(this.transaction, ++n)
        w.__hp.push({ write: writes.get(this.transaction)!, what: this.name, hp })
      }
      return put.apply(this, a)
    }
  })
  try {
    await page.goto(`/w/${world.slug}/s/${s1.id}/lectern`)
    const row = page.locator('#lectern-initiative .combatant', { hasText: 'Borrin Halt' })
    await row.locator('.fighter-name').click()
    const box = row.getByRole('textbox', { name: 'Damage or healing for Borrin Halt' })
    await box.fill('4')
    await box.press('Enter')
    await expect.poll(async () => fighter(await sessionOf(page, s1.id), 'fh-pc').hp).toBe(9)
    // The page had it in that same write. (It used to follow once the screen had drawn both again: a hit in the
    // Lectern's first moment, before the world's pages were read, was then overwritten by the page's old number.)
    expect(await hpDetail(page, borrin.id)).toBe('9 / 13')
    const saves = await page.evaluate(() => (window as unknown as { __hp: { write: number; what: string; hp: unknown }[] }).__hp)
    const hit = saves.find((x) => x.what === 'sessions' && x.hp === 9)!
    expect(saves.filter((x) => x.write === hit.write).map((x) => `${x.what} ${x.hp}`)).toEqual(['sessions 9', 'entities 9 / 13'])
    await page.waitForTimeout(600)
    expect(fighter(await sessionOf(page, s1.id), 'fh-pc').hp).toBe(9)
    expect(await hpDetail(page, borrin.id)).toBe('9 / 13')
    // Two different hits as fast as keys go: the second starts from the first.
    await page.evaluate(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      const el = document.querySelector<HTMLInputElement>('input[aria-label="Damage or healing for Borrin Halt"]')!
      for (const n of ['2', '3', '2']) {
        set.call(el, n)
        el.dispatchEvent(new Event('input', { bubbles: true }))
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      }
    })
    await expect.poll(async () => fighter(await sessionOf(page, s1.id), 'fh-pc').hp).toBe(2)
    await page.waitForTimeout(600)
    expect(fighter(await sessionOf(page, s1.id), 'fh-pc').hp).toBe(2)
    expect(await hpDetail(page, borrin.id)).toBe('2 / 13')
  } finally {
    await putBack(page, 'sessions', [[s1.id, session]])
    await putBack(page, 'entities', [[borrin.id, page0]])
  }
})
