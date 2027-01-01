import { strToU8, zipSync, type Zippable } from 'fflate'
import { marked, type Token, type Tokens } from 'marked'
import type { Entity } from './db'
import { chapterTitle, fontOf, isPart, pageOf, partLabel, placesOf, readersText, type StoryFont, type StoryPage } from './story'
import { plainLinks, typedTags } from './text'
import { saveFile as saveAnyFile } from './saveFile'

/**
 * A story as a file to take away: Word (.docx) and ebook (.epub), both made here in the browser
 * with nothing sent anywhere. (PDF is the print screen, src/print.tsx: the browser saves it.)
 *
 * Every export is the reader's book: private passages are left out, page links become plain words,
 * pictures in the text are left out, and chapters kept beside the story are not in it. The story's
 * own picture is the cover; its typeface and page size (About) are the files' too, and its parts
 * head the chapters in them (Word's navigation pane and the ebook's contents show them nested). Each chapter is first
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
  /** A list line that starts a list of its own (not one inside another): Word numbers each list from its start. */
  first?: boolean
}

/** A picture for the cover, ready to go in a file: JPEG or PNG, which every reader and Word take. */
export interface Cover {
  bytes: Uint8Array
  mime: 'image/jpeg' | 'image/png'
  width: number
  height: number
}

/** A page of the book: a chapter, or a part's own page (its title, and any words of its own). */
export interface BookPage {
  title: string
  by?: string
  blocks: Block[]
  /** A part: "Part Two" (`label`), with its name as `title` when it has one. */
  part?: boolean
  label?: string
}

export interface Book {
  title: string
  /** Under the title, when the writer gave one. */
  line?: string
  author?: string
  /** For the ebook's id: the same book keeps the same one. */
  id: string
  chapters: BookPage[]
  font: StoryFont
  page: StoryPage
  cover?: Cover
}

type Style = Pick<Run, 'bold' | 'italic' | 'code'>

/** What the writer typed between < and > in a stretch Markdown reads as HTML (with the plain words round it), or nothing when it is only HTML. */
function wordsInHtml(html: string) {
  const [open, close] = ['\u0001', '\u0002']
  const marked = typedTags(html, (typed) => `${open}${typed.slice(1, -1)}${close}`)
  if (!marked.includes(open)) return ''
  return marked
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^<>]*>/g, '')
    .replaceAll(open, '<')
    .replaceAll(close, '>')
}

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
      case 'html': {
        // Raw HTML is not part of the book's words; “<blinked>”, typed as words, is.
        const typed = wordsInHtml((t as Tokens.HTML).text)
        if (typed) out.push({ ...style, text: typed })
        break
      }
      case 'image':
        // Pictures are not part of the book's words.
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
          out.push({ kind: 'li', level: depth, number: l.ordered ? (Number(l.start) || 1) + i : undefined, runs, first: (depth === 0 && i === 0) || undefined })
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
      case 'html': {
        const typed = wordsInHtml((t as Tokens.HTML).text).trim()
        if (typed) out.push({ kind: quote ? 'quote' : 'p', runs: [{ text: typed.replace(/\s*\n\s*/g, ' ') }] })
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

/** The book of a story: its chapters (and parts) in order, without the ones kept beside it. */
export function bookOf(story: Entity, chapters: Entity[], author?: string, cover?: Cover): Book {
  const book = chapters.filter((c) => !c.storyAside)
  const places = placesOf(book)
  return {
    title: story.name.trim() || 'Untitled story',
    line: plainLinks(readersText(story.summary)).trim() || undefined,
    author: author?.trim() || undefined,
    id: story.id.replace(/@.*$/, ''),
    chapters: book.map((c) => {
      const at = places.get(c.id)!
      if (isPart(c)) return { part: true, label: partLabel(at.part), title: c.name.trim() || partLabel(at.part), blocks: blocksOf(c.body) }
      return { title: chapterTitle(c, at.n), by: c.storyBy, blocks: blocksOf(c.body) }
    }),
    font: fontOf(story),
    page: pageOf(story),
    cover,
  }
}

/** Whether a book has any chapter to read (parts alone are only headings). */
export const hasChapters = (book: Book) => book.chapters.some((c) => !c.part)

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

/**
 * Word's own lists: each list in the book gets a numbering of its own (so a numbered list starts
 * from its first number, not where the last one stopped), and each level of it is bullets or
 * numbers as its lines are. Word then draws the bullets and numbers itself, and a list typed on
 * in Word carries on the same way.
 */
class WordLists {
  /** One per list: what each level is (its first line's kind and number). */
  lists: { levels: ({ ordered: boolean; start: number } | undefined)[] }[] = []
  private open = -1

  /** The list a line belongs to (its numbering's id, counted from 1), starting a new one where a list starts. */
  line(b: Block) {
    if (b.first || this.open < 0) {
      this.lists.push({ levels: [] })
      this.open = this.lists.length - 1
    }
    const level = Math.min(8, b.level ?? 0)
    const levels = this.lists[this.open].levels
    levels[level] ??= { ordered: b.number !== undefined, start: b.number ?? 1 }
    return { id: this.open + 1, level }
  }

  /** Anything but a list line ends the list open. */
  end() {
    this.open = -1
  }

  xml() {
    const bullets = ['•', '◦', '▪']
    const abstract = this.lists
      .map((l, i) => {
        const lvls = Array.from({ length: 9 }, (_, lvl) => {
          const kind = l.levels[lvl] ?? { ordered: false, start: 1 }
          const left = 720 + 360 * lvl
          return kind.ordered
            ? `<w:lvl w:ilvl="${lvl}"><w:start w:val="${kind.start}"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%${lvl + 1}."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${left}" w:hanging="360"/></w:pPr></w:lvl>`
            : `<w:lvl w:ilvl="${lvl}"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="${bullets[lvl % 3]}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${left}" w:hanging="360"/></w:pPr></w:lvl>`
        }).join('')
        return `<w:abstractNum w:abstractNumId="${i}"><w:multiLevelType w:val="hybridMultilevel"/>${lvls}</w:abstractNum>`
      })
      .join('')
    const nums = this.lists.map((_, i) => `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="${i}"/></w:num>`).join('')
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${abstract}${nums}</w:numbering>`
  }
}

/** A block as Word paragraphs. `deeper`: the book has parts, so a chapter's headings sit a level further down in the navigation pane. */
function wordBlock(b: Block, lists: WordLists, deeper: boolean): string {
  if (b.kind !== 'li') lists.end()
  const runs = b.runs.map((r) => wordRun(r)).join('')
  switch (b.kind) {
    case 'h':
      return wordPara(`Heading${b.level ?? 2}`, runs, deeper ? `<w:outlineLvl w:val="${b.level ?? 2}"/>` : '')
    case 'quote':
      return wordPara('Quote', runs)
    case 'li': {
      const { id, level } = lists.line(b)
      return wordPara('ListLine', runs, `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${id}"/></w:numPr>`)
    }
    case 'rule':
      return wordPara('SceneBreak', wordRun({ text: '* * *' }))
    case 'code':
      return wordPara('Quote', runs)
    default:
      return wordPara(undefined, runs)
  }
}

const wordStyles = (font: StoryFont, page: StoryPage) => {
  const f = esc(font.word)
  const half = Math.round(page.pt * 2)
  // Headings and the title page grow and shrink with the type.
  const sz = (pt: number) => Math.round((pt * page.pt) / 12) * 2
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}" w:eastAsia="${f}"/><w:sz w:val="${half}"/><w:szCs w:val="${half}"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="336" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="${Math.round(page.h / 5)}" w:after="240"/><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:sz w:val="${sz(32)}"/><w:szCs w:val="${sz(32)}"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:i/><w:sz w:val="${sz(14)}"/><w:szCs w:val="${sz(14)}"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Cover"><w:name w:val="Cover"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="PartLabel"><w:name w:val="Part label"/><w:basedOn w:val="Normal"/><w:next w:val="PartTitle"/><w:qFormat/><w:pPr><w:keepNext/><w:pageBreakBefore/><w:spacing w:before="${Math.round(page.h / 5)}" w:after="240"/><w:jc w:val="center"/></w:pPr><w:rPr><w:caps/><w:spacing w:val="40"/><w:sz w:val="${sz(14)}"/><w:szCs w:val="${sz(14)}"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="PartTitle"><w:name w:val="Part title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:after="720"/><w:jc w:val="center"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="${sz(26)}"/><w:szCs w:val="${sz(26)}"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:pageBreakBefore/><w:spacing w:before="1200" w:after="480"/><w:jc w:val="center"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="${sz(20)}"/><w:szCs w:val="${sz(20)}"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="160"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="${sz(15)}"/><w:szCs w:val="${sz(15)}"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="280" w:after="120"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="${sz(13)}"/><w:szCs w:val="${sz(13)}"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading4"><w:name w:val="heading 4"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="3"/></w:pPr><w:rPr><w:b/><w:i/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:left="720" w:right="720"/></w:pPr><w:rPr><w:i/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListLine"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="80"/><w:contextualSpacing/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="SceneBreak"><w:name w:val="Scene break"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="240" w:after="240"/><w:jc w:val="center"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Byline"><w:name w:val="Byline"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="360"/><w:jc w:val="center"/></w:pPr><w:rPr><w:i/></w:rPr></w:style>
</w:styles>`
}

/** How big a picture can be on a page and keep its shape, in EMUs (Word's measure: 914,400 to the inch, 635 to a twentieth of a point). */
export function fitCover(cover: Pick<Cover, 'width' | 'height'>, page: StoryPage) {
  const w = (page.w - 2 * page.margin) * 635
  // A little under the page's height, so Word never pushes it onto a page of its own.
  const h = (page.h - 2 * page.margin - 400) * 635
  const scale = Math.min(w / Math.max(1, cover.width), h / Math.max(1, cover.height))
  return { cx: Math.max(1, Math.round(cover.width * scale)), cy: Math.max(1, Math.round(cover.height * scale)) }
}

const coverName = (cover: Cover) => (cover.mime === 'image/png' ? 'cover.png' : 'cover.jpg')

function wordCover(cover: Cover, page: StoryPage) {
  const { cx, cy } = fitCover(cover, page)
  const pic = `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="1" name="${coverName(cover)}"/><pic:cNvPicPr><a:picLocks noChangeAspect="1"/></pic:cNvPicPr></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdCover"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>`
  const drawing = `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="1" name="Cover" descr="The cover"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">${pic}</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
  // The title page starts on the next page.
  return wordPara('Cover', drawing) + '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'
}

/**
 * The book as a Word file (.docx): the cover, a title page, then each part and chapter on a new
 * page under a heading Word lists in its navigation pane, in the story's typeface and page size.
 */
export function toDocx(book: Book): Uint8Array {
  const lists = new WordLists()
  const parts = book.chapters.some((c) => c.part)
  const chapterHead = parts ? '<w:outlineLvl w:val="1"/>' : ''
  const body = [
    ...(book.cover ? [wordCover(book.cover, book.page)] : []),
    wordPara('Title', wordRun({ text: book.title })),
    ...(book.line ? [wordPara('Subtitle', wordRun({ text: book.line }))] : []),
    ...(book.author ? [wordPara('Subtitle', wordRun({ text: book.author }))] : []),
    ...book.chapters.flatMap((c) => {
      lists.end()
      const head = c.part
        ? c.title !== c.label
          ? [wordPara('PartLabel', wordRun({ text: c.label ?? '' })), wordPara('PartTitle', wordRun({ text: c.title }))]
          : // A part with no name of its own: "Part Two" is its title, on a new page.
            [wordPara('PartTitle', wordRun({ text: c.title }), `<w:pageBreakBefore/><w:spacing w:before="${Math.round(book.page.h / 5)}" w:after="720"/>`)]
        : [wordPara('Heading1', wordRun({ text: c.title }), chapterHead), ...(c.by ? [wordPara('Byline', wordRun({ text: `Written by ${c.by}` }))] : [])]
      return [...head, ...c.blocks.map((b) => wordBlock(b, lists, parts))]
    }),
  ].join('')
  const { page } = book
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="${page.w}" w:h="${page.h}"/><w:pgMar w:top="${page.margin}" w:right="${page.margin}" w:bottom="${page.margin}" w:left="${page.margin}" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
  const numbered = lists.lists.length > 0
  const rels = [
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
    ...(numbered ? ['<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>'] : []),
    ...(book.cover ? [`<Relationship Id="rIdCover" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${coverName(book.cover)}"/>`] : []),
  ].join('')
  const files: Zippable = {
    '[Content_Types].xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>${numbered ? '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' : ''}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    ),
    '_rels/.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>',
    ),
    'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`),
    'word/document.xml': strToU8(document),
    'word/styles.xml': strToU8(wordStyles(book.font, book.page)),
    ...(numbered ? { 'word/numbering.xml': strToU8(lists.xml()) } : {}),
    ...(book.cover ? { [`word/media/${coverName(book.cover)}`]: [book.cover.bytes, { level: 0 }] } : {}),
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

const epubCss = (font: StoryFont) => `body { font-family: ${font.css}; line-height: 1.5; margin: 5%; }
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
.part { text-align: center; margin-top: 30%; }
.part .label { text-indent: 0; text-transform: uppercase; letter-spacing: .15em; font-size: .9em; margin: 0 0 1em; }
.part h1 { margin: 0 0 2em; font-size: 2em; }
.part p { text-indent: 0; font-style: italic; }
.cover { margin: 0; padding: 0; text-align: center; }
.cover img { max-width: 100%; max-height: 100vh; }
nav ol { list-style: none; padding: 0; }
nav ol ol { padding-left: 1.5em; }
nav li { margin: .5em 0; }
pre { white-space: pre-wrap; font-size: .9em; }`

const xhtml = (title: string, body: string, lang = 'en') =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}">\n<head><meta charset="UTF-8"/><title>${esc(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>\n<body>\n${body}\n</body>\n</html>`

/** The book's pages as an ebook's contents: parts with their chapters inside, and chapters before any part on their own. */
function contentsOf(book: Book, names: string[]) {
  const top: { title: string; file: string; kids: { title: string; file: string }[] }[] = []
  let part: (typeof top)[number] | undefined
  book.chapters.forEach((c, i) => {
    const entry = { title: c.part && c.title !== c.label ? `${c.label}: ${c.title}` : c.title, file: names[i] }
    if (c.part) top.push((part = { ...entry, kids: [] }))
    else if (part) part.kids.push(entry)
    else top.push({ ...entry, kids: [] })
  })
  return top
}

/** The book as an ebook (.epub, version 3 with the older contents list too, so old readers open it): a cover when the story has a picture, a title page, then its parts and chapters. */
export function toEpub(book: Book): Uint8Array {
  const uid = `urn:uuid:${/^[0-9a-f-]{36}$/i.test(book.id) ? book.id : crypto.randomUUID()}`
  const modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
  const names = book.chapters.map((c, i) => `${c.part ? 'part' : 'chapter'}-${String(i + 1).padStart(3, '0')}.xhtml`)
  const contents = contentsOf(book, names)
  const cover = book.cover
  const coverFile = cover ? coverName(cover) : ''
  let order = 0
  const navPoint = (x: { title: string; file: string; kids?: { title: string; file: string }[] }): string =>
    `<navPoint id="n${++order}" playOrder="${order}"><navLabel><text>${esc(x.title)}</text></navLabel><content src="${x.file}"/>${(x.kids ?? []).map(navPoint).join('')}</navPoint>`
  const navMap = [{ title: book.title, file: 'title.xhtml' }, ...contents].map(navPoint).join('')
  const files: Zippable = {
    // First, and not squeezed: that is how a reader knows the file is an ebook.
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    ),
    'OEBPS/style.css': strToU8(epubCss(book.font)),
    'OEBPS/title.xhtml': strToU8(
      xhtml(book.title, `<section class="title" epub:type="titlepage"><h1>${esc(book.title)}</h1>${book.line ? `<p>${esc(book.line)}</p>` : ''}${book.author ? `<p>${esc(book.author)}</p>` : ''}</section>`),
    ),
    'OEBPS/nav.xhtml': strToU8(
      xhtml(
        book.title,
        `<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>${contents.map((x) => `<li><a href="${x.file}">${esc(x.title)}</a>${x.kids.length ? `<ol>${x.kids.map((k) => `<li><a href="${k.file}">${esc(k.title)}</a></li>`).join('')}</ol>` : ''}</li>`).join('')}${contents.length ? '' : '<li><a href="title.xhtml">' + esc(book.title) + '</a></li>'}</ol></nav>`,
      ),
    ),
    'OEBPS/toc.ncx': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>\n<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${esc(uid)}"/><meta name="dtb:depth" content="${contents.some((x) => x.kids.length) ? 2 : 1}"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head><docTitle><text>${esc(book.title)}</text></docTitle><navMap>${navMap}</navMap></ncx>`,
    ),
    'OEBPS/content.opf': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id" xml:lang="en"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="book-id">${esc(uid)}</dc:identifier><dc:title>${esc(book.title)}</dc:title><dc:language>en</dc:language>${book.author ? `<dc:creator>${esc(book.author)}</dc:creator>` : ''}${book.line ? `<dc:description>${esc(book.line)}</dc:description>` : ''}<meta property="dcterms:modified">${modified}</meta>${cover ? '<meta name="cover" content="cover-image"/>' : ''}</metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="css" href="style.css" media-type="text/css"/>${cover ? `<item id="cover-image" href="${coverFile}" media-type="${cover.mime}" properties="cover-image"/><item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>` : ''}<item id="title" href="title.xhtml" media-type="application/xhtml+xml"/>${names.map((n, i) => `<item id="c${i + 1}" href="${n}" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine toc="ncx">${cover ? '<itemref idref="cover" linear="yes"/>' : ''}<itemref idref="title"/>${names.map((_, i) => `<itemref idref="c${i + 1}"/>`).join('')}</spine>${cover ? '<guide><reference type="cover" title="Cover" href="cover.xhtml"/></guide>' : ''}</package>`,
    ),
  }
  if (cover) {
    files[`OEBPS/${coverFile}`] = [cover.bytes, { level: 0 }]
    files['OEBPS/cover.xhtml'] = strToU8(xhtml(book.title, `<section class="cover" epub:type="cover"><img src="${coverFile}" alt="${esc(book.title)}"/></section>`))
  }
  book.chapters.forEach((c, i) => {
    files[`OEBPS/${names[i]}`] = strToU8(
      c.part
        ? xhtml(c.title, `<section class="part" epub:type="part">${c.title !== c.label ? `<p class="label">${esc(c.label ?? '')}</p>` : ''}<h1>${esc(c.title)}</h1>\n${htmlBlocks(c.blocks)}</section>`)
        : xhtml(c.title, `<section epub:type="chapter"><h1>${esc(c.title)}</h1>${c.by ? `<p class="by">Written by ${esc(c.by)}</p>` : ''}\n${htmlBlocks(c.blocks)}</section>`),
    )
  })
  return zipSync(files)
}

/** Saves a made file: a download in a browser, a save dialog in the desktop or phone app (src/saveFile.ts). */
export function saveFile(bytes: Uint8Array, name: string, mime: string) {
  return saveAnyFile(new Blob([bytes as BlobPart], { type: mime }), name)
}

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
export const EPUB_MIME = 'application/epub+zip'
