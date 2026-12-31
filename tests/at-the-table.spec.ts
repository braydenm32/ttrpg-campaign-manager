import { expect, open, setView, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { cardHighlights, forTable, plainMarkdown } from '../src/sessionCard'
import { clipsIn, groupVoices, letterLines, matchVoices } from '../src/ai/voiceSums'
import type { SessionHighlight } from '../src/db'

/**
 * At the table (the leftover list's group F), on a laptop:
 *  - face-down cards and omens (src/cards.ts): laid from Show players › Cards, players are sent only
 *    the cards' backs until each is turned over (the faces wait in the GM-only gmScreen), the TV
 *    shows a turned card and never one still face down, and Turn back puts it face down again;
 *  - the session card (src/sessionCard.ts): a 1080 × 1350 picture from Wrap up, warning about a
 *    GM-only name, and its words without GM-only or just-for-you passages (without a browser); before
 *    there is a recap or a highlight, a quiet line says what it needs;
 *  - “Finish this campaign” at the top of its page finishes it with no question (with Undo) and shows the keepsake;
 *  - the campaign keepsake (src/keepsake.ts): on a finished campaign's page the GM writes an
 *    epilogue, the book has it with the sessions and numbers but no GM-only passage, and players get
 *    a link once it's given;
 *  - telling voices apart (src/ai/voiceSums.ts, without a browser): which audio each line gets,
 *    grouping voice prints, lettering voices in the order they speak and naming known ones. The voice
 *    model itself (downloaded from Hugging Face) isn't reachable here.
 * Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

const toast = (page: Page) => page.locator('.undo-toast')

type Card = { id: string; up?: boolean; title?: string; text?: string }
type WorldRow = Row & { showing?: { id: string; title: string; cards?: Card[]; deck?: string } | null; handouts?: { id: string; cards?: Card[] }[]; gmScreen?: { cardFaces?: Record<string, { title?: string; text: string }>; keepsakes?: Record<string, { epilogues: Record<string, string> }> } }

test('cards go face down on players’ screens, and only a card turned over carries its face', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await setView(page, world, 'gm')
  await open(page, `${w}/s/${s1.id}/lectern`)
  const before = (await getRecord(page, 'worlds', world.id)) as WorldRow
  try {
    const panel = page.locator('#lectern-show')
    const unfold = panel.getByRole('button', { name: /^Open Show players/ })
    if (await unfold.count()) await unfold.click()
    await panel.getByRole('button', { name: /^Show something/ }).click()
    await panel.getByRole('tablist', { name: 'What to show' }).getByRole('tab', { name: 'Cards' }).click()
    await panel.getByRole('radio', { name: 'Omens' }).click()
    await panel.getByRole('textbox', { name: 'Heading players see' }).fill('The crows gather')
    await panel.getByRole('textbox', { name: 'Card 1: name' }).fill('The Tower')
    await panel.getByRole('textbox', { name: 'Card 1: face' }).fill('ZZFACEONE Ruin comes by water.')
    await panel.getByRole('textbox', { name: 'Card 2: face' }).fill('ZZFACETWO A friend returns.\n:::gm\nZZGMLINE it is Vey\n:::')
    // The third is left empty, so two go down.
    await panel.getByRole('button', { name: 'Lay the 2 face down' }).click()
    await expect(toast(page)).toContainText('“The crows gather” is ready to show. Open the table screen to see it.')

    // Players are sent the backs only: the faces wait in the GM's own settings.
    await expect.poll(async () => ((await getRecord(page, 'worlds', world.id)) as WorldRow).showing?.cards?.length).toBe(2)
    let now = (await getRecord(page, 'worlds', world.id)) as WorldRow
    expect(now.showing!.deck).toBe('omen')
    expect(JSON.stringify(now.showing)).not.toContain('ZZFACE')
    expect(JSON.stringify(now.handouts)).not.toContain('ZZFACE')
    const [one, two] = now.showing!.cards!
    expect(now.gmScreen!.cardFaces![one.id]).toEqual({ title: 'The Tower', text: 'ZZFACEONE Ruin comes by water.' })
    // A GM-only passage never reaches a face.
    expect(now.gmScreen!.cardFaces![two.id].text).toBe('ZZFACETWO A friend returns.')

    // Turning one over puts its face on the card, on screen and in Handouts.
    const cards = panel.locator('.now-showing .turn-cards li')
    await expect(cards).toHaveCount(2)
    await cards.first().getByRole('button', { name: 'Turn over' }).click()
    await expect.poll(async () => ((await getRecord(page, 'worlds', world.id)) as WorldRow).showing?.cards?.[0].text).toBe('ZZFACEONE Ruin comes by water.')
    now = (await getRecord(page, 'worlds', world.id)) as WorldRow
    expect(now.showing!.cards![0]).toMatchObject({ up: true, title: 'The Tower' })
    expect(now.showing!.cards![1].text).toBeUndefined()
    expect(now.handouts!.find((h) => h.id === now.showing!.id)!.cards![0].up).toBe(true)
    expect(now.gmScreen!.cardFaces![one.id]).toBeUndefined()

    // The TV shows the card turned over and never the one still face down.
    const tv = await page.context().newPage()
    try {
      await setView(tv, world, 'player')
      await open(tv, `/screen/${world.slug}`)
      const screen = tv.locator('.players-screen')
      await expect(screen.locator('.shown-card.up')).toHaveCount(1)
      await expect(screen).toContainText('Ruin comes by water')
      await expect(screen).not.toContainText('ZZFACETWO')
      await expect(screen.locator('.shown-card:not(.up)')).toHaveCount(1)
    } finally {
      await tv.close()
    }

    // Turn back puts it face down again, its face back with the GM.
    await cards.first().getByRole('button', { name: 'Turn back' }).click()
    await expect.poll(async () => ((await getRecord(page, 'worlds', world.id)) as WorldRow).showing?.cards?.[0].up ?? false).toBe(false)
    now = (await getRecord(page, 'worlds', world.id)) as WorldRow
    expect(JSON.stringify(now.showing)).not.toContain('ZZFACE')
    expect(now.gmScreen!.cardFaces![one.id].text).toBe('ZZFACEONE Ruin comes by water.')
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('the session card is a picture of the session, and the GM is told about a GM-only name in it', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  const hidden = world.dump.entities.find((e) => e.visibility === 'gm' && e.type === 'npc' && !(e as { template?: boolean }).template)!
  await open(page, w)
  // Nothing to make it from yet: Wrap up says what the card needs, quietly, with no button (the owner's 18a).
  const before = await patchRecord(page, 'sessions', s1.id, { recap: '', highlights: [] })
  await open(page, `${w}/s/${s1.id}?tab=recap`)
  await expect(page.locator('#recap .session-card-later')).toContainText('once it has a recap or a highlight')
  await expect(page.locator('#recap').getByRole('button', { name: 'Session card' })).toHaveCount(0)
  await patchRecord(page, 'sessions', s1.id, {
    recap: `The company crossed the ford.\n\n:::gm\nZZSECRET the ferryman lied.\n:::\n\nThey met ${hidden.name} on the far bank.`,
    highlights: [{ id: 'sc-q', kind: 'quote', text: 'I never swim.', who: 'Fennick' }],
  })
  try {
    await open(page, `${w}/s/${s1.id}?tab=recap`)
    await expect(page.locator('#recap .session-card-later')).toHaveCount(0)
    await page.locator('#recap').getByRole('button', { name: 'Session card' }).click()
    const dialog = page.getByRole('dialog', { name: /^Session card/ })
    const picture = dialog.locator('img.session-card-preview')
    await expect(picture).toBeVisible()
    expect(await picture.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([1080, 1350])
    await expect(dialog.getByRole('alert')).toContainText(hidden.name)
    await expect(dialog.getByRole('link', { name: 'Save the picture' })).toHaveAttribute('download', /^session-1-.*\.png$/)
  } finally {
    await putBack(page, 'sessions', [[s1.id, before]])
  }
})

test('the session card’s words leave out GM-only and just-for-you passages, link marks and formatting', () => {
  const recap = '## Arrival\n\nThe **company** met [[Mirrel Vosk|the clerk]].\n\n:::gm\nZZGM secret\n:::\n\n:::for Wren\nZZFOR only Wren\n:::\n\n- one\n- two\n\nRolled `roll:1d20` at the gate.'
  const words = plainMarkdown(forTable(recap))
  expect(words).not.toContain('ZZGM')
  expect(words).not.toContain('ZZFOR')
  expect(words).toContain('Arrival')
  expect(words).toContain('The company met the clerk.')
  expect(words).toContain('• one')
  expect(words).not.toMatch(/[*#[\]`]/)
  const lights: SessionHighlight[] = [
    { id: '1', kind: 'moment', text: 'A moment' },
    { id: '2', kind: 'moment', text: 'Another moment' },
    { id: '3', kind: 'award', text: 'Bravest Fool', who: 'Fennick' },
    { id: '4', kind: 'quote', text: 'I never sign anything.', who: 'Garrick' },
    { id: '5', kind: 'moment', text: 'A third moment' },
  ]
  expect(cardHighlights(lights).map((h) => h.text)).toEqual(['I never sign anything.', 'Bravest Fool', 'A moment'])
})

test('“Finish this campaign” near the top of its page finishes it at once with Undo and brings the keepsake into view (the owner’s 18a)', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const campaign = world.dump.campaigns[0]
  await setView(page, world, 'gm')
  await open(page, w)
  const campaignBefore = await patchRecord(page, 'campaigns', campaign.id, { status: 'active' })
  // (the button is offered once a session of the campaign has been played, FIRSTRUN-15)
  const s1 = world.session(1)
  const sessionBefore = await patchRecord(page, 'sessions', s1.id, { playedAt: Date.now() })
  try {
    await open(page, `${w}/c/${campaign.id}`)
    await expect(page.locator('#keepsake')).toHaveCount(0)
    const finish = page.getByRole('button', { name: 'Finish this campaign' })
    await expect(finish).toBeInViewport()
    // No question first: the note says what happened and has Undo.
    await finish.click()
    await expect.poll(async () => (await getRecord(page, 'campaigns', campaign.id))?.status).toBe('finished')
    await expect(page.locator('#keepsake')).toBeInViewport()
    await expect(finish).toHaveCount(0)
    await expect(toast(page).filter({ hasText: 'keepsake' }).first()).toBeVisible()
    await toast(page).filter({ hasText: 'is finished' }).first().getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await getRecord(page, 'campaigns', campaign.id))?.status).toBe('active')
    await expect(page.locator('#keepsake')).toHaveCount(0)
  } finally {
    await putBack(page, 'campaigns', [[campaign.id, campaignBefore]])
    await putBack(page, 'sessions', [[s1.id, sessionBefore]])
  }
})

test('a finished campaign’s keepsake: epilogues, the book as players read it, and giving it to them', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const campaign = world.dump.campaigns[0]
  const s1 = world.session(1)
  await setView(page, world, 'gm')
  await open(page, w)
  const worldBefore = await getRecord(page, 'worlds', world.id)
  const campaignBefore = await patchRecord(page, 'campaigns', campaign.id, { status: 'finished', visibility: undefined })
  const sessionBefore = await patchRecord(page, 'sessions', s1.id, {
    visibility: 'players',
    recap: 'ZZRECAPONE The company crossed the ford.\n\n:::gm\nZZGMONLY the ferryman lied.\n:::',
    highlights: [{ id: 'k-a', kind: 'award', text: 'Bravest Fool', who: 'Fennick' }],
  })
  try {
    await open(page, `${w}/c/${campaign.id}`)
    const card = page.locator('#keepsake')
    await expect(card.getByRole('heading', { name: /The keepsake/ })).toBeVisible()
    const box = card.getByRole('textbox', { name: /^Epilogue: / }).first()
    const pc = ((await box.getAttribute('aria-label')) ?? '').replace('Epilogue: ', '')
    await box.fill('ZZEPILOGUE She opened a bakery by the ford.\n\n:::gm\nZZGMEPI and poisoned the mayor\n:::')
    await expect.poll(async () => JSON.stringify(((await getRecord(page, 'worlds', world.id)) as WorldRow).gmScreen?.keepsakes?.[campaign.id] ?? {})).toContain('ZZEPILOGUE')

    // The book, as players will read it.
    await card.getByRole('link', { name: 'Open the keepsake' }).click()
    const book = page.locator('.keepsake')
    await expect(book.getByRole('heading', { name: campaign.name, level: 1 })).toBeVisible()
    await expect(book.getByRole('heading', { name: 'By the numbers' })).toBeVisible()
    await expect(book).toContainText('ZZRECAPONE The company crossed the ford.')
    await expect(book).toContainText('ZZEPILOGUE She opened a bakery by the ford.')
    await expect(book).toContainText('Bravest Fool')
    await expect(book).toContainText(pc)
    await expect(book).not.toContainText('ZZGMONLY')
    await expect(book).not.toContainText('ZZGMEPI')

    // Given to players: only the words they may read go onto the campaign, and they get a link.
    await open(page, `${w}/c/${campaign.id}`)
    await card.getByRole('button', { name: 'Give it to players' }).click()
    await expect.poll(async () => JSON.stringify((await getRecord(page, 'campaigns', campaign.id))?.keepsake ?? null)).toContain('ZZEPILOGUE')
    const given = JSON.stringify((await getRecord(page, 'campaigns', campaign.id))!.keepsake)
    expect(given).not.toContain('ZZGMEPI')
    await expect(card).toContainText('Players have it since')
    await setView(page, world, 'player')
    await open(page, `${w}/c/${campaign.id}`)
    await expect(page.getByRole('link', { name: 'Open the keepsake' })).toBeVisible()
  } finally {
    await putBack(page, 'worlds', [[world.id, worldBefore]])
    await putBack(page, 'campaigns', [[campaign.id, campaignBefore]])
    await putBack(page, 'sessions', [[s1.id, sessionBefore]])
  }
})

/** A unit-length voice print near `base`. */
function near(base: number[], noise: number, seed: number) {
  let s = seed
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1
  const v = base.map((x) => x + rand() * noise)
  const n = Math.hypot(...v)
  return Float32Array.from(v, (x) => x / n)
}

test('telling voices apart: the audio each line gets, voices grouped and lettered in the order they speak, known voices named', () => {
  // Which lines a window listens to: by their middle, cut to the window and to 8 seconds, none too short.
  const lines = [
    { start: 0, end: 3 },
    { start: 3, end: 3.4 },
    { start: 118, end: 124 },
    { start: 130, end: 150 },
  ]
  expect(clipsIn(lines, 0, 120)).toEqual([{ line: 0, start: 0, end: 3 }])
  expect(clipsIn(lines, 120, 120)).toEqual([
    { line: 2, start: 120, end: 124 },
    { line: 3, start: 136, end: 144 },
  ])

  // Three voices, twelve lines each, mixed up: grouped back into three, each voice whole.
  const dims = 64
  const voices = [0, 1, 2].map((k) => Array.from({ length: dims }, (_, i) => Math.sin((i + 1) * (k + 1) * 1.7)))
  const truth = Array.from({ length: 36 }, (_, i) => (i * 7) % 3)
  const prints = truth.map((k, i) => near(voices[k], 0.25, i + 11))
  const { of, centres } = groupVoices(prints, 3)
  for (let k = 0; k < 3; k++) expect(new Set(truth.map((t, i) => (t === k ? of[i] : -1)).filter((x) => x >= 0)).size).toBe(1)
  expect(new Set(of).size).toBe(3)

  // Lettered in the order they first speak; a line too short to hear takes the nearest line's voice.
  const spoken = [
    { start: 0, end: 4 },
    { start: 5, end: 9 },
    { start: 9.2, end: 9.5 },
    { start: 10, end: 14 },
  ]
  const { labels } = letterLines(spoken, [
    { line: 0, voice: 2 },
    { line: 1, voice: 0 },
    { line: 3, voice: 2 },
  ])
  expect(labels).toEqual(['A', 'B', 'B', 'A'])

  // Known voices name the letters they match, each name once, and only when close enough.
  const byLetter = { A: centres[of[0]], B: centres[of[1]], C: centres[of[2]] }
  const known = [
    { name: 'Sam', v: Array.from(near(voices[truth[0]], 0.1, 99)) },
    { name: 'Ana', v: Array.from(near(voices[truth[1]], 0.1, 98)) },
    { name: 'Nobody', v: Array.from(near(voices[0].map((x) => -x), 0.1, 97)) },
  ]
  expect(matchVoices(byLetter, known)).toEqual({ A: 'Sam', B: 'Ana' })
})
