import { strToU8, zipSync, type Zippable } from 'fflate'
import { marked, type Token, type Tokens } from 'marked'
import type { Entity } from './db'
import { chapterTitle, readersText } from './story'
import { plainLinks } from './text'

/**
 * A story as a file to take away: Word (.docx) and ebook (.epub), both made here in the browser
 * with nothing sent anywhere. (PDF is the print screen, src/print.tsx: the browser saves it.)
 *
 * Every export is the reader's book: private passages are left out, page links become plain words,
 * pictures are left out, and chapters kept beside the story are not in it. Each chapter is first
 * read into plain blocks (a paragraph, a heading, a quote, a line of a list, a break), so the two
 * files are written from the same thing and neither depends on the other's format.
 */

export interface Run {
  text: string
  bold?: boolean
  italic?: boolean
  code?: boolean
  /** A new line inside the paragraph, instead of text. */
  br?: boolean
}

export interface Block {
  kind: 'p' | 'h' | 'quote' | 'li' | 'rule' | 'code'
  runs: Run[]
  /** A heading's level (2 to 4 inside a chapter), or how deep a list line sits (0 is the outside list). */
  level?: number
  /** A numbered list line's number. */
  number?: number
}

export interface Book {
  title: string
  /** Under the title, when the writer gave one. */
  line?: string
  author?: string
  /** For the ebook's id: the same book keeps the same one. */
  id: string
  chapters: { title: string; by?: string; blocks: Block[] }[]
}

type Style = Pick<Run, 'bold' | 'italic' | 'code'>

function inline(tokens: Token[] | undefined, style: Style, out: Run[]) {
  for (const t of tokens ?? []) {
    switch (t.type) {
      case 'strong':
        inline((t as Tokens.Strong).tokens, { ...style, bold: true }, out)
        break
      case 'em':
        inline((t as Tokens.Em).tokens, { ...style, italic: true }, out)
        break
      case 'del':
        inline((t as Tokens.Del).tokens, style, out)
        break
      case 'link':
        inline((t as Tokens.Link).tokens, style, out)
        break
      case 'codespan':
        out.push({ ...style, code: true, text: (t as Tokens.Codespan).text })
        break
      case 'br':
        out.push({ text: '', br: true })
        break
      case 'image':
      case 'html':
        // Pictures and raw HTML are not part of the book's words.
        break
      case 'escape':
        out.push({ ...style, text: (t as Tokens.Escape).text })
        break
      default: {
        const x = t as Tokens.Text
        if (x.tokens?.length) inline(x.tokens, style, out)
        else if (x.text) out.push({ ...style, text: x.text.replace(/\n/g, ' ') })
      }
    }
  }
}

const runsOf = (tokens: Token[] | undefined, style: Style = {}) => {
  const out: Run[] = []
  inline(tokens, style, out)
  return out
}

function blocks(tokens: Token[], out: Block[], quote: boolean, depth: number) {
  for (const t of tokens) {
    switch (t.type) {
      case 'paragraph':
      case 'text': {
        const runs = runsOf((t as Tokens.Paragraph).tokens ?? [{ type: 'text', raw: '', text: (t as Tokens.Text).text } as Token])
        if (runs.some((r) => r.br || r.text.trim())) out.push({ kind: quote ? 'quote' : 'p', runs })
        break
      }
      case 'heading': {
        const h = t as Tokens.Heading
        // A chapter's own title is the top heading, so headings inside it start a step down.
        out.push({ kind: 'h', level: Math.min(4, Math.max(2, h.depth + 1)), runs: runsOf(h.tokens) })
        break
      }
      case 'blockquote':
        blocks((t as Tokens.Blockquote).tokens, out, true, depth)
        break
      case 'list': {
        const l = t as Tokens.List
        l.items.forEach((item, i) => {
          const first: Token[] = []
          const rest: Token[] = []
          for (const x of item.tokens) (x.type === 'list' || (rest.length && x.type !== 'space') ? rest : first).push(x)
          const runs = first.flatMap((x) => runsOf((x as Tokens.Paragraph).tokens ?? []))
          out.push({ kind: 'li', level: depth, number: l.ordered ? (Number(l.start) || 1) + i : undefined, runs })
          blocks(rest, out, quote, depth + 1)
        })
        break
      }
      case 'hr':
        out.push({ kind: 'rule', runs: [] })
        break
      case 'code':
        out.push({ kind: 'code', runs: [{ text: (t as Tokens.Code).text, code: true }] })
        break
      case 'table': {
        // A table reads as a line for each row, its cells apart.
        const tb = t as Tokens.Table
        for (const row of [tb.header, ...tb.rows]) {
          const runs: Run[] = []
          row.forEach((cell, i) => {
            if (i) runs.push({ text: '   ' })
            inline(cell.tokens, {}, runs)
          })
          if (runs.some((r) => r.text.trim())) out.push({ kind: 'p', runs })
        }
        break
      }
      default:
        break
    }
  }
}

/** A chapter's text as the blocks a reader gets. */
export function blocksOf(text: string): Block[] {
  const out: Block[] = []
  blocks(marked.lexer(plainLinks(readersText(text))), out, false, 0)
  return out
}

/** The book of a story: its chapters in order, without the ones kept beside it. */
export function bookOf(story: Entity, chapters: Entity[], author?: string): Book {
  return {
    title: story.name.trim() || 'Untitled story',
    line: story.summary.trim() || undefined,
    author: author?.trim() || undefined,
    id: story.id.replace(/@.*$/, ''),
    chapters: chapters.filter((c) => !c.storyAside).map((c, i) => ({ title: chapterTitle(c, i + 1), by: c.storyBy, blocks: blocksOf(c.body) })),
  }
}

/** A name a file can have on any computer. */
export const fileName = (title: string) => title.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Story'

// Control characters can't be written in XML at all, so they go.
// eslint-disable-next-line no-control-regex
const esc = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// ---------------------------------------------------------------------------------------------
// Word
// ---------------------------------------------------------------------------------------------

function wordRun(r: Run, more = '') {
  if (r.br) return '<w:r><w:br/></w:r>'
  const props = `${r.bold ? '<w:b/>' : ''}${r.italic ? '<w:i/>' : ''}${r.code ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' : ''}${more}`
  // A code block keeps its lines.
  const lines = r.text.split('\n')
  return lines.map((line, i) => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${esc(line)}</w:t></w:r>`).join('')
}

const wordPara = (style: string | undefined, runs: string, more = '') => `<w:p>${style || more ? `<w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${more}</w:pPr>` : ''}${runs}</w:p>`

function wordBlock(b: Block): string {
  const runs = b.runs.map((r) => wordRun(r)).join('')
  switch (b.kind) {
    case 'h':
      return wordPara(`Heading${b.level ?? 2}`, runs)
    case 'quote':
      return wordPara('Quote', runs)
    case 'li': {
      const left = 720 + 360 * (b.level ?? 0)
      return wordPara('ListLine', wordRun({ text: b.number !== undefined ? `${b.number}.\t` : '•\t' }) + runs, `<w:tabs><w:tab w:val="left" w:pos="${left}"/></w:tabs><w:ind w:left="${left}" w:hanging="360"/>`)
    }
    case 'rule':
      return wordPara('SceneBreak', wordRun({ text: '* * *' }))
    case 'code':
      return wordPara('Quote', runs)
    default:
      return wordPara(undefined, runs)
  }
}

const WORD_STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" w:cs="Georgia" w:eastAsia="Georgia"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="336" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="3600" w:after="240"/><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:sz w:val="64"/><w:szCs w:val="64"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:i/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:pageBreakBefore/><w:spacing w:before="1200" w:after="480"/><w:jc w:val="center"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="40"/><w:szCs w:val="40"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="160"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="30"/><w:szCs w:val="30"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="280" w:after="120"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading4"><w:name w:val="heading 4"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="3"/></w:pPr><w:rPr><w:b/><w:i/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:left="720" w:right="720"/></w:pPr><w:rPr><w:i/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListLine"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="80"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="SceneBreak"><w:name w:val="Scene break"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="240" w:after="240"/><w:jc w:val="center"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Byline"><w:name w:val="Byline"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="360"/><w:jc w:val="center"/></w:pPr><w:rPr><w:i/></w:rPr></w:style>
</w:styles>`

/** The book as a Word file (.docx): a title page, then each chapter on a new page under a heading Word lists in its navigation pane. */
export function toDocx(book: Book): Uint8Array {
  const body = [
    wordPara('Title', wordRun({ text: book.title })),
    ...(book.line ? [wordPara('Subtitle', wordRun({ text: book.line }))] : []),
    ...(book.author ? [wordPara('Subtitle', wordRun({ text: book.author }))] : []),
    ...book.chapters.flatMap((c) => [wordPara('Heading1', wordRun({ text: c.title })), ...(c.by ? [wordPara('Byline', wordRun({ text: `Written by ${c.by}` }))] : []), ...c.blocks.map(wordBlock)]),
  ].join('')
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
  const files: Zippable = {
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>',
    ),
    '_rels/.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>',
    ),
    'word/_rels/document.xml.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    ),
    'word/document.xml': strToU8(document),
    'word/styles.xml': strToU8(WORD_STYLES),
    'docProps/core.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(book.title)}</dc:title>${book.author ? `<dc:creator>${esc(book.author)}</dc:creator>` : ''}<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`,
    ),
  }
  return zipSync(files)
}

// ---------------------------------------------------------------------------------------------
// Ebook
// ---------------------------------------------------------------------------------------------

function htmlRuns(runs: Run[]) {
  return runs
    .map((r) => {
      if (r.br) return '<br/>'
      let t = esc(r.text)
      if (r.code) t = `<code>${t}</code>`
      if (r.italic) t = `<em>${t}</em>`
      if (r.bold) t = `<strong>${t}</strong>`
      return t
    })
    .join('')
}

/** A chapter's blocks as XHTML an ebook reader takes: every tag closed, lists rebuilt from their lines. */
export function htmlBlocks(list: Block[]) {
  const out: string[] = []
  // The lists open right now, outermost first, and whether each has a line open.
  const open: { tag: 'ol' | 'ul'; item: boolean }[] = []
  const close = () => {
    const top = open.pop()!
    out.push(`${top.item ? '</li>' : ''}</${top.tag}>`)
  }
  const closeTo = (depth: number) => {
    while (open.length > depth) close()
  }
  for (const b of list) {
    if (b.kind !== 'li') closeTo(0)
    switch (b.kind) {
      case 'h':
        out.push(`<h${b.level ?? 2}>${htmlRuns(b.runs)}</h${b.level ?? 2}>`)
        break
      case 'quote':
        out.push(`<blockquote><p>${htmlRuns(b.runs)}</p></blockquote>`)
        break
      case 'rule':
        out.push('<p class="break">* * *</p>')
        break
      case 'code':
        out.push(`<pre>${esc(b.runs.map((r) => r.text).join(''))}</pre>`)
        break
      case 'li': {
        const depth = (b.level ?? 0) + 1
        const tag = b.number !== undefined ? 'ol' : 'ul'
        closeTo(depth)
        if (open.length === depth && open[depth - 1].tag !== tag) close()
        while (open.length < depth) {
          // A list inside a list sits inside the line above it.
          const parent = open[open.length - 1]
          if (parent && !parent.item) {
            out.push('<li>')
            parent.item = true
          }
          const mine = open.length === depth - 1
          out.push(mine && tag === 'ol' && b.number !== 1 ? `<ol start="${b.number}">` : `<${mine ? tag : 'ul'}>`)
          open.push({ tag: mine ? tag : 'ul', item: false })
        }
        const top = open[open.length - 1]
        out.push(`${top.item ? '</li>' : ''}<li>${htmlRuns(b.runs)}`)
        top.item = true
        break
      }
      default:
        out.push(`<p>${htmlRuns(b.runs)}</p>`)
    }
  }
  closeTo(0)
  return out.join('\n')
}

const EPUB_CSS = `body { font-family: Georgia, "Times New Roman", serif; line-height: 1.5; margin: 5%; }
h1 { text-align: center; margin: 3em 0 1.5em; font-size: 1.6em; }
h2 { font-size: 1.25em; margin: 1.5em 0 .5em; }
h3, h4 { font-size: 1.05em; margin: 1.2em 0 .4em; }
p { margin: 0; text-indent: 1.4em; }
h1 + p, h2 + p, h3 + p, h4 + p, .by + p, .break + p, blockquote p { text-indent: 0; }
blockquote { margin: 1em 1.5em; font-style: italic; }
.break { text-align: center; text-indent: 0; margin: 1.2em 0; }
.by { text-align: center; text-indent: 0; font-style: italic; margin-bottom: 2em; }
.title { text-align: center; margin-top: 30%; }
.title h1 { font-size: 2.2em; margin: 0 0 .5em; }
.title p { text-indent: 0; text-align: center; font-style: italic; margin: .4em 0; }
nav ol { list-style: none; padding: 0; }
nav li { margin: .5em 0; }
pre { white-space: pre-wrap; font-size: .9em; }`

const xhtml = (title: string, body: string, lang = 'en') =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}">\n<head><meta charset="UTF-8"/><title>${esc(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>\n<body>\n${body}\n</body>\n</html>`

/** The book as an ebook (.epub, version 3 with the older contents list too, so old readers open it). */
export function toEpub(book: Book): Uint8Array {
  const uid = `urn:uuid:${/^[0-9a-f-]{36}$/i.test(book.id) ? book.id : crypto.randomUUID()}`
  const modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
  const names = book.chapters.map((_, i) => `chapter-${String(i + 1).padStart(3, '0')}.xhtml`)
  const files: Zippable = {
    // First, and not squeezed: that is how a reader knows the file is an ebook.
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    ),
    'OEBPS/style.css': strToU8(EPUB_CSS),
    'OEBPS/title.xhtml': strToU8(
      xhtml(book.title, `<section class="title" epub:type="titlepage"><h1>${esc(book.title)}</h1>${book.line ? `<p>${esc(book.line)}</p>` : ''}${book.author ? `<p>${esc(book.author)}</p>` : ''}</section>`),
    ),
    'OEBPS/nav.xhtml': strToU8(
      xhtml(
        book.title,
        `<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>${book.chapters.map((c, i) => `<li><a href="${names[i]}">${esc(c.title)}</a></li>`).join('')}${book.chapters.length ? '' : '<li><a href="title.xhtml">' + esc(book.title) + '</a></li>'}</ol></nav>`,
      ),
    ),
    'OEBPS/toc.ncx': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>\n<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${esc(uid)}"/><meta name="dtb:depth" content="1"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head><docTitle><text>${esc(book.title)}</text></docTitle><navMap>${[{ title: book.title, file: 'title.xhtml' }, ...book.chapters.map((c, i) => ({ title: c.title, file: names[i] }))].map((x, i) => `<navPoint id="n${i + 1}" playOrder="${i + 1}"><navLabel><text>${esc(x.title)}</text></navLabel><content src="${x.file}"/></navPoint>`).join('')}</navMap></ncx>`,
    ),
    'OEBPS/content.opf': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id" xml:lang="en"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="book-id">${esc(uid)}</dc:identifier><dc:title>${esc(book.title)}</dc:title><dc:language>en</dc:language>${book.author ? `<dc:creator>${esc(book.author)}</dc:creator>` : ''}${book.line ? `<dc:description>${esc(book.line)}</dc:description>` : ''}<meta property="dcterms:modified">${modified}</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="css" href="style.css" media-type="text/css"/><item id="title" href="title.xhtml" media-type="application/xhtml+xml"/>${names.map((n, i) => `<item id="c${i + 1}" href="${n}" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine toc="ncx"><itemref idref="title"/>${names.map((_, i) => `<itemref idref="c${i + 1}"/>`).join('')}</spine></package>`,
    ),
  }
  book.chapters.forEach((c, i) => {
    files[`OEBPS/${names[i]}`] = strToU8(xhtml(c.title, `<section epub:type="chapter"><h1>${esc(c.title)}</h1>${c.by ? `<p class="by">Written by ${esc(c.by)}</p>` : ''}\n${htmlBlocks(c.blocks)}</section>`))
  })
  return zipSync(files)
}

/** Hands a made file to the browser to save. */
export function saveFile(bytes: Uint8Array, name: string, mime: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
export const EPUB_MIME = 'application/epub+zip'
