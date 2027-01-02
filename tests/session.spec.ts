import { expect, go, here, open, test, type Page } from './fixtures'
import { readDatabase } from './lib/world'
import { getRecord, patchRecord, putBack } from './lib/records'
import { keyMark } from './lib/assembly'

/**
 * The GM's Session area (Prepare → Play → Wrap up), on a laptop and a phone: a session moves
 * through its stages and the next one comes up on the Desk; changing the scene at the Lectern
 * replaces the read-aloud text and who's here; Undo brings back a removed scene; and nothing typed
 * in the page editor is lost by leaving, while a new page left untouched leaves nothing behind.
 *
 * Each test puts back what it changed (straight in the database), since tests in one worker share
 * the world.
 */

const toast = (page: Page) => page.locator('.undo-toast')

/** “Start playing” on the session's strip opens the box with its two ticks; the box's own button starts. */
async function startFromStrip(page: Page) {
  await page.locator('.session-strip').getByRole('button', { name: 'Start playing' }).click()
  const box = page.getByRole('dialog', { name: /^Start playing #/ })
  await expect(box.getByText('Record', { exact: true })).toBeVisible()
  await box.getByRole('button', { name: 'Start playing' }).click()
  await expect(box).toHaveCount(0)
}

test('a session moves Prepare → Play → Wrap up, then the next one is up on the Desk', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  const s2 = world.session(2)
  await open(page, `${w}/s/${s1.id}?tab=prep`)
  const before = await getRecord(page, 'sessions', s1.id)
  const before2 = await getRecord(page, 'sessions', s2.id)
  const worldBefore = await getRecord(page, 'worlds', world.id)
  const clueRows = (row: Awaited<ReturnType<typeof getRecord>>) => (row?.prep as { clues?: { text: string; done: boolean }[] } | undefined)?.clues ?? []
  const clues = (row: Awaited<ReturnType<typeof getRecord>>) => clueRows(row).map((c) => c.text)
  try {
    const strip = page.locator('.session-strip')
    await expect(strip.locator('[data-stage]')).toHaveAttribute('data-stage', 'preparing')
    // Nothing starts until the box's own button is pressed.
    await strip.getByRole('button', { name: 'Start playing' }).click()
    await expect(page.getByRole('dialog', { name: /^Start playing #1/ })).toBeVisible()
    expect((await getRecord(page, 'sessions', s1.id))?.startedAt ?? null).toBeNull()
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
    await startFromStrip(page)

    await expect.poll(() => here(page)).toBe(`${w}/s/${s1.id}/lectern`)
    await expect(page.getByRole('heading', { name: /Play: the Lectern/ })).toBeVisible()
    await expect(page.locator('.lectern-strip [data-stage]')).toHaveAttribute('data-stage', 'playing')
    // On a phone “Wrap up” sits at the foot of the page, away from a thumb.
    await page.getByRole('button', { name: 'Wrap up' }).click()
    await page.getByRole('dialog', { name: 'Wrap up the night' }).getByRole('button', { name: 'The whole checklist' }).click()
    await expect.poll(() => here(page)).toBe(`${w}/s/${s1.id}?end=1`)
    await expect(page.locator('.session-strip [data-stage]')).toHaveAttribute('data-stage', 'playing')
    await page.getByRole('button', { name: 'Mark as played' }).first().click()
    await expect(toast(page)).toContainText('#1 marked played')
    await expect(page.locator('.session-strip [data-stage]')).toHaveAttribute('data-stage', 'played')
    await expect(page.locator('#finish')).toContainText(`Next up: #2 ${s2.title}`)
    // #2 was already written: the clues nobody found in #1 are added to its plan, marked where they came from.
    const carried = clues(await getRecord(page, 'sessions', s2.id)).filter((t) => t.endsWith('(from #1)'))
    expect(carried.length).toBeGreaterThan(0)
    expect(carried.length).toBe(clueRows(before).filter((c) => !c.done && c.text.trim()).length)
    expect(clues(await getRecord(page, 'sessions', s2.id)).length).toBe(clues(before2).length + carried.length)
    // #2's Prepare says what came, with its card.
    await open(page, `${w}/s/${s2.id}?tab=prep`)
    await expect(page.locator('.carry-card')).toContainText(`Brought from #1`)

    await open(page, w)
    const card = page.locator('.next-sessions')
    await expect(card).toContainText(`#2 ${s2.title}`)
    await expect(card.locator('[data-stage]').first()).not.toHaveAttribute('data-stage', 'played')
  } finally {
    await putBack(page, 'sessions', [
      [s1.id, before],
      [s2.id, before2],
    ])
    await putBack(page, 'worlds', [[world.id, worldBefore]])
  }
})

test('“Start playing” can be taken back, and a session whose date went by asks instead of turning Played', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await open(page, `${w}/s/${s1.id}?tab=prep`)
  const before = await getRecord(page, 'sessions', s1.id)
  const before2 = await getRecord(page, 'sessions', world.session(2).id)
  try {
    // A press by mistake: the note at the bottom takes it back, on the Lectern it opened.
    await startFromStrip(page)
    await expect(toast(page)).toContainText('#1')
    await toast(page).getByRole('button', { name: 'Not started after all' }).click()
    await expect.poll(async () => (await getRecord(page, 'sessions', s1.id))?.startedAt ?? null).toBeNull()

    // Started again, Session details keeps the same way back for later.
    await patchRecord(page, 'sessions', s1.id, { startedAt: Date.now() })
    await open(page, `${w}/s/${s1.id}?tab=prep`)
    await page.locator('#details').getByRole('button', { name: 'Not started after all' }).click()
    await expect(page.locator('.session-strip [data-stage]')).toHaveAttribute('data-stage', 'preparing')

    // A date in the past doesn't make it Played: the strip says when it was due, and the Desk asks.
    await patchRecord(page, 'sessions', s1.id, { date: '2020-01-04' })
    await open(page, `${w}/s/${s1.id}?tab=prep`)
    await expect(page.locator('.session-strip [data-stage]')).toHaveAttribute('data-stage', 'preparing')
    await expect(page.locator('.session-strip')).not.toContainText('played')
    await open(page, w)
    const needs = page.locator('.needs-you')
    await expect(needs).toContainText('Did you play it?')
    await expect(needs.getByRole('button', { name: 'Yes, mark as played' })).toBeVisible()
    await expect(needs.getByRole('button', { name: 'Pick a new date' })).toBeVisible()

    // "Yes" by mistake: Undo puts the question back, and the session isn't left "being played".
    await needs.getByRole('button', { name: 'Yes, mark as played' }).click()
    await expect(toast(page)).toContainText('#1 marked played')
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect(needs).toContainText('Did you play it?')
    const after = await getRecord(page, 'sessions', s1.id)
    expect(after?.startedAt ?? null).toBeNull()
    expect(after?.playedAt ?? null).toBeNull()
    expect((await getRecord(page, 'sessions', world.session(2).id))?.prep).toEqual(before2?.prep)
  } finally {
    await putBack(page, 'sessions', [
      [s1.id, before],
      [world.session(2).id, before2],
    ])
  }
})

test('typing the recap does not mark a session played; "Not played yet" takes the mark back, with Undo', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await open(page, `${w}/s/${s1.id}?tab=prep`)
  const before = await getRecord(page, 'sessions', s1.id)
  // Marking #1 played adds its leftovers to #2's plan, so #2 is put back too.
  const before2 = await getRecord(page, 'sessions', world.session(2).id)
  try {
    await startFromStrip(page)
    await expect.poll(() => here(page)).toBe(`${w}/s/${s1.id}/lectern`)
    await open(page, `${w}/s/${s1.id}?end=1`)

    // One typed letter in the recap leaves it Playing, with "Mark as played" still to press.
    // The recap is written in the formatted editor, like a page.
    await page.locator('#recap .ProseMirror').click()
    await page.keyboard.type('The company mustered.')
    await expect.poll(async () => (await getRecord(page, 'sessions', s1.id))?.recap).toBe('The company mustered.')
    await expect(page.locator('.session-strip [data-stage]')).toHaveAttribute('data-stage', 'playing')
    await page.getByRole('button', { name: 'Mark as played' }).first().click()
    await expect(toast(page)).toContainText('#1 marked played')
    await expect(page.locator('.session-strip [data-stage]')).toHaveAttribute('data-stage', 'played')
    await expect(page.locator('#finish')).toContainText(`Next up: #2 ${world.session(2).title}`)

    // "Not played yet" works even with a recap, and Undo marks it played again.
    await page.locator('#finish').getByRole('button', { name: 'Not played yet' }).click()
    await expect(page.locator('.session-strip [data-stage]')).toHaveAttribute('data-stage', 'playing')
    await expect(toast(page)).toContainText('not played yet')
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect(page.locator('.session-strip [data-stage]')).toHaveAttribute('data-stage', 'played')
  } finally {
    await putBack(page, 'sessions', [
      [s1.id, before],
      [world.session(2).id, before2],
    ])
  }
})

test('changing the scene at the Lectern replaces the read-aloud text and who’s here, with Undo', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  const before = await (async () => {
    await open(page, `${w}/s/${s1.id}/lectern`)
    return getRecord(page, 'sessions', s1.id)
  })()
  try {
    const scene = page.locator('#lectern-scene')
    const present = page.locator('#lectern-present')
    // On a phone In this scene starts folded.
    const unfold = present.getByRole('button', { name: /^Open In this scene/ })
    if (await unfold.count()) await unfold.click()
    const text = scene.getByRole('textbox', { name: 'Read-aloud text' })
    await text.fill('The old room, read aloud.')
    await expect(present).toContainText('Ilse Marrow')

    // A place this session has no scene planned at, so nothing planned comes with it (the database's order varies from run to run).
    const plannedAt = new Set(((before!.prep as { scenes?: { placeId?: string }[] } | undefined)?.scenes ?? []).map((x) => x.placeId))
    const elsewhere = world.dump.entities.find((e) => e.type === 'location' && e.name !== 'Lantern Hill' && !e.template && !plannedAt.has(String(e.id)))!
    await scene.getByLabel('Where is the party?').selectOption(elsewhere.id)
    await expect(text).toHaveValue('')
    await expect(present).not.toContainText('Ilse Marrow')

    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect(text).toHaveValue('The old room, read aloud.')
    await expect(present).toContainText('Ilse Marrow')

    // "Next scene" goes through the planned scenes in order.
    await scene.getByRole('button', { name: 'First scene' }).click()
    // The example's scenes carry scene cards: each brings its own read-aloud text and people.
    await expect(scene.locator('h2')).toContainText('Scene 1 of')
    await expect(text).toHaveValue(/^The handbell on Lantern Hill/)
    await expect(present).toContainText('Ilse Marrow')
    await scene.getByRole('button', { name: 'Next scene' }).click()
    await expect(scene.locator('h2')).toContainText('Scene 2 of')
    await expect(text).toHaveValue(/^The Last Candle is a long, low room/)
    await expect(present).toContainText('Mother Hennet')
  } finally {
    await putBack(page, 'sessions', [[s1.id, before]])
  }
})

test('starting a scene that reveals a page asks first, and Undo takes all of it back', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  const secret = world.dump.entities.find((e) => e.type === 'npc' && e.visibility === 'gm' && !e.template && !(e as { revealedTo?: string[] }).revealedTo?.length)!
  const newcomer = world.dump.entities.find((e) => e.type === 'npc' && e.id !== secret.id && !e.template && !s1.entityIds.includes(e.id))!
  await open(page, `${w}/s/${s1.id}/lectern`)
  const before = await getRecord(page, 'sessions', s1.id)
  const pageBefore = await getRecord(page, 'entities', secret.id)
  const worldBefore = await getRecord(page, 'worlds', world.id)
  type Prep = { scenes: Record<string, unknown>[]; encounters: unknown[] }
  type Lect = { combat?: { combatants: unknown[] } }
  const prep = before!.prep as Prep
  // The first planned scene brings a fight, someone new, reveals a GM-only page and shows it.
  await putBack(page, 'sessions', [
    [
      s1.id,
      {
        ...before!,
        startedAt: undefined,
        prep: {
          ...prep,
          encounters: [...prep.encounters, { id: 'test-fight', name: 'Test fight', notes: '', foes: [{ id: 'f1', name: 'Test goblin', count: 2, side: 'foe' }] }],
          scenes: prep.scenes.map((x, i) => (i === 0 ? { ...x, done: false, encounterId: 'test-fight', presentIds: [newcomer.id], revealIds: [secret.id], show: { kind: 'page', entityId: secret.id } } : x)),
        },
      },
    ],
  ])
  try {
    await open(page, `${w}/s/${s1.id}/lectern`)
    const scene = page.locator('#lectern-scene')
    const fighters = ((before!.lectern as Lect | undefined)?.combat?.combatants ?? []).length

    // The same review as on the page: what players get, and Cancel changes nothing.
    await scene.getByRole('button', { name: 'First scene' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText(`Starting this scene reveals “${secret.name}” to players`)
    await expect(dialog).toContainText('Players will see')
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(scene.locator('h2')).not.toContainText('Scene 1 of')
    expect((await getRecord(page, 'entities', secret.id))?.visibility).toBe('gm')

    await scene.getByRole('button', { name: 'First scene' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Start the scene' }).click()
    await expect(scene.locator('h2')).toContainText('Scene 1 of')
    await expect.poll(async () => (await getRecord(page, 'entities', secret.id))?.visibility).toBe('players')
    const started = (await getRecord(page, 'sessions', s1.id))!
    expect(((started.lectern as Lect).combat?.combatants ?? []).length).toBe(fighters + 2)
    expect(started.entityIds).toContain(newcomer.id)
    expect(started.startedAt).toBeTruthy()
    expect(((await getRecord(page, 'worlds', world.id)) as { showing?: { entityId?: string } }).showing?.entityId).toBe(secret.id)

    // Undo: the page is hidden again, off players' screens, and the fight, the newcomer and the start time are gone.
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await getRecord(page, 'entities', secret.id))?.visibility).toBe('gm')
    await expect.poll(async () => ((await getRecord(page, 'worlds', world.id)) as { showing?: { id?: string } | null }).showing?.id ?? null).toBe(
      (worldBefore as { showing?: { id?: string } | null }).showing?.id ?? null,
    )
    const undone = (await getRecord(page, 'sessions', s1.id))!
    expect(((undone.lectern as Lect).combat?.combatants ?? []).length).toBe(fighters)
    expect(undone.entityIds).not.toContain(newcomer.id)
    expect(undone.startedAt).toBeFalsy()
    await expect(scene.locator('h2')).not.toContainText('Scene 1 of')
  } finally {
    await putBack(page, 'sessions', [[s1.id, before]])
    await putBack(page, 'entities', [[secret.id, pageBefore]])
    await putBack(page, 'worlds', [[world.id, worldBefore]])
  }
})

test('Undo brings back a scene removed on Prepare, in its place', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await open(page, `${w}/s/${s1.id}?tab=prep`)
  const before = await getRecord(page, 'sessions', s1.id)
  try {
    const first = page.getByRole('textbox', { name: 'Scene 1', exact: true })
    const was = await first.inputValue()
    expect(was).not.toBe('')
    await page.getByRole('button', { name: 'Remove scene 1', exact: true }).click()
    await expect(first).not.toHaveValue(was)
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect(first).toHaveValue(was)
  } finally {
    await putBack(page, 'sessions', [[s1.id, before]])
  }
})

test('the GM’s own ideas on Prepare are saved with the session and go to Claude with the prep request', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await open(page, `${w}/s/${s1.id}?tab=prep`)
  const before = await getRecord(page, 'sessions', s1.id)
  try {
    const heading = page.getByRole('textbox', { name: 'Where the party is heading next' })
    const ideas = page.getByRole('textbox', { name: 'Your ideas for this session' })
    await heading.scrollIntoViewIfNeeded()
    await heading.fill('North to the Glass Barrow')
    await ideas.fill('A rival crew wants the same relic\nThe ferryman lied about the bell')
    await expect
      .poll(async () => ((await getRecord(page, 'sessions', s1.id))?.prep as { heading?: string; ideas?: string } | undefined)?.ideas)
      .toBe('A rival crew wants the same relic\nThe ferryman lied about the bell')
    expect(((await getRecord(page, 'sessions', s1.id))?.prep as { heading?: string }).heading).toBe('North to the Glass Barrow')

    // Still there after leaving and coming back.
    await open(page, w)
    await open(page, `${w}/s/${s1.id}?tab=prep`)
    await expect(heading).toHaveValue('North to the Glass Barrow')

    // “Copy” (and Open in Claude or ChatGPT) carries them, as the GM’s plan.
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin })
    await page.evaluate(() => navigator.clipboard.writeText(''))
    await page.locator('.prep-helper').getByRole('button', { name: 'Copy', exact: true }).click()
    await expect(page.locator('.prep-helper')).toContainText('Paste it into Claude, ChatGPT or another AI chat')
    const copied = await page.evaluate(() => navigator.clipboard.readText())
    expect(copied).toContain('Where I want the party heading next:\nNorth to the Glass Barrow')
    expect(copied).toContain('My own ideas for this session')
    expect(copied).toContain('The ferryman lied about the bell')
  } finally {
    await putBack(page, 'sessions', [[s1.id, before]])
  }
})

test('nothing typed in the page editor is lost by leaving, and an untouched new page leaves nothing', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const npc = world.page('Ilse Marrow')
  await open(page, `${w}/p/${world.pageSlug('Ilse Marrow')}?edit=1`)
  const original = await getRecord(page, 'entities', npc.id)
  const made: string[] = []
  try {
    // Typed, then away by a link or Back: saved, with Undo.
    await page.getByPlaceholder('One line shown in lists and on map pins').fill('Typed and never saved')
    await go(page, `${w}/maps`)
    await expect(toast(page)).toContainText('Saved your changes to “Ilse Marrow”')
    await expect.poll(async () => (await getRecord(page, 'entities', npc.id))?.summary).toBe('Typed and never saved')
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await getRecord(page, 'entities', npc.id))?.summary).toBe(original?.summary)

    // A new page is only added once there's something in it.
    const count = async () => (await readDatabase(page)).entities.length
    const pages = await count()
    const newNpc = async () => {
      await open(page, `${w}/npcs`)
      await page.getByRole('button', { name: /^\+ New NPC/ }).first().click()
      const blank = page.getByRole('menuitem', { name: 'Blank page' })
      if (await blank.isVisible()) await blank.click()
      await expect.poll(() => here(page)).toMatch(/\?edit=1&new=1$/)
      return page.getByPlaceholder('Name this npc')
    }
    await expect(await newNpc()).toBeVisible()
    expect(await count()).toBe(pages)
    await go(page, `${w}/maps`)
    expect(await count()).toBe(pages)

    // Cancel takes it back too (and ?new=1 still works).
    await newNpc()
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect.poll(() => here(page)).toBe(`${w}/npcs`)
    expect(await count()).toBe(pages)

    // Written in and left: kept.
    await (await newNpc()).fill('Session test NPC')
    const id = here(page).match(/\/p\/([^?]+)/)![1]
    made.push(id)
    await go(page, `${w}/maps`)
    await expect(toast(page)).toContainText('Saved your changes to “Session test NPC”')
    await expect.poll(count).toBe(pages + 1)
  } finally {
    await putBack(page, 'entities', [[npc.id, original], ...made.map((id): [string, null] => [id, null])])
  }
})

test('a fight runs from one-line fighters: quick HP, Defeated folds into Down, conditions count down', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await open(page, `${w}/s/${s1.id}/lectern`)
  const before = await getRecord(page, 'sessions', s1.id)
  try {
    const panel = page.locator('#lectern-initiative')
    await panel.getByRole('button', { name: /Add the party/ }).click()
    const rows = panel.locator('.combatant')
    await expect(rows.first()).toBeVisible()
    const count = await rows.count()
    expect(count).toBeGreaterThan(1)
    // Each fighter is one line; the details are closed until the name is tapped.
    await expect(panel.locator('.fighter-details')).toHaveCount(0)

    // Quick damage right on the line.
    const first = rows.first()
    const hp = first.locator('.hp-compact')
    const name = (await first.locator('.combatant-name').first().textContent())!.replace(/^▶\s*/, '').trim()
    const was = await hp.textContent()
    await first.getByRole('button', { name: /Damage .* by 5/ }).click()
    await expect(hp).not.toHaveText(was!)

    // A condition with a number counts down at the end of their turn and says when it runs out.
    await first.getByRole('button', { name: new RegExp(name) }).first().click()
    await first.getByLabel(/Add a condition to/).selectOption('__custom')
    await first.getByLabel(/Condition for/).fill('Burning 1')
    await first.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(first.locator('.tag', { hasText: 'Burning · 1 round' })).toBeVisible()
    await panel.getByRole('button', { name: 'Start the fight ▶' }).click()
    await panel.getByRole('button', { name: 'Next turn ▶' }).click()
    await expect(toast(page)).toContainText('Burning')
    await expect(panel.locator('.tag', { hasText: 'Burning' })).toHaveCount(0)

    if (process.env.SHOTS_DIR) await panel.screenshot({ path: `${process.env.SHOTS_DIR}/fighters.png` })

    // Defeated: the fighter leaves the order for a folded Down list, and can come back.
    await first.getByRole('button', { name: 'Defeated' }).click()
    await expect(toast(page)).toContainText('is down')
    await expect(rows).toHaveCount(count - 1)
    await panel.getByText(/Down \(1\)/).click()
    await panel.getByRole('button', { name: 'Back in' }).click()
    await expect(rows).toHaveCount(count)
  } finally {
    await putBack(page, 'sessions', [[s1.id, before]])
  }
})

test('on the Lectern: Wrap up sits at the foot on a phone, Record opens the consent note, the Strong start stays', async ({ page, world, device }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await open(page, `${w}/s/${s1.id}/lectern`)
  const before = await getRecord(page, 'sessions', s1.id)
  try {
    // The example's first scene card reads out the Strong start itself (and the Lectern doesn't show
    // the same text twice), so its read-aloud is left out here to see the folded Strong start.
    const prep = before!.prep as { scenes: Record<string, unknown>[] }
    await patchRecord(page, 'sessions', s1.id, {
      startedAt: Date.now() - 1000,
      prep: { ...prep, scenes: prep.scenes.map((x, i) => (i === 0 ? { ...x, readAloud: undefined } : x)) },
    })
    await open(page, `${w}/s/${s1.id}/lectern`)
    const top = page.locator('.lectern-strip .wrap-up-top')
    const foot = page.locator('.wrap-up-foot')
    if (device === 'phone') {
      await expect(top).toBeHidden()
      await expect(foot.getByRole('button', { name: 'Wrap up' })).toBeVisible()
      // The scene comes before the quick note, and Who's here starts folded.
      const scene = await page.locator('#lectern-scene').boundingBox()
      const note = await page.locator('.quick-note').boundingBox()
      expect(scene!.y).toBeLessThan(note!.y)
    } else {
      await expect(top).toBeVisible()
      await expect(foot).toBeHidden()
    }

    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/lectern-${device}.png` })

    // The Record chip opens the Recording panel with its reminder to ask everyone first.
    await page.locator('.record-chip').click()
    await expect(page.locator('#lectern-recording')).toContainText('Ask everyone at the table before you record')

    // After “First scene” the Strong start is still there, folded, until scene 2.
    const scene = page.locator('#lectern-scene')
    await scene.getByRole('button', { name: 'First scene' }).click()
    await expect(scene.locator('h2')).toContainText('Scene 1 of')
    await expect(scene.locator('details.strong-start')).toBeVisible()
    await scene.getByRole('button', { name: 'Next scene' }).click()
    await expect(scene.locator('details.strong-start')).toHaveCount(0)
  } finally {
    await putBack(page, 'sessions', [[s1.id, before]])
  }
})

test('the Lectern’s party leaves out a dead character, with a way to show them', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  const pcs = world.dump.entities.filter((e) => {
    const x = e as { status?: string; campaignId?: string }
    return e.type === 'pc' && !e.template && (x.status ?? 'alive') === 'alive' && (!x.campaignId || x.campaignId === s1.campaignId)
  })
  const dead = pcs[0]
  await open(page, `${w}/s/${s1.id}/lectern`)
  const before = await getRecord(page, 'entities', dead.id)
  try {
    await patchRecord(page, 'entities', dead.id, { status: 'dead', statusKnown: true })
    await open(page, `${w}/s/${s1.id}/lectern`)
    const party = page.locator('#lectern-party')
    // Wait for the panel itself: it may be folded (another test can leave it so), and checking for the unfold button before it's drawn would miss it.
    await expect(party.getByRole('heading', { name: /The party/ })).toBeVisible()
    const unfold = party.getByRole('button', { name: /^Open The party/ })
    if (await unfold.count()) await unfold.click()
    const rows = party.locator('tbody tr')
    await expect(rows.first()).toBeVisible()
    await expect(party.locator('tbody')).not.toContainText(dead.name)
    const show = party.getByRole('button', { name: `Show 1 not playing (${dead.name}, dead)` })
    await show.click()
    await expect(party.locator('tbody')).toContainText(dead.name)
    await party.getByRole('button', { name: 'Hide the 1 not playing' }).click()
    await expect(party.locator('tbody')).not.toContainText(dead.name)
    // The character's page still has them, as ever.
    await open(page, `${w}/p/${world.pageSlug(dead.name)}`)
    await expect(page.locator('h1')).toContainText(dead.name)
  } finally {
    await putBack(page, 'entities', [[dead.id, before]])
  }
})

test('Show players at the Lectern: tabs, a picture search, what’s up with Stop, and boards in their own tab', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await open(page, `${w}/s/${s1.id}/lectern`)
  const before = await getRecord(page, 'worlds', world.id)
  try {
    const panel = page.locator('#lectern-show')
    const unfold = panel.getByRole('button', { name: /^Open Show players/ })
    if (await unfold.count()) await unfold.click()
    await expect(panel.getByRole('status').first()).toHaveText('Nothing on screen')
    await expect(panel.getByRole('link', { name: 'Open the table screen', exact: true })).toBeVisible()
    // What to show waits behind one button, so the panel is the curtain and what's up.
    await expect(panel.getByRole('tablist', { name: 'What to show' })).toHaveCount(0)
    await panel.getByRole('button', { name: /^Show something/ }).click()
    const tabs = panel.getByRole('tablist', { name: 'What to show' })
    await expect(tabs.getByRole('tab', { name: 'Pictures' })).toHaveAttribute('aria-selected', 'true')
    // A few pictures to start with, the rest a tap away.
    const thumbs = panel.locator('.show-pics').last().locator('.show-thumb')
    expect(await thumbs.count()).toBeLessThanOrEqual(8)
    const showAll = panel.getByRole('button', { name: /^Show all \d+$/ })
    if (await showAll.count()) {
      const n = await thumbs.count()
      await showAll.click()
      expect(await thumbs.count()).toBeGreaterThan(n)
    }
    // Searching finds a picture by the page it belongs to. (One players can see, so it goes up at once:
    // a hidden page's picture asks what to call it first, see table-trust.spec.ts.)
    const person = world.dump.entities.find((e) => (e as { imageId?: string }).imageId && e.type === 'npc' && e.visibility === 'players' && !e.template)!
    await panel.getByRole('searchbox', { name: 'Find a picture' }).fill(person.name)
    await panel.locator('.show-pics .show-thumb', { hasText: person.name }).first().click()
    // A slip of the finger: the note's Undo takes it off screens and out of Handouts again.
    await expect(toast(page)).toContainText('is ready to show')
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await getRecord(page, 'worlds', world.id))!.showing ?? null).toBeNull()
    expect(((await getRecord(page, 'worlds', world.id))!.handouts as unknown[] | undefined)?.length ?? 0).toBe((before!.handouts as unknown[] | undefined)?.length ?? 0)
    await panel.locator('.show-pics .show-thumb', { hasText: person.name }).first().click()
    // What's up sits at the top with Stop.
    const now = panel.locator('.now-showing')
    await expect(now).toContainText(person.name)
    await expect(panel.locator('.show-live')).toHaveText('Ready to show')
    await now.getByRole('button', { name: 'Stop' }).click()
    await expect(now).toHaveCount(0)
    await expect.poll(async () => (await getRecord(page, 'worlds', world.id))!.showing ?? null).toBeNull()
    await expect(toast(page)).toContainText('Players’ screens are clear.')
    // Boards have a tab of their own.
    await tabs.getByRole('tab', { name: 'Spreads' }).click()
    await expect(panel.getByRole('button', { name: '+ New spread' })).toBeVisible()
    await expect(panel.locator('.show-pics')).toHaveCount(0)
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('one Table screen (13c): “Usable with a touchscreen” beside it at Show players is remembered on the device and opens the touchscreen one, unticked the TV one; never in a worldbuilding world', async ({ page, world, device }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await open(page, `${w}/s/${s1.id}/lectern`)
  const before = await getRecord(page, 'worlds', world.id)
  try {
    const panel = page.locator('#lectern-show')
    const unfold = panel.getByRole('button', { name: /^Open Show players/ })
    if (await unfold.count()) await unfold.click()
    const head = panel.locator('.table-screen-pick')
    const button = head.getByRole('link', { name: /table screen/i })
    const tick = head.getByRole('checkbox', { name: 'Usable with a touchscreen' })
    // One button and its tick, nothing else that opens a screen.
    await expect(button).toHaveCount(1)
    await expect(panel.getByRole('link', { name: /master screen/i })).toHaveCount(0)
    await expect(tick).not.toBeChecked()
    await expect(button).toHaveAttribute('href', `/screen/${world.slug}`)
    // Unticked: the TV's table screen, in a new tab.
    let [win] = await Promise.all([page.context().waitForEvent('page'), button.click()])
    await expect.poll(() => new URL(win.url()).pathname).toBe(`/screen/${world.slug}`)
    await win.close()
    // Ticked: the touchscreen one at its own address, in a window of its own, with nothing of this tab.
    await tick.check()
    await expect(button).toHaveAttribute('href', `/master/${world.slug}`)
    await expect(button).toHaveAccessibleName('Open the table screen, usable with a touchscreen')
    ;[win] = await Promise.all([page.context().waitForEvent('page'), button.click()])
    await expect.poll(() => new URL(win.url()).pathname).toBe(`/master/${world.slug}`)
    expect(await win.evaluate(() => window.opener)).toBeNull()
    await expect(win).toHaveTitle(/^Table screen · usable with a touchscreen · /)
    await win.close()
    await expect.poll(() => here(page)).toBe(`${w}/s/${s1.id}/lectern`)
    // Remembered on this device: after a reload, and in the Toolbox's one Table screen.
    await page.reload()
    if (await unfold.count()) await unfold.click()
    await expect(tick).toBeChecked()
    await expect(button).toHaveAttribute('href', `/master/${world.slug}`)
    expect(await page.evaluate(() => localStorage.getItem('atlas.tableTouch'))).toBe('1')
    await go(page, `${w}/more`)
    await expect(page.locator('.toolbox-open[data-id="screen"]')).toHaveAttribute('href', `/master/${world.slug}`)
    await expect(page.locator('[data-id="master"], .toolbox-card[data-screen="master"]')).toHaveCount(0)
    // Unticked again: back to the TV's, here and in the Toolbox.
    await go(page, `${w}/s/${s1.id}/lectern`)
    if (await unfold.count()) await unfold.click()
    await tick.uncheck()
    await expect(button).toHaveAttribute('href', `/screen/${world.slug}`)
    expect(await page.evaluate(() => localStorage.getItem('atlas.tableTouch'))).toBeNull()
    await go(page, `${w}/more`)
    await expect(page.locator('.toolbox-open[data-id="screen"]')).toHaveAttribute('href', `/screen/${world.slug}`)

    // A worldbuilding world (game tools hidden), with the tick on for this device and something shown:
    // the strip's Table screen is the TV's and has no tick, and the Toolbox has no Table screen.
    await page.evaluate(() => localStorage.setItem('atlas.tableTouch', '1'))
    await patchRecord(page, 'worlds', world.id, { hideGame: true, showing: { id: 'test-shown', kind: 'text', title: 'A note', text: 'Hello', at: Date.now() } })
    await open(page, `${w}/more`)
    const banner = page.locator('.showing-banner')
    await expect(banner).toContainText('A note')
    // (on a phone the bar is one line, and the table screen is in Show players: SESSION-24)
    if (device === 'phone') await expect(banner.getByRole('link')).toHaveCount(0)
    else await expect(banner.getByRole('link', { name: /table screen/i })).toHaveAttribute('href', `/screen/${world.slug}`)
    await expect(page.getByText('Usable with a touchscreen')).toHaveCount(0)
    await expect(page.locator('[data-id="screen"], .toolbox-card[data-screen="screen"]')).toHaveCount(0)
  } finally {
    await page.evaluate(() => localStorage.removeItem('atlas.tableTouch'))
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('AssemblyAI’s copies go once nothing waits on them, “not found” counts only for the key that sent them, and they go with the session', async ({ page, world, device }) => {
  test.skip(device === 'phone', 'not about the screen')
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await open(page, w)
  const copy = await getRecord(page, 'sessions', s1.id)
  const id = 'assembly-clean-up'
  const hour = 60 * 60_000
  const now = Date.now()
  const mine = keyMark('key-a')
  // Jobs this device sent, as the app notes them.
  const left = [
    { id: 'job-waiting', at: now - 2 * hour, key: mine, world: world.id },
    { id: 'job-done', at: now, key: mine, world: world.id, done: true },
    { id: 'job-young', at: now, key: mine, world: world.id },
    { id: 'job-old', at: now - 2 * hour, key: mine, world: world.id },
    { id: 'job-away', at: now - 2 * hour, key: mine, world: 'a-world-not-here' },
    { id: 'job-away-long', at: now - 31 * 24 * hour, key: mine, world: 'a-world-not-here' },
    { id: 'job-other-key', at: now - 2 * hour, key: keyMark('key-b'), world: world.id, done: true },
    { id: 'job-missing', at: now, key: mine, world: world.id, done: true },
    { id: 'job-fails', at: now, key: mine, world: world.id, done: true },
  ]
  const deleted: string[] = []
  const keys = new Set<string>()
  await page.route('https://api.assemblyai.com/**', (route) => {
    const job = decodeURIComponent(new URL(route.request().url()).pathname.split('/').pop() ?? '')
    if (route.request().method() !== 'DELETE') return route.fulfill({ status: 500, body: '{}' })
    deleted.push(job)
    keys.add(route.request().headers().authorization ?? '')
    return route.fulfill({ status: job === 'job-missing' || job === 'job-other-key' ? 404 : job === 'job-fails' ? 500 : 200, contentType: 'application/json', body: '{}' })
  })
  const noted = () => page.evaluate(() => (JSON.parse(localStorage.getItem('codex.assemblyLeft') ?? '[]') as { id: string }[]).map((j) => j.id).sort())
  try {
    // A session whose cloud transcript AssemblyAI is still making (the audio is on another device).
    await putBack(page, 'sessions', [
      [
        id,
        {
          ...copy!,
          id,
          number: 98,
          title: 'Clean-up test',
          recordings: [{ assetId: 'rec-elsewhere', startedAt: now, bookmarks: [], transcript: { engine: 'cloud', lines: [], pending: { jobId: 'job-waiting' }, createdAt: now } }],
        },
      ],
    ])
    await page.evaluate((left) => {
      localStorage.setItem('codex.ai', JSON.stringify({ ...JSON.parse(localStorage.getItem('codex.ai') ?? '{}'), assemblyKey: 'key-a', keepAtAssembly: false }))
      localStorage.setItem('codex.assemblyLeft', JSON.stringify(left))
    }, left)

    // Opening its recordings tries again: what's finished with, or left over in a world on this device.
    await open(page, `${w}/s/${id}?tab=notes`)
    await expect.poll(() => [...new Set(deleted)].sort()).toEqual(['job-away-long', 'job-done', 'job-fails', 'job-missing', 'job-old', 'job-other-key'])
    expect([...keys]).toEqual(['key-a'])
    // Kept: the one still being made, one only just sent, one whose world is elsewhere, the failed delete, and another key's
    // (this key not finding it doesn't mean it's gone).
    await expect.poll(noted).toEqual(['job-away', 'job-fails', 'job-other-key', 'job-waiting', 'job-young'])
    // Next time: the failed delete is tried again, but another key's job isn't tried with this key again.
    await open(page, `${w}/s/${id}?tab=notes`)
    await expect.poll(() => deleted.filter((j) => j === 'job-fails').length).toBe(2)
    expect(deleted.filter((j) => j === 'job-other-key')).toHaveLength(1)

    // Deleting the session deletes the copy it was waiting on, and the bin's copy no longer waits on it.
    await open(page, `${w}/s/${id}?tab=prep`)
    // It asks first, in the app's own dialog, and says the transcript still being made would be stopped.
    // Nothing is stopped until the GM says yes.
    await page.getByRole('button', { name: 'Delete session' }).click()
    const ask = page.getByRole('dialog', { name: /^Delete session #98/ })
    await expect(ask).toContainText('1 recording')
    await expect(ask).toContainText('A transcript still being made is stopped, and would need making again.')
    expect(deleted).not.toContain('job-waiting')
    await ask.getByRole('button', { name: 'Delete session' }).click()
    await expect.poll(() => deleted.includes('job-waiting')).toBe(true)
    await expect.poll(noted).not.toContain('job-waiting')
    // The bin is written just after the job is stopped: wait for it.
    const binned = () => page.evaluate(
      (id) =>
        new Promise<unknown[]>((resolve) => {
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onsuccess = () => {
            const get = req.result.transaction('bin').objectStore('bin').getAll()
            get.onsuccess = () => {
              req.result.close()
              const rows = (get.result as { rows: { table: string; rows: { id: string; recordings: unknown[] }[] }[] }[]).flatMap((b) => b.rows.filter((r) => r.table === 'sessions').flatMap((r) => r.rows))
              resolve(rows.filter((r) => r.id === id).flatMap((r) => r.recordings))
            }
          }
        }),
      id,
    )
    await expect.poll(binned).toEqual([expect.not.objectContaining({ transcript: expect.anything() })])
  } finally {
    await putBack(page, 'sessions', [[id, null]])
    await page.evaluate((id) => {
      localStorage.removeItem('codex.assemblyLeft')
      const ai = JSON.parse(localStorage.getItem('codex.ai') ?? '{}')
      delete ai.assemblyKey
      localStorage.setItem('codex.ai', JSON.stringify(ai))
      return new Promise<void>((resolve) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onsuccess = () => {
          const tx = req.result.transaction('bin', 'readwrite')
          const store = tx.objectStore('bin')
          const all = store.getAll()
          all.onsuccess = () => {
            for (const b of all.result as { id: string; rows: { table: string; rows: { id: string }[] }[] }[]) if (b.rows.some((r) => r.rows.some((x) => x.id === id))) store.delete(b.id)
          }
          tx.oncomplete = () => {
            req.result.close()
            resolve()
          }
        }
      })
    }, id)
  }
})

test('Redo on a transcript marks it taken off on purpose, so sync sends it up as deleted rather than putting it back', async ({ page, world, device }) => {
  test.skip(device === 'phone', 'not about the screen')
  const w = `/w/${world.slug}`
  const copy = await (async () => {
    await open(page, w)
    return getRecord(page, 'sessions', world.session(1).id)
  })()
  const id = 'transcript-redo'
  const lines = [{ start: 0, end: 3, text: 'We go at dawn', speaker: 'A' }]
  try {
    await putBack(page, 'sessions', [
      [id, { ...copy!, id, number: 97, title: 'Redo test', recordings: [{ assetId: 'rec-redo', startedAt: Date.now(), bookmarks: [], transcript: { engine: 'cloud', lines, createdAt: Date.now() } }] }],
    ])
    await open(page, `${w}/s/${id}?tab=notes`)
    const panel = page.getByRole('group').filter({ hasText: 'Transcript (1 lines' })
    await panel.locator('summary').click()
    await expect(panel.getByText('We go at dawn')).toBeVisible()
    // No question first: it goes at once, and the note's Undo puts it back.
    await panel.getByRole('button', { name: 'Redo', exact: true }).click()
    await expect.poll(async () => ((await getRecord(page, 'sessions', id))!.recordings as { transcript?: unknown }[])[0].transcript).toBeUndefined()
    // The mark sync reads (src/cloud/transcriptRows.ts): without it, a transcript missing from its recording is put back.
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('atlas.transcriptsGone') ?? '[]'))).toContain(`${id}/rec-redo`)
    await page.locator('.undo-toast').filter({ hasText: 'Transcript thrown away' }).getByRole('button', { name: 'Undo' }).click()
    await expect
      .poll(async () => ((await getRecord(page, 'sessions', id))!.recordings as { transcript?: { lines: unknown[] } }[])[0].transcript?.lines)
      .toEqual(lines)
  } finally {
    await putBack(page, 'sessions', [[id, null]])
    await page.evaluate(() => localStorage.removeItem('atlas.transcriptsGone'))
  }
})

test('a long ask (a recap) opens a new Claude or ChatGPT chat with everything copied to paste in', async ({ page, world }) => {
  const context = page.context()
  // Nothing goes to either site: their pages are stood in for here.
  const chat = /^https:\/\/(claude\.ai|chatgpt\.com)\//
  await context.route(chat, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>A new chat</title>' }))
  // This device has said OK to both already (the question itself: tests/ai-agreed.spec.ts).
  await page.addInitScript(() => localStorage.setItem('codex.ai', JSON.stringify({ agreed: { claude: 1, chatgpt: 1 } })))
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  try {
    await open(page, `${w}/s/${s1.id}?tab=notes`)
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin })
    const panel = page.locator('.recap-panel')
    for (const [name, home] of [
      ['Claude', 'https://claude.ai/new'],
      ['ChatGPT', 'https://chatgpt.com/'],
    ] as const) {
      const [tab] = await Promise.all([page.waitForEvent('popup'), panel.getByRole('link', { name: `Open in ${name}` }).click()])
      await tab.waitForLoadState()
      const url = new URL(tab.url())
      expect(`${url.origin}${url.pathname}`).toBe(home)
      const copied = await page.evaluate(() => navigator.clipboard.readText())
      // The recap's instructions and this session's own notes are what went.
      expect(copied).toContain('Player recap')
      const q = url.searchParams.get('q')
      if (q !== null) {
        // Filled in: exactly what was copied.
        expect(q).toBe(copied)
        await expect(panel).toContainText(`Opened ${name} in a new chat with everything filled in`)
      } else {
        // Too long for the address: the chat opens empty and the GM pastes.
        expect(encodeURIComponent(copied).length).toBeGreaterThan(16_000)
        await expect(panel).toContainText(`It’s too long to fill in for you, so ${name} opened in a new chat: paste it`)
      }
      await expect(panel.getByPlaceholder('Paste the reply here')).toBeVisible()
      await tab.close()
    }
    // “Copy” only copies.
    await page.evaluate(() => navigator.clipboard.writeText(''))
    await panel.getByRole('button', { name: 'Copy', exact: true }).click()
    await expect(panel).toContainText('Paste it into Claude, ChatGPT or another AI chat and send.')
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Player recap')
  } finally {
    await context.unroute(chat)
  }
})

test('a short ask, like lines in character, opens ChatGPT with it already typed in', async ({ page, world }) => {
  const context = page.context()
  const chat = /^https:\/\/(claude\.ai|chatgpt\.com)\//
  await context.route(chat, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>A new chat</title>' }))
  // This device has said OK to both already (the question itself: tests/ai-agreed.spec.ts).
  await page.addInitScript(() => localStorage.setItem('codex.ai', JSON.stringify({ agreed: { claude: 1, chatgpt: 1 } })))
  try {
    await open(page, `/w/${world.slug}/p/${world.pageSlug('Tam Sixfingers')}`)
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin })
    await page.getByRole('button', { name: 'Lines in character' }).click()
    const lines = page.locator('.npc-lines')
    await lines.getByLabel('What’s happening').fill('The party asks about the missing oil')
    const [tab] = await Promise.all([page.waitForEvent('popup'), lines.getByRole('link', { name: 'Open in ChatGPT' }).click()])
    await tab.waitForLoadState()
    const url = new URL(tab.url())
    expect(`${url.origin}${url.pathname}`).toBe('https://chatgpt.com/')
    const q = url.searchParams.get('q') ?? ''
    expect(q).toContain('The situation: The party asks about the missing oil')
    expect(q).toBe(await page.evaluate(() => navigator.clipboard.readText()))
    await expect(lines).toContainText('Opened ChatGPT in a new chat with everything filled in')
    await tab.close()
    // Lines pasted back from either chat work the same as one-click ones.
    await lines.getByPlaceholder('Paste the reply here').fill('- “Oil? I wouldn’t know.” *He looks away.*\n- “Ask the Assessor.”')
    await lines.getByRole('button', { name: 'Use this reply' }).click()
    await expect(lines.locator('.npc-line-list li')).toHaveCount(2)
  } finally {
    await context.unroute(chat)
    // What the panel showed is kept for this tab only; clear it for the next test.
    await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('codex.kept.npcLines:')).forEach((k) => sessionStorage.removeItem(k)))
  }
})

test('Claude’s player recap over one already written: Replace, Add underneath or Cancel, each doing what it says, with Undo', async ({ page, world, device }) => {
  test.skip(device === 'phone', 'the same box on a phone')
  const s1 = world.session(1)
  await open(page, `/w/${world.slug}/s/${s1.id}?tab=recap`)
  const before = await patchRecord(page, 'sessions', s1.id, {
    recap: 'What the GM wrote.',
    recapDraft: { gm: 'A summary.', players: 'What Claude wrote.', source: 'pasted', createdAt: Date.now() },
  })
  try {
    await open(page, `/w/${world.slug}/s/${s1.id}?tab=recap`)
    const use = page.getByRole('button', { name: 'Use as the player recap' })
    const dialog = page.getByRole('dialog', { name: 'This session already has a player recap' })
    const recap = async () => (await getRecord(page, 'sessions', s1.id))?.recap
    // Cancel changes nothing at all.
    await use.click()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toHaveCount(0)
    expect(await recap()).toBe('What the GM wrote.')
    // Add underneath, and Undo.
    await use.click()
    await dialog.getByRole('button', { name: 'Add underneath' }).click()
    await expect.poll(recap).toBe('What the GM wrote.\n\nWhat Claude wrote.')
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(recap).toBe('What the GM wrote.')
    // Replace.
    await use.click()
    await dialog.getByRole('button', { name: 'Replace it' }).click()
    await expect.poll(recap).toBe('What Claude wrote.')
  } finally {
    await putBack(page, 'sessions', [[s1.id, before]])
  }
})

test('the fight on a laptop: no name cut mid-word, Temp inside its panel, the note in the corner, End fight back to the top, the find box keeps every letter (SESSION-6, -11, -12, JOURNEYS-7)', async ({ page, world, device }) => {
  test.skip(device === 'phone', 'the three-column Lectern is a laptop’s')
  const s1 = world.session(1)
  const lectern = `/w/${world.slug}/s/${s1.id}/lectern`
  await open(page, lectern)
  const before = await getRecord(page, 'sessions', s1.id)
  await page.evaluate(() => localStorage.setItem('lectern.layout', 'fight'))
  try {
    for (const w of [1440, 1366]) {
      await page.setViewportSize({ width: w, height: 760 })
      await open(page, lectern)
      const panel = page.locator('#lectern-initiative')
      const box = panel.getByRole('textbox', { name: /Add combatants/ })
      if ((await panel.locator('.combatant').count()) === 0) {
        await panel.getByRole('button', { name: /Add the party/ }).click().catch(() => {})
        for (const line of ['Ysse Lampwright hp 20', 'Varra Nine-Knuckles hp 22', 'Tibbet Marlowe hp 14', '6 ZZgoblins hp 7']) {
          await box.fill(line)
          await panel.getByRole('button', { name: 'Add', exact: true }).click()
        }
      }
      await panel.locator('.fighter-name').first().click()
      const out = await page.evaluate(() => {
        const p = document.querySelector('#lectern-initiative')!.getBoundingClientRect()
        const t = document.querySelector('.temp-hp')?.getBoundingClientRect()
        const broken: string[] = []
        for (const el of document.querySelectorAll<HTMLElement>('#lectern-initiative .combatant-name')) {
          const text = el.firstChild
          if (!text || text.nodeType !== 3) continue
          const s = text.textContent ?? ''
          let i = 0
          for (const word of s.split(/(\s+|(?<=-))/)) {
            if (word.trim()) {
              const r = document.createRange()
              r.setStart(text, i)
              r.setEnd(text, i + word.length)
              const lines = new Set([...r.getClientRects()].map((x) => Math.round(x.top)))
              if (lines.size > 1) broken.push(word)
            }
            i += word.length
          }
        }
        const rows = [...document.querySelectorAll<HTMLElement>('#lectern-initiative .combatant')].map((r) => Math.round(r.getBoundingClientRect().height))
        return { panelRight: Math.round(p.right), tempRight: t && Math.round(t.right), broken, rows }
      })
      expect(out.broken).toEqual([])
      expect(out.tempRight!).toBeLessThanOrEqual(out.panelRight)
    }
    // End fight from the foot of the page.
    await page.setViewportSize({ width: 1366, height: 657 })
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await page.locator('#lectern-initiative').getByRole('button', { name: 'End fight' }).click()
    await page.waitForTimeout(800)
    const y = await page.evaluate(() => window.scrollY)
    expect(y).toBeLessThan(5)
    const t = await page.locator('.undo-toast').boundingBox()
    // The note sits in the bottom right corner, clear of the middle column.
    expect(t!.x).toBeGreaterThan(1366 / 2)
    // Find box typed fast keeps every letter.
    const find = page.getByRole('searchbox', { name: 'Find a panel or a page' })
    await find.pressSequentially('Cinderford', { delay: 15 })
    await expect(find).toHaveValue('Cinderford')
    await expect.poll(() => new URL(page.url()).searchParams.get('find')).toBe('Cinderford')
    await page.reload()
    await expect(page.getByRole('searchbox', { name: 'Find a panel or a page' })).toHaveValue('Cinderford')
  } finally {
    await page.evaluate(() => (localStorage.setItem('lectern.layout', 'all'), localStorage.removeItem('lectern.tonight')))
    await putBack(page, 'sessions', [[s1.id, before!]])
  }
})

test('Wrap up from the Lectern lands on the checklist and stays there (POLISH-8)', async ({ page, world }) => {
  const s1 = world.session(1)
  await open(page, `/w/${world.slug}/s/${s1.id}/lectern`)
  await page.goto(`/w/${world.slug}/s/${s1.id}?end=1`)
  await page.waitForTimeout(1500)
  const r = await page.locator('#finish').boundingBox()
  // (in view above a phone's bar: what is linked above it finishes loading after the jump and can nudge it down)
  expect(r!.y).toBeLessThan(680)
  expect(r!.y + 20).toBeGreaterThan(0)
})

type Prep = { scenes: { id: string; text: string; done: boolean; encounterId?: string }[]; clues: { id: string; text: string; done: boolean }[]; encounters: { id: string; name: string }[] }
const sessionsOf = (page: Page, campaignId: string) =>
  page.evaluate(
    (campaignId) =>
      new Promise<Record<string, unknown>[]>((resolve) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onsuccess = () => {
          const all = req.result.transaction('sessions').objectStore('sessions').getAll()
          all.onsuccess = () => {
            req.result.close()
            resolve((all.result as Record<string, unknown>[]).filter((s) => s.campaignId === campaignId))
          }
        }
      }),
    campaignId,
  )

test('a new session brings nothing from one never played; from a played one a card says what came, to keep or clear with Undo', async ({ page, world }) => {
  const campaignId = world.session(1).campaignId
  await open(page, `/w/${world.slug}/c/${campaignId}`)
  const own = await sessionsOf(page, campaignId)
  const last = own.reduce((a, b) => ((b.number as number) > (a.number as number) ? b : a)) as Record<string, unknown> & { id: string; number: number }
  const worldBefore = await getRecord(page, 'worlds', world.id)
  const newButton = page.getByRole('button', { name: '+ New session' }).first()
  const made = async () => (await sessionsOf(page, campaignId)).filter((s) => !own.some((o) => o.id === s.id)) as (Record<string, unknown> & { id: string })[]
  const tidy = async () => putBack(page, 'sessions', (await made()).map((s) => [s.id, null]))
  const brought = async (id: string) => ((await getRecord(page, 'worlds', world.id))?.gmScreen as { brought?: Record<string, unknown> } | undefined)?.brought?.[id]
  const count = (p: Prep) => p.scenes.length + p.clues.length + p.encounters.length
  try {
    // Never played (not marked, not started, no recap, no date gone by): nothing comes (no plan, no
    // place at the Lectern), and no card.
    expect(last.playedAt ?? null).toBeNull()
    expect(last.startedAt ?? null).toBeNull()
    expect(String(last.recap ?? '').trim()).toBe('')
    await newButton.click()
    await page.waitForURL(/tab=prep/)
    let [fresh] = await made()
    expect(fresh.prep).toBeUndefined()
    expect(fresh.lectern).toBeUndefined()
    await expect(page.locator('.carry-card')).toHaveCount(0)
    expect(await brought(fresh.id)).toBeUndefined()
    await tidy()

    // Started at the table but never marked played: what it left still comes.
    await patchRecord(page, 'sessions', last.id, { startedAt: Date.now() })
    await open(page, `/w/${world.slug}/c/${campaignId}`)
    await newButton.click()
    await page.waitForURL(/tab=prep/)
    await expect(page.locator('.carry-card')).toContainText(`Brought from #${last.number}`)
    await tidy()
    await putBack(page, 'worlds', [[world.id, worldBefore]])

    // Played: the card names what came, all ticked, and the note of it is the GM's own (on the world's GM screen).
    await patchRecord(page, 'sessions', last.id, { startedAt: undefined, playedAt: Date.now() })
    await open(page, `/w/${world.slug}/c/${campaignId}`)
    await newButton.click()
    await page.waitForURL(/tab=prep/)
    const card = page.locator('.carry-card')
    await expect(card).toContainText(`Brought from #${last.number}`)
    ;[fresh] = await made()
    const came = fresh.prep as Prep
    const all = count(came)
    expect(all).toBeGreaterThan(1)
    expect(came.scenes.every((x) => x.text.endsWith(`(from #${last.number})`))).toBe(true)
    expect(await brought(fresh.id)).toBeTruthy()
    // A long list shows its first ten, then all of them (question 9).
    await expect(card.getByRole('checkbox')).toHaveCount(10)
    await card.getByRole('button', { name: `Show all ${all}` }).click()
    await expect(card.getByRole('checkbox')).toHaveCount(all)
    // Untick the first; Keep these takes it off, Undo puts it back with the card.
    await card.getByRole('checkbox').first().uncheck()
    await card.getByRole('button', { name: 'Keep these' }).click()
    await expect(card).toHaveCount(0)
    await expect.poll(async () => count((await getRecord(page, 'sessions', fresh.id))!.prep as Prep)).toBe(all - 1)
    await expect.poll(() => brought(fresh.id)).toBeUndefined()
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    // Back in its own place, not at the end.
    const idsOf = (p: Prep) => [...p.scenes, ...p.clues, ...p.encounters].map((x) => x.id)
    await expect.poll(async () => idsOf((await getRecord(page, 'sessions', fresh.id))!.prep as Prep)).toEqual(idsOf(came))
    await expect(card).toBeVisible()
    // Start clean takes everything that came off, and Undo brings it all back in its places.
    await card.getByRole('button', { name: 'Start clean' }).click()
    await expect.poll(async () => count((await getRecord(page, 'sessions', fresh.id))!.prep as Prep)).toBe(0)
    await expect(card).toHaveCount(0)
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => idsOf((await getRecord(page, 'sessions', fresh.id))!.prep as Prep)).toEqual(idsOf(came))
    await expect(card).toBeVisible()
    await expect(card.getByRole('checkbox')).toHaveCount(10)
    await card.getByRole('button', { name: `Show all ${all}` }).click()
    await expect(card.getByRole('checkbox')).toHaveCount(all)
  } finally {
    await tidy()
    await putBack(page, 'sessions', [[last.id, last]])
    await putBack(page, 'worlds', [[world.id, worldBefore]])
  }
})
