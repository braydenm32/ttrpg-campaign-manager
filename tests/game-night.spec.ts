import { expect, open, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { conditionWords, countsDown, tickConditions, untick, type Tick } from '../src/conditions'
import { pagesAnswering } from '../src/tonight/panels'

/**
 * The game night and how it ends (the owner's questions 19 and 20, December 2026), on a laptop and a phone:
 * conditions whose number is a level stay while turns left count down; the button to the next scene stands in the
 * scene’s heading; the bar finds people by what they are; music has a Stop wherever the GM is, and the Table kit
 * changes hit points; a Call of Cthulhu table reads its own words. Each test puts back what it changed.
 */

/** The sums, on the laptop only (the same on a phone). */
function sums(name: string, body: () => void) {
  test(name, ({ device }) => {
    test.skip(device !== 'laptop', 'sums: the same on a phone')
    body()
  })
}

type Fighter = { id: string; name: string; init: number; hp?: number; maxHp?: number; side: string; conditions: string[] }
type Sess = Row & { happened?: string; notes?: string; playedAt?: number; lectern?: { combat: { round: number; activeId?: string; combatants: Fighter[] } } }
const sess = async (page: Page, id: string) => (await getRecord(page, 'sessions', id)) as Sess
const toast = (page: Page) => page.locator('.undo-toast')

sums('a condition’s number: a level stays, turns left go down, each game by its own rules, and the GM’s word wins (CODE-6)', () => {
  const dnd = { system: 'D&D 5e (2024)' }
  const pf2 = { system: 'Pathfinder 2e' }
  for (const k of ['Exhausted 2', 'Exhaustion 1', 'Wounded 1', 'Dying 3', 'Drained 1', 'Sickened 2']) for (const r of [{}, dnd, pf2]) expect(countsDown(k, r), k).toBe(false)
  for (const k of ['Burning 2', 'Frightened 2', 'Marked 1']) for (const r of [{}, dnd, pf2]) expect(countsDown(k, r), k).toBe(true)
  // In D&D that is two turns; in Pathfinder it is how many actions are lost.
  expect(countsDown('Stunned 2', dnd)).toBe(true)
  expect(countsDown('Stunned 2', pf2)).toBe(false)
  expect(countsDown('Slowed 1', pf2)).toBe(false)
  // Notes with a number that is neither.
  // The first editions: damage each turn and negative levels stay, so many rounds go down. Blades in the Dark's harm stays.
  const pf1 = { system: 'Pathfinder 1e' }
  const sf1 = { system: 'Starfinder 1e' }
  for (const k of ['Bleed 2', 'Energy drained 1']) expect(countsDown(k, pf1), k).toBe(false)
  for (const k of ['Bleeding 4', 'Burning 3', 'Dying 1']) expect(countsDown(k, sf1), k).toBe(false)
  for (const k of ['Shaken 3', 'Stunned 2', 'Dazed 1', 'Nauseated 4']) for (const r of [pf1, sf1]) expect(countsDown(k, r), k).toBe(true)
  expect(countsDown('Severe harm 3', { system: 'Blades in the Dark' })).toBe(false)
  for (const k of ['ends round 5', 'save DC 5', 'Prone', 'Exhaustion level 2', 'Burning 40']) expect(countsDown(k), k).toBe(false)
  expect(countsDown('Burning 2', { counts: { burning: false } })).toBe(false)
  expect(countsDown('Exhausted 2', { ...dnd, counts: { exhausted: true } })).toBe(true)
  // Anything odd in a file is no choice at all.
  expect(countsDown('Burning 2', { counts: { burning: 'no' } as never })).toBe(true)
  expect(conditionWords('Burning 2')).toBe('Burning · 2 rounds')
  expect(conditionWords('Exhausted 2')).toBe('Exhausted 2')
  const c = { conditions: ['Exhausted 2', 'Burning 1', 'Prone', 'Frightened 3'] }
  expect(tickConditions(c, pf2)).toEqual(['Burning'])
  expect(c.conditions).toEqual(['Exhausted 2', 'Prone', 'Frightened 2'])
})

sums('Back gives back only the numbers Next counted down: what was put on, taken off or changed since stays as it is', () => {
  const back = (had: string[], since: (now: string[]) => string[]) => {
    const c = { conditions: had }
    const ticks: Tick[] = []
    tickConditions(c, {}, ticks)
    c.conditions = since(c.conditions)
    untick(c, ticks)
    return c.conditions
  }
  expect(back(['Burning 2'], (l) => [...l, 'Prone'])).toEqual(['Burning 2', 'Prone'])
  expect(back(['Prone', 'Burning 2', 'Frightened 3'], (l) => l.filter((k) => k !== 'Prone'))).toEqual(['Burning 2', 'Frightened 3'])
  // Taken off since, or set to another number by hand: left as the GM left it.
  expect(back(['Burning 2', 'Marked 3'], () => ['Marked 2'])).toEqual(['Marked 3'])
  expect(back(['Burning 2'], () => ['Burning 5'])).toEqual(['Burning 5'])
  // One that ran out comes back in its place, unless it has been put on again.
  expect(back(['Prone', 'Burning 1', 'Exhausted 2'], (l) => [...l, 'Hidden'])).toEqual(['Prone', 'Burning 1', 'Exhausted 2', 'Hidden'])
  expect(back(['Burning 1'], () => ['Burning 4'])).toEqual(['Burning 4'])
  // The same name twice, whatever their order.
  for (const had of [['Burning 1', 'Burning 2'], ['Burning 2', 'Burning 1'], ['Burning 2', 'Burning 3'], ['Burning 2', 'Burning 2']]) expect(back([...had], (l) => l), had.join()).toEqual(had)
})

test('at the table: Next leaves Exhausted 2 alone and counts Burning down; the number and what it means are changed on the condition, with Undo', async ({ page, world, pageErrors }) => {
  const s1 = world.session(1)
  const f = (id: string, name: string, init: number, conditions: string[]): Fighter => ({ id, name, init, hp: 9, maxHp: 9, side: 'foe', conditions })
  await open(page, `/w/${world.slug}`)
  const was = await sess(page, s1.id)
  const wasWorld = (await getRecord(page, 'worlds', world.id))!
  const fight = { round: 1, activeId: 'nA', combatants: [f('nA', 'ZZAlpha', 20, ['Exhausted 2', 'Burning 2']), f('nB', 'ZZBravo', 15, ['Burning 3'])] }
  await patchRecord(page, 'sessions', s1.id, { playedAt: undefined, startedAt: Date.now(), lectern: { ...(was.lectern as object), combat: fight } })
  const conditions = async (n: number) => (await sess(page, s1.id)).lectern!.combat.combatants[n].conditions
  const counts = async () => ((await getRecord(page, 'worlds', world.id))!.gmScreen as { conditionCounts?: Record<string, boolean> } | undefined)?.conditionCounts
  try {
    await open(page, `/w/${world.slug}/s/${s1.id}/lectern`)
    const panel = page.locator('#lectern-initiative')
    const alpha = panel.locator('.combatant', { hasText: 'ZZAlpha' })
    await expect(alpha).toContainText('Exhausted 2')
    await expect(alpha).toContainText('Burning · 2 rounds')
    await panel.getByRole('button', { name: 'Next turn ▶' }).click()
    await expect.poll(() => conditions(0)).toEqual(['Exhausted 2', 'Burning 1'])

    // Its number, two quick presses: both count.
    await alpha.locator('.fighter-name').click()
    await alpha.getByRole('button', { name: 'Exhausted 2', exact: true }).click()
    const box = alpha.getByRole('group', { name: 'Exhausted on ZZAlpha' })
    await expect(box.getByRole('combobox')).toHaveValue('stays')
    const up = box.getByRole('button', { name: /^Exhausted up to/ })
    await up.dblclick()
    await expect.poll(() => conditions(0)).toEqual(['Exhausted 4', 'Burning 1'])

    // Burning, at this table, is a level: for everyone in the world, from now on, and Undo gives the game's own way back.
    const bravo = panel.locator('.combatant', { hasText: 'ZZBravo' })
    await bravo.locator('.fighter-name').click()
    await bravo.getByRole('button', { name: 'Burning · 3 rounds' }).click()
    await bravo.getByRole('combobox', { name: 'What the number on Burning means' }).selectOption('stays')
    await expect.poll(counts).toEqual({ burning: false })
    await expect(alpha).toContainText('Burning 1')
    await panel.getByRole('button', { name: 'Next turn ▶' }).click()
    await expect.poll(async () => (await sess(page, s1.id)).lectern!.combat.activeId).toBe('nA')
    expect(await conditions(1)).toEqual(['Burning 3'])
    await toast(page).filter({ hasText: 'Burning now stays' }).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(counts).toBeUndefined()
    await expect(bravo).toContainText('Burning · 3 rounds')
    expect(pageErrors).toEqual([])
  } finally {
    await putBack(page, 'sessions', [[s1.id, was]])
    await putBack(page, 'worlds', [[world.id, wasWorld]])
  }
})

test('Back after Next keeps everything changed in between: a new condition, hit points, a fighter added, one removed, a note', async ({ page, world }) => {
  const s1 = world.session(1)
  const f = (id: string, name: string, init: number, conditions: string[]): Fighter => ({ id, name, init, hp: 9, maxHp: 9, side: 'foe', conditions })
  await open(page, `/w/${world.slug}`)
  const was = await sess(page, s1.id)
  const fight = { round: 1, activeId: 'nB', combatants: [f('nA', 'ZZAlpha', 20, ['Marked 3']), f('nB', 'ZZBravo', 15, ['Burning 2', 'Frightened 1']), f('nC', 'ZZCharlie', 5, [])] }
  await patchRecord(page, 'sessions', s1.id, { playedAt: undefined, startedAt: Date.now(), happened: '', lectern: { ...(was.lectern as object), combat: fight } })
  const combat = async () => (await sess(page, s1.id)).lectern!.combat
  const bravo = async () => (await combat()).combatants.find((c) => c.id === 'nB')!
  try {
    await open(page, `/w/${world.slug}/s/${s1.id}/lectern`)
    const panel = page.locator('#lectern-initiative')
    await panel.getByRole('button', { name: 'Next turn ▶' }).click()
    await expect.poll(async () => (await bravo()).conditions).toEqual(['Burning 1'])
    expect((await combat()).activeId).toBe('nC')

    // Meanwhile, in the saved row, as another screen of the app would: knocked over and hit, the last one gone, somebody new right after Bravo.
    const now = await sess(page, s1.id)
    const [a, b, c] = now.lectern!.combat.combatants
    await putBack(page, 'sessions', [[s1.id, { ...now, happened: '- A bell rang.', lectern: { ...now.lectern!, combat: { ...now.lectern!.combat, combatants: [{ ...a, hp: 2 }, { ...b, hp: 4, conditions: [...b.conditions, 'Prone'] }, f('nD', 'ZZDelta', 10, []), c] } } }]])
    const backOne = panel.getByRole('button', { name: '◀ Back' })
    await backOne.click()
    // The new one, in between, is stopped at first; then Bravo, with the numbers of the turn that is given back.
    await expect.poll(async () => (await combat()).activeId).toBe('nD')
    await backOne.click()
    await expect.poll(async () => (await combat()).activeId).toBe('nB')
    expect(await bravo()).toMatchObject({ hp: 4, conditions: ['Burning 2', 'Frightened 1', 'Prone'] })
    const after = await combat()
    expect(after.round).toBe(1)
    expect(after.combatants.map((x) => [x.name, x.hp])).toEqual([['ZZAlpha', 2], ['ZZBravo', 4], ['ZZDelta', 9], ['ZZCharlie', 9]])
    expect((await sess(page, s1.id)).happened).toBe('- A bell rang.')

    // Given back once only: Next, then somebody is taken out, and Back over the end of a round.
    await panel.getByRole('button', { name: 'Next turn ▶' }).click()
    await expect.poll(async () => (await bravo()).conditions).toEqual(['Burning 1', 'Prone'])
    const then = await sess(page, s1.id)
    await putBack(page, 'sessions', [[s1.id, { ...then, lectern: { ...then.lectern!, combat: { ...then.lectern!.combat, activeId: 'nC', combatants: then.lectern!.combat.combatants.filter((x) => x.id !== 'nD') } } }]])
    await backOne.click()
    await expect.poll(async () => (await combat()).activeId).toBe('nB')
    expect((await bravo()).conditions).toEqual(['Burning 2', 'Frightened 1', 'Prone'])
    expect((await combat()).combatants).toHaveLength(3)
    await backOne.click()
    await expect.poll(async () => (await combat()).activeId).toBe('nA')
    expect((await combat()).combatants[0].conditions).toEqual(['Marked 3'])
  } finally {
    await putBack(page, 'sessions', [[s1.id, was]])
  }
})

sums('the bar finds people by what they are, a whole word before one that only begins the same, and names first (JOURNEYS-6)', () => {
  const pages = [
    { name: 'Marrowport', type: 'place', summary: 'A harbour town of glass and salt.' },
    { name: 'Ilse Marrow', type: 'npc', summary: 'Captain of the company.' },
    { name: 'Jeb Hobb', type: 'npc', summary: 'Glass-cutter and headman of Ambercote.' },
    { name: 'Old Wat', type: 'npc', summary: 'A ferryman.', body: 'He lost his left arm to the [[id-1|river]], so he has one arm and a hook.' },
    { name: 'The Ink Shop', type: 'place', summary: 'A narrow shop.', gmNotes: 'Sells ink to forgers.' },
    { name: 'Sela Quill', type: 'npc', summary: 'She sells ink and paper by the bridge.', fields: [{ key: 'Role', value: 'Stationer' }] },
    { name: 'A blank headman', type: 'npc', template: true, summary: 'headman' },
  ]
  const names = (q: string) => pagesAnswering(q, pages).map((x) => x.p.name)
  expect(names('headman')).toEqual(['Jeb Hobb'])
  expect(names('glass cutter')).toEqual(['Jeb Hobb'])
  expect(names('one arm')).toEqual(['Old Wat'])
  expect(pagesAnswering('one arm', pages)[0].said).toContain('to the river, so he has one arm')
  expect(names('stationer')).toEqual(['Sela Quill'])
  // One that says it in its summary first, then the page that says it further down.
  expect(names('who sells ink')).toEqual(['Sela Quill', 'The Ink Shop'])
  expect(names('marrow')).toEqual(['Ilse Marrow', 'Marrowport'])
  // A name that was found keeps the bar to names; dice, acts and three letters find nobody by their notes.
  expect(names('jeb')).toEqual(['Jeb Hobb'])
  for (const q of ['2d6', '>give arm', 'arm', 'zzz nobody']) expect(names(q), q).toEqual([])
})

test('Tonight and Every panel: First scene and Next scene are in the scene’s heading, in reach without scrolling, and the bar finds the headman (SESSION-24)', async ({ page, world, device, pageErrors }) => {
  const s1 = world.session(1)
  await open(page, `/w/${world.slug}`)
  const was = await sess(page, s1.id)
  const long = 'ZZ A long evening of talk. '.repeat(30)
  const fresh = {
    playedAt: undefined,
    startedAt: Date.now(),
    prep: { ...(was.prep as object), strongStart: long, scenes: ['The muster', 'The Last Candle', 'The trail'].map((t, i) => ({ id: `zz-gn${i}`, text: `ZZ ${t}`, done: false, readAloud: long })) },
    lectern: { ...(was.lectern as object), planSceneId: undefined, sceneText: '', presentIds: [], combat: { round: 0, combatants: [] } },
  }
  try {
    for (const view of ['tonight', 'panels']) {
      await page.evaluate((v) => localStorage.setItem('lectern.view', v), view)
      await patchRecord(page, 'sessions', s1.id, fresh)
      await open(page, `/w/${world.slug}/s/${s1.id}/lectern`)
      const scene = view === 'tonight' ? page.getByRole('region', { name: 'The scene' }) : page.locator('#lectern-scene')
      await expect(scene).toContainText('First: ZZ The muster')
      await expect(scene.getByRole('button', { name: 'First scene' })).toBeInViewport({ ratio: 1 })
      await scene.getByRole('button', { name: 'First scene' }).click()
      await expect(scene).toContainText('Next: ZZ The Last Candle')
      const next = scene.getByRole('button', { name: 'Next scene' })
      await expect(next).toHaveCount(1)
      if (device === 'laptop') await expect(next).toBeInViewport({ ratio: 1 })
      await next.click()
      await expect(scene).toContainText('Next: ZZ The trail')
      await scene.getByRole('button', { name: 'Next scene' }).click()
      // The last scene: nothing comes after it.
      await expect(scene.getByRole('button', { name: /(First|Next) scene/ })).toHaveCount(0)
      if (view === 'panels') continue
      await page.getByRole('searchbox', { name: 'Find, roll or ask' }).fill('headman')
      await expect(page.locator('.tonight-answers .lectern-found').getByRole('link', { name: /Jeb Marrowick$/ })).toBeVisible()
    }
    expect(pageErrors).toEqual([])
  } finally {
    await page.evaluate(() => localStorage.setItem('lectern.view', 'panels'))
    await putBack(page, 'sessions', [[s1.id, was]])
  }
})

/** A looping sound in the world, half a minute of silence, and how to take it away again. */
const quietLoop = (page: Page, worldId: string, name: string) =>
  page.evaluate(
    ([worldId, name]) =>
      new Promise<void>((done) => {
        const n = 8000 * 30
        const b = new DataView(new ArrayBuffer(44 + n))
        const word = (at: number, s: string) => [...s].forEach((c, i) => b.setUint8(at + i, c.charCodeAt(0)))
        word(0, 'RIFF')
        b.setUint32(4, 36 + n, true)
        word(8, 'WAVEfmt ')
        b.setUint32(16, 16, true)
        b.setUint16(20, 1, true)
        b.setUint16(22, 1, true)
        b.setUint32(24, 8000, true)
        b.setUint32(28, 8000, true)
        b.setUint16(32, 1, true)
        b.setUint16(34, 8, true)
        word(36, 'data')
        b.setUint32(40, n, true)
        for (let i = 0; i < n; i++) b.setUint8(44 + i, 128)
        const q = indexedDB.open('ttrpg-campaign-manager')
        q.onsuccess = () => {
          const tx = q.result.transaction(['assets', 'sounds'], 'readwrite')
          tx.objectStore('assets').put({ id: 'zz-loop-file', worldId, name: 'loop.wav', mime: 'audio/wav', blob: new Blob([b.buffer], { type: 'audio/wav' }), createdAt: 1 })
          tx.objectStore('sounds').put({ id: 'zz-loop', worldId, name, group: 'Ambience', source: 'file', assetId: 'zz-loop-file', loop: true, volume: 0.1, createdAt: 1 })
          tx.oncomplete = () => {
            q.result.close()
            done()
          }
        }
      }),
    [worldId, name],
  )
const noLoop = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) => {
        const q = indexedDB.open('ttrpg-campaign-manager')
        q.onsuccess = () => {
          const tx = q.result.transaction(['assets', 'sounds'], 'readwrite')
          tx.objectStore('assets').delete('zz-loop-file')
          tx.objectStore('sounds').delete('zz-loop')
          tx.oncomplete = () => {
            q.result.close()
            done()
          }
        }
      }),
  )

test('music has a Stop on Tonight, on the playing bar and in the Table kit, under one name; the kit changes hit points with one Undo (SESSION-26, SESSION-39)', async ({ page, world, device, pageErrors }) => {
  const s1 = world.session(1)
  const long = 'ZZ The river under the Lantern Keep at night, with rain on the roof'
  await open(page, `/w/${world.slug}`)
  const was = await sess(page, s1.id)
  const f = (id: string, name: string, init: number, hp: number): Fighter => ({ id, name, init, hp, maxHp: 13, side: 'foe', conditions: [] })
  await patchRecord(page, 'sessions', s1.id, {
    playedAt: undefined,
    startedAt: Date.now(),
    lectern: { ...(was.lectern as object), combat: { round: 1, activeId: 'mA', combatants: [f('mA', 'ZZAlpha', 20, 13), f('mB', 'ZZBravo', 15, 7), f('mC', 'ZZCharlie', 12, 7), f('mD', 'ZZDelta', 9, 1)] } },
  })
  await quietLoop(page, world.id, long)
  const hp = async (n: number) => (await sess(page, s1.id)).lectern!.combat.combatants[n].hp
  const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  const stop = page.getByRole('button', { name: `Stop the music: ${long}` })
  try {
    await page.evaluate(() => localStorage.setItem('lectern.view', 'tonight'))
    await open(page, `/w/${world.slug}/s/${s1.id}/lectern`)
    await expect(page.locator('.music-stop')).toHaveCount(0)
    await page.locator('.tonight-panels').getByRole('button', { name: 'Music' }).click()
    const drawer = page.locator('.tonight-drawer')
    await expect(drawer.getByRole('heading', { name: /Music/ })).toBeVisible()
    await drawer.getByRole('button', { name: long }).click()
    // Beside Record, a long name cut and Stop whole, and the page no wider for it.
    await expect(stop).toBeVisible()
    await expect(stop.locator('.music-stop-word')).toBeInViewport({ ratio: 1 })
    expect(await sideways()).toBeLessThanOrEqual(0)
    expect(await page.evaluate(() => window.innerWidth)).toBe(page.viewportSize()!.width)
    await drawer.getByRole('button', { name: 'Close', exact: false }).first().click()

    // Another page, inside the app: it plays on, and the bar has the Stop.
    await page.getByRole('link', { name: 'Desk', exact: true }).last().click()
    const bar = page.getByRole('region', { name: 'Playing bar' })
    await expect(bar.getByRole('button', { name: `Stop the music: ${long}` })).toBeVisible()
    expect(await sideways()).toBeLessThanOrEqual(0)

    // The kit: a fighter opens to the box a token's card has; a double press hits once, with an Undo.
    await bar.getByRole('button', { name: 'Pop up the table kit' }).click()
    const kit = page.getByRole('complementary', { name: 'Table kit' })
    await kit.locator('.kit-fighter', { hasText: 'ZZBravo' }).click()
    await kit.getByRole('textbox', { name: 'Damage or healing for ZZBravo' }).fill('2')
    await kit.getByRole('button', { name: 'Damage', exact: true }).dblclick()
    await expect.poll(() => hp(1)).toBe(5)
    await toast(page).filter({ hasText: 'Hit 1 for 2.' }).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(() => hp(1)).toBe(7)
    // One at the end of the round, out of the first three, brought down: out of the order, and back with Undo.
    await kit.getByRole('button', { name: 'Show all 4' }).click()
    await kit.locator('.kit-fighter', { hasText: 'ZZDelta' }).click()
    await kit.getByRole('textbox', { name: 'Damage or healing for ZZDelta' }).fill('5')
    await kit.getByRole('button', { name: 'Damage', exact: true }).click()
    await expect(kit.locator('.kit-fighter', { hasText: 'ZZDelta' })).toHaveCount(0)
    // (somebody else is hit on another device before the Undo: that hit stays)
    await toast(page).filter({ hasText: 'Hit 1 for 5.' }).waitFor()
    const mid = (await sess(page, s1.id)).lectern!
    await patchRecord(page, 'sessions', s1.id, { lectern: { ...mid, combat: { ...mid.combat, combatants: mid.combat.combatants.map((c) => (c.id === 'mC' ? { ...c, hp: 4 } : c)) } } })
    await toast(page).filter({ hasText: 'Hit 1 for 5.' }).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(() => hp(3)).toBe(1)
    expect(await hp(2)).toBe(4)
    await expect(kit.locator('.kit-fighter', { hasText: 'ZZDelta' })).toHaveCount(1)

    // Music from the kit; Stop on the bar is quiet everywhere.
    await expect(kit.locator('.kit-music').getByRole('button', { name: long })).toHaveClass(/primary/)
    if (device === 'phone') await expect(kit.locator('.kit-music').getByRole('button', { name: long })).toHaveCSS('min-height', '44px')
    await bar.getByRole('button', { name: `Stop the music: ${long}` }).click()
    await expect(page.locator('.music-stop')).toHaveCount(0)
    await expect(kit.locator('.kit-music').getByRole('button', { name: long })).not.toHaveClass(/primary/)
    await expect(kit.getByRole('link', { name: 'Show players…' })).toBeVisible()
    expect(pageErrors).toEqual([])
  } finally {
    await page.evaluate(() => {
      localStorage.setItem('lectern.view', 'panels')
      sessionStorage.removeItem('playingBar.kit')
    })
    await noLoop(page)
    await putBack(page, 'sessions', [[s1.id, was]])
  }
})

test('a Call of Cthulhu table reads its own words: no inspiration, no goblins; what somebody already has can still be taken back (JOURNEYS-34)', async ({ page, world, device, pageErrors }) => {
  const s1 = world.session(1)
  const varra = world.page('Varra Nine-Knuckles').id
  await open(page, `/w/${world.slug}`)
  const was = await sess(page, s1.id)
  const wasWorld = (await getRecord(page, 'worlds', world.id))!
  const campaign = (await getRecord(page, 'campaigns', (was as Row & { campaignId: string }).campaignId))!
  const wasVarra = (await getRecord(page, 'entities', varra))!
  const lectern = { ...(was.lectern as object), combat: { round: 0, combatants: [] } }
  await patchRecord(page, 'sessions', s1.id, { playedAt: undefined, startedAt: Date.now(), lectern })
  const look = async (view: string) => {
    await page.evaluate((v) => localStorage.setItem('lectern.view', v), view)
    await open(page, `/w/${world.slug}/s/${s1.id}/lectern`)
  }
  const wrap = async () => {
    await page.locator(device === 'phone' ? '.wrap-up-foot' : '.tonight-head').getByRole('button', { name: 'Wrap up' }).click()
    return page.getByRole('dialog', { name: 'Wrap up the night' })
  }
  try {
    // D&D first: it all stands.
    await look('tonight')
    await expect((await wrap()).getByRole('button', { name: /^Give .* inspiration$/ }).first()).toBeVisible()

    await patchRecord(page, 'campaigns', campaign.id, { system: 'Call of Cthulhu 7e' })
    await look('tonight')
    let box = await wrap()
    await expect(box.getByRole('textbox', { name: 'An award' })).toHaveAttribute('placeholder', /Luck/)
    await expect(box).not.toContainText(/inspiration/i)
    await look('panels')
    await expect(page.locator('#lectern-initiative').getByRole('textbox', { name: /^Add combatants/ })).toHaveAttribute('placeholder', /4 cultists/)
    await expect(page.locator('.inspiration-control')).toHaveCount(0)

    // One given while it was another game: that one, and only that one, is still there.
    await patchRecord(page, 'entities', varra, { inspiration: 1, campaignId: campaign.id })
    await look('tonight')
    box = await wrap()
    await expect(box.getByRole('button', { name: /^Take inspiration from/ })).toHaveCount(1)
    expect(pageErrors).toEqual([])
  } finally {
    await page.evaluate(() => localStorage.setItem('lectern.view', 'panels'))
    await putBack(page, 'sessions', [[s1.id, was]])
    await putBack(page, 'worlds', [[world.id, wasWorld]])
    await putBack(page, 'campaigns', [[campaign.id, campaign]])
    await putBack(page, 'entities', [[varra, wasVarra]])
  }
})
