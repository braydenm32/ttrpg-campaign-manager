import { expect, open, test } from './fixtures'
import { Marked } from 'marked'
import { eachText, heldIn, heldInAll, HELD, holdPictures, showPictures } from '../src/heldPictures'

/**
 * Pictures on other websites in text from someone else's file (LEAKS-10, src/heldPictures.ts): each
 * comes in as a link, so opening the page asks nothing of its website, until the GM shows them.
 */
test.skip(({ device }) => device !== 'laptop', 'laptop only')

const AT = 'https://tracker.example/pixel.png?who=gm'

test.describe('sums (no browser)', () => {
  test('every way of writing a picture becomes a link, and comes back as a picture', () => {
    const asset = '![map](asset:0aa7b19e-0000-4000-8000-000000000001)'
    for (const [text, held] of [
      [`![a bridge](${AT})`, `[a bridge](${AT} "${HELD}")`],
      [`![](${AT} "a title")`, `[picture](${AT} "${HELD}")`],
      [`![a [b] c](<${AT}>)`, `[a [b] c](${AT} "${HELD}")`],
      [`![x](https://a.example/b_(c).png)`, `[x](<https://a.example/b_(c).png> "${HELD}")`],
      [`<img src="${AT}" alt="two">`, `[two](${AT} "${HELD}")`],
      [`<IMG alt='a > b' src=${AT} />`, `[a > b](${AT} "${HELD}")`],
      [`:::gm\n![s](${AT})\n:::`, `:::gm\n[s](${AT} "${HELD}")\n:::`],
      [`See ![the map][1].\n\n[1]: ${AT}`, `See [the map](${AT} "${HELD}").\n\n[1]: ${AT}`],
      [`![1]\n\n[1]: <${AT}>`, `[1](${AT} "${HELD}")\n\n[1]: <${AT}>`],
      // The address on the line under its name.
      [`![the mill][1]\n\n[1]:\n${AT}`, `[the mill](${AT} "${HELD}")\n\n[1]:\n${AT}`],
      // A "!" left in front of the link would make it a picture again.
      [`At last!!![the mill](${AT})`, `At last!! [the mill](${AT} "${HELD}")`],
      [`Look!<img src="${AT}" alt="two">`, `Look! [two](${AT} "${HELD}")`],
      [`\\!![x](${AT})`, `\\![x](${AT} "${HELD}")`],
    ]) {
      expect(holdPictures(text), text).toBe(held)
      expect(heldIn(held), text).toBe(1)
      expect(holdPictures(held), text).toBe(held)
      expect(holdPictures(showPictures(held)), text).toBe(held)
      expect(showPictures(held)).toContain('![')
    }
    // What is no web picture stays as it is.
    for (const same of [asset, '![[Mill]]', 'Look out! [Mill](https://a.example)', '<img src="data:image/png;base64,AA" alt="">', '![x](images/a.png)', 'no pictures']) expect(holdPictures(same)).toBe(same)
    // Written so the app's reader of it might miss it: never a picture afterwards.
    for (const odd of [`![x](https&#58;//tracker.example/p.png)`, `![x](https\\://tracker.example/p.png)`, `<img src="https&#58;//tracker.example/p.png">`, `<img src=${AT}`, `![a [b [c]]](${AT})`, `![x][![a][1]\n\n[1]: ${AT}`, `!!![x](https&#58;//tracker.example/p.png)`]) expect(holdPictures(odd), odd).not.toMatch(/!\[|<img/)
  })

  test('no jumble of marks, addresses and tags draws a picture from another website afterwards', () => {
    // (a review of December 2026 found the two above this way: the same texts every run)
    let seed = 11
    const r = (n: number) => {
      seed = (seed + 0x6d2b79f5) | 0
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) % n
    }
    const web = 'https://t.ex/p.png'
    const bits = ['![x](', `![x](${web})`, '![a][1]', `\n\n[1]: ${web}\n`, `\n\n[1]:\n${web}\n`, `<img src="${web}">`, '<img alt="', '![x][', '![', '![', '!', '[', ']', '](', '(', ')', '<', '>', web, web, '//t.ex/p.png', 'HTTPS://t.ex/a', 'x', ' ', '\n', '\n\n', '"', "'", '\\', '&#58;', '<img src="', '<img src=', ' alt="', '">', '[1]: ', '[1]', '[1]:', '`', '```', '> ', '- ', '    ', `<${web}>`, ' "t"', '&#33;', '\t', '*', '_', '<!--', '-->', '<b>', '|', '\r', '\ue010', '\ue011', '[[Mill]]']
    const md = new Marked({ breaks: true, gfm: true })
    const loads = (text: string) => /<img\b(?:"[^"]*"|'[^']*'|[^'">])*?\bsrc\s*=\s*["']?\s*https:\/\//i.test(md.parse(text, { async: false }))
    let drew = 0
    const still: string[] = []
    for (let i = 0; i < 80_000; i++) {
      const text = Array.from({ length: 2 + r(11) }, () => bits[r(bits.length)]).join('')
      if (loads(text)) drew++
      if (loads(holdPictures(text))) still.push(text)
    }
    expect(drew).toBeGreaterThan(10_000)
    expect(still).toEqual([])
  })

  test('a picture the page shows already stays one, and every text of a page is looked through', () => {
    const mine = `![mine](${AT})`
    expect(holdPictures(`${mine} ![new](https://b.example/x.png)`, mine)).toBe(`${mine} [new](https://b.example/x.png "${HELD}")`)
    const page = { body: mine, fields: [{ key: 'Look', value: mine }], n: 3, on: true, none: undefined }
    const held = eachText(page, (t) => holdPictures(t))
    expect(heldInAll(held)).toBe(2)
    expect(eachText(held, showPictures)).toEqual(page)
  })
})

/** A backup as the app writes it, of a world this device never had (`n`: a world of its own for each test, or the second is asked whether to put it back over the first). */
function backup(body: string, n = 1) {
  const now = Date.now()
  const W = `5ae0c0de-0000-4000-8000-00000000000${n}`
  const page = (n: number, name: string, text: string) => ({ id: `5ae0c0de-0000-4000-8000-00000000001${n}`, worldId: W, type: 'location', name, summary: '', body: text, gmNotes: '', visibility: 'players', tags: [], fields: [], createdAt: now, updatedAt: now })
  return {
    format: 'campaign-codex-world',
    version: 1,
    exportedAt: new Date().toISOString(),
    world: { id: W, name: 'Someone Else’s Marches', description: '', system: 'System agnostic', createdAt: now, updatedAt: now },
    campaigns: [],
    entities: [page(1, 'Held Mill', body), page(2, 'Held Weir', `The weir. ![weir](https://tracker.example/weir.png)`)],
    maps: [],
    pins: [],
    sessions: [],
    assets: [],
    boards: [],
    sounds: [],
  }
}

test('a backup of a world from elsewhere: its page asks nothing of another website until its pictures are shown', async ({ page }) => {
  const asked: string[] = []
  page.on('request', (r) => r.url().includes('tracker.example') && asked.push(r.url()))
  await open(page, '/')
  const file = { name: 'marches.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup(`The mill stands. ![the mill](${AT})\n\n<img src="https://tracker.example/two.png" alt="its wheel">`))) }
  await page.locator('label.button', { hasText: 'Import backup…' }).locator('input[type="file"]').setInputFiles(file)
  await page.waitForURL(/\/w\//)
  const at = new URL(page.url()).pathname
  await open(page, `${at}/p/held-mill`)
  const text = page.locator('.entity-prose .markdown')
  await expect(text.getByRole('link', { name: 'the mill' })).toHaveAttribute('title', HELD)
  await expect(text.locator('img')).toHaveCount(0)
  const bar = page.locator('.held-pictures')
  await expect(bar).toContainText('2 pictures here are on other websites')
  // Players read links too, and never the bar.
  const viewAs = (view: 'player' | 'gm') =>
    page.evaluate(
      (v) =>
        new Promise<void>((done) => {
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onsuccess = () => {
            const all = req.result.transaction('worlds').objectStore('worlds').getAll()
            all.onsuccess = () => {
              // (another test's world may stand first)
              for (const w of all.result) {
                localStorage.setItem(`viewMode.${w.id}`, v)
                localStorage.setItem(`previewAs.${w.id}`, '')
              }
              req.result.close()
              done()
            }
          }
        }),
      view,
    )
  await viewAs('player')
  await open(page, `${at}/p/held-mill`)
  await expect(text.getByRole('link', { name: 'the mill' })).toBeVisible()
  await expect(text.locator('img')).toHaveCount(0)
  await expect(bar).toHaveCount(0)
  expect(asked).toEqual([])
  await viewAs('gm')
  await open(page, `${at}/p/held-mill`)

  await bar.getByRole('button', { name: 'Show them here' }).click()
  await expect(text.locator('img')).toHaveCount(2)
  await expect(bar).toHaveCount(0)
  await expect.poll(() => asked.length).toBeGreaterThan(0)
  expect(asked.some((u) => u.includes('weir'))).toBe(false)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(text.locator('img')).toHaveCount(0)
  await expect(bar).toBeVisible()

  await bar.getByRole('button', { name: 'Show all in this world' }).click()
  const ask = page.getByRole('dialog')
  await expect(ask).toContainText('Show 3 pictures from other websites?')
  await ask.getByRole('button', { name: 'Show them' }).click()
  await expect(text.locator('img')).toHaveCount(2)
  await open(page, `${at}/p/held-weir`)
  await expect(page.locator('.entity-prose .markdown img')).toHaveAttribute('src', 'https://tracker.example/weir.png')
})

test('“At last!!![the mill](…)” in a backup from elsewhere asks nothing of the other website', async ({ page }) => {
  const asked: string[] = []
  page.on('request', (r) => r.url().includes('tracker.example') && asked.push(r.url()))
  await open(page, '/')
  const file = { name: 'marks.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup(`At last!!![the mill](${AT})\n\n![its wheel][1]\n\n[1]:\nhttps://tracker.example/two.png`, 2))) }
  await page.locator('label.button', { hasText: 'Import backup…' }).locator('input[type="file"]').setInputFiles(file)
  await page.waitForURL(/\/w\//)
  await open(page, `${new URL(page.url()).pathname}/p/held-mill`)
  const text = page.locator('.entity-prose .markdown')
  await expect(text.getByRole('link', { name: 'the mill' })).toHaveAttribute('title', HELD)
  await expect(text.getByRole('link', { name: 'its wheel' })).toHaveAttribute('title', HELD)
  await expect(text).toContainText('At last!!')
  await page.waitForTimeout(500)
  await expect(text.locator('img')).toHaveCount(0)
  expect(asked).toEqual([])
})
