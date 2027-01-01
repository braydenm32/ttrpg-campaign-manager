import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Node as PMNode } from 'prosemirror-model'
import { Transform } from 'prosemirror-transform'
import { placeCaret } from '../src/editor/caretPlace'
import { secretsAround, webAddress } from '../src/editor/commands'
import { parseLoose, parseMarkdown, schema, secretLines, serializeMarkdown, shapeOf, stripSids } from '../src/editor/markdownDoc'
import { parseExampleFiles } from '../src/example/parse'
import { CLOSER, readOpener, splitSecrets } from '../src/secretText'
import { plainLinks } from '../src/text'
import { markersOf, typedWhileWaiting } from '../src/waitingText'
import { expect, open, setView, test, type Page } from './fixtures'
import { allText } from './lib/checks'
import { getRecord, putBack } from './lib/records'

/**
 * The formatted page editor (src/editor, src/TextEditor.tsx). A page is still saved as the same
 * Markdown text, so the first tests have no browser in them: they read text into the editor's
 * document and write it out again.
 *  - Every page of the Vael Ardith example (description and GM notes) and every session text comes
 *    back byte for byte, and so does the trickiest syntax src/Markdown.tsx knows.
 *  - Editing one block leaves every other character of the page as it was.
 *  - What players are sent never changes by accident: after any edit, the app's own splitSecrets
 *    reads each line as being in the passage the editor showed it in, and nothing typed can open or
 *    close a ":::gm" passage.
 * Then, in the browser on a laptop and a phone: the toolbar formats text, a GM-only block is added,
 * the page saves as the expected Markdown, and the player view doesn't show the block.
 */

/** What players may be sent of a text: src/Markdown.tsx stripSecrets, from the same splitSecrets. */
const playersGet = (text: string) =>
  splitSecrets(text)
    .filter((seg) => seg.kind === 'text' || seg.kind === 'foryou')
    .map((seg) => seg.body)
    .join('\n')

/** The passages a text has, in order ("" for ordinary text), without their words. */
const passages = (text: string) => {
  const out: string[] = []
  for (const [tag] of secretLines(text)) if (out.at(-1) !== tag) out.push(tag)
  return out.join(' | ')
}

const shape = (doc: PMNode) => JSON.stringify(shapeOf(doc))
const A_PICTURE = '123e4567-e89b-12d3-a456-426614174000'

/** Markdown the app gives a meaning to (src/Markdown.tsx, src/secretText.ts), and the awkward edges of each. */
const TRICKY = [
  '',
  '\n',
  '\n\n\n',
  'one line',
  'one line\n',
  '\n\nblank lines before and after\n\n\n',
  // Secret passages, in every spelling splitSecrets accepts.
  'A\n\n:::gm\nsecret\n:::\n\nB',
  ':::gm\nsecret\n:::',
  ':::gm\nnever closed\n\nstill secret',
  ':::gm',
  ':::gm\n',
  ':::GM\nupper\n:::\n::: gm\nspaced\n:::\n   :::gm\n indented\n   :::\n',
  ':::gm The innkeeper is a spy\nmore\n:::\nafter',
  ':::gm::: one line secret :::\nafter',
  ':::gm one line :::\nvisible',
  ':::for Wren and Silas\nfor two\n:::\n',
  ':::for Wren::: just a line :::\nvisible',
  ':::for\nnobody\n:::',
  ':::for Wren, Silas & Brannoch :::\nthree\n:::',
  ':::foryou\nyours\n:::\n:::foryouLegacy text:::\nend',
  // Names the app would write differently (a colon, a double space, a tab, a non-breaking space): kept as typed, and still safe to edit around.
  ':::for Dr: Who\nsecret\n:::\n\nhello',
  ':::for Wren  Ash\nx\n:::\nok',
  ':::for Wren\tSilas\nx\n:::',
  ':::for Wren\u00a0Ash\nx\n:::',
  ':::gm\nouter\n:::for Wren\ninner\n:::\nouter again\n:::\nvisible',
  ':::for Wren\nouter\n:::gm\ninner gm\n:::\n:::for Silas\nlayered\n:::\n:::\nvisible',
  ':::\nstray closer\n:::\n',
  'text\n:::gm\ntight\n:::\ntext after',
  '- item\n  :::gm\n  secret in list\n  :::\n- next',
  '```\ncode\n:::gm\nsecret in code\n:::\n```\n',
  '\\:::gm\nnot a secret\n\\:::\n',
  'A\r\n\r\n:::gm\r\nsecret\r\n:::\r\n\r\nB\r\n',
  'A\r:::gm\rsecret\r:::\rB',
  ':::gm\n- [[List]] in secret\n- two\n\n> quote in secret\n\n| t | u |\n|---|---|\n| 1 | 2 |\n:::\n',
  // Ordinary Markdown.
  '# H1\n## H2\n### H3 ###\nSetext\n===\n\nSetext 2\n---\n',
  'para one\nsoft wrapped\n\npara two  \nhard break\\\nagain',
  '*em* _em_ **strong** __strong__ ***both*** ~~strike~~ `code` ``co`de``',
  '- a\n- b\n  - c\n  - d\n- e\n\n* star\n* star\n\n+ plus\n\n1. one\n2. two\n\n3) three\n4) four\n',
  '- loose\n\n- list\n\n  second para\n\n- end',
  '- [x] done\n- [ ] not\n- plain',
  '> quote\n> more\n>\n> second\n\n> > nested\n',
  '| a | b |\n|---|:-:|\n| 1 | **2** |\n| [[P|q]] | x \\| y |\n',
  'a | b\n--- | ---\n1 | 2',
  '---\n\n***\n\n___\n',
  '```js\nconst a = `x`\n```\n\n    indented code\n\n~~~\ntilde\n~~~\n',
  'text\n# heading tight\ntext tight\n- list tight\n> quote tight\n---\n',
  'A\n\n\n\n\nB\n\n\n',
  '1. a\n1. b\n1. c',
  '10. ten\n11. eleven',
  '- \n- empty item above',
  '#\n\n# \n\n####### seven',
  'a\\\nb',
  // The app's own things.
  '[[Page]] [[Page|label]] **[[Bold Page]]** [[A|b]]text[[C]]',
  `![a picture](asset:${A_PICTURE}) ![web](https://pictures.example/castle.png "title") ![](asset:${A_PICTURE})`,
  'roll:1d8+3 and `roll:2d6` and {{Blackwood encounters}}',
  // Links, HTML and things the formatted view can only keep as typed.
  '[link](https://x.example) [t](<https://x.example/a b> "ti\\"tle") <https://auto.example> https://bare.example/x_y [ref][r] [r]\n\n[r]: https://ref.example',
  '<div class="x">html</div>\n\n<details><summary>s</summary>\n\nbody\n\n</details>\n\ninline <u>html</u> here',
  '<form action="https://evil.example/steal"><input type="password"></form>\n\n<style>.app-header { display: none }</style>',
  '<!-- comment -->\n\ntext',
  'entities &amp; &lt; &mdash; &#8212; &unknownthing; AT&T',
  'escapes \\* \\_ \\# \\[x\\] \\\\ 2 * 3 * 4 snake_case_name _',
  '1986\\. A year\n\n\\# not heading\n\n\\- not list\n\n\\> not quote',
  'tab\tin text\n\n\tindented by tab\n',
  'trailing spaces   \n\n   leading spaces\n',
  'Line with \uE000 private use',
  '[^1] footnote\n\n[^1]: the note',
  'Term\n: definition?',
  '*unclosed em and **unclosed strong',
]

/** Every long text of the example world: each page's description and GM notes, each session's texts. */
function exampleTexts(): { where: string; text: string }[] {
  const root = join(import.meta.dirname, '../worlds/vael-ardith')
  const files = Object.fromEntries(
    readdirSync(root, { recursive: true })
      .map((p) => String(p).replaceAll('\\', '/'))
      .filter((p) => p.endsWith('.md'))
      .map((p) => [p, readFileSync(join(root, p), 'utf8')]),
  )
  const { content } = parseExampleFiles(files, [])
  const out: { where: string; text: string }[] = []
  for (const p of content.pages) {
    out.push({ where: `${p.name}: description`, text: p.body ?? '' })
    out.push({ where: `${p.name}: GM notes`, text: p.gmNotes ?? '' })
  }
  for (const s of content.sessions) for (const [k, v] of Object.entries(s)) if (typeof v === 'string') out.push({ where: `session ${s.number}: ${k}`, text: v })
  return out
}

test.describe('the text itself (no browser)', () => {
  test.skip(({ device }) => device !== 'laptop', 'the same on every device')

  test('every page of the example world, opened and saved without typing, is the same text byte for byte', () => {
    const texts = exampleTexts()
    // 370 pages and more: if the example is ever read differently, this says so.
    expect(texts.length).toBeGreaterThan(700)
    let plainBlocks = 0
    for (const { where, text } of texts) {
      const { doc, sources } = parseMarkdown(text)
      const out = serializeMarkdown(doc, sources)
      expect(out.safe, where).toBe(true)
      expect(out.text, where).toBe(text)
      doc.descendants((n) => {
        if (n.type === schema.nodes.raw_block) plainBlocks++
      })
      // Written afresh (as if every block had been edited) it still says the same thing, to the same people.
      const fresh = serializeMarkdown(stripSids(doc), null)
      expect(fresh.safe, where).toBe(true)
      expect(shape(parseLoose(fresh.text)), where).toBe(shape(doc))
      expect(passages(fresh.text), where).toBe(passages(text))
    }
    // The example is all Markdown the formatted view can show: nothing in it falls back to a plain block.
    expect(plainBlocks).toBe(0)
  })

  test('the trickiest syntax comes back byte for byte, and what players are sent is the same', () => {
    for (const text of TRICKY) {
      const where = JSON.stringify(text)
      const { doc, sources } = parseMarkdown(text)
      const out = serializeMarkdown(doc, sources)
      expect(out.safe, where).toBe(true)
      expect(out.text, where).toBe(text)
      expect(playersGet(out.text), where).toBe(playersGet(text))
      // Written afresh, every line is still in the passage it was in, and the document reads back the same.
      const fresh = serializeMarkdown(stripSids(doc), null)
      expect(fresh.safe, where).toBe(true)
      expect(passages(fresh.text), where).toBe(passages(text))
      expect(shape(parseLoose(fresh.text)), where).toBe(shape(doc))
    }
  })

  test('editing one block leaves every other character as it was, and keeps every secret', () => {
    const texts = [...TRICKY, ...exampleTexts().filter((_t, i) => i % 12 === 0).map((t) => t.text)]
    let edits = 0
    for (const text of texts) {
      const { doc, sources } = parseMarkdown(text)
      const blocks: [number, PMNode][] = []
      doc.descendants((node, pos) => {
        if (node.isTextblock) blocks.push([pos, node])
      })
      for (const [pos, node] of blocks) {
        const $pos = doc.resolve(pos + 1)
        // The block of the text (or of a passage) this one sits in: only its own source may change.
        let depth = 1
        while (depth < $pos.depth && $pos.node(depth).type === schema.nodes.secret) depth++
        const own = sources.byId.get($pos.node(depth).attrs.sid)?.body.length ?? 0
        for (const what of ['type', 'split', 'delete'] as const) {
          const tr = new Transform(doc)
          if (what === 'type') tr.insert(pos + 1, schema.text('ZQX'))
          else if (what === 'split') {
            if (node.content.size < 2 || node.type.spec.code || $pos.node($pos.depth - 1).type === schema.nodes.table_row) continue
            tr.split(pos + 1 + Math.floor(node.content.size / 2))
          } else {
            if (!['doc', 'secret'].includes(doc.resolve(pos).parent.type.name)) continue
            tr.delete(pos, pos + node.nodeSize)
          }
          const where = `${what} at ${pos} in ${JSON.stringify(text.slice(0, 80))}`
          const out = serializeMarkdown(tr.doc, sources)
          edits++
          expect(out.safe, where).toBe(true)
          // The same passages, in the same order (typing into an empty one gives it its first line).
          if (what !== 'delete' && node.content.size) expect(passages(out.text), where).toBe(passages(text))
          // What was typed is never sent to anyone the block it was typed in is hidden from.
          if (what === 'type' && /\/(gm|for:)/.test(secretLines(out.text).find((l) => l[1].includes('ZQX'))?.[0] ?? '')) expect(playersGet(out.text), where).not.toContain('ZQX')
          // Shown and saved agree (a plain block is Markdown as typed, so typing in it may change what it is).
          if (node.type !== schema.nodes.raw_block) expect(shape(parseLoose(out.text)), where).toBe(shape(tr.doc))
          // Local: only the block's own source text changed. (Taking away what stood between two lists
          // rewrites the second one's bullets, so that they stay two lists.)
          let a = 0
          while (a < text.length && text[a] === out.text[a]) a++
          let b = 0
          while (b < text.length - a && text[text.length - 1 - b] === out.text[out.text.length - 1 - b]) b++
          const listsMet = what === 'delete' && /^[*] /m.test(out.text.slice(a)) && !/^[*] /m.test(text.slice(a))
          if (!listsMet) expect(text.length - a - b, where).toBeLessThanOrEqual(own + 8)
        }
      }
    }
    expect(edits).toBeGreaterThan(1000)
  })

  test('typing in a quote that ends with an empty ">" line never pulls the next paragraph into it', () => {
    const text = '> "We sail at dawn."\n>\nThe captain turns away.'
    const { doc, sources } = parseMarkdown(text)
    let at = -1
    doc.descendants((node, pos) => {
      if (at < 0 && node.isTextblock && node.textContent.includes('dawn')) at = pos + node.nodeSize - 1
    })
    const out = serializeMarkdown(new Transform(doc).insert(at, schema.text(' Tonight.')).doc, sources)
    // Read back: still a quote and a paragraph after it, the narration outside the quote.
    const back = parseMarkdown(out.text).doc
    expect(back.childCount).toBe(2)
    expect(back.child(0).type.name).toBe('blockquote')
    expect(back.child(0).textContent).toBe('"We sail at dawn." Tonight.')
    expect(back.child(1).textContent).toBe('The captain turns away.')
  })

  test('bold and italics that touch a letter, or hold other formatting, are saved so that they read back', () => {
    const { strong, em, strike } = schema.marks
    const t = (text: string, ...marks: (typeof strong)[]) => schema.text(text, marks.map((m) => m.create()))
    const page = schema.nodes.wikilink.create({ target: 'Ford Street' })
    const lines = [
      // Markdown would read "word*(aside)*" as stars: the letter beside them is written as a code.
      [t('word'), t('(an aside)', em), t(' and on')],
      [t('"Quoted."', strong), t('then a letter')],
      [t('struck'), t('. Then this', strike), t('too')],
      // Italics inside bold, ending on a bracket: written with "_" so that the bold still closes.
      [t('What he read. The last line: ', strong), t('lamp (1)', strong, em), t('. One, like a chair.', strong)],
      [t('How his ', strong), t('secret p', strong, em), t('ays off.', strong)],
      [t('all three', strong, em, strike), t(' and '), page, t('after a page link', em)],
    ]
    for (const line of lines) {
      const doc = schema.nodes.doc.create(null, [schema.nodes.paragraph.create(null, line)])
      const out = serializeMarkdown(doc, null)
      expect(shape(parseLoose(out.text)), out.text).toBe(shape(doc))
    }
    expect(serializeMarkdown(schema.nodes.doc.create(null, [schema.nodes.paragraph.create(null, lines[0])]), null).text).toBe('wor&#x64;*(an aside)* and on')
    // Search, previews and Discord read that code as its letter: "word" is still found.
    expect(plainLinks('wor&#x64;*(an aside)* and on')).toContain('word')
    expect(plainLinks('Bra&#x6E;**\'s** \\&#x64;')).toBe('Bran**\'s** \\&#x64;')
  })

  test('nothing typed can open or close a GM-only passage', () => {
    const N = schema.nodes
    const p = (text: string) => N.paragraph.create(null, text ? schema.text(text) : null)
    const gm = (...kids: PMNode[]) => N.secret.create({ kind: 'gm' }, kids)
    const SECRET = 'The innkeeper is a spy'
    const docs: PMNode[] = [
      // A line of ":::" typed inside a passage would have closed it early.
      N.doc.create(null, [p('Before'), gm(p(':::'), p(SECRET)), p('After')]),
      N.doc.create(null, [gm(p(SECRET), p('  :::  '), p(SECRET)), p('After')]),
      // The same inside a list, a quote, code and a plain block.
      N.doc.create(null, [gm(N.bullet_list.create(null, [N.list_item.create(null, [p(':::')]), N.list_item.create(null, [p(SECRET)])]), p(SECRET))]),
      N.doc.create(null, [gm(N.code_block.create(null, schema.text(`x\n:::\n${SECRET}`)), p(SECRET))]),
      N.doc.create(null, [gm(N.raw_block.create(null, schema.text(`<div>\n:::\n${SECRET}\n</div>`)), p(SECRET))]),
      // A passage inside a passage, and typed openers that mustn't swallow or move anything.
      N.doc.create(null, [gm(p(':::for Wren'), p(SECRET), p(':::')), p('After')]),
      N.doc.create(null, [p(':::gm'), p('Shown to everyone'), p(':::'), gm(p(SECRET))]),
      N.doc.create(null, [p(':::gm::: looks like a one-line secret :::'), gm(p(SECRET))]),
      N.doc.create(null, [N.secret.create({ kind: 'for', names: 'Wren::: x :::\n:::gm' }, [p(SECRET)]), p('After')]),
      N.doc.create(null, [N.secret.create({ kind: 'for', names: 'Wren' }, [gm(p(SECRET)), p('For Wren')]), p('After')]),
    ]
    for (const doc of docs) {
      const out = serializeMarkdown(doc, null)
      const where = JSON.stringify(out.text)
      expect(out.safe, where).toBe(true)
      expect(playersGet(out.text), where).not.toContain(SECRET)
      // The server strips a ":::for" passage for everyone it doesn't name, and a ":::gm" one inside it for all.
      for (const [tag, line] of secretLines(out.text)) if (line.includes(SECRET)) expect(tag, where).toMatch(/\/(gm|for:)/)
      expect(playersGet(out.text), where).toContain(doc.lastChild!.type === N.paragraph ? doc.lastChild!.textContent : '')
    }
    // "Shown to everyone" stayed shown: the typed ":::gm" above it is plain words, not a marker.
    expect(playersGet(serializeMarkdown(docs[6], null).text)).toContain('Shown to everyone')
  })
})

const press = (device: string, target: ReturnType<Page['locator']>) => (device === 'phone' ? target.tap() : target.click())

/** The description's text as Markdown: a look at the plain box, and back. */
async function markdownOf(page: Page) {
  const field = page.locator('.text-field').first()
  await field.getByRole('button', { name: 'Markdown', exact: true }).click()
  const value = await field.locator('textarea').inputValue()
  await field.getByRole('button', { name: 'Formatted', exact: true }).click()
  await expect(field.locator('.pm-text')).toBeVisible()
  return value
}

test('the toolbar formats text and adds a GM-only block; the page saves as Markdown and players don’t get the block', async ({ page, world, device, atlas }) => {
  const place = world.page('Ford Street')
  const address = `/w/${world.slug}/p/${world.pageSlug('Ford Street')}`
  await open(page, `${address}?edit=1`)
  const original = await getRecord(page, 'entities', place.id)
  expect(original?.visibility).toBe('players')
  try {
    const field = page.locator('.text-field').first()
    const text = field.locator('.pm-text')
    await expect(text).toBeVisible()
    // The page's own GM-only passages are marked boxes.
    await expect(text.locator('.pm-secret.gm').first()).toContainText('GM only')
    await press(device, text.locator(':scope > *').last())
    await page.keyboard.press('Control+End')
    await page.keyboard.press('Enter')
    await field.getByLabel('Kind of text').selectOption('2')
    await page.keyboard.type('Editor test heading')
    await page.keyboard.press('Enter')
    await page.keyboard.type('Plain then ')
    await press(device, field.getByRole('button', { name: 'Bold' }))
    await page.keyboard.type('bold words')
    await press(device, field.getByRole('button', { name: 'Bold' }))
    await page.keyboard.type(' then ')
    // The usual keys work too.
    if (device === 'phone') await press(device, field.getByRole('button', { name: 'Italic' }))
    else await page.keyboard.press('Control+i')
    await page.keyboard.type('italic')
    if (device === 'phone') await press(device, field.getByRole('button', { name: 'Italic' }))
    else await page.keyboard.press('Control+i')
    await page.keyboard.type('.')
    await page.keyboard.press('Enter')
    await press(device, field.getByRole('button', { name: 'Bulleted list' }))
    await page.keyboard.type('first thing')
    await page.keyboard.press('Enter')
    await page.keyboard.type('second thing')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await press(device, field.getByRole('button', { name: 'GM-only passage' }))
    await page.keyboard.type('Editor test secret the players must not read.')
    await expect(text.locator('.pm-secret.gm').last()).toContainText('Editor test secret')
    // On a phone every button of the toolbar is big enough for a finger.
    if (device === 'phone') {
      const small = await field.locator('.pm-toolbar :is(button, select, label.button), .text-editor-modes button').evaluateAll((els) =>
        els.filter((el) => !(el as HTMLButtonElement).disabled && !el.classList.contains('help-button') && (el.getBoundingClientRect().width < 44 || el.getBoundingClientRect().height < 44)).map((el) => el.getAttribute('aria-label') ?? el.textContent),
      )
      expect(small).toEqual([])
      expect(await page.evaluate(() => document.scrollingElement!.scrollWidth - document.scrollingElement!.clientWidth)).toBeLessThanOrEqual(1)
    }
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    const added = ['## Editor test heading', '', 'Plain then **bold words** then *italic*.', '', '- first thing', '- second thing', '', ':::gm', 'Editor test secret the players must not read.', ':::'].join('\n')
    const was = String(original!.body)
    await expect.poll(async () => String((await getRecord(page, 'entities', place.id))?.body)).toBe(`${was.replace(/\n+$/, '')}\n\n${added}${was.endsWith('\n') ? '\n' : ''}`)
    expect((await getRecord(page, 'entities', place.id))?.gmNotes).toBe(original!.gmNotes)

    // The GM's page shows the block; a player's doesn't have it anywhere.
    await open(page, address)
    await expect(page.locator('.entity-prose .markdown .secret', { hasText: 'Editor test secret' })).toBeVisible()
    const player = await atlas.context.newPage()
    try {
      await setView(player, world, 'player')
      await open(player, address)
      await expect(player.locator('.entity-prose .markdown').getByRole('heading', { name: 'Editor test heading' })).toBeVisible()
      await expect(player.locator('.entity-prose .markdown strong', { hasText: 'bold words' })).toBeVisible()
      expect(await allText(player)).not.toContain('Editor test secret')
    } finally {
      await player.close()
    }
  } finally {
    await putBack(page, 'entities', [[place.id, original]])
    await page.evaluate((key) => localStorage.setItem(key, 'gm'), `viewMode.${world.id}`)
  }
})

test('saving without typing changes nothing, a GM-only block can’t be opened by Backspace, and the Markdown box is still there', async ({ page, world, device }) => {
  const npc = world.page('Sabe Hallows')
  const address = `/w/${world.slug}/p/${world.pageSlug('Sabe Hallows')}`
  await open(page, `${address}?edit=1`)
  const original = await getRecord(page, 'entities', npc.id)
  const was = String(original!.body)
  expect(was).toContain(':::gm')
  try {
    const field = page.locator('.text-field').first()
    const text = field.locator('.pm-text')
    await expect(text).toBeVisible()
    await press(device, text.locator(':scope > p').first())
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page).not.toHaveURL(/edit=1/)
    const saved = await getRecord(page, 'entities', npc.id)
    expect(saved?.body).toBe(was)
    expect(saved?.gmNotes).toBe(original!.gmNotes)

    await open(page, `${address}?edit=1`)
    await expect(text).toBeVisible()
    const inside = text.locator('.pm-secret.gm .pm-secret-body p').first()
    /** Puts the selection from a place in the paragraph before the block to a place inside the block. */
    const select = (from: number | null, to: number) =>
      page.evaluate(
        ({ from, to }) => {
          const secret = document.querySelector('.text-field .pm-secret.gm .pm-secret-body p')!
          const before = document.querySelector('.text-field .pm-secret.gm')!.previousElementSibling!
          const first = (el: Element) => document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!
          const range = document.createRange()
          if (from === null) range.setStart(first(secret), to)
          else range.setStart(first(before), from)
          range.setEnd(first(secret), to)
          const sel = getSelection()!
          sel.removeAllRanges()
          sel.addRange(range)
        },
        { from, to },
      ).then(() => page.waitForTimeout(150))
    // Backspace at the very start of the block: nothing leaves it, nothing changes.
    await press(device, inside)
    await select(null, 0)
    for (let i = 0; i < 3; i++) await page.keyboard.press('Backspace')
    expect(await markdownOf(page)).toBe(was)
    // Typing over a selection that crosses the block's edge is refused, and says why.
    await press(device, inside)
    await select(2, 6)
    await page.keyboard.type('X')
    await expect(page.locator('.undo-toast')).toContainText('into or out of a GM-only passage')
    expect(await markdownOf(page)).toBe(was)
    // Deleting it takes the selected words and leaves each side where it was: the block still opens on its own line.
    await press(device, inside)
    await select(2, 6)
    await page.keyboard.press('Delete')
    const cut = await markdownOf(page)
    expect(cut).not.toBe(was)
    expect(playersGet(cut)).not.toContain(playersGetSecretWord(was))
    expect(passages(cut)).toBe(passages(was))
    // "Reveal to players" on the block is the way to open one on purpose, and Undo puts it back.
    await text.locator('.pm-secret.gm').first().getByRole('button', { name: 'Reveal to players' }).click()
    await expect(text.locator('.pm-secret')).toHaveCount(0)
    await press(device, field.getByRole('button', { name: 'Undo' }))
    await expect(text.locator('.pm-secret.gm')).toHaveCount(1)

    // The Markdown box is the old text box, and the choice is remembered on the device.
    await field.getByRole('button', { name: 'Markdown', exact: true }).click()
    await expect(field.locator('textarea')).toHaveValue(cut)
    await expect(field.getByRole('button', { name: 'GM-only passage' })).toBeVisible()
    await page.reload()
    await expect(page.locator('.text-field').first().locator('textarea')).toBeVisible()
    await expect(page.locator('.text-field .pm-text')).toHaveCount(0)
  } finally {
    await page.evaluate(() => {
      localStorage.removeItem('editor.mode')
      for (const k of Object.keys(localStorage)) if (k.startsWith('codex.draft.')) localStorage.removeItem(k)
    })
    await putBack(page, 'entities', [[npc.id, original]])
  }
})

/** A word of a text's first GM-only passage that isn't in what players get (to look for a leak). */
function playersGetSecretWord(text: string) {
  const open = playersGet(text)
  const secret = splitSecrets(text).find((seg) => seg.kind === 'gm')?.body ?? ''
  return (secret.match(/[A-Za-z]{6,}/g) ?? []).find((w) => !open.includes(w)) ?? '\u0000'
}

test('“Add a picture” on a page with none opens the editor at its Image part, not at its top', async ({ page, world, device }) => {
  // A place with a long description and no picture yet (the editor's Image part is far down its form).
  const bare = world.dump.entities.filter((e) => !e.imageId && !e.template && e.type === 'location').sort((a, b) => b.body.length - a.body.length)[0]
  await open(page, `/w/${world.slug}/p/${world.pageSlug(bare.name)}`)
  await page.getByRole('button', { name: 'Add a picture' }).click()
  await expect(page.locator('form.editor')).toBeVisible()
  // Once the boxes above it have settled (it goes there twice), the picture controls are on screen.
  await page.waitForTimeout(600)
  await expect(page.locator('#edit-image')).toBeInViewport()
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(200)
  // Its tip names the Toolbox as this device calls it (More on a phone, NEW-8).
  await page.locator('#edit-image > .label').getByRole('button', { name: 'What’s this?' }).click()
  await expect(page.locator('.help-bubble')).toContainText(`in ${device === 'phone' ? 'More' : 'Toolbox'} › Files`)
  await page.keyboard.press('Escape')
  // Cancel: back on the page, nothing changed.
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.locator('form.editor')).toHaveCount(0)
})

test('switching a GM-only page to players in the editor asks with the reveal’s review, Cancel saves nothing, and Undo hides it again', async ({ page, world, device }) => {
  const god = world.page('The Sleeper Below')
  const address = `/w/${world.slug}/p/${world.pageSlug('The Sleeper Below')}`
  await open(page, `${address}?edit=1`)
  const original = await getRecord(page, 'entities', god.id)
  expect(original?.visibility).toBe('gm')
  try {
    const choice = page.getByRole('group', { name: 'Who can read this page' })
    await press(device, choice.getByRole('button', { name: /Players (can see this|see it)/ }))
    await press(device, page.getByRole('button', { name: 'Save', exact: true }))
    const review = page.getByRole('dialog')
    await expect(review).toContainText('Reveal “The Sleeper Below” to players?')
    await expect(review).toContainText('Players will see')
    await expect(review).toContainText('Still kept from them')
    // Cancel: still editing, and nothing reached players.
    await press(device, review.getByRole('button', { name: 'Cancel' }))
    await expect(review).toHaveCount(0)
    await expect(page).toHaveURL(/edit=1/)
    expect((await getRecord(page, 'entities', god.id))?.visibility).toBe('gm')

    // Save again and reveal: the note says so, and its Undo makes it GM only again.
    await press(device, page.getByRole('button', { name: 'Save', exact: true }))
    await press(device, page.getByRole('dialog').getByRole('button', { name: 'Save and reveal to players' }))
    const note = page.locator('.undo-toast')
    await expect(note).toContainText('Saved “The Sleeper Below” and revealed it to players.')
    expect((await getRecord(page, 'entities', god.id))?.visibility).toBe('players')
    await press(device, note.getByRole('button', { name: 'Undo' }))
    await expect.poll(async () => (await getRecord(page, 'entities', god.id))?.visibility).toBe('gm')

    // “Save, but keep it GM only” saves the rest and leaves it hidden.
    await open(page, `${address}?edit=1`)
    await press(device, page.getByRole('group', { name: 'Who can read this page' }).getByRole('button', { name: /Players (can see this|see it)/ }))
    await press(device, page.getByRole('button', { name: 'Save', exact: true }))
    await press(device, page.getByRole('dialog').getByRole('button', { name: 'Save, but keep it GM only' }))
    await expect(page).not.toHaveURL(/edit=1/)
    expect((await getRecord(page, 'entities', god.id))?.visibility).toBe('gm')
    // And players still don't get it.
    const player = await page.context().newPage()
    await setView(player, world, 'player')
    await open(player, address)
    await expect(player.locator('main')).not.toContainText('The buried god')
    await player.close()
  } finally {
    await page.evaluate(() => {
      for (const k of Object.keys(localStorage)) if (k.startsWith('codex.draft.')) localStorage.removeItem(k)
    })
    await putBack(page, 'entities', [[god.id, original]])
  }
})

test('a save that fails because the device is full says so until it is closed, and the editor keeps what was typed', async ({ page, world, device }) => {
  test.skip(device === 'phone', 'the same note on a phone')
  const npc = world.page('Sabe Hallows')
  const address = `/w/${world.slug}/p/${world.pageSlug('Sabe Hallows')}`
  await open(page, `${address}?edit=1`)
  const original = await getRecord(page, 'entities', npc.id)
  try {
    await page.getByPlaceholder('One line shown in lists and on map pins').fill('Typed on a full device')
    // The browser's storage says it is full for every write from now on.
    await page.evaluate(() => {
      const w = window as unknown as { __put?: typeof IDBObjectStore.prototype.put }
      w.__put = IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put = function () {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
      }
    })
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    const warning = page.locator('.save-warning')
    await expect(warning).toContainText('this device has run out of room')
    await expect(page).toHaveURL(/edit=1/)
    // Still there long after an ordinary note would have gone.
    await page.waitForTimeout(8000)
    await expect(warning).toBeVisible()
    await page.evaluate(() => {
      const w = window as unknown as { __put?: typeof IDBObjectStore.prototype.put }
      if (w.__put) IDBObjectStore.prototype.put = w.__put
    })
    await warning.getByRole('button', { name: 'Close' }).click()
    await expect(warning).toHaveCount(0)
    await expect(page.getByPlaceholder('One line shown in lists and on map pins')).toHaveValue('Typed on a full device')
  } finally {
    await page.evaluate(() => {
      const w = window as unknown as { __put?: typeof IDBObjectStore.prototype.put }
      if (w.__put) IDBObjectStore.prototype.put = w.__put
      for (const k of Object.keys(localStorage)) if (k.startsWith('codex.draft.')) localStorage.removeItem(k)
    })
    await putBack(page, 'entities', [[npc.id, original]])
  }
})

test('renaming a page renames its map pins that still carry the old name, never a token or a pin labelled otherwise, with Undo for the pins', async ({ page, world }) => {
  const map = world.dump.maps.find((m) => (m as { worldId?: string }).worldId === world.id)!
  const id = crypto.randomUUID()
  const now = Date.now()
  const place = { id, worldId: world.id, type: 'location', name: 'Test Ford Street', summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [], createdAt: now, updatedAt: now }
  const pin = (pid: string, label: string, extra: Record<string, unknown> = {}) => ({ id: pid, worldId: world.id, mapId: map.id, label, kind: 'point', position: [10, 10], color: '#c33', visibility: 'players', entityId: id, ...extra })
  const pins = [pin(`test-rn-a-${id}`, 'Test Ford Street'), pin(`test-rn-b-${id}`, 'The old ford'), pin(`test-rn-t-${id}`, 'Test Ford Street', { token: { side: 'ally' } })]
  await open(page, `/w/${world.slug}`)
  await putBack(page, 'entities', [[id, place]])
  await putBack(page, 'pins', pins.map((p) => [p.id, p]))
  const label = async (pid: string) => (await getRecord(page, 'pins', pid))?.label
  try {
    await open(page, `/w/${world.slug}/p/${id}?edit=1`)
    await page.getByRole('textbox', { name: /^Name of this/ }).fill('Test Ford Row')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.locator('.undo-toast')).toContainText('Its map pin now reads “Test Ford Row”.')
    await expect.poll(() => label(pins[0].id)).toBe('Test Ford Row')
    expect(await label(pins[1].id)).toBe('The old ford')
    expect(await label(pins[2].id)).toBe('Test Ford Street')
    await page.locator('.undo-toast').getByRole('button', { name: 'Keep the old label' }).click()
    await expect.poll(() => label(pins[0].id)).toBe('Test Ford Street')
    expect((await getRecord(page, 'entities', id))?.name).toBe('Test Ford Row')
  } finally {
    await putBack(page, 'pins', pins.map((p) => [p.id, null]))
    await putBack(page, 'entities', [[id, null]])
  }
})

test('a GM-only page renamed and revealed in one Save: a pin players can see keeps the old name, so Undo of the reveal leaves no secret behind', async ({ page, world }) => {
  const map = world.dump.maps.find((m) => (m as { worldId?: string }).worldId === world.id)!
  const id = crypto.randomUUID()
  const now = Date.now()
  const stranger = { id, worldId: world.id, type: 'npc', name: 'Test Hooded Stranger', summary: '', body: '', gmNotes: '', visibility: 'gm', tags: [], fields: [], createdAt: now, updatedAt: now }
  const pin = (pid: string, visibility: string) => ({ id: pid, worldId: world.id, mapId: map.id, label: 'Test Hooded Stranger', kind: 'point', position: [12, 12], color: '#c33', visibility, entityId: id })
  const pins = [pin(`test-rv-open-${id}`, 'players'), pin(`test-rv-own-${id}`, 'gm')]
  await open(page, `/w/${world.slug}`)
  await putBack(page, 'entities', [[id, stranger]])
  await putBack(page, 'pins', pins.map((p) => [p.id, p]))
  const label = async (pid: string) => (await getRecord(page, 'pins', pid))?.label
  try {
    await open(page, `/w/${world.slug}/p/${id}?edit=1`)
    await page.getByRole('textbox', { name: /^Name of this/ }).fill('Test Duke Vexis')
    await page.getByRole('group', { name: 'Who can read this page' }).getByRole('button', { name: /Players (can see this|see it)/ }).click()
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Save and reveal to players' }).click()
    await expect.poll(async () => (await getRecord(page, 'entities', id))?.visibility).toBe('players')
    // The GM's own pin follows the name; the one players already see does not.
    await expect.poll(() => label(pins[1].id)).toBe('Test Duke Vexis')
    expect(await label(pins[0].id)).toBe('Test Hooded Stranger')
    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await getRecord(page, 'entities', id))?.visibility).toBe('gm')
    expect(await label(pins[0].id)).toBe('Test Hooded Stranger')
  } finally {
    await putBack(page, 'pins', pins.map((p) => [p.id, null]))
    await putBack(page, 'entities', [[id, null]])
  }
})

test('a long text being written: the line stays above the Save bar, and the formatting buttons clear of the jump row', async ({ page, world, device }) => {
  const id = `long-text-${device}`
  const now = Date.now()
  await open(page, `/w/${world.slug}`)
  await putBack(page, 'entities', [[id, { id, worldId: world.id, type: 'lore', name: 'A long text', summary: '', body: Array.from({ length: 30 }, (_, i) => `Line ${i + 1} of the tale.`).join('\n\n'), gmNotes: '', visibility: 'gm', tags: [], fields: [], createdAt: now, updatedAt: now + 1 }]])
  try {
    await open(page, `/w/${world.slug}/p/${id}?edit=1`)
    const box = page.getByRole('textbox', { name: 'Description' })
    await box.click()
    await page.keyboard.press('Control+End')
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Enter')
      await page.keyboard.type(`More ${i}`)
    }
    const last = box.locator('p', { hasText: 'More 5' })
    await expect(last).toHaveCount(1)
    const line = (await last.boundingBox())!
    const save = (await page.locator('.editor-bar').boundingBox())!
    if (save.y < page.viewportSize()!.height) expect(line.y + line.height).toBeLessThanOrEqual(save.y + 1)
    const tools = (await page.locator('.pm-toolbar').first().boundingBox())!
    expect(line.y).toBeGreaterThanOrEqual(tools.y + tools.height)
    const jumps = (await page.locator('.edit-jumps').boundingBox())!
    expect(tools.y, 'the buttons sit under the jump row').toBeGreaterThanOrEqual(jumps.y + jumps.height - 1)
    // The last line is what is really there on the screen, not hidden under a bar.
    expect(await last.evaluate((p) => {
      const r = p.getBoundingClientRect()
      return p.contains(document.elementFromPoint(r.left + 5, r.top + r.height / 2))
    })).toBe(true)
    await page.getByRole('button', { name: 'Cancel', exact: true }).first().click()
    await page.getByRole('button', { name: 'Throw away my changes' }).click()
  } finally {
    await putBack(page, 'entities', [[id, null]])
  }
})

/**
 * Which passage a caret in the Markdown box is in ("" for none), read line by line with no help from
 * the editor. On a marker's own line: outside at the opening line's start and the closing line's end, inside otherwise.
 */
function passageAt(text: string, caret: number): string {
  const around: string[] = []
  let from = 0
  for (const line of text.split('\n')) {
    const at = caret - from
    const here = at >= 0 && at <= line.length
    const past = at >= line.trimEnd().length
    const o = readOpener(line)
    if (o) {
      const tag = `/${o.kind === 'for' ? `for:${o.names.map((n) => n.toLowerCase()).join(',')}` : o.kind}`
      if (here) return around.join('') + (at > 0 && !(o.one !== undefined && past) ? tag : '')
      if (o.one === undefined) around.push(tag)
    } else if (CLOSER.test(line) && around.length) {
      if (here && !past) return around.join('')
      around.pop()
      if (here) return around.join('')
    } else if (here) return around.join('')
    from += line.length + 1
  }
  return around.join('')
}

/** Two passages, one in the other's neighbourhood of a link, a list, a table and the rest of what the editor knows. */
const FULL_PAGE = [
  '# The Hall',
  'Open words about [[Wren Ash]] and [a map](https://maps.example/a_b "t").',
  ':::gm\nKilled by [[Wren|the thief]] at night. ZZSECRET\n\n- one [[Ash]]\n- two\n\n  under two\n\n| A | [[B]] |\n|:--|---|\n| 1 | 2 |\n\n:::',
  '1. first\n2. second\n   - inner\n\n3. third',
  '> a quote\n> goes on\n\n---',
  ':::for Wren and Silas\n## Only for you ZZSECRET\n```js\nlet a = 1\n\nlet b\n```\n:::gm\ninner ZZSECRET\n:::\n\n:::',
  `![a picture](asset:${A_PICTURE})`,
  '- [x] done\n- [ ] roll:1d8+3 and `roll:2d6`',
  '| x | y |\n| --- | --- |\n| **bold.** | 🐉 |',
  ':::gm::: ZZSECRET on one line :::\nLast paragraph. 🐉',
].join('\n\n')
const CARET_TEXTS = [...TRICKY, FULL_PAGE, `${FULL_PAGE}\n\n:::gm\nZZSECRET\n\n`, 'Open.\n\n:::gm\nZZSECRET\n:::\n\nMore open.', ':::gm::: ZZSECRET :::\nopen', ':::for Wren\nZZSECRET\n:::', 'Open.\n:::gm ZZSECRET first\n\n\nand more\n:::  \nEnd.', 'Open.\n:::gm ZZSECRET never closed\nmore\n\n', 'Open.\n\n- one\n- ', 'Open.\n\n:::gm\nZZSECRET\n\n1. one\n2. \n:::', 'Open.\n\n:::gm\nZZSECRET\n\n1. one\n2. ']

/** Many thousands of looks: Playwright's own expect is too slow for these two. */
const must = (ok: boolean, what: string, where: unknown) => {
  if (!ok) throw new Error(`${what}: ${JSON.stringify(where)}`)
}

test('what is typed in the box that waits for the editor never touches a passage’s marker, wherever the caret is', () => {
  for (const text of CARET_TEXTS.map((t) => t.replace(/\r\n?/g, '\n'))) {
    const same = (t: string) => markersOf(t) === markersOf(text)
    for (let at = 0; at <= text.length; at++) {
      const where = passageAt(text, at)
      for (const words of ['x', ' ', '\n', 'gm', ':', ':::', 'two words', '\n:::\n']) {
        const r = typedWhileWaiting(text, text.slice(0, at) + words + text.slice(at), at + words.length)
        const line = [text, at, words, r]
        if (words === 'x' || words === 'two words') must(!!r, 'an ordinary word is never refused', line)
        if (!r) continue
        must(same(r.text), 'every marker is as it was', line)
        must(!where || passageAt(r.text, r.caret) === where, 'the caret is in the passage it was in', line)
        must(!playersGet(r.text).includes('ZZSECRET'), 'nothing in a passage comes out for players', line)
        must(r.text.slice(r.caret - words.length, r.caret) === words, 'nothing typed is dropped, and the caret is right after it', line)
        must(r.text.length >= text.length + words.length, 'nothing else is dropped', line)
      }
    }
    // Rubbing out, or cutting any stretch, can't take a marker with it.
    for (let at = 1; at <= text.length; at++)
      for (const cut of [1, 2, 7, 40]) {
        const from = Math.max(0, at - cut)
        const r = typedWhileWaiting(text, text.slice(0, from) + text.slice(at), from)
        if (r) must(same(r.text) && passageAt(r.text, r.caret) === passageAt(text, from), 'a cut changes no passage', [text, from, at])
      }
  }
})

test('the caret handed from that box to the editor stays in its passage, from every place in every text', () => {
  for (const text of CARET_TEXTS)
    for (let at = 0; at <= text.replace(/\r\n/g, '\n').length; at++)
      for (const wrote of [false, true]) {
        const where = [text, at, wrote]
        const { doc, sources, pos } = placeCaret(text, [at, at], wrote)
        // The text is as it was, to the letter (a space or a list line just typed aside), with every passage.
        // (a passage with words on its marker's line is written the usual way once an empty line is put in it)
        const still = serializeMarkdown(doc, sources)
        must(still.safe && markersOf(still.text).replaceAll(':true', ':false\nclose').replace(/\nclose$/, '') === markersOf(text).replaceAll(':true', ':false\nclose').replace(/\nclose$/, ''), 'every passage is as it was', [...where, still])
        if (!wrote && !/^[ \t]*:::[ \t]*(gm[ \t:]*[^ \t:\n\r]|.*:::)/im.test(text)) must(still.text === text, 'the text is as it was', [...where, still])
        // A word typed there is in the very passage the caret was in: read from the text it is saved as.
        const typed = serializeMarkdown(new Transform(doc).insert(pos, schema.text('aZQXa')).doc, sources)
        const line = secretLines(typed.text).filter((l) => l[1].includes('ZQX'))
        must(typed.safe && line.length === 1 && line[0][0] === passageAt(text.replace(/\r\n?/g, '\n'), at), 'the next word is in the caret’s passage', [...where, typed])
        must(!playersGet(typed.text).includes('ZZSECRET'), 'nothing in a passage comes out for players', [...where, typed])
      }
  // A selection across an edge: the side in the passage is the one that counts.
  const text = 'Open.\n\n:::gm\nZZSECRET\n:::\n\nMore.'
  for (const [from, to] of [[2, 16], [16, text.length]] as const) {
    const { doc, pos } = placeCaret(text, [from, to], false)
    expect(secretsAround(doc.resolve(pos))).toBe('/gm:')
  }
})

/** A page being written on a slow connection: the plain box waits, and `letGo` lets the formatted editor arrive. */
async function slowly(page: Page, slug: string, row: Record<string, unknown> & { id: string }) {
  await putBack(page, 'entities', [[row.id, row]])
  let letGo = () => {}
  const gate = new Promise<void>((r) => (letGo = r))
  await page.unroute(/FormattedEditor-[^/]*\.js/)
  await page.route(/FormattedEditor-[^/]*\.js/, async (route) => {
    await gate
    await route.continue()
  })
  await page.goto(`/w/${slug}/p/${row.id}?edit=1`)
  const waiting = page.locator('textarea[aria-label="Description"]')
  await waiting.click()
  const formatted = page.locator('.pm-text[aria-label="Description"]')
  return {
    waiting,
    formatted,
    letGo,
    select: (from: number, to = from) => waiting.evaluate((el: HTMLTextAreaElement, [a, b]) => el.setSelectionRange(a, b), [from, to]),
    now: () => waiting.evaluate((el: HTMLTextAreaElement) => ({ text: el.value, sel: [el.selectionStart, el.selectionEnd] })),
    arrive: async () => {
      letGo()
      await expect(formatted).toBeFocused()
    },
    save: async () => {
      await page.getByRole('button', { name: 'Save', exact: true }).click()
      await expect(page).not.toHaveURL(/edit=1/)
      return String((await getRecord(page, 'entities', row.id))?.body)
    },
  }
}
const slowPage = (id: string, worldId: string, body: string) => ({ id, worldId, type: 'lore', name: 'Slow page', summary: '', body, gmNotes: '', visibility: 'players', tags: [], fields: [], createdAt: Date.now(), updatedAt: Date.now() + 1 })

test('a key refused in the box that waits for the editor leaves the caret where it was: the next words stay in the GM-only passage', async ({ page, world, device, atlas }) => {
  test.setTimeout(120_000)
  const id = `refused-${device}`
  const body = 'Open words.\n\n:::gm\nThe duke is dead.\n:::\n\nMiddle words.\n\n:::for Wren\nOnly for Wren.\n:::\n\nThe last paragraph everyone reads.'
  const at = (s: string, past = false) => body.indexOf(s) + (past ? s.length : 0)
  const afterWords = at('The duke is dead.', true)
  const insert = (text: string) => page.evaluate((t) => document.execCommand('insertText', false, t), text)
  const back = (n = 1) => async () => {
    for (let i = 0; i < n; i++) await page.keyboard.press('Backspace')
  }
  const del = (n = 1) => async () => {
    for (let i = 0; i < n; i++) await page.keyboard.press('Delete')
  }
  const cases: [string, number, number, () => Promise<unknown>][] = [
    ['Backspace at the start of the passage', at('The duke'), at('The duke'), back()],
    ['Backspace at the end of the opening line', at(':::gm', true), at(':::gm', true), back()],
    ['Backspace in the opening line', at(':::gm') + 3, at(':::gm') + 3, back()],
    ['Delete at the start of the opening line', at(':::gm'), at(':::gm'), del()],
    ['Delete at the end of the opening line', at(':::gm', true), at(':::gm', true), del()],
    ['Delete at the end of the passage', afterWords, afterWords, del()],
    ['Backspace at the end of the closing line', at('\n:::\n\nMiddle') + 4, at('\n:::\n\nMiddle') + 4, back()],
    ['Backspace at the start of the closing line', at('\n:::\n\nMiddle') + 1, at('\n:::\n\nMiddle') + 1, back()],
    ['Delete in the closing line', at('\n:::\n\nMiddle') + 2, at('\n:::\n\nMiddle') + 2, del()],
    ['Backspace in a name', at('for Wren', true), at('for Wren', true), back()],
    ['Backspace at the start of Wren’s passage', at('Only for'), at('Only for'), back()],
    ['Delete at the end of Wren’s passage', at('for Wren.', true), at('for Wren.', true), del()],
    ['a cut across the opening line', at('words.\n\n:::gm'), at('duke'), () => page.keyboard.press('Control+x')],
    ['a cut across the closing line', at('dead'), at('Middle'), () => page.keyboard.press('Control+x')],
    ['the whole page chosen and typed over', 0, body.length, () => page.keyboard.type('ZQall')],
    ['typing over a choice that crosses an edge', at('dead'), at('Middle'), () => page.keyboard.type('ZQover')],
    ['a passage pasted in', at('Middle'), at('Middle'), () => insert('\n:::gm\nx\n:::\n')],
    ['a closing line pasted in', at('is dead'), at('is dead'), () => insert('x\n:::\ny')],
    ['Backspace held at the start of the passage', at('The duke'), at('The duke'), back(25)],
    ['Delete held at the end of the passage', afterWords, afterWords, del(25)],
  ]
  await open(page, `/w/${world.slug}`)
  try {
    const slow = await slowly(page, world.slug, slowPage(id, world.id, body))
    for (const [what, from, to, act] of cases) {
      await slow.select(from, to)
      await act()
      // Nothing changed, not even the caret.
      expect(await slow.now(), what).toEqual({ text: body, sel: [from, to] })
    }
    await expect(page.locator('.undo-toast')).toContainText('where a hidden passage starts or ends')

    // And what is typed after a refusal is where the caret was: every one of these is in the GM-only passage.
    let words = 0
    for (const [from, act] of [[':::gm\n', back()], [':::gm', back()], ['is dead.', del()], [':::gm\n', back(12)]] as const) {
      const now = (await slow.now()).text
      await slow.select(now.indexOf(from) + from.length)
      await act()
      await page.keyboard.type(`ZQWORD${++words} `)
    }
    // A new line in the middle of a marker's line goes beside it, inside.
    const now = (await slow.now()).text
    await slow.select(now.indexOf(':::gm') + 4)
    await page.keyboard.press('Enter')
    await page.keyboard.type('ZQWORD5 ')
    expect((await slow.now()).text).toContain(':::gm\n\nZQWORD5 ')
    // Held in the second word, it rubs out to the marker and no further.
    const duke = (await slow.now()).text.indexOf('duke')
    await slow.select(duke)
    await back(60)()
    await page.keyboard.type('ZQWORD6 ')
    // The editor arrives, and the words go on where they were.
    await slow.arrive()
    await page.keyboard.type('ZQWORD7')
    const saved = await slow.save()
    for (const i of [3, 6, 7]) expect(saved).toContain(`ZQWORD${i}`)
    expect(playersGet(saved)).toBe(playersGet(body))
    expect(passages(saved)).toBe(passages(body))
    const player = await atlas.context.newPage()
    try {
      await setView(player, world, 'player')
      await open(player, `/w/${world.slug}/p/${id}`)
      await expect(player.locator('.entity-prose')).toContainText('The last paragraph everyone reads.')
      const read = await allText(player)
      expect(read).not.toContain('ZQWORD')
      expect(read).not.toContain('dead')
    } finally {
      await player.close()
    }
  } finally {
    await page.evaluate((key) => localStorage.setItem(key, 'gm'), `viewMode.${world.id}`)
    await putBack(page, 'entities', [[id, null]])
  }
})

test('a word put together by a phone’s keyboard on a passage’s own line keeps its letters, once each, inside the passage', async ({ page, world, device }) => {
  const id = `composed-${device}`
  const body = 'Open words.\n\n:::gm\nThe duke is dead.\n:::\n\nEnd.'
  await open(page, `/w/${world.slug}`)
  const cdp = await page.context().newCDPSession(page)
  const compose = async (word: string, done = true) => {
    for (let i = 1; i <= word.length; i++) await cdp.send('Input.imeSetComposition', { text: word.slice(0, i), selectionStart: i, selectionEnd: i })
    if (done) await cdp.send('Input.insertText', { text: word })
  }
  try {
    const slow = await slowly(page, world.slug, slowPage(id, world.id, body))
    await slow.select(body.indexOf(':::gm') + 5)
    await compose('hidden')
    expect((await slow.now()).text).toBe(body.replace(':::gm\n', ':::gm\nhidden\n'))
    await page.keyboard.type(' too')
    // The editor arriving in the middle of a word keeps its letters.
    await slow.select((await slow.now()).text.indexOf(':::\n\nEnd'))
    await compose('later', false)
    await slow.arrive()
    await page.keyboard.type('+on')
    const saved = await slow.save()
    expect(saved).toBe('Open words.\n\n:::gm\nhidden too The duke is dead. later+on\n:::\n\nEnd.')
    expect(playersGet(saved)).toBe(playersGet(body))
  } finally {
    await putBack(page, 'entities', [[id, null]])
  }
})

test('the editor arriving with the caret just before a heading, a list, a table or anything else keeps it as it is', async ({ page, world, device }) => {
  test.setTimeout(240_000)
  const id = `before-blocks-${device}`
  const blocks: [string, string][] = [
    ['heading', '# The Hall'],
    ['bullet list', '- one\n- two'],
    ['numbered list', '1. first\n2. second'],
    ['ticked list', '- [x] done\n- [ ] not'],
    ['table', '| A | B |\n| --- | --- |\n| 1 | 2 |'],
    ['quote', '> said the duke\n> twice'],
    ['code', '```\nlet a = 1\n```'],
    ['line', '---'],
    ['picture', `![a picture](asset:${A_PICTURE})`],
    ['link', '[[Wren Ash]] walks'],
    ['roll', '`roll:2d6` and roll:1d8+3'],
    ['GM-only passage', ':::gm\nZZSECRET plan\n:::'],
    ['Wren’s passage', ':::for Wren\nZZSECRET gift\n:::'],
  ]
  await open(page, `/w/${world.slug}`)
  try {
    for (const [what, block] of blocks) {
      const body = `Text.\n\n${block}\n\nEnd`
      const slow = await slowly(page, world.slug, slowPage(id, world.id, body))
      // A new line in front of it, and the editor arrives: the next edit is somewhere else.
      await slow.select(body.indexOf(block))
      await page.keyboard.press('Enter')
      await slow.arrive()
      await page.keyboard.press('Control+End')
      await page.keyboard.type('!')
      const saved = await slow.save()
      expect(saved, what).toBe(`Text.\n\n\n${block}\n\nEnd!`)
      expect(playersGet(saved), what).not.toContain('ZZSECRET')
    }
  } finally {
    await putBack(page, 'entities', [[id, null]])
  }
})

test('a tap in the waiting box, then words typed once the editor is there: they go where the tap was, never out of a passage', async ({ page, world, device }) => {
  test.setTimeout(240_000)
  const id = `tapped-${device}`
  const gm = (inside: string) => `Open words.\n\n:::gm\n${inside}\n:::\n\nEnd.`
  // (¦ is the tap; what is saved then, with the word typed)
  const taps: [string, string][] = [
    [gm('Killed by [[Wr¦en]] at night.'), gm('Killed by [[Wren]]ZQ at night.')],
    [gm('Killed by [Wren](https://x.exam¦ple/a) at night.'), ''],
    [gm('Secret.\n¦'), gm('Secret.\n\nZQ')],
    [gm('Secret.\n\n| A | B |\n| --¦- | --- |\n| 1 | 2 |'), gm('Secret.\n\n| A | BZQ |\n| --- | --- |\n| 1 | 2 |')],
    [gm('- one\n- two\n\n![a](asset:123e¦4567-e89b-12d3-a456-426614174000)'), ''],
    ['Open words.\n\n:::for Wren¦\nSecret.\n:::\n\nEnd.', 'Open words.\n\n:::for Wren\nZQ\n\nSecret.\n:::\n\nEnd.'],
    ['Open words.\n\n:::gm\nSecret.\n:¦::\n\nEnd.', 'Open words.\n\n:::gm\nSecret.\n\nZQ\n:::\n\nEnd.'],
    // And in the open text, a tap is where it was.
    ['Open words.\n\nSee [[Wr¦en]] now.\n\nEnd.', 'Open words.\n\nSee [[Wren]]ZQ now.\n\nEnd.'],
    ['# The H¦all\n\n1. one\n2. two', '# The HZQall\n\n1. one\n2. two'],
    ['# The Hall\n\n1. one\n2. t¦wo', '# The Hall\n\n1. one\n2. tZQwo'],
    // Lines as Windows ends them.
    ['One.\r\n\r\nTwo.\r\n\r\n:::gm\r\nsecret p¦lan\r\n:::\r\n\r\nEnd.', 'One.\r\n\r\nTwo.\r\n\r\n:::gm\r\nsecret pZQlan\r\n:::\r\n\r\nEnd.'],
  ]
  await open(page, `/w/${world.slug}`)
  try {
    for (const [tapped, wanted] of taps) {
      const body = tapped.replace('¦', '')
      const slow = await slowly(page, world.slug, slowPage(id, world.id, body))
      await slow.select(tapped.replace(/\r\n/g, '\n').indexOf('¦'))
      await slow.arrive()
      await page.keyboard.type('ZQ')
      const saved = await slow.save()
      if (wanted) expect(saved, tapped).toBe(wanted)
      expect(saved, tapped).toContain('ZQ')
      if (tapped.includes(':::')) expect(playersGet(saved), tapped).toBe(playersGet(body))
    }
  } finally {
    await putBack(page, 'entities', [[id, null]])
  }
})

test('typing before the formatted editor has come is kept: the box takes it, and the caret goes on in the editor where it was', async ({ page, world, device }) => {
  const id = `early-typing-${device}`
  const s1 = world.session(1)
  const now = Date.now()
  await open(page, `/w/${world.slug}`)
  const session = (await getRecord(page, 'sessions', s1.id))!
  const row = { id, worldId: world.id, type: 'lore', name: 'Early typing', summary: '', body: 'First **bold** line.\n\nMiddle line.\n\n* starred\n\nLast line.', gmNotes: '', visibility: 'gm', tags: [], fields: [], createdAt: now, updatedAt: now + 1 }
  await putBack(page, 'entities', [[id, row]])
  // A slow connection: the editor's file waits until the test lets it go.
  let letGo = () => {}
  const hold = async () => {
    const gate = new Promise<void>((r) => (letGo = r))
    await page.unroute(/FormattedEditor-[^/]*\.js/)
    await page.route(/FormattedEditor-[^/]*\.js/, async (route) => {
      await gate
      await route.continue()
    })
  }
  const box = page.getByRole('textbox', { name: 'Description' })
  const waiting = page.locator('textarea[aria-label="Description"]')
  const formatted = page.locator('.pm-text[aria-label="Description"]')
  try {
    // At the end: a new paragraph and a space just typed are still there when the editor takes over.
    await hold()
    await page.goto(`/w/${world.slug}/p/${id}?edit=1`)
    await waiting.click()
    await page.keyboard.press('Control+End')
    await page.keyboard.type('\n\nThe duke ')
    letGo()
    await expect(formatted).toBeFocused()
    await page.keyboard.type('lies, always')
    await expect(box.locator('p').last()).toHaveText('The duke lies, always')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    // (nothing else on the page is written differently)
    await expect.poll(async () => (await getRecord(page, 'entities', id))?.body).toBe(`${row.body}\n\nThe duke lies, always`)

    // In the middle of a line, with every key a while apart and the swap somewhere among them.
    await putBack(page, 'entities', [[id, row]])
    await hold()
    await page.goto(`/w/${world.slug}/p/${id}?edit=1`)
    await waiting.click()
    await waiting.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(el.value.indexOf(' line.\n\n*'), el.value.indexOf(' line.\n\n*')))
    const words = ' of the night, when nobody is looking and the bells have stopped,'
    const typing = page.keyboard.type(words, { delay: 15 })
    setTimeout(() => letGo(), 200)
    await typing
    await expect(formatted).toBeFocused()
    await expect(box).toContainText(`Middle${words} line.`)
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(async () => (await getRecord(page, 'entities', id))?.body).toBe(row.body.replace('Middle', `Middle${words}`))

    // Only clicked, nothing typed: the caret is handed on and the text is the same to the letter.
    await putBack(page, 'entities', [[id, row]])
    await hold()
    await page.goto(`/w/${world.slug}/p/${id}?edit=1`)
    await waiting.click()
    await page.keyboard.press('Control+End')
    letGo()
    await expect(formatted).toBeFocused()
    await page.keyboard.type('!')
    await expect(box.locator('p').last()).toHaveText('Last line.!')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(async () => (await getRecord(page, 'entities', id))?.body).toBe(`${row.body}!`)

    // A page that ends in a GM-only passage: words typed after its last line are players' to read, the passage isn't.
    const secret = { ...row, visibility: 'players', body: 'Open.\n\n:::gm\nZZSECRET plan\n:::' }
    await putBack(page, 'entities', [[id, secret]])
    await hold()
    await page.goto(`/w/${world.slug}/p/${id}?edit=1`)
    await waiting.click()
    await waiting.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(el.value.indexOf('gm') + 2, el.value.indexOf('gm') + 2))
    await page.keyboard.type('hidden ')
    await page.keyboard.press('Control+End')
    await page.keyboard.type('Shown ')
    letGo()
    await expect(formatted).toBeFocused()
    await page.keyboard.type('later')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(async () => playersGet(String((await getRecord(page, 'entities', id))?.body))).toContain('Shown later')
    const saved = String((await getRecord(page, 'entities', id))?.body)
    expect(playersGet(saved)).not.toContain('ZZSECRET')
    expect(playersGet(saved)).not.toContain('hidden')
    expect(saved).toContain('hidden')

    // A box that saves behind each key (a session's recap), where the saved text comes back a moment late.
    await hold()
    await page.goto(`/w/${world.slug}/s/${s1.id}?end=1`)
    const recap = page.locator('textarea[aria-label="The players’ recap"]')
    await recap.click()
    await page.keyboard.press('Control+End')
    const more = 'And then the lamps went out, one by one, along the whole of the river.'
    const recapping = page.keyboard.type(more)
    setTimeout(() => letGo(), 60)
    await recapping
    await expect(page.locator('.pm-text[aria-label="The players’ recap"]')).toBeFocused()
    await page.keyboard.type(' All of them.')
    await expect.poll(async () => String((await getRecord(page, 'sessions', s1.id))?.recap)).toContain(`${more} All of them.`)
  } finally {
    letGo()
    await putBack(page, 'sessions', [[s1.id, session]])
    await putBack(page, 'entities', [[id, null]])
  }
})

test('a web address typed without https:// is a web link, not a page of the app', () => {
  expect(webAddress(' example.com ')).toBe('https://example.com')
  expect(webAddress('www.example.co.uk/maps?x=1#top')).toBe('https://www.example.co.uk/maps?x=1#top')
  for (const as of ['https://example.com', 'http://example.com', 'mailto:me@example.com', '/w/vael-ardith/p/start-here', '#top', 'the-ninth-lantern', 'someone@example.com']) expect(webAddress(as)).toBe(as)
})
