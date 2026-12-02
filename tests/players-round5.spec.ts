import { expect, open, setView, test } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'

/**
 * Round 5's players' part, on a laptop (the server's side, player_view and set_my_portrait in
 * 20261201000000_players_round5.sql, needs the real cloud):
 *  - a handout shown to some players only ("Show to…") never goes on the TV, isn't in anyone else's
 *    Handouts (the GM previewing as another player, or as everyone), is marked "Only for …" in the
 *    GM's list, and "Show again" sends it to the same players only, leaving what's on screen alone;
 *  - "My story" on Me: the sessions a character was at, and the awards that name them.
 * Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

type WorldRow = Row & { showing?: { id: string; title: string } | null; showingFor?: { id: string; title: string; to: string[] } | null; handouts?: { id: string; title: string; to?: string[] }[] }

test('a handout for some players only stays off the TV and out of everyone else’s Handouts, and goes to them again', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const before = (await getRecord(page, 'worlds', world.id)) as WorldRow
  const secret = { id: 'for-sam', kind: 'text', title: 'A note under your door', text: 'Meet me at the ford. Come alone.', at: Date.now(), to: ['u-sam'] }
  const everyone = { id: 'for-all', kind: 'text', title: 'The town crier', text: 'The ford is closed.', at: Date.now() - 1000 }
  try {
    await patchRecord(page, 'worlds', world.id, { showing: everyone, showingFor: secret, spread: null, handouts: [secret, everyone, ...(before.handouts ?? [])] })

    // The GM's list says who it's for, and "Show again" sends it only to them.
    await open(page, `/w/${world.slug}/handouts`)
    const item = page.locator('.handout-list li', { hasText: 'A note under your door' })
    await expect(item).toContainText('Only for 1 player')
    await patchRecord(page, 'worlds', world.id, { showingFor: null })
    await item.getByRole('button', { name: 'Show again' }).click()
    await expect.poll(async () => ((await getRecord(page, 'worlds', world.id)) as WorldRow).showingFor?.title).toBe('A note under your door')
    const after = (await getRecord(page, 'worlds', world.id)) as WorldRow
    expect(after.showingFor!.to).toEqual(['u-sam'])
    expect(after.showing!.id).toBe('for-all')
    expect(after.handouts!.filter((h) => h.title === 'A note under your door').every((h) => h.to?.join() === 'u-sam')).toBe(true)

    // The TV shows what everyone sees, never the note.
    const tv = await page.context().newPage()
    try {
      await setView(tv, world, 'player')
      await open(tv, `/screen/${world.slug}`)
      await expect(tv.locator('.players-screen')).toContainText('The ford is closed.')
      await expect(tv.locator('.players-screen')).not.toContainText('Come alone')
      // Players' Handouts (the GM's preview, as everyone): the crier, not the note.
      await open(tv, `/w/${world.slug}/handouts`)
      await expect(tv.locator('.handout-list')).toContainText('The town crier')
      await expect(tv.locator('.handout-list')).not.toContainText('A note under your door')
    } finally {
      await tv.close()
    }
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('“My story” on Me lists the sessions a character was at and the awards that name them', async ({ page, world }) => {
  const s1 = world.session(1)
  const borrin = world.page('Borrin Halt')
  await open(page, `/w/${world.slug}`)
  const session = (await getRecord(page, 'sessions', s1.id))!
  try {
    // As a player's copy has it: no "marked played" (the server never sends it), just a recap.
    await patchRecord(page, 'sessions', s1.id, {
      playedAt: undefined,
      startedAt: undefined,
      recap: 'They held the door at the Gutters.',
      visibility: 'players',
      present: [borrin.id],
      highlights: [
        { id: 'h-award', kind: 'award', text: 'Steadiest shield in the Gutters', who: 'Borrin' },
        { id: 'h-other', kind: 'award', text: 'Loudest snorer', who: 'Somebody Else' },
        { id: 'h-quote', kind: 'quote', text: 'I have held worse doors.', who: 'Borrin Halt' },
      ],
    })
    await setView(page, world, 'player')
    await open(page, `/w/${world.slug}?tab=me`)
    await page.locator('.preview-as select').selectOption({ label: 'Borrin Halt' })
    const story = page.locator('.room-me .my-story')
    await expect(story.locator('summary')).toContainText('Borrin’s story')
    await expect(story.locator('summary')).toContainText('1 award')
    await story.locator('summary').click()
    await expect(story).toContainText('Steadiest shield in the Gutters')
    await expect(story).toContainText('I have held worse doors.')
    await expect(story).not.toContainText('Loudest snorer')
    await expect(story.getByRole('link', { name: new RegExp(`#${session.number}`) })).toBeVisible()
  } finally {
    await setView(page, world, 'gm')
    await putBack(page, 'sessions', [[s1.id, session]])
  }
})
