import type { Browser, BrowserContext } from '@playwright/test'
import { unzipSync, strFromU8 } from 'fflate'
import { readFileSync } from 'node:fs'
import { expect, open, setView, test, type Device, type Page } from './fixtures'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { makePlayerCopy, offline } from './lib/playerCopy'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { PORT } from './lib/server'
import { readDatabase, TEST_STORY, type World } from './lib/world'
import type { Entity, Session } from '../src/db'
import { bookTitle, chaptersOf, checkPrompt, countWords, dropText, inBook, moveChapter, pagesNamedIn, placeChapter, paragraphsOf, partTitle, pieceLine, pieceStory, placesOf, readersText, sessionBits, storyNote, usedIn, withComment, withStoryNote } from '../src/story'
import { blocksOf, bookOf, fileName, fitCover, hasChapters, toDocx, toEpub } from '../src/storyExport'
import { EditorState, TextSelection } from 'prosemirror-state'
import { parseMarkdown } from '../src/editor/markdownDoc'
import { findAll, findNote, pickedWords } from '../src/editor/margin'

/**
 * The story writer (the Stories area under History; on a phone the last tab of Story): a story is a book of chapters written beside the world.
 *  - the sums: the order of chapters, what counts as a word, what a session offers, what is used;
 *  - the files: Word and ebook, with private passages and set-aside chapters left out;
 *  - the GM writes a chapter, drops in moments from a session (marked Used) and links a page;
 *  - a story and its chapters stay out of the world's lists and search;
 *  - players read only what is marked for them, and a joined player sends a chapter in;
 *  - the GM takes a player's chapter: tagged with their name, beside the story until added.
 */

const page0 = (over: Partial<Entity>): Entity => ({ id: 'x', worldId: 'w', type: 'custom', name: '', summary: '', body: '', gmNotes: '', visibility: 'gm', tags: [], fields: [], createdAt: 1, updatedAt: 1, ...over }) as Entity
const chapter = (id: string, over: Partial<Entity> = {}) => page0({ id, customType: 'chapter', parentId: 's', name: id, ...over })

test('the sums: chapter order, words a reader gets, what a session offers, what is used', () => {
  const story = page0({ id: 's', customType: 'story', name: 'The Road' })
  const pages = [chapter('c', { storyOrder: 3 }), chapter('a', { storyOrder: 1 }), chapter('late', { createdAt: 9 }), chapter('b', { storyOrder: 2, storyAside: true }), chapter('other', { parentId: 'elsewhere' }), story]
  const all = chaptersOf('s', pages)
  expect(all.map((c) => c.id)).toEqual(['a', 'b', 'c', 'late'])
  expect(inBook(all).map((c) => c.id)).toEqual(['a', 'c', 'late'])
  // Moving one chapter renumbers only what changed, and the ends don't move.
  expect(moveChapter(inBook(all), 'c', -1)).toEqual({ c: 1, a: 2, late: 3 })
  expect(moveChapter(inBook(all), 'a', -1)).toEqual({})

  // A reader's words: no private passages, no Markdown marks, a link counts as its name.
  const text = '# The Ford\n\nIlse met [[Dannic Rook|the drowned man]] **alone**.\n\n:::gm\nHe is her brother. Nobody knows.\n:::\n\n- one\n- two'
  expect(readersText(text)).not.toContain('brother')
  expect(countWords(text)).toBe(10)
  expect(paragraphsOf('## Heading\n\nFirst line\nstill first.\n\n- a list item\n- [x] done item\n\n![pic](asset:1)\n\n:::gm\nhidden\n:::')).toEqual(['First line still first.', 'a list item', 'done item'])

  // A session offers its moments and quotes, the recap by paragraph, then the GM's own notes and what changed.
  const session = { highlights: [{ id: 'h1', kind: 'quote', text: 'Which lantern is lit?', who: 'The Captain' }, { id: 'h2', kind: 'award', text: 'Longest breath', who: 'Fen' }, { id: 'h3', kind: 'moment', text: '  ' }], recap: 'They went under the ford.\n\nThey came back.', notes: 'The plan.', happened: 'Vosk lied.', ledger: [{ id: 'l1', at: 1, text: 'Dannic: laid to rest' }] } as unknown as Session
  const bits = sessionBits(session)
  expect(bits.map((b) => b.kind)).toEqual(['quote', 'award', 'recap', 'recap', 'note', 'change'])
  expect(bits.filter((b) => b.own).map((b) => b.text)).toEqual(['Vosk lied.', 'Dannic: laid to rest'])
  expect(dropText(bits[0])).toBe('“Which lantern is lit?” (The Captain)')
  expect(dropText(bits[1])).toBe('Longest breath: Fen')
  // The same words keep the same key, so "Used" stays true.
  expect(sessionBits(session).map((b) => b.key)).toEqual(bits.map((b) => b.key))

  // The writer's notes on a chapter live on the GM's own screen, and go when emptied.
  const gm = withStoryNote({ gmScreen: undefined }, 'a', { session: 's1', used: ['h:h1'] })
  expect(storyNote({ gmScreen: gm }, 'a')).toEqual({ session: 's1', used: ['h:h1'] })
  expect([...usedIn({ gmScreen: gm }, all)]).toEqual(['h:h1'])
  expect(withStoryNote({ gmScreen: gm }, 'a', null).storyNotes).toBeUndefined()

  // A player's chapter travels as a suggested page whose line names the story (the GM's id of it).
  expect(pieceLine('test-story@m0a1b2c3d')).toBe('story:test-story')
  expect(pieceStory({ name: 'x', summary: 'story:test-story' })).toBe('test-story')
  expect(pieceStory({ name: 'x', summary: 'A story: about bells' })).toBeUndefined()
  expect(pieceStory({ name: 'x', summary: 'story:test-story', base: {} })).toBeUndefined()

  // Pages a text names, most-named first; a short name or part of a longer word doesn't count.
  const world = [page0({ id: 'p1', type: 'npc', name: 'Ilse Marrow', aliases: ['the Captain'] }), page0({ id: 'p2', type: 'location', name: 'Ford' }), page0({ id: 'p3', type: 'location', name: 'Low Quay' }), page0({ id: 'p4', type: 'npc', name: 'Tam' })]
  expect(pagesNamedIn('The Captain crossed the ford. [[Ilse Marrow]] did not afford to wait for Tam.', world).map((e) => e.id)).toEqual(['p1', 'p2'])

  // The check asks for inconsistencies only, and never for writing.
  const prompt = checkPrompt({ world: { name: 'Vael' }, story, chapters: [{ n: 1, chapter: chapter('a', { name: 'Payday', body: 'Ilse met [[Dannic Rook]].', storyBy: 'Sam' }) }], whole: true, pages: ['# Dannic Rook\nDead.'], sessions: [] })
  expect(prompt).toContain('## 1. Payday (written by Sam)')
  expect(prompt).toContain('Ilse met Dannic Rook.')
  expect(prompt).toContain('Do not rewrite the story, continue it')
  expect(prompt).not.toContain('<sessions>')
})

test('the files: a Word document and an ebook, without private passages or chapters kept aside', () => {
  const story = page0({ id: 's', customType: 'story', name: 'The Road: a "Tale" <1>', summary: 'Five strangers & a debt.' })
  const body = 'She came at **dawn**, by [[Lantern Hill]].\n\n## The ledger\n\n- a seal\n  - cracked\n- nine questions\n\n1. The pay.\n\n> "You are owed."\n\n:::gm\nSECRETWORD she is the niece.\n:::\n\n---\n\nShe left.'
  const chapters = [chapter('a', { name: 'The Assessor', body, storyOrder: 1 }), chapter('b', { name: 'Set aside', body: 'ASIDEWORD', storyOrder: 2, storyAside: true }), chapter('c', { name: '', body: 'Last.', storyOrder: 3, storyBy: 'Sam' })]
  const book = bookOf(story, chapters, 'Brayden')
  expect(book.chapters.map((c) => c.title)).toEqual(['The Assessor', 'Chapter 2'])
  expect(blocksOf(body).map((b) => b.kind)).toEqual(expect.arrayContaining(['p', 'h', 'li', 'quote', 'rule']))
  expect(fileName(story.name)).toBe('The Road a Tale 1')
  // Words typed between < and > are words; a web page's own tags and comments are not (HISTORY-33).
  const said = (text: string) => blocksOf(text).map((b) => b.runs.map((r) => r.text).join(''))
  expect(said('never once <blinked>.')).toEqual(['never once <blinked>.'])
  expect(said('<sighs> She left.')).toEqual(['<sighs> She left.'])
  expect(said('A <b>bold</b> word<!-- HIDDENWORD -->, <note text="HIDDENWORD">.')).toEqual(['A bold word, .'])

  const docx = unzipSync(toDocx(book))
  expect(Object.keys(docx)).toEqual(expect.arrayContaining(['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml']))
  const doc = strFromU8(docx['word/document.xml'])
  expect(doc).toContain('The Road: a &quot;Tale&quot; &lt;1&gt;')
  expect(doc).toContain('Five strangers &amp; a debt.')
  expect(doc).toContain('Lantern Hill')
  expect(doc).toContain('<w:b/>')
  expect(doc).not.toMatch(/SECRETWORD|ASIDEWORD|\[\[/)

  const made = toEpub(book)
  // An ebook reader wants the "mimetype" file first and not squeezed: bytes 30 on are its name, then its text.
  expect(strFromU8(made.slice(30, 38))).toBe('mimetype')
  expect(strFromU8(made.slice(38, 58))).toBe('application/epub+zip')
  const epub = unzipSync(made)
  expect(Object.keys(epub)).toEqual(expect.arrayContaining(['META-INF/container.xml', 'OEBPS/content.opf', 'OEBPS/nav.xhtml', 'OEBPS/toc.ncx', 'OEBPS/title.xhtml', 'OEBPS/chapter-001.xhtml', 'OEBPS/chapter-002.xhtml']))
  expect(epub['OEBPS/chapter-003.xhtml']).toBeUndefined()
  const first = strFromU8(epub['OEBPS/chapter-001.xhtml'])
  expect(first).toContain('<h1>The Assessor</h1>')
  expect(first).toContain('<strong>dawn</strong>')
  expect(first).toMatch(/<ul>\s*<li>a seal\s*<ul>\s*<li>cracked\s*<\/li>\s*<\/ul>\s*<\/li>/)
  expect(first).toContain('<blockquote>')
  expect(first).not.toMatch(/SECRETWORD|\[\[/)
  expect(strFromU8(epub['OEBPS/chapter-002.xhtml'])).toContain('Sam')
  expect(strFromU8(epub['OEBPS/content.opf'])).toContain('<dc:creator>Brayden</dc:creator>')
})

test('the book: parts, Word’s own lists, a cover, the typeface and page size', () => {
  const story = page0({ id: 's', customType: 'story', name: 'The Road', imageId: 'pic', storyFont: 'palatino', storyPage: 'trade' })
  const pages = [
    chapter('a', { name: 'Before', storyOrder: 1, body: '1. one\n2. two\n\nBetween.\n\n3. three\n4. four\n\n- a\n  1. nested' }),
    chapter('p1', { name: 'The Long Road', storyOrder: 2, storyPart: true, body: '*All roads.*' }),
    chapter('b', { name: '', storyOrder: 3 }),
    chapter('p2', { name: '', storyOrder: 4, storyPart: true }),
    chapter('c', { name: 'Home', storyOrder: 5 }),
  ]
  const book = inBook(chaptersOf('s', pages))
  const places = placesOf(book)
  // Chapters are numbered straight through; parts apart.
  expect(book.map((c) => bookTitle(c, places.get(c.id)))).toEqual(['Before', 'Part One: The Long Road', 'Chapter 2', 'Part Two', 'Home'])
  expect(partTitle({ name: '' }, 21)).toBe('Part 21')
  expect(moveChapter(book, 'b', -1)).toEqual({ b: 2, p1: 3 })

  const cover = { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), mime: 'image/jpeg' as const, width: 600, height: 900 }
  const made = bookOf(story, pages, 'Brayden', cover)
  expect(hasChapters(made)).toBe(true)
  expect(hasChapters(bookOf(story, [pages[1]], ''))).toBe(false)
  expect(made.chapters.map((c) => [c.part ?? false, c.label ?? '', c.title])).toEqual([
    [false, '', 'Before'],
    [true, 'Part One', 'The Long Road'],
    [false, '', 'Chapter 2'],
    [true, 'Part Two', 'Part Two'],
    [false, '', 'Home'],
  ])
  // A tall cover fits the page's height, keeping its shape.
  const fit = fitCover(cover, made.page)
  expect(fit.cx / fit.cy).toBeCloseTo(600 / 900, 3)
  expect(fit.cy).toBeLessThanOrEqual((made.page.h - 2 * made.page.margin) * 635)

  const docx = unzipSync(toDocx(made))
  expect(Object.keys(docx)).toEqual(expect.arrayContaining(['word/numbering.xml', 'word/media/cover.jpg']))
  const doc = strFromU8(docx['word/document.xml'])
  const numbering = strFromU8(docx['word/numbering.xml'])
  const rels = strFromU8(docx['word/_rels/document.xml.rels'])
  // Lists are Word's own (no typed bullets), each list numbered from its own start.
  expect(doc).not.toContain('•')
  expect(doc.match(/<w:numPr>/g)?.length).toBe(6)
  expect(numbering.match(/<w:num w:numId=/g)?.length).toBe(3)
  expect(numbering).toContain('<w:start w:val="3"/>')
  expect(numbering).toMatch(/<w:abstractNum w:abstractNumId="2">.*?w:val="bullet".*?<w:lvl w:ilvl="1"><w:start w:val="1"\/><w:numFmt w:val="decimal"/)
  expect(rels).toContain('numbering.xml')
  expect(rels).toContain('media/cover.jpg')
  expect(doc).toContain('r:embed="rIdCover"')
  // Parts head their chapters in the navigation pane: chapters sit a level under them.
  expect(doc).toContain('<w:pStyle w:val="PartLabel"/>')
  expect(doc).toMatch(/<w:pStyle w:val="Heading1"\/><w:outlineLvl w:val="1"\/>/)
  // The paperback page, in Palatino at 11 points.
  expect(doc).toContain('<w:pgSz w:w="8640" w:h="12960"/>')
  const styles = strFromU8(docx['word/styles.xml'])
  expect(styles).toContain('w:ascii="Palatino Linotype"')
  expect(styles).toContain('<w:sz w:val="22"/>')

  const epub = unzipSync(toEpub(made))
  expect(Object.keys(epub)).toEqual(expect.arrayContaining(['OEBPS/cover.jpg', 'OEBPS/cover.xhtml', 'OEBPS/part-002.xhtml', 'OEBPS/chapter-003.xhtml']))
  const opf = strFromU8(epub['OEBPS/content.opf'])
  expect(opf).toContain('properties="cover-image"')
  expect(opf).toMatch(/<spine toc="ncx"><itemref idref="cover"/)
  const nav = strFromU8(epub['OEBPS/nav.xhtml'])
  expect(nav).toMatch(/Part One: The Long Road<\/a><ol><li><a href="chapter-003.xhtml">Chapter 2<\/a><\/li><\/ol>/)
  expect(nav).toMatch(/<li><a href="chapter-001.xhtml">Before<\/a><\/li>/)
  expect(strFromU8(epub['OEBPS/style.css'])).toContain("'Palatino Linotype'")
  expect(strFromU8(epub['OEBPS/part-002.xhtml'])).toContain('<em>All roads.</em>')
})

test('comments in the margin: found again by their words, kept beside the chapter', () => {
  const { doc } = parseMarkdown('The old **king** died at dawn, near [[Lantern Hill]].\n\nAt dawn the bells rang.')
  // Bold or not, the words are the same words.
  expect(findAll(doc, 'old king died').length).toBe(1)
  expect(findAll(doc, 'at dawn').length).toBe(1)
  expect(findAll(doc, 'dawn').length).toBe(2)
  // A page link counts by its name, and whole.
  const link = findAll(doc, 'near Lantern Hill')[0]
  expect(doc.textBetween(link.from, link.to, ' ', (n) => String(n.attrs.target ?? ''))).toBe('near Lantern Hill')
  expect(findNote(doc, { id: 'x', quote: 'dawn', nth: 1 })!.from).toBe(findAll(doc, 'dawn')[1].from)
  expect(findNote(doc, { id: 'x', quote: 'dawn', nth: 5 })!.from).toBe(findAll(doc, 'dawn')[1].from)
  expect(findNote(doc, { id: 'x', quote: 'gone words' })).toBeUndefined()
  // Picking the second "dawn" (with a space either side) remembers it as the second.
  const second = findAll(doc, 'dawn')[1]
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, second.from - 1, second.to + 1) })
  expect(pickedWords(state)).toEqual({ quote: 'dawn', nth: 1 })
  const exact = EditorState.create({ doc, selection: TextSelection.create(doc, second.from, second.to) })
  expect(pickedWords(exact)).toEqual({ quote: 'dawn', nth: 1 })
  expect(pickedWords(EditorState.create({ doc }))).toBeNull()

  let list = withComment([], 'c1', { quote: 'dawn', nth: 1, text: 'Too early?', at: 5 })
  expect(list).toEqual([{ id: 'c1', quote: 'dawn', nth: 1, text: 'Too early?', at: 5 }])
  list = withComment(list, 'c1', { done: true })
  expect(list[0].done).toBe(true)
  expect(withComment(list, 'nope', { done: true })).toEqual(list)
  expect(withComment(list, 'c1', null)).toEqual([])
  const gm = withStoryNote({ gmScreen: undefined }, 'a', { comments: list })
  expect(gm.storyNotes?.a.comments?.length).toBe(1)
  expect(withStoryNote({ gmScreen: gm }, 'a', { comments: [] }).storyNotes).toBeUndefined()
})

/** Stories and chapters now in the database that are neither the tests' own story nor the example world's. */
async function madeHere(page: Page, world: World) {
  const own = new Set<string>([TEST_STORY.id, ...TEST_STORY.chapters.map((c) => c.id), ...world.dump.entities.map((e) => e.id)])
  const dump = await readDatabase(page)
  return dump.entities.filter((e) => e.type === 'custom' && (e.customType === 'story' || e.customType === 'chapter') && !own.has(e.id))
}

test('the GM starts a story, writes a chapter, drops in a moment from a session and links a page', async ({ page, world }) => {
  test.skip(test.info().project.name !== 'laptop', 'the same on a phone (the screens test opens the writer on a phone)')
  test.setTimeout(120_000)
  await page.goto('/')
  const session = world.session(1)
  const worldBefore = await getRecord(page, 'worlds', world.id)
  const sessionBefore = await patchRecord(page, 'sessions', session.id, {
    recap: 'The pay did not come.\n\nBy dusk the company was under the ford.',
    // The example's own write-up is left out, so the counts below are this test's.
    happened: '',
    highlights: [
      { id: 'hl1', kind: 'moment', text: 'Ilse held the ford alone with a lit wick-lamp.' },
      { id: 'hl2', kind: 'quote', text: 'Which lantern is lit?', who: 'The Cold Captain' },
    ],
  })
  try {
    await open(page, `/w/${world.slug}/stories`)
    await expect(page.locator('.story-card')).toContainText([TEST_STORY.name])
    await page.getByRole('button', { name: '+ New story' }).click()
    // A new story asks what it is called first.
    const about = page.getByRole('dialog', { name: 'About this story' })
    await about.getByLabel('Title', { exact: true }).fill('The Lantern Road')
    await about.getByLabel('Written by').fill('Brayden')
    await about.getByRole('button', { name: 'Save' }).click()
    await expect(page.locator('main h1')).toContainText('The Lantern Road')
    const made = await madeHere(page, world)
    const story = made.find((e) => e.customType === 'story')!
    const first = made.find((e) => e.customType === 'chapter')!
    expect(first).toMatchObject({ parentId: story.id, visibility: 'gm' })
    expect(story.visibility).toBe('gm')

    await page.getByLabel('Chapter title').fill('Payday')
    const text = page.locator('.story-desk .ProseMirror')
    await text.click()
    await page.keyboard.type('The rain had not stopped for three days.')

    // The session's wrap-up is beside the page: Add drops a line in as its own paragraph and marks it Used.
    const panel = page.getByRole('complementary', { name: 'To draw on' })
    await panel.getByRole('combobox', { name: 'Session' }).selectOption({ label: `#1 ${session.title} (4 to draw on)` })
    await expect(panel).toContainText('0 of 4 used')
    await panel.getByRole('button', { name: /^Add to the chapter: Ilse held the ford/ }).click()
    await panel.getByRole('button', { name: /^Add to the chapter: Which lantern/ }).click()
    await expect(text.locator('p')).toHaveText(['The rain had not stopped for three days.', 'Ilse held the ford alone with a lit wick-lamp.', '“Which lantern is lit?” (The Cold Captain)'])
    await expect(panel).toContainText('2 of 4 used')
    await expect(panel.locator('.story-bits li.used')).toHaveCount(2)
    await expect(page.locator('.story-desk .story-chip')).toHaveText('From session 1')

    // A page of the world, linked where the caret is.
    await panel.getByRole('button', { name: 'World pages' }).click()
    await panel.getByRole('searchbox').fill('Ilse Marr')
    await text.click()
    await page.keyboard.press('Control+End')
    await page.keyboard.type(' Beside her stood ')
    await panel.getByRole('button', { name: 'Link Ilse Marrow in the chapter' }).click()

    // It saves by itself: the chapter is a page of its own kind under the story, and what was used is on the GM's own screen.
    await expect.poll(async () => ((await getRecord(page, 'entities', first.id)) as unknown as Entity).body).toContain('Beside her stood [[Ilse Marrow]]')
    const saved = (await getRecord(page, 'entities', first.id)) as unknown as Entity
    expect(saved).toMatchObject({ name: 'Payday', type: 'custom', customType: 'chapter', visibility: 'gm' })
    expect(saved.body).toContain('“Which lantern is lit?” (The Cold Captain)')
    const notes = ((await getRecord(page, 'worlds', world.id)) as { gmScreen?: { storyNotes?: Record<string, unknown> } }).gmScreen?.storyNotes
    expect(notes?.[first.id]).toEqual({ session: session.id, used: ['h:hl1', 'h:hl2'] })
    expect((saved as unknown as Row).used).toBeUndefined()

    // A second chapter; deleting it can be undone.
    await page.getByRole('navigation', { name: 'Chapters' }).getByRole('button', { name: 'Chapter', exact: true }).click()
    await expect(page.getByLabel('Chapter title')).toHaveValue('')
    await page.getByLabel('Chapter title').fill('The Assessor')
    await expect(page.getByRole('navigation', { name: 'Chapters' }).locator('.chapter-list').first().locator('li')).toHaveText([/1\. Payday/, /2\. The Assessor/])
    await expect.poll(async () => (await madeHere(page, world)).length).toBe(3)
    await page.getByRole('button', { name: 'More for this chapter' }).click()
    await page.getByRole('menuitem', { name: 'Move earlier' }).click()
    await expect(page.getByRole('navigation', { name: 'Chapters' }).locator('.chapter-list').first().locator('li')).toHaveText([/1\. The Assessor/, /2\. Payday/])
    await page.getByRole('button', { name: 'More for this chapter' }).click()
    await page.getByRole('menuitem', { name: 'Delete this chapter' }).click()
    await expect(page.getByRole('navigation', { name: 'Chapters' }).locator('.chapter-list').first().locator('li')).toHaveText([/1\. Payday/])
    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await expect(page.getByRole('navigation', { name: 'Chapters' }).locator('.chapter-list').first().locator('li')).toHaveCount(2)

    // The check hands the story and the GM's notes to a chat, and offers no writing.
    await page.getByRole('button', { name: 'Check for inconsistencies' }).click()
    const check = page.getByRole('dialog', { name: 'Check for inconsistencies' })
    await expect(check.getByRole('button', { name: 'Copy' })).toBeVisible()
    await expect(check).toContainText('It doesn’t write or rewrite anything')
    await check.getByRole('button', { name: 'Close' }).click()

    // Word and ebook come down as files named after the story; PDF is the print screen.
    await page.getByRole('button', { name: /^Export/ }).click()
    const [word] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Word (.docx)' }).click()])
    expect(word.suggestedFilename()).toBe('The Lantern Road.docx')
    await page.getByRole('button', { name: /^Export/ }).click()
    const [ebook] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Ebook (.epub)' }).click()])
    expect(ebook.suggestedFilename()).toBe('The Lantern Road.epub')
    await page.getByRole('button', { name: /^Export/ }).click()
    await page.getByRole('menuitem', { name: /PDF/ }).click()
    await expect(page).toHaveURL(new RegExp(`/print/b/${story.id}`))
    await expect(page.locator('.print-book')).toContainText('The Lantern Road')
    await expect(page.locator('.print-book')).toContainText('Brayden')
    await expect(page.locator('.print-book')).toContainText('Beside her stood Ilse Marrow')
  } finally {
    await page.goto('/')
    const made = await madeHere(page, world)
    await putBack(page, 'entities', made.map((e) => [e.id, null] as [string, null]))
    await putBack(page, 'sessions', [[session.id, sessionBefore]])
    await putBack(page, 'worlds', [[world.id, worldBefore]])
  }
})

test('a new story left at once leaves nothing behind, typed words ask before they go, and a chapter keeps the last words typed before a reload', async ({ page, world }) => {
  test.skip(test.info().project.name !== 'laptop', 'the same on a phone')
  await page.goto('/')
  try {
    await open(page, `/w/${world.slug}/stories`)
    // Escape on the About box of a story just started, with nothing given: no “Untitled story” is left.
    await page.getByRole('button', { name: '+ New story' }).click()
    const about = page.getByRole('dialog', { name: 'About this story' })
    await expect(about).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(about).toHaveCount(0)
    await expect(page).toHaveURL(new RegExp(`/w/${world.slug}/stories$`))
    await expect.poll(async () => (await madeHere(page, world)).length).toBe(0)

    // A title typed, then a click beside the box: it asks once, and Keep editing keeps the words.
    await page.getByRole('button', { name: '+ New story' }).click()
    await about.getByLabel('Title', { exact: true }).fill('The Lantern Year')
    await page.mouse.click(5, 5)
    await expect(about).toContainText('What you changed here isn’t saved yet. Throw it away?')
    await about.getByRole('button', { name: 'Keep editing' }).click()
    await expect(about.getByLabel('Title', { exact: true })).toHaveValue('The Lantern Year')
    await about.getByRole('button', { name: 'Save' }).click()
    await expect(page.locator('main h1')).toContainText('The Lantern Year')

    // The last words typed into a chapter survive a reload straight after.
    const text = page.locator('.story-desk .ProseMirror')
    await text.click()
    await page.keyboard.type('The last line before the lid came down.')
    await page.reload()
    await expect(page.locator('.story-desk .ProseMirror')).toContainText('The last line before the lid came down.')
    const chapterId = (await madeHere(page, world)).find((e) => e.customType === 'chapter')!.id
    await expect.poll(async () => ((await getRecord(page, 'entities', chapterId)) as unknown as Entity).body).toContain('The last line before the lid came down.')
  } finally {
    await page.goto('/')
    const made = await madeHere(page, world)
    await putBack(page, 'entities', made.map((e) => [e.id, null] as [string, null]))
    await page.evaluate(() => {
      for (const k of Object.keys(localStorage)) if (k.startsWith('codex.chapterDraft.')) localStorage.removeItem(k)
    })
  }
})

test('a story and its chapters stay out of the world’s lists and search, and open on the Stories screen', async ({ page, world }) => {
  test.skip(test.info().project.name !== 'laptop', 'nothing here depends on the size of the screen')
  await open(page, `/w/${world.slug}/everything`)
  await expect(page.locator('main')).not.toContainText(TEST_STORY.name)
  await page.keyboard.press('Control+k')
  const search = page.getByRole('dialog', { name: 'Search' })
  await search.getByRole('textbox').fill(TEST_STORY.chapters[0].name)
  await page.waitForTimeout(600)
  await expect(search.getByRole('option', { name: TEST_STORY.chapters[0].name })).toHaveCount(0)
  // The screen itself is found by its name.
  await search.getByRole('textbox').fill('Stories')
  await expect(search.getByText('Stories: the story writer')).toBeVisible()
  await page.keyboard.press('Escape')
  // Its page address takes you to the story, at that chapter.
  await open(page, `/w/${world.slug}/p/${TEST_STORY.chapters[1].id}`)
  await expect(page).toHaveURL(new RegExp(`/stories/${TEST_STORY.id}\\?ch=${TEST_STORY.chapters[1].id}`))
  await expect(page.getByLabel('Chapter title')).toHaveValue(TEST_STORY.chapters[1].name)
  // The player's chapter is tagged, and waits beside the story.
  const list = page.getByRole('navigation', { name: 'Chapters' })
  await expect(list).toContainText('Beside the story')
  await expect(list.getByRole('button', { name: /What the Cook Saw/ })).toContainText('Sam')
})

test('the writer: a comment in the margin, a part of the book, and how the book looks', async ({ page, world }) => {
  test.skip(test.info().project.name !== 'laptop', 'the writer on a phone is opened by the screens test')
  const [one, two] = TEST_STORY.chapters
  await open(page, `/w/${world.slug}/stories/${TEST_STORY.id}`)
  // Everything it changes is put back at the end (a new part, the book's look, the comment), so the
  // reading test after it in the same worker reads the book as it was.
  const ids: string[] = [TEST_STORY.id, ...TEST_STORY.chapters.map((c) => c.id)]
  const before = await Promise.all(ids.map((id) => getRecord(page, 'entities', id)))
  const worldBefore = await getRecord(page, 'worlds', world.id)
  try {
    const text = page.locator('.story-desk .ProseMirror')
    await expect(text).toContainText('a week late')

    // Pick some words and comment on them: the comment sits beside the chapter, never in it.
    await text.evaluate((el) => {
      // As a reader picking words with the mouse: the text has the caret, then the words are chosen.
      ;(el as HTMLElement).focus()
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const at = n.textContent!.indexOf('a week late')
        if (at < 0) continue
        const range = document.createRange()
        range.setStart(n, at)
        range.setEnd(n, at + 'a week late'.length)
        const sel = getSelection()!
        sel.removeAllRanges()
        sel.addRange(range)
        return
      }
    })
    await page.locator('.story-desk .pm-toolbar').getByRole('button', { name: 'Comment' }).click()
    const panel = page.getByRole('complementary', { name: 'Comments' })
    await expect(panel).toContainText('“a week late”')
    await panel.getByLabel('Your comment').fill('Too slow? Say how long.')
    await panel.getByRole('button', { name: 'Comment', exact: true }).click()
    await expect(panel.locator('.margin-text')).toHaveText(['Too slow? Say how long.'])
    await expect(page.locator('.story-desk .margin-mark')).toHaveText('a week late')
    await expect(panel.getByRole('button', { name: 'Comments (1)' })).toBeVisible()
    const notes = async () => ((await getRecord(page, 'worlds', world.id)) as { gmScreen?: { storyNotes?: Record<string, { comments?: unknown[] }> } }).gmScreen?.storyNotes?.[one.id]?.comments
    await expect.poll(notes).toEqual([expect.objectContaining({ quote: 'a week late', nth: 0, text: 'Too slow? Say how long.' })])
    expect(((await getRecord(page, 'entities', one.id)) as unknown as Entity).body).toBe(one.body)
    // Done: kept, but its words are no longer marked.
    await panel.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(page.locator('.story-desk .margin-mark')).toHaveCount(0)
    await expect(panel.locator('.margin-done summary')).toHaveText('Done (1)')

    // A part, moved to head the second chapter.
    const list = page.getByRole('navigation', { name: 'Chapters' })
    await list.getByRole('button', { name: 'Part', exact: true }).click()
    await page.getByLabel('Name of the part').fill('The Long Road')
    await expect(list.locator('.chapter-list').first().locator('li')).toHaveText([/1\. A Wagon Short/, /2\. The Unwritten Ledger/, /Part One\s*The Long Road/])
    await page.getByRole('button', { name: 'More for this chapter' }).click()
    await expect(page.getByRole('menuitem', { name: 'Keep beside the story' })).toHaveCount(0)
    await page.getByRole('menuitem', { name: 'Move earlier' }).click()
    await expect(list.locator('.chapter-list').first().locator('li')).toHaveText([/1\. A Wagon Short/, /Part One\s*The Long Road/, /2\. The Unwritten Ledger/])
    await expect(page.locator('.story-desk .chapter-meta')).toContainText('A part of the book')

    // How the book looks, in About.
    await page.getByRole('button', { name: 'About' }).click()
    const about = page.getByRole('dialog', { name: 'About this story' })
    await about.getByLabel('Typeface').selectOption({ label: 'Palatino' })
    await about.getByLabel('Page size').selectOption({ label: 'A5 (half of A4)' })
    await about.getByRole('button', { name: 'Save' }).click()
    await expect.poll(async () => (await getRecord(page, 'entities', TEST_STORY.id)) as unknown as Entity).toMatchObject({ storyFont: 'palatino', storyPage: 'a5' })

    // Reading and print show the part, and the chapter after it keeps its number.
    await open(page, `/w/${world.slug}/stories/${TEST_STORY.id}?read=1`)
    await expect(page.getByRole('navigation', { name: 'Contents' }).locator('ol li')).toHaveText([new RegExp(one.name), /Part One\s*The Long Road/, new RegExp(`2\\. ${two.name}`)])
    await open(page, `/w/${world.id}/print/b/${TEST_STORY.id}`)
    await expect(page.locator('.print-book-part')).toContainText('The Long Road')
    // The print window takes the story's page size (a style the page carries, not text on it).
    expect(await page.locator('.print-book style').textContent()).toContain('size: A5')
  } finally {
    const added = await page.evaluate(
      (story) =>
        new Promise<string[]>((resolve, reject) => {
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onerror = () => reject(req.error)
          req.onsuccess = () => {
            const all = req.result.transaction('entities').objectStore('entities').getAll()
            all.onsuccess = () => {
              resolve((all.result as { id: string; parentId?: string }[]).filter((e) => e.parentId === story).map((e) => e.id))
              req.result.close()
            }
            all.onerror = () => reject(all.error)
          }
        }),
      TEST_STORY.id,
    )
    await putBack(page, 'entities', [...ids.map((id, i): [string, Row | undefined] => [id, before[i]]), ...added.filter((id) => !ids.includes(id)).map((id): [string, null] => [id, null])])
    await putBack(page, 'worlds', [[world.id, worldBefore]])
  }
})

test('on a tablet the list of chapters, which stays in sight, never slides over the panel under the chapter', async ({ page, world }) => {
  test.skip(test.info().project.name !== 'laptop', 'sets its own size')
  await page.setViewportSize({ width: 820, height: 900 })
  await open(page, `/w/${world.slug}/stories/${TEST_STORY.id}`)
  await expect(page.locator('.story-panel')).toBeVisible()
  const over = () =>
    page.evaluate(() => {
      const [a, b] = ['.story-chapters', '.story-panel'].map((s) => document.querySelector(s)!.getBoundingClientRect())
      return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
    })
  for (const share of [0, 0.35, 0.7, 1]) {
    await page.evaluate((s) => window.scrollTo(0, document.documentElement.scrollHeight * s), share)
    await page.waitForTimeout(150)
    expect(await over(), `${share * 100}% down`).toBe(false)
  }
})

test('reading: the GM reads every chapter of the book, players only what is marked for them', async ({ page, world }) => {
  test.skip(test.info().project.name !== 'laptop', 'the same on a phone (the screens test opens the reader on a phone)')
  const [one, two, three] = TEST_STORY.chapters
  await open(page, `/w/${world.slug}/stories/${TEST_STORY.id}?read=1`)
  const contents = page.getByRole('navigation', { name: 'Contents' })
  // The book, then what is kept beside it (a player's chapter, under their name).
  await expect(contents.locator('ol li')).toHaveText([new RegExp(one.name), new RegExp(two.name)])
  await expect(contents.locator('ul li')).toHaveText([/What the Cook Saw · Sam/])
  await expect(page.locator('.story-chapter')).toContainText('Nobody on the hill said the word out loud.')
  await expect(page.locator('.story-chapter')).not.toContainText('strongbox keys')

  await setView(page, world, 'player')
  await open(page, `/w/${world.slug}/stories`)
  await expect(page.locator('.story-card')).toContainText([TEST_STORY.name])
  await expect(page.locator('.story-card')).toContainText('1 chapter')
  await page.locator('.story-card').click()
  // The one chapter of the book marked for them, and the player's chapter the GM has shown, beside it.
  await expect(page.getByRole('navigation', { name: 'Contents' }).locator('ol li')).toHaveText([new RegExp(one.name)])
  await expect(page.getByRole('navigation', { name: 'Contents' }).locator('ul li')).toHaveText([new RegExp(three.name)])
  const main = page.locator('main')
  await expect(main).toContainText('The pay wagon was a day late')
  await expect(main).not.toContainText('strongbox keys')
  await expect(main).not.toContainText(two.name)
  // Nothing to write with here: no editor, no tools of the writer.
  await expect(page.getByLabel('Chapter title')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Check for inconsistencies' })).toHaveCount(0)
  // The hidden chapter's address shows the story without it.
  await open(page, `/w/${world.slug}/stories/${TEST_STORY.id}?ch=${two.id}`)
  await expect(page.locator('main')).not.toContainText('second ledger')
  // The printed book is the same book, by the link in “Take it with you” (HISTORY-2), and names the file it is saved as (HISTORY-23).
  await page.getByRole('button', { name: /Take it with you/ }).click()
  await page.getByRole('menuitem', { name: /^PDF/ }).click()
  await page.waitForURL(/\/print\/b\/.*copy=players/)
  await expect(page.locator('.print-note')).toContainText('only the chapters players can read')
  await expect(page).toHaveTitle(TEST_STORY.name)
  await expect(page.locator('.print-book')).toContainText('The pay wagon was a day late')
  await expect(page.locator('.print-book')).not.toContainText(/strongbox keys|second ledger|kitchen door|Unwritten Ledger/)
  // The GM's own copy has every chapter, and says so.
  await setView(page, world, 'gm')
  await open(page, `/w/${world.id}/print/b/${TEST_STORY.id}`)
  await expect(page.locator('.print-book')).toContainText('second ledger')
  await expect(page.locator('.print-note')).toContainText('every chapter, those still GM only too')
})

test('Export asks which copy: the players’ copy holds only the chapters they can read, your own holds every one', async ({ page, world }) => {
  test.skip(test.info().project.name !== 'laptop', 'the same on a phone')
  // (the story test world has a chapter players can read, and one still GM only with a line of its own to look for)
  const [one, two] = TEST_STORY.chapters
  await open(page, `/w/${world.slug}/stories/${TEST_STORY.id}`)
  const menu = page.locator('.book-menu')
  const openMenu = async () => {
    await page.getByRole('button', { name: /^Export/ }).click()
    await expect(menu).toBeVisible()
  }
  const words = async (kind: RegExp) => {
    const [file] = await Promise.all([page.waitForEvent('download'), menu.getByRole('menuitem', { name: kind }).click()])
    return Object.values(unzipSync(new Uint8Array(readFileSync((await file.path())!)))).map((b) => strFromU8(b)).join('\n')
  }
  await openMenu()
  await expect(menu).toContainText('Which copy?')
  await expect(menu).toContainText('1 chapter is still GM only')
  await expect(menu).toContainText('Pictures inside chapters go in the PDF only.')
  // Nothing is picked for you, so nothing can be saved by a slip.
  await expect(menu.getByRole('menuitem', { name: /^Word/ })).toBeDisabled()
  // The two copies show the circles of a choice, and the greyed files say why.
  await expect(menu.locator('.book-copy > svg:visible')).toHaveCount(2)
  await expect(menu.getByRole('menuitem', { name: /^Word/ })).toHaveAccessibleDescription('Pick a copy first, then the kind of file.')
  await menu.getByRole('menuitemradio', { name: /^Players’ copy/ }).click()
  await expect(menu).not.toContainText('Pick a copy first')
  for (const kind of [/^Word/, /^Ebook/]) {
    const file = await words(kind)
    expect(file).toContain('The pay wagon was a day late')
    expect(file).not.toContain('second ledger')
    expect(file).not.toContain(two.name)
    await expect(page.locator('.undo-toast, .toast').last()).toContainText('the players’ copy')
    await openMenu()
    // It asks afresh each time.
    await expect(menu.getByRole('menuitemradio', { name: /^Players’ copy/ })).toHaveAttribute('aria-checked', 'false')
    await menu.getByRole('menuitemradio', { name: /^Players’ copy/ }).click()
  }
  await menu.getByRole('menuitemradio', { name: /^Your copy/ }).click()
  const mine = await words(/^Word/)
  expect(mine).toContain(one.name)
  expect(mine).toContain('second ledger')
  // The PDF is the print screen of the copy that was picked.
  await openMenu()
  await menu.getByRole('menuitemradio', { name: /^Players’ copy/ }).click()
  await menu.getByRole('menuitem', { name: /^PDF/ }).click()
  await page.waitForURL(/\/print\/b\/.*copy=players/)
  await expect(page.locator('.print-book')).toContainText('The pay wagon was a day late')
  await expect(page.locator('.print-book')).not.toContainText('second ledger')
})

test('turning to the next chapter starts it at its top (HISTORY-5)', async ({ page, world }) => {
  test.skip(test.info().project.name !== 'laptop', 'the same on a phone')
  await open(page, `/w/${world.slug}/stories/${TEST_STORY.id}?read=1`)
  const ids = TEST_STORY.chapters.map((c) => c.id)
  const before = [await getRecord(page, 'entities', ids[0]), await getRecord(page, 'entities', ids[1])]
  try {
    const long = Array.from({ length: 60 }, (_, i) => `Paragraph ${i + 1} of a long night on the hill.`).join('\n\n')
    for (const id of ids.slice(0, 2)) await patchRecord(page, 'entities', id, { body: long })
    await open(page, `/w/${world.slug}/stories/${TEST_STORY.id}?read=1`)
    const next = page.locator('.story-turn').getByRole('link', { name: new RegExp(TEST_STORY.chapters[1].name) })
    await next.scrollIntoViewIfNeeded()
    await next.click()
    const title = page.locator('.story-chapter > h2')
    await expect(title).toContainText(TEST_STORY.chapters[1].name)
    await expect(title).toBeInViewport()
  } finally {
    await putBack(page, 'entities', ids.slice(0, 2).map((id, i): [string, Row | undefined] => [id, before[i]]))
  }
})

test('a chapter dropped before another is numbered there, and only what moved is written (HISTORY-32)', () => {
  const book = ['a', 'b', 'c', 'd'].map((id, i) => chapter(id, { storyOrder: i + 1 }))
  expect(placeChapter(book, 'd', 'b')).toEqual({ d: 2, b: 3, c: 4 })
  expect(placeChapter(book, 'a', undefined)).toEqual({ b: 1, c: 2, d: 3, a: 4 })
  expect(placeChapter(book, 'b', 'c')).toEqual({})
  expect(placeChapter(book, 'b', 'gone')).toEqual({})
})

test('chapters: dragged into order with an Undo, moved without a drag from ⋯, turned with the arrow keys; the shelf has the cover (HISTORY-5, -20, -32)', async ({ page, world }) => {
  test.skip(test.info().project.name !== 'laptop', 'a finger drags by the grip; the sum is the same')
  test.setTimeout(120_000)
  const url = `/w/${world.slug}/stories/${TEST_STORY.id}`
  await open(page, url)
  const ids = TEST_STORY.chapters.map((c) => c.id)
  const rows = [TEST_STORY.id, ...ids]
  const before: [string, Row | undefined][] = []
  for (const id of rows) before.push([id, await getRecord(page, 'entities', id)])
  const cover = world.dump.entities.find((e) => e.imageId)!.imageId
  try {
    await patchRecord(page, 'entities', ids[2], { storyAside: undefined, storyOrder: 3 })
    await patchRecord(page, 'entities', TEST_STORY.id, { imageId: cover })
    await open(page, url)
    const list = page.locator('.chapter-list').first().locator('> li')
    const names = async () => (await list.locator('.chapter-name').allInnerTexts()).map((t) => t.replace(/^\d+\. | · .*$/g, ''))
    const [one, two, three] = TEST_STORY.chapters.map((c) => c.name)
    await expect.poll(names).toEqual([one, two, three])
    const drag = async (drop: boolean) => {
      const from = (await list.nth(2).boundingBox())!
      const to = (await list.nth(0).boundingBox())!
      await page.mouse.move(from.x + 60, from.y + from.height / 2)
      await page.mouse.down()
      await page.mouse.move(from.x + 60, from.y - 10, { steps: 4 })
      await page.mouse.move(to.x + 60, to.y + 3, { steps: 4 })
      await expect(page.locator('.chapter-list .drop-before')).toHaveCount(1)
      if (!drop) await page.keyboard.press('Escape')
      await page.mouse.up()
    }
    // Escape lets it go where it was
    await drag(false)
    await expect(page.locator('.chapter-list .drop-before')).toHaveCount(0)
    expect(await names()).toEqual([one, two, three])
    await drag(true)
    await expect.poll(names).toEqual([three, one, two])
    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(names).toEqual([one, two, three])
    // the way without a drag
    await list.nth(1).getByRole('button').first().click()
    await page.getByRole('button', { name: 'More for this chapter' }).click()
    await page.getByText('Move earlier').click()
    await expect.poll(names).toEqual([two, one, three])
    // reading, the arrows turn the chapters
    await open(page, `${url}?read=1`)
    const title = page.locator('.story-chapter > h2')
    await expect(title).toContainText(two)
    await page.keyboard.press('ArrowRight')
    await expect(title).toContainText(one)
    await page.keyboard.press('ArrowLeft')
    await expect(title).toContainText(two)
    // the shelf, the GM's and a player's
    for (const view of ['gm', 'player'] as const) {
      await setView(page, world, view)
      await open(page, `/w/${world.slug}/stories`)
      await expect(page.locator('.story-card', { hasText: TEST_STORY.name }).locator('.shelf-book img')).toBeVisible()
    }
  } finally {
    await putBack(page, 'entities', before)
  }
})

test('on a phone the story’s buttons fold into ⋯, so the writing starts higher; and GM-only passage with nothing picked says so (HISTORY-19, -26)', async ({ page, world }) => {
  test.skip(test.info().project.name !== 'laptop', 'sets its own size')
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, `/w/${world.slug}/stories/${TEST_STORY.id}`)
  const text = page.locator('.story-desk .ProseMirror')
  await expect(text).toBeVisible()
  expect((await text.boundingBox())!.y).toBeLessThan(660)
  const about = page.getByRole('button', { name: 'About', exact: true })
  await expect(about).toBeHidden()
  await page.getByRole('button', { name: 'More for this story' }).click()
  await expect(about).toBeVisible()
  await page.setViewportSize({ width: 1366, height: 860 })
  const before = await getRecord(page, 'entities', TEST_STORY.chapters[0].id)
  try {
    await text.getByText('Nobody on the hill said the word out loud.').click()
    await page.getByRole('button', { name: 'GM-only passage' }).click()
    await expect(page.getByText('An empty GM-only passage is there to write in. The line you were on is not hidden', { exact: false })).toBeVisible()
  } finally {
    await page.waitForTimeout(1500)
    await putBack(page, 'entities', [[TEST_STORY.chapters[0].id, before]])
  }
})

test('a joined player writes a chapter for a story that takes them, and sees it waiting', async ({ page, world }) => {
  test.skip(test.info().project.name !== 'laptop', 'the same on a phone')
  await offline(page)
  const sent: { wid: string; eid: string; suggestion: { name: string; summary: string; body: string; base?: unknown } }[] = []
  const rows: Record<string, unknown>[] = []
  await page.route('**/rest/v1/rpc/suggest_page', async (route) => {
    const body = route.request().postDataJSON()
    sent.push(body)
    rows.unshift({ id: `s${rows.length + 1}`, user_id: 'u-sam', entity_id: body.eid, suggestion: body.suggestion, status: 'pending', gm_note: '', created_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    await route.fulfill({ status: 200, contentType: 'application/json', body: '"s"' })
  })
  await page.route('**/rest/v1/page_suggestions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) }))
  await page.goto('/')
  const copy = await makePlayerCopy(page, world, 'member')
  try {
    await open(page, `/w/${copy.id}/stories/${TEST_STORY.id}@mtestcop`)
    await expect(page.locator('main h1')).toContainText(TEST_STORY.name)
    await page.getByRole('button', { name: 'Write a chapter' }).click()
    const form = page.getByRole('dialog', { name: `A chapter for ${TEST_STORY.name}` })
    await expect(form.getByRole('button', { name: 'Send to my GM' })).toBeDisabled()
    await form.getByLabel('Chapter title').fill('What Sam Saw')
    await form.getByLabel('Your chapter').fill('From the wall I counted the wagons twice.')
    // Typed words are kept on the device until sent.
    await form.getByText('Close', { exact: true }).click()
    await page.getByRole('button', { name: 'Write a chapter' }).click()
    await expect(form.getByLabel('Your chapter')).toHaveValue('From the wall I counted the wagons twice.')
    await form.getByRole('button', { name: 'Send to my GM' }).click()
    await expect(form).toHaveCount(0)
    // It goes as a suggested page whose line names the story. (A real copy's ids end in "@m" and eight
    // hex digits, which are taken off to give the GM's id: the sums test checks that. The test copy's don't.)
    expect(sent[0]).toMatchObject({ wid: 'testcopy', eid: '', suggestion: { name: 'What Sam Saw', summary: `story:${TEST_STORY.id}@mtestcop`, body: 'From the wall I counted the wagons twice.' } })
    expect(sent[0].suggestion.base).toBeUndefined()
    await expect(page.locator('.my-suggestions')).toContainText('What Sam Saw')
    await expect(page.locator('.my-suggestions')).toContainText('chapter')
  } finally {
    await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('atlas.storyDraft.')).forEach((k) => localStorage.removeItem(k)))
    await copy.remove()
  }
})

/** A fresh browser profile at the test's screen size, refusing anything but the test server. */
async function freshContext(browser: Browser, device: Device) {
  const phone = device === 'phone'
  const context = await browser.newContext({
    baseURL: `http://localhost:${PORT}`,
    serviceWorkers: 'block',
    viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 860 },
    ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}),
  })
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  return context
}

test.describe('the GM (a pretend cloud)', () => {
  test.describe.configure({ timeout: 120_000 })
  let context: BrowserContext
  test.afterEach(async () => context?.close())

  test('the GM takes a player’s chapter: tagged with their name, beside the story until added', async ({ browser, device }) => {
    test.skip(test.info().project.name !== 'laptop', 'the same on a phone')
    context = await freshContext(browser, device)
    const state: CloudState = { worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] }
    await fakeCloud(context, state)
    const page = await context.newPage()
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('The Salt Coast')
    await page.getByLabel(/Just building it for now/).check()
    await page.getByRole('button', { name: 'Create world' }).click()
    await page.waitForURL(/\/w\/[^/]+/)
    const worldRow = (await readDatabase(page)).worlds[0]
    const wid = worldRow.id
    state.worldId = wid
    const now = Date.now()
    const blank = { worldId: wid, type: 'custom', summary: '', body: '', gmNotes: '', tags: [], fields: [], createdAt: now, updatedAt: now }
    await putRows(page, 'entities', [
      { ...blank, id: 'tide-book', customType: 'story', name: 'The Tide Book', visibility: 'players', storyOpen: true },
      { ...blank, id: 'tide-book-1', customType: 'chapter', parentId: 'tide-book', name: 'Low Water', body: 'The tide went out and stayed out.', visibility: 'players', storyOrder: 1 },
    ])
    await putRows(page, 'worlds', [{ ...worldRow, cloud: { enabled: true } }])
    const sam = '00000000-0000-4000-8000-000000000001'
    state.world_members.push({ world_id: wid, user_id: sam, display_name: 'Sam', role: 'player', created_at: '2026-10-01T10:00:00Z' })
    const rows: Record<string, unknown>[] = [
      { id: 's1', world_id: wid, user_id: sam, entity_id: '', status: 'pending', gm_note: '', created_at: '2026-10-21T19:00:00Z', updated_at: '2026-10-21T19:00:00Z', suggestion: { name: 'What Sam Saw', summary: 'story:tide-book', body: 'From the wall I counted the boats twice.' } },
    ]
    const answers: Record<string, unknown>[] = []
    await page.route('**/rest/v1/page_suggestions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) }))
    await page.route('**/rest/v1/rpc/answer_suggestion', async (route) => {
      const a = route.request().postDataJSON()
      answers.push(a)
      rows.splice(rows.findIndex((r) => r.id === a.sid), 1)
      await route.fulfill({ status: 200, contentType: 'application/json', body: 'null' })
    })

    // The story says a chapter is waiting, and the panel beside the page has it to read.
    const base = new URL(page.url()).pathname.replace(/\/$/, '').match(/^\/w\/[^/]+/)![0]
    await open(page, `${base}/stories`)
    await expect(page.locator('.story-card')).toContainText('1 chapter from players to read')
    await page.locator('.story-card').click()
    const panel = page.getByRole('complementary', { name: 'To draw on' })
    await panel.getByRole('button', { name: /^Players/ }).click()
    await panel.getByRole('button', { name: 'Read it' }).click()
    const dialog = page.getByRole('dialog', { name: 'Sam’s chapter for The Tide Book' })
    await expect(dialog).toContainText('From the wall I counted the boats twice.')
    await dialog.getByRole('button', { name: 'Take it as a chapter' }).click()
    await page.locator('.undo-toast').getByRole('button', { name: 'Close' }).click()
    await expect.poll(() => answers.length).toBe(1)
    expect(answers[0]).toMatchObject({ sid: 's1', accept: true })
    const made = (await getRecord(page, 'entities', String(answers[0].eid))) as unknown as Entity
    expect(made).toMatchObject({ type: 'custom', customType: 'chapter', parentId: 'tide-book', name: 'What Sam Saw', body: 'From the wall I counted the boats twice.', storyBy: 'Sam', storyAside: true })

    // Beside the story, under their name, until the GM adds it to the book.
    const list = page.getByRole('navigation', { name: 'Chapters' })
    await expect(list.locator('.chapter-list').first().locator('li')).toHaveCount(1)
    await list.getByRole('button', { name: /What Sam Saw/ }).click()
    await expect(page.locator('.story-desk .story-by')).toHaveText(/Written by Sam/)
    await page.getByRole('button', { name: 'Add to the story' }).click()
    await expect(list.locator('.chapter-list').first().locator('li')).toHaveText([/1\. Low Water/, /2\. What Sam Saw · Sam/])
    await expect.poll(async () => ((await getRecord(page, 'entities', made.id)) as unknown as Entity).storyAside).toBeFalsy()
  })
})
