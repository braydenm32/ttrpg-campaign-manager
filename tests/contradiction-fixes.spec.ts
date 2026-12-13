import { expect, open, test } from './fixtures'
import { getRecord, putBack } from './lib/records'
import type { Entity, Session } from '../src/db'
import { changeOf, checkProgress, fixProgress, issueSettled, readFixes, swapText, type Amendment } from '../src/ai/contradictionFixes'

/**
 * “Fix with Claude” on the Archivist's contradiction check (src/ai/contradictionFixes.ts), on a laptop.
 *
 * Without a browser: Claude's answer is read into changes tied to the right contradiction (by its
 * number on the full list) and notes; a change swaps exactly one passage and is refused when the
 * wording is gone or there twice; who reads the spot is worked out the way the app and the server
 * read passages, and no change can touch a passage's marker lines or bring anything private out
 * for players; details stay links when they still name a page; alive or dead takes only those words.
 *
 * In the example world: the GM writes context under a contradiction, pastes Claude's reply into
 * “Fix with Claude”, edits the new wording and uses it: the page changes, the contradiction is done,
 * and Undo puts the page and the contradiction back. Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone (the screen itself is checked by screens.spec.ts)')

const page0 = (over: Partial<Entity>) =>
  ({ id: 'e1', worldId: 'w', type: 'npc', name: 'Virelle', summary: 'A merchant.', body: '', gmNotes: '', fields: [], tags: [], visibility: 'players', ...over }) as unknown as Entity
const fix = (over: Partial<Amendment>) => ({ id: 'a', issue: 'i1', page: 'Virelle', part: 'text', find: '', replace: '', why: '', ...over }) as Amendment

test('Claude’s answer becomes changes and notes, each tied to its contradiction', () => {
  const text = `\`\`\`json
[
  {"issue":2,"page":"[[Virelle]]","part":"text","find":"She died sacrificing herself.","replace":"She was found dead by her own hand.","why":"Session 19 says so."},
  {"issue":"1","note":"Your context says this is deliberate."},
  {"issue":2,"session":19,"part":"session notes","find":"x","replace":"y","why":""},
  {"issue":2,"page":"Virelle","part":"recap","find":"x","replace":"y"},
  {"issue":9,"page":"Virelle","part":"text","find":"x","replace":"y"},
  {"issue":2,"page":"Virelle","part":"status","find":"","replace":"dead"}
]
\`\`\``
  const r = readFixes(text, ['i1', 'i2'], 1)
  expect(r.notes).toEqual({ i1: 'Your context says this is deliberate.' })
  expect(r.amendments.map((a) => [a.issue, a.page ?? a.session, a.part])).toEqual([
    ['i2', 'Virelle', 'text'],
    ['i2', 19, 'sessionNotes'],
    ['i2', 'Virelle', 'status'],
  ])
  expect(r.unread).toBeUndefined()
  // An answer with no list is shown as it came.
  expect(readFixes('Sorry, I can’t tell which is right.', ['i1']).unread).toBe('Sorry, I can’t tell which is right.')
})

test('a change swaps one passage, and never brings anything private out', () => {
  const body = 'Vhorand fought her.\n\nShe died sacrificing herself.\n\n:::gm\nShe was cursed.\n:::\n\n:::for Borrin\nShe owed you money.\n:::'
  // An ordinary passage on a page players see, matched across curly quotes and line breaks.
  const ok = swapText('He said “no”\nloudly.', 'He said "no" loudly.', 'He said yes.', 'players', true)
  expect(ok).toMatchObject({ ok: true, text: 'He said yes.', readers: 'players' })
  expect(swapText(body, 'She died sacrificing herself.', 'She was found dead.', 'players', true)).toMatchObject({ ok: true, readers: 'players' })
  // Inside a GM-only passage it stays GM only; inside a ":::for" passage only some players read it.
  expect(swapText(body, 'She was cursed.', 'She was never cursed.', 'players', true)).toMatchObject({ ok: true, readers: 'gm' })
  expect(swapText(body, 'She owed you money.', 'She owed you a favour.', 'players', true)).toMatchObject({ ok: true, readers: 'some' })
  // Gone, or there twice: refused.
  expect(swapText(body, 'Nobody wrote this.', 'x', 'players', true).ok).toBe(false)
  expect(swapText('Twice. Twice.', 'Twice.', 'Once.', 'players', true).ok).toBe(false)
  // Touching a marker line, in what it finds or what it writes: refused.
  expect(swapText(body, 'She was cursed.\n:::', 'She was cursed.', 'players', true).ok).toBe(false)
  expect(swapText(body, 'She was cursed.', 'She was cursed.\n:::\nNow everyone knows.', 'players', true).ok).toBe(false)
  // A one-line secret whose end is written into it: players' copy would change, so refused.
  const one = 'Hello.\n:::gm::: The innkeeper is a spy :::'
  const r = swapText(one, 'is a spy', 'is a spy ::: and more', 'players', true)
  if (r.ok) expect(r.text.split('\n')[0]).toBe('Hello.')
  // Adding at the end of a page players see: they see it.
  expect(swapText(body, '', 'A new paragraph.', 'players', true)).toMatchObject({ ok: true, readers: 'players' })
  // A GM-only page: nobody else reads any of it.
  expect(changeOf(fix({ find: 'She died sacrificing herself.', replace: 'Gone.' }), { kind: 'page', page: page0({ body, visibility: 'gm' }) })).toMatchObject({ ok: true, readers: 'gm' })
})

test('details, alive or dead, and a session’s boxes', () => {
  const borrin = page0({ id: 'b', name: 'Borrin' })
  const v = page0({ fields: [{ key: 'Ally', value: 'Igor', to: 'igor' }, { key: 'Secret', value: 'Cursed', gm: true }], status: 'alive', statusKnown: true })
  // A link stays a link when the new words name a page, and becomes plain words when they don't.
  const linked = changeOf(fix({ part: 'detail', detail: 'ally', replace: 'Borrin' }), { kind: 'page', page: v }, undefined, [v, borrin])
  expect(linked.ok && (linked.next as Entity).fields[0]).toEqual({ key: 'Ally', value: 'Borrin', to: 'b' })
  const plain = changeOf(fix({ part: 'detail', detail: 'Ally', replace: 'Nobody' }), { kind: 'page', page: v }, undefined, [v, borrin])
  expect(plain.ok && (plain.next as Entity).fields[0]).toEqual({ key: 'Ally', value: 'Nobody' })
  expect(changeOf(fix({ part: 'detail', detail: 'Secret', replace: 'Blessed' }), { kind: 'page', page: v })).toMatchObject({ ok: true, readers: 'gm' })
  const added = changeOf(fix({ part: 'detail', detail: 'Died', replace: 'In the market' }), { kind: 'page', page: v })
  expect(added.ok && (added.next as Entity).fields.at(-1)).toEqual({ key: 'Died', value: 'In the market' })
  expect(changeOf(fix({ part: 'status', replace: 'Dead' }), { kind: 'page', page: v })).toMatchObject({ ok: true, old: 'alive', readers: 'players' })
  expect(changeOf(fix({ part: 'status', replace: 'resting' }), { kind: 'page', page: v }).ok).toBe(false)
  // A session: the recap players read, the GM's notes nobody else does.
  const s = { id: 's', number: 19, recap: 'She fell.', notes: 'Plan: the market.', happened: 'She stabbed herself.', visibility: 'players' } as unknown as Session
  expect(changeOf(fix({ page: undefined, session: 19, part: 'recap', find: 'She fell.', replace: 'She was found dead.' }), { kind: 'session', session: s })).toMatchObject({ ok: true, readers: 'players' })
  const notes = changeOf(fix({ page: undefined, session: 19, part: 'sessionNotes', find: 'the market', replace: 'the docks' }), { kind: 'session', session: s })
  expect(notes).toMatchObject({ ok: true, readers: 'gm' })
  expect(notes.ok && (notes.next as Session).notes).toBe('Plan: the docks.')
  // Done once everything for it is decided and something was used.
  expect(issueSettled([fix({ state: 'used' }), fix({ id: 'b', state: 'skipped' })], 'i1')).toBe(true)
  expect(issueSettled([fix({ state: 'skipped' })], 'i1')).toBe(false)
  expect(issueSettled([fix({ state: 'used' }), fix({ id: 'b' })], 'i1')).toBe(false)
})

test('the GM writes context, pastes Claude’s fix, edits it and uses it; Undo puts it all back', async ({ page, world }) => {
  const gerda = world.page('Gerda Hollin') as unknown as Entity
  const key = `codex.continuity.${world.id}`
  const check = {
    at: Date.now(),
    scope: 'The whole world',
    issues: [{ id: 'itest1', title: 'Gerda’s faith', text: '[[Gerda Hollin]] reveres the Lithic, but another page says she prays to Tharos.' }],
    dismissed: [],
  }
  await open(page, `/w/${world.slug}`)
  const before = await getRecord(page, 'entities', gerda.id)
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [key, JSON.stringify(check)])
  try {
    await open(page, `/w/${world.slug}/archivist?tab=check`)
    const issue = page.locator('.continuity-issue', { hasText: 'Gerda’s faith' })
    await expect(issue).toBeVisible()
    const context = issue.getByRole('textbox', { name: /Your context/ })
    await context.fill('The Lithic is right. Tharos is a mistake.')
    // It's kept on the device with the check.
    await expect.poll(() => page.evaluate((k) => JSON.parse(localStorage.getItem(k)!).context?.itest1, key)).toBe('The Lithic is right. Tharos is a mistake.')

    const fixBox = page.locator('.continuity-fix')
    await expect(fixBox.getByRole('heading', { name: /Fix with Claude/ })).toBeVisible()
    await expect(fixBox.locator('.help[data-topic="continuityFix"]')).toHaveCount(1)
    await fixBox.getByRole('button', { name: 'Paste a reply' }).click()
    const reply = [{ issue: 1, page: 'Gerda Hollin', part: 'summary', find: 'reveres the Lithic', replace: 'honours the Lithic', why: 'Your context says the Lithic is right.' }]
    await fixBox.getByPlaceholder('Paste the reply here').fill('```json\n' + JSON.stringify(reply) + '\n```')
    await fixBox.getByRole('button', { name: 'Use this reply' }).click()

    const card = issue.locator('.continuity-amend')
    await expect(card).toBeVisible()
    await expect(card.locator('del')).toHaveText('reveres the Lithic')
    await expect(card.locator('.readers-chip')).toHaveText('Players can see this')
    await expect(card).toContainText('Your context says the Lithic is right.')
    await card.getByRole('textbox', { name: 'The new wording' }).fill('deeply reveres the Lithic')
    await card.getByRole('button', { name: 'Use this' }).click()

    await expect.poll(async () => (await getRecord(page, 'entities', gerda.id))?.summary).toBe('Surface dwarf shieldbearer who deeply reveres the Lithic and makes the sign of Tharos whenever Borrin passes.')
    // Its only change used: the contradiction is done.
    await expect(issue).toHaveCount(0)
    await expect(page.getByText('You’ve dealt with everything it found.')).toBeVisible()

    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await getRecord(page, 'entities', gerda.id))?.summary).toBe(before!.summary)
    await expect(page.locator('.continuity-issue', { hasText: 'Gerda’s faith' }).locator('.continuity-amend del')).toHaveText('reveres the Lithic')
  } finally {
    await putBack(page, 'entities', [[gerda.id, before]])
    await page.evaluate((k) => localStorage.removeItem(k), key)
  }
})

test('session changes wait for the pages, then ask; “Whole text” shows the part before and after', async ({ page, world }) => {
  const gerda = world.page('Gerda Hollin') as unknown as Entity
  const key = `codex.continuity.${world.id}`
  await open(page, `/w/${world.slug}`)
  const before = await getRecord(page, 'entities', gerda.id)
  const s1 = (await page.evaluate(
    () =>
      new Promise<Session[]>((res) => {
        const r = indexedDB.open('ttrpg-campaign-manager')
        r.onsuccess = () => {
          const all = r.result.transaction('sessions').objectStore('sessions').getAll()
          all.onsuccess = () => res(all.result)
        }
      }),
  )).find((s) => s.worldId === world.id && s.number === 1)!
  const line = (`${s1.happened ?? ''}\n${s1.notes}`.match(/[^.\n]*Gerda[^.\n]*\./) ?? [''])[0].trim()
  expect(line).not.toBe('')
  const check = { at: Date.now(), scope: 'The whole world', issues: [{ id: 'itest2', title: 'Gerda’s faith', text: '[[Gerda Hollin]] and session 1 disagree.' }], dismissed: [] }
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [key, JSON.stringify(check)])
  try {
    await open(page, `/w/${world.slug}/archivist?tab=check`)
    const fixBox = page.locator('.continuity-fix')
    await fixBox.getByRole('button', { name: 'Paste a reply' }).click()
    const reply = [
      { issue: 1, session: 1, part: 'session notes', find: line, replace: `${line} (Checked.)`, why: 'So the session agrees.' },
      { issue: 1, page: 'Gerda Hollin', part: 'summary', find: 'reveres the Lithic', replace: 'honours the Lithic', why: '' },
    ]
    await fixBox.getByPlaceholder('Paste the reply here').fill('```json\n' + JSON.stringify(reply) + '\n```')
    await fixBox.getByRole('button', { name: 'Use this reply' }).click()
    const issue = page.locator('.continuity-issue', { hasText: 'Gerda’s faith' })
    // Only the page's change is up; the session's waits.
    await expect(issue.locator('.continuity-amend')).toHaveCount(1)
    await expect(issue).toContainText('You’ll be asked about it once the pages are done.')
    // Whole text: the summary now and with the change.
    await page.getByRole('button', { name: 'Whole text' }).click()
    await expect(issue.locator('.fix-whole del')).toHaveText('reveres')
    await expect(issue.locator('.fix-whole ins')).toHaveText('honours')
    await page.getByRole('button', { name: 'Just the change' }).click()
    await issue.getByRole('button', { name: 'Use this' }).click()
    // The page is done: now the session's change, with the question, GM only.
    await expect(issue.getByText('Also change the session notes to match?')).toBeVisible()
    const session = issue.locator('.continuity-sessions .continuity-amend', { hasText: 'Session 1' })
    await expect(session.locator('.readers-chip')).toHaveText('GM only')
    // No: the sessions are left alone and the contradiction is done.
    await issue.getByRole('button', { name: 'No, leave the sessions' }).click()
    await expect(issue).toHaveCount(0)
    const after = (await getRecord(page, 'sessions', s1.id)) as unknown as Session
    expect(`${after.happened ?? ''}\n${after.notes}`).not.toContain('(Checked.)')
  } finally {
    await putBack(page, 'entities', [[gerda.id, before]])
    await page.evaluate((k) => localStorage.removeItem(k), key)
  }
})

test('while Claude writes, the screen says how far it has got, never the answer’s code', () => {
  expect(fixProgress('')).toBe('Claude is working out the changes…')
  expect(fixProgress('```json\n[{"issue":1,"page":"Virelle","part":"text"')).toBe('Claude has proposed 1 change so far…')
  expect(fixProgress('[{"issue":1,"page":"A"},{"issue":1,"session":19},{"issue":2,"note":"x"}')).toBe('Claude has proposed 2 changes and 1 note so far…')
  expect(checkProgress('- **One**: a\n- **Two**: b')).toBe('Claude has found 2 so far…')
  expect(checkProgress('')).toBe('Claude is reading your world…')
})
