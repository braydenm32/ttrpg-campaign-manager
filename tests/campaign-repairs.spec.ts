import type { BrowserContext, Page } from '@playwright/test'
import { expect, open, setView, test } from './fixtures'
import { fakeCloud, GM, type CloudState } from './lib/cloud'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { memberPayload, memberServer, MEMBER_WORLD, ME, CLOUD_ID } from './lib/member'
import { coinsIn, purseWords, readAmount } from '../src/purse'
import { kindsToMake } from '../src/pickerMake'
import type { Entity } from '../src/db'

/**
 * The repairs of the check before publishing (December 2026) to the campaign tools and the players'
 * side: ticks that never stuck, a reveal that said less than it gave away, coins read wrongly,
 * reputation levels, the party table's columns, and, for a joined player, the banner's buttons, their
 * own news, leaving with no connection and the X-card on a tablet.
 *
 * Each test puts back what it changed (straight in the database), since tests in one worker share the world.
 */

const SECRET = 'Malvra the Hidden'
const page_ = (worldId: string, id: string, more: Record<string, unknown>): [string, Row] => [
  id,
  { id, worldId, type: 'quest', name: id, summary: '', body: '', gmNotes: '', visibility: 'gm', tags: [], fields: [], createdAt: Date.now(), updatedAt: Date.now(), ...more } as Row,
]
const QUEST = 'fix-quest'
const QUEST2 = 'fix-quest-2'
const HIDDEN = 'fix-malvra'
/** A GM-only person, and a GM-only quest whose known step, clock, want and detail all name her. */
const plant = (worldId: string) => [
  page_(worldId, HIDDEN, { type: 'npc', name: SECRET }),
  page_(worldId, QUEST, {
    name: 'The Masked Host',
    objectives: [
      { id: 'o1', text: `Learn that the host is ${SECRET}`, done: false, known: true },
      { id: 'o2', text: 'GM-ONLY-STEP', done: false },
    ],
    rewards: [{ id: 'r1', text: '2.5 gp and thanks', known: true }],
    clocks: [{ id: 'k1', name: 'The mask slips', segments: 4, filled: 1, known: true }],
    fields: [{ key: 'Seat', value: `[[${SECRET}]]`, to: HIDDEN }],
  }),
]
const quietly = async (page: Page, rows: [string, Row | null][]) => putBack(page, 'entities', rows)

test('a quest’s step is ticked off and stays ticked, by mouse and by keyboard (CAMPAIGN-1)', async ({ page, world }) => {
  await page.goto('/')
  await quietly(page, plant(world.id))
  try {
    await open(page, `/w/${world.slug}/p/${QUEST}`)
    const step = page.locator('.objective-list li').filter({ hasText: 'GM-ONLY-STEP' }).getByRole('checkbox')
    await step.click()
    await expect(step).toBeChecked()
    await open(page, `/w/${world.slug}/p/${QUEST}`)
    await expect(step).toBeChecked()
    await step.focus()
    await page.keyboard.press('Space')
    await expect(step).not.toBeChecked()
    expect(((await getRecord(page, 'entities', QUEST))!.objectives as { done: boolean }[])[1].done).toBe(false)
  } finally {
    await quietly(page, [[QUEST, null], [HIDDEN, null]])
  }
})

test('a reveal lists a quest’s known steps, rewards and clocks, and names the GM-only page a step gives away (CAMPAIGN-2, PAGES-19)', async ({ page, world }) => {
  await page.goto('/')
  await quietly(page, plant(world.id))
  try {
    await open(page, `/w/${world.slug}/p/${QUEST}`)
    await page.getByRole('button', { name: /Reveal/ }).first().click()
    const review = page.getByRole('dialog')
    // What goes with it…
    await expect(review).toContainText(`Learn that the host is ${SECRET}`)
    await expect(review).toContainText('2.5 gp and thanks')
    await expect(review).toContainText('The mask slips')
    // …what doesn't: the GM's own step isn't listed as going, and a detail linked to a page players can't see stays.
    await expect(review).not.toContainText('GM-ONLY-STEP')
    await expect(review).toContainText('it links to a page players can’t see')
    // …and the warning names the page nobody has been shown.
    await expect(review.locator('.secret-names')).toContainText(SECRET)
    await review.getByRole('button', { name: 'Cancel' }).click()
    expect((await getRecord(page, 'entities', QUEST))!.visibility).toBe('gm')
  } finally {
    await quietly(page, [[QUEST, null], [HIDDEN, null]])
  }
})

test('a new step naming a GM-only page on a quest players see asks first, and stays GM only on a no (CAMPAIGN-2)', async ({ page, world }) => {
  await page.goto('/')
  await quietly(page, [page_(world.id, HIDDEN, { type: 'npc', name: SECRET }), page_(world.id, QUEST2, { name: 'An Open Quest', visibility: 'players' })])
  try {
    await open(page, `/w/${world.slug}/p/${QUEST2}`)
    await page.getByLabel('New objective').fill(`Unmask ${SECRET}`)
    await page.locator('.quest-objectives').getByRole('button', { name: 'Add', exact: true }).click()
    const ask = page.getByRole('dialog')
    await expect(ask).toContainText(SECRET)
    await ask.getByRole('button', { name: 'Keep it GM only' }).click()
    await expect(page.locator('.objective-list li.gm-only')).toContainText(`Unmask ${SECRET}`)
    await setView(page, world, 'player')
    await open(page, `/w/${world.slug}/p/${QUEST2}`)
    await expect(page.getByRole('heading', { level: 1, name: /An Open Quest/ })).toBeVisible()
    await expect(page.locator('body')).not.toContainText(SECRET)
  } finally {
    await quietly(page, [[QUEST2, null], [HIDDEN, null]])
  }
})

test('reputation: the two “Players know” ticks stick both ways, and a note naming a GM-only page asks first (CAMPAIGN-1, CAMPAIGN-2)', async ({ page, world }) => {
  const id = `rep-party-${world.id}`
  await page.goto('/')
  await quietly(page, [page_(world.id, HIDDEN, { type: 'npc', name: SECRET })])
  await putBack(page, 'reputation', [
    [
      id,
      {
        id,
        worldId: world.id,
        of: 'party',
        reach: 1,
        lean: 0,
        notes: [
          { id: 'n1', place: 'Cinderford', text: 'Owes us', known: true },
          { id: 'n2', place: 'Ford Street', text: `They fear ${SECRET}` },
        ],
        history: [{ id: 'h1', at: Date.now(), fromReach: 0, reach: 1, fromLean: 0, lean: 0, reason: 'Held the ford' }],
        createdAt: 1,
        updatedAt: 1,
      } as unknown as Row,
    ],
  ])
  const row = async () => (await getRecord(page, 'reputation', id)) as unknown as { notes: { known?: boolean }[]; history: { known?: boolean }[] }
  try {
    await open(page, `/w/${world.slug}/reputation`)
    const why = page.locator('.rep-history').getByLabel('Players know why')
    await why.click()
    await expect(why).toBeChecked()
    await expect.poll(async () => (await row()).history[0].known).toBe(true)
    const note = page.locator('.rep-notes > li').filter({ hasText: 'Cinderford' }).getByLabel('Players know')
    await note.click()
    await expect(note).not.toBeChecked()
    await expect.poll(async () => (await row()).notes[0].known).toBeFalsy()
    // One that names a page players don't have: asked, and a no leaves it GM only.
    const named = page.locator('.rep-notes > li').filter({ hasText: 'Ford Street' }).getByLabel('Players know')
    await named.click()
    await expect(page.getByRole('dialog')).toContainText(SECRET)
    await page.getByRole('button', { name: 'Keep it GM only' }).click()
    await expect(named).not.toBeChecked()
    expect((await row()).notes[1].known).toBeFalsy()
  } finally {
    await putBack(page, 'reputation', [[id, null]])
    await quietly(page, [[HIDDEN, null]])
  }
})

test('taking a reputation level away moves the party and its history along with their own levels, with Undo (CAMPAIGN-7)', async ({ page, world }) => {
  const id = `rep-party-${world.id}`
  await page.goto('/')
  await putBack(page, 'reputation', [
    [id, { id, worldId: world.id, of: 'party', reach: 4, lean: 0, notes: [], history: [{ id: 'h1', at: 1, fromReach: 2, reach: 4, fromLean: 0, lean: 0, reason: '', known: true }], createdAt: 1, updatedAt: 1 } as unknown as Row],
  ])
  try {
    await open(page, `/w/${world.slug}/reputation`)
    await expect(page.locator('.rep-reach')).toHaveText('State')
    await page.getByRole('button', { name: 'Edit levels' }).click()
    await page.getByRole('button', { name: 'Remove level 1' }).click()
    await page.getByRole('button', { name: 'Save levels' }).click()
    await expect(page.locator('.rep-ladder li')).toHaveCount(6)
    await expect(page.locator('.rep-reach')).toHaveText('State')
    await expect(page.locator('.rep-history')).toContainText('Word spread to State')
    const row = (await getRecord(page, 'reputation', id)) as unknown as { reach: number; history: { fromReach: number; reach: number }[] }
    expect([row.reach, row.history[0].fromReach, row.history[0].reach]).toEqual([3, 1, 3])
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(page.locator('.rep-ladder li')).toHaveCount(7)
    await expect(page.locator('.rep-reach')).toHaveText('State')
  } finally {
    await putBack(page, 'reputation', [[id, null]])
  }
})

test('coins are read as people write them (CAMPAIGN-3, CAMPAIGN-19)', () => {
  expect(coinsIn('2.5 gp')).toEqual([{ amount: 2.5, name: 'gp' }])
  expect(coinsIn('2,5 gp')).toEqual([{ amount: 2.5, name: 'gp' }])
  expect(coinsIn('1 500 gp')).toEqual([{ amount: 1500, name: 'gp' }])
  expect(coinsIn('1,500 gp each')).toEqual([{ amount: 1500, name: 'gp' }])
  expect(coinsIn('1 gp 5 sp')).toEqual([{ amount: 1, name: 'gp' }, { amount: 5, name: 'sp' }])
  expect(coinsIn('100 gp, 20 sp and a horse')).toEqual([{ amount: 100, name: 'gp' }, { amount: 20, name: 'sp' }])
  expect(['1,250', '1 250', '12.5', '12,5', '-100', '', 'lots', '1.2.3'].map(readAmount)).toEqual([1250, 1250, 12.5, 12.5, -100, undefined, undefined, undefined])
  expect(purseWords([{ name: 'sp', amount: 12 }, { name: 'gp', amount: 0 }, { name: 'cp', amount: 10 }])).toBe('12 sp, 10 cp')
})

test('a picker in a world whose only pages are the party still offers the usual kinds (CAMPAIGN-11)', () => {
  const e = (type: string) => ({ type }) as Entity
  expect(kindsToMake([e('pc'), e('pc')]).map((k) => k.type)).toEqual(['npc', 'location', 'faction', 'item'])
  expect(kindsToMake([e('location')]).map((k) => k.type)).toEqual(['location'])
})

test('choosing one more column for the party table keeps AC, HP and Level (CAMPAIGN-6)', async ({ page, world }) => {
  await page.goto('/')
  const pcs = world.dump.entities.filter((e) => e.type === 'pc' && !(e as { template?: boolean }).template)
  const was = await Promise.all(pcs.map((p) => getRecord(page, 'entities', p.id)))
  const wasWorld = (await getRecord(page, 'worlds', world.id))!
  // Nobody has a number yet, and the world has no sheet of its own.
  await putBack(page, 'entities', was.map((p) => [p!.id, { ...p!, fields: [], summary: '', body: '' }]))
  const { partyFields: _p, sheets: _s, ...bare } = wasWorld
  await putBack(page, 'worlds', [[world.id, { ...bare, system: 'D&D 5e (2024)' } as Row]])
  try {
    await open(page, `/w/${world.slug}/c/${world.dump.campaigns[0].id}`)
    const table = page.locator('.party-glance')
    await table.getByRole('button', { name: 'Choose columns' }).click()
    await expect(table.getByRole('checkbox', { name: /^AC/ })).toBeChecked()
    await table.getByLabel('Add a column').fill('Darkvision')
    await table.getByRole('button', { name: 'Add', exact: true }).click()
    for (const c of ['AC', 'HP', 'Level', 'Darkvision']) await expect(table.locator('th', { hasText: new RegExp(`^${c}$`) })).toBeVisible()
  } finally {
    await putBack(page, 'worlds', [[world.id, wasWorld]])
    await putBack(page, 'entities', was.map((p) => [p!.id, p!]))
  }
})

test('the party table shows every column on a tablet, and one with more than fit fades where it is cut', async ({ page, world }) => {
  await page.setViewportSize({ width: 820, height: 1180 })
  await open(page, `/w/${world.slug}/c/${world.dump.campaigns[0].id}`)
  const table = page.locator('.party-glance .table-scroll').first()
  await expect(table).toBeVisible()
  expect(await table.evaluate((t) => t.scrollWidth - t.clientWidth)).toBeLessThanOrEqual(1)
  const was = (await getRecord(page, 'worlds', world.id))!
  const mask = () => table.evaluate((t) => [t.dataset.cut ?? '', getComputedStyle(t).maskImage.includes('rgba(0, 0, 0, 0)')])
  try {
    expect(await mask()).toEqual(['', false])
    const add = page.locator('.party-glance').first()
    await add.getByRole('button', { name: 'Choose columns' }).click()
    for (const name of ['Darkvision', 'Languages', 'Proficiencies', 'Homeland', 'Allegiance', 'Backgrounds']) {
      await add.getByLabel('Add a column').fill(name)
      await add.getByRole('button', { name: 'Add', exact: true }).click()
      await expect(add.locator('th', { hasText: name })).toHaveCount(1)
    }
    await expect.poll(mask).toEqual(['right', true])
    await table.evaluate((t) => (t.scrollLeft = t.scrollWidth))
    await expect.poll(mask).toEqual(['left', true])
  } finally {
    await putBack(page, 'worlds', [[world.id, was]])
  }
})

test('the preview waits for the players who joined, and opens as one of them, not the first of the alphabet (PLAYERS-6)', async ({ page, world }) => {
  const pcs = world.dump.entities.filter((e) => e.type === 'pc' && e.visibility === 'players').sort((a, b) => a.name.localeCompare(b.name))
  const theirs = pcs[pcs.length - 1]
  const now = new Date().toISOString()
  const state: CloudState = {
    worldId: world.id,
    world_members: [
      { world_id: world.id, user_id: GM.id, role: 'gm', display_name: 'GM', created_at: now },
      { world_id: world.id, user_id: ME, role: 'player', display_name: 'Sam', created_at: now },
    ],
    player_questions: [],
    downtime_actions: [],
    character_claims: [{ world_id: world.id, entity_id: theirs.id, user_id: ME, approved: true, created_at: now }],
    character_requests: [],
    writes: [],
  }
  await page.goto('/')
  const was = await patchRecord(page, 'worlds', world.id, { cloud: { enabled: true, role: 'owner', lastSyncAt: Date.now() } })
  await page.close()
  const tab = await page.context().newPage()
  await fakeCloud(tab as unknown as BrowserContext, state)
  await setView(tab, world, 'player')
  await tab.addInitScript((k) => localStorage.removeItem(k), `previewAs.${world.id}`)
  try {
    await open(tab, `/w/${world.slug}?tab=me`)
    const picker = tab.locator('.preview-as select')
    await expect(picker.locator('option:checked')).toContainText('Sam')
    await expect(tab.locator('.room-me').first()).toContainText(theirs.name)
  } finally {
    await tab.goto('/')
    await putBack(tab, 'worlds', [[world.id, was]])
    await tab.evaluate(() => localStorage.removeItem('sb-ysrxumagiiaoihlhofqt-auth-token'))
    await tab.close()
  }
})

test.describe('a joined player', () => {
  const pc = { id: 'pc1', type: 'pc', name: 'Varra Quill', campaignId: 'c1', fields: [{ key: 'HP', value: '9 / 12' }, { key: 'AC', value: '15' }] }
  const npc = { id: 'npc1', type: 'npc', name: 'Old Wick', summary: 'Keeps the lamp.' }
  const clear = async (page: Page) => {
    await page.goto('/')
    await page.evaluate((id) => {
      localStorage.removeItem('sb-ysrxumagiiaoihlhofqt-auth-token')
      return new Promise<void>((done) => {
        const q = indexedDB.open('ttrpg-campaign-manager')
        q.onsuccess = () => {
          const idb = q.result
          const t = idb.transaction(['worlds', 'entities', 'campaigns'], 'readwrite')
          t.objectStore('worlds').delete(id)
          for (const s of ['entities', 'campaigns']) {
            const all = t.objectStore(s).getAll()
            all.onsuccess = () => all.result.filter((r: { worldId: string }) => r.worldId === id).forEach((r: { id: string }) => t.objectStore(s).delete(r.id))
          }
          t.oncomplete = () => {
            idb.close()
            done()
          }
        }
      })
    }, MEMBER_WORLD)
  }

  test('what’s new leaves out your own change, and drops a page once you open it; HP changes on Me too (PLAYERS-7, PLAYERS-8)', async ({ page }) => {
    const server = await memberServer(page)
    let world = memberPayload([pc, npc], 'pc1')
    server.answers.member_world = () => ({ body: world })
    server.answers.set_my_detail = () => {
      // The GM wrote something on Old Wick's page in the same minute.
      world = memberPayload([{ ...pc, fields: [{ key: 'HP', value: '4 / 12' }, pc.fields[1]] }, { ...npc, summary: 'Keeps the lamp, badly.' }], 'pc1')
      return { body: { ok: true } }
    }
    try {
      await open(page, `/w/${CLOUD_ID}?tab=me`)
      const me = page.locator('.room-me')
      await expect(me).toContainText('Varra Quill', { timeout: 30_000 })
      await me.getByRole('button', { name: /change/ }).first().click()
      await me.getByLabel('New HP').fill('4')
      await me.getByRole('button', { name: 'Save', exact: true }).click()
      const news = page.locator('.news-banner')
      await expect(news).toContainText('Old Wick')
      await expect(news).not.toContainText('Varra')
      await expect(me).toContainText('4 / 12')
      await news.getByRole('link', { name: /Old Wick/ }).click()
      await expect(page.getByRole('heading', { level: 1, name: /Old Wick/ })).toBeVisible()
      await expect(news).toHaveCount(0)
    } finally {
      await clear(page)
    }
  })

  test('leaving with no connection says so and keeps the world; with one, it goes, with what this device kept about it (PLAYERS-4)', async ({ page }) => {
    const server = await memberServer(page)
    server.answers.member_world = () => ({ body: memberPayload([pc, npc], 'pc1') })
    let online = false
    server.answers['DELETE world_members'] = () => (online ? { status: 200, body: [] } : 'offline')
    try {
      await open(page, `/w/${CLOUD_ID}?tab=me`)
      await expect(page.locator('.room-me')).toContainText('Varra Quill', { timeout: 30_000 })
      await page.evaluate((k) => localStorage.setItem(k, '{"body":"half a thought"}'), `codex.noteDraft.${CLOUD_ID}:pc1:mine`)
      const leave = async () => {
        await page.getByRole('button', { name: 'Leave this world' }).click()
        await page.getByRole('dialog').getByRole('button', { name: 'Leave the world' }).click()
      }
      await leave()
      await expect(page.locator('.leave-error')).toContainText('you’re still in this world')
      expect(await getRecord(page, 'worlds', MEMBER_WORLD)).toBeTruthy()
      online = true
      await leave()
      await expect(page).toHaveURL(/\/$/)
      // The front page says it is done (LIVE-12).
      await expect(page.getByText('You’ve left “The Test Marches”. It’s off this device.')).toBeVisible()
      expect(await getRecord(page, 'worlds', MEMBER_WORLD)).toBeUndefined()
      expect(await page.evaluate((id) => Object.keys(localStorage).filter((k) => k.includes(id)), CLOUD_ID)).toEqual([])
    } finally {
      await clear(page)
    }
  })

  test('leaving takes this device’s settings for the player’s copy only: those of a GM’s own copy of the same world stay (PLAYERS-4)', async ({ page }) => {
    const server = await memberServer(page)
    server.answers.member_world = () => ({ body: memberPayload([pc, npc], 'pc1') })
    server.answers['DELETE world_members'] = () => ({ status: 200, body: [] })
    const mine = { id: CLOUD_ID, name: 'The Test Marches, mine', description: '', system: 'D&D 5e (2024)', createdAt: 1, updatedAt: 1 } as unknown as Row
    try {
      await open(page, `/w/${CLOUD_ID}?tab=me`)
      await expect(page.locator('.room-me')).toContainText('Varra Quill', { timeout: 30_000 })
      await putBack(page, 'worlds', [[CLOUD_ID, mine]])
      const [gms, players] = [`codex.backup.saved.${CLOUD_ID}`, `atlas.recentPages.${MEMBER_WORLD}`]
      await page.evaluate((keys) => keys.forEach((k) => localStorage.setItem(k, '1')), [gms, players])
      await page.getByRole('button', { name: 'Leave this world' }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Leave the world' }).click()
      await expect(page).toHaveURL(/\/$/)
      expect(await getRecord(page, 'worlds', MEMBER_WORLD)).toBeUndefined()
      expect((await getRecord(page, 'worlds', CLOUD_ID))?.name).toBe('The Test Marches, mine')
      const left = await page.evaluate(() => Object.keys(localStorage))
      expect(left).toContain(gms)
      expect(left.filter((k) => k.includes(MEMBER_WORLD))).toEqual([])
    } finally {
      await putBack(page, 'worlds', [[CLOUD_ID, null]])
      await clear(page)
    }
  })

  test('the X-card stays in reach on a tablet, and “Your turn!” can be read in both looks (PLAYERS-5, PLAYERS-1)', async ({ page }) => {
    const server = await memberServer(page)
    server.answers.member_world = () => ({ body: memberPayload([pc, npc], 'pc1', { safety: { lines: [], veils: [], notes: '', xcard: true } }) })
    try {
      await open(page, `/w/${CLOUD_ID}`)
      await expect(page.locator('.common-room')).toBeVisible({ timeout: 30_000 })
      for (const width of [820, 1024, 1180]) {
        await page.setViewportSize({ width, height: 1180 })
        await expect(page.getByRole('button', { name: 'X-card' }).first()).toBeInViewport()
      }
      for (const theme of ['candlelit', 'parchment']) {
        await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme)
        // The banner drawn with the app's own styles, as a game in play would.
        const lows = await page.evaluate(() => {
          const box = document.createElement('div')
          box.className = 'your-turn'
          box.innerHTML = '<strong>Your turn!</strong><input value="3"><button>OK</button><button class="primary">Roll</button><span class="muted">or type in real dice</span>'
          document.querySelector('.content, main')!.append(box)
          const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number)
          const lum = ([r, g, b]: number[]) => [r, g, b].map((v) => (v /= 255) && (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0)
          const under = (el: Element): number[] => {
            for (let e: Element | null = el; e; e = e.parentElement) {
              const c = rgb(getComputedStyle(e).backgroundColor)
              if (c.length === 3 || c[3] > 0.99) return c
            }
            return [255, 255, 255]
          }
          const out = [...box.children].map((el) => {
            const [a, b] = [lum(rgb(getComputedStyle(el).color)), lum(under(el))].sort((x, y) => y - x)
            return `${el.tagName} ${el.className} ${((a + 0.05) / (b + 0.05)).toFixed(2)}`
          })
          box.remove()
          return out.filter((s) => Number(s.split(' ').pop()) < 4.5)
        })
        expect(lows, theme).toEqual([])
      }
    } finally {
      await clear(page)
    }
  })
})
