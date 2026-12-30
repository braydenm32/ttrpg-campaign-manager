import { Fragment, type Node as PMNode } from 'prosemirror-model'
import { Transform } from 'prosemirror-transform'
import { readOpener } from '../secretText.ts'
import { oneLine } from '../waitingText.ts'
import { secretsAround } from './commands.ts'
import { fragmentMarkdown, parseLoose, parseMarkdown, schema, stripSids, type Source, type Sources } from './markdownDoc.ts'

/**
 * Where the caret of the plain box that waited for the formatted editor (`Waiting` in
 * src/TextEditor.tsx) goes in the editor's document. No screen code here.
 *
 * Only the TEXT is handed over; the document is that text, read as it always is. The place is found
 * from the outside in: every block knows the exact text it came from (`Sources`), so the caret's
 * offset says which passage it is in, then which block of that passage. Only then is the place inside
 * the block looked for, and nothing looked at there is outside the block. So the caret can't cross a
 * passage's edge, whatever is in the block; where the exact spot can't be known (inside a [[link]], on
 * a table's ruled line) it is the nearest one that can, in the same block.
 *
 * A caret on a passage's own marker line goes where the waiting box puts words typed there
 * (src/waitingText.ts): outside at the opening line's very start and the closing line's very end,
 * inside everywhere else.
 */

const N = schema.nodes
/** A mark nobody types, put into one block's text to find the same place in the block. */
const HERE = '\uE0C5'

interface Place {
  doc: PMNode
  /** Inside a block of words: where a letter typed next goes. */
  pos: number
}

export interface CaretPlace extends Place {
  sources: Sources
}

/**
 * The document of a text and the caret in it. Of a selection it is the end; the start if only that is
 * in a passage (or a GM-only one). `wrote`: words were typed in the waiting box, so a space or a list
 * line just made there is kept, which the Markdown alone wouldn't show.
 */
export function placeCaret(text: string, [from, to]: [number, number], wrote: boolean): CaretPlace {
  const read = wrote ? withNewLine(text) : parseMarkdown(text)
  // (a text box counts every line end as one letter)
  const at = (caret: number) => new Placer(read.doc, read.sources, wrote).children(read.doc, 0, inText(text, caret))
  const end = at(to)
  if (from === to) return { ...end, sources: read.sources }
  const start = at(from)
  return { ...(hiding(start) > hiding(end) ? start : end), sources: read.sources }
}

/** A text that ends on a list's new line ("- ") is a list with an empty line, not a block of plain Markdown: the space after the mark is read as what follows it. */
function withNewLine(text: string) {
  const space = text.match(/(?:^|[\r\n])[ \t]*(?:[-+*]|\d{1,9}[.)])(?:[ \t]+\[[ xX]\])?([ \t]+)$/)?.[1]
  if (!space) return parseMarkdown(text)
  const read = parseMarkdown(text.slice(0, -space.length))
  let last = read.doc.lastChild!
  while (last.type === N.secret) last = last.lastChild!
  const s = read.sources.byId.get(last.attrs.sid)
  if (!s || s.tail || s.after || (last.type !== N.bullet_list && last.type !== N.ordered_list)) return parseMarkdown(text)
  s.after = space
  return read
}

const hiding = (p: Place) => {
  const around = secretsAround(p.doc.resolve(p.pos))
  return around.includes('/gm:') ? 2 : around ? 1 : 0
}

/** The caret of a text box as a place in the text itself, which may end its lines with "\r\n". */
function inText(text: string, caret: number) {
  let at = 0
  for (let n = 0; n < caret && at < text.length; n++) at += text[at] === '\r' && text[at + 1] === '\n' ? 2 : 1
  return at
}

const lineEndAt = (s: string) => s.length - s.match(/(?:\r\n?|\n)*$/)![0].length

class Placer {
  private doc: PMNode
  private sources: Sources
  private wrote: boolean
  constructor(doc: PMNode, sources: Sources, wrote: boolean) {
    this.doc = doc
    this.sources = sources
    this.wrote = wrote
  }

  /** The caret at `at` in the text that `parent` (the page, or the inside of a passage) was read from. `inside`: where its blocks start in the document. */
  children(parent: PMNode, inside: number, at: number): Place {
    let off = 0
    let pos = inside
    for (let i = 0; i < parent.childCount; i++) {
      const child = parent.child(i)
      const s = this.sources.byId.get(child.attrs.sid)
      // Nothing but blank lines: it holds one empty line.
      if (!s) return this.newLine(pos)
      if (s.first) off += s.lead.length
      if (at < off) return this.newLine(pos)
      const passage = child.type === N.secret
      // (a passage never closed runs to the end of the text, blank lines and all)
      if (passage && (child.attrs.unclosed || at <= off + lineEndAt(s.body))) return this.passage(child, pos, s, at - off)
      const words = s.body.slice(0, lineEndAt(s.body))
      if (at <= off + words.length) return this.block(child, pos, words, at - off)
      // (a list is read without the space after its last mark: "- ")
      const spaced = words + (words.length < s.body.length ? '' : s.after.match(/^[ \t]*/)![0])
      if (at <= off + spaced.length) return this.block(child, pos, spaced, at - off)
      off += s.body.length + s.after.length
      pos += child.nodeSize
    }
    return this.newLine(pos)
  }

  private passage(node: PMNode, pos: number, s: Source, at: number): Place {
    const first = pos + 1
    const last = first + node.content.size
    const line = s.open!.slice(0, lineEndAt(s.open!))
    if (at === 0) return this.newLine(pos)
    const opener = readOpener(line)
    if (opener?.one !== undefined) {
      // All on one line: ":::gm::: text :::".
      if (at >= line.trimEnd().length) return this.newLine(pos + node.nodeSize)
      const [from, to] = oneLine(line, opener.one)
      return this.children(node, first, Math.min(Math.max(at, from), to) - from)
    }
    if (s.close != null) {
      const closing = lineEndAt(s.body) - s.close.length
      if (at >= closing) return this.newLine(at >= closing + s.close.trimEnd().length ? pos + node.nodeSize : last)
    }
    // Words on the opening line are the passage's first words.
    const lead = s.opaque ? line.length - opener!.first!.length : s.open!.length
    return at < lead ? this.newLine(first) : this.children(node, first, at - lead)
  }

  /** An empty paragraph at `pos`, between two blocks (it isn't written to the text while it stays empty). */
  private newLine(pos: number): Place {
    const $pos = this.doc.resolve(pos)
    const empty = (n: PMNode | null) => !!n && n.type === N.paragraph && !n.content.size
    if (empty($pos.nodeAfter)) return { doc: this.doc, pos: pos + 1 }
    if (empty($pos.nodeBefore)) return { doc: this.doc, pos: pos - 1 }
    return { doc: new Transform(this.doc).insert(pos, N.paragraph.create()).doc, pos: pos + 1 }
  }

  private block(node: PMNode, pos: number, body: string, at: number): Place {
    const found = within(node, body, at, this.wrote)
    if (!found) {
      // A line across the page, or a heading with no words.
      const words = lastWords(node)
      if (words === null) return this.newLine(at === 0 ? pos : pos + node.nodeSize)
      return { doc: this.doc, pos: pos + words }
    }
    if (found.node === node) return this.listLine(pos + found.pos, body, at)
    return { doc: new Transform(this.doc).replaceWith(pos, pos + node.nodeSize, found.node).doc, pos: pos + found.pos }
  }

  /** On a blank line just made inside a list, the caret gets a line of the list (as Enter gives in the editor), not the end of the words above it. */
  private listLine(pos: number, body: string, at: number): Place {
    const plain = { doc: this.doc, pos }
    const line = body.slice(Math.max(body.lastIndexOf('\n', at - 1), body.lastIndexOf('\r', at - 1)) + 1).match(/^[^\r\n]*/)![0]
    if (!this.wrote || line.trim()) return plain
    const $pos = this.doc.resolve(pos)
    const item = $pos.depth > 1 ? $pos.node(-1) : null
    if (item?.type !== N.list_item || $pos.parentOffset < $pos.parent.content.size || $pos.indexAfter(-1) < item.childCount) return plain
    const after = $pos.after(-1)
    return { doc: new Transform(this.doc).insert(after, N.list_item.create(null, N.paragraph.create())).doc, pos: after + 2 }
  }
}

/** The end of a block's last words, counted from just before the block; null if it has no place for words. */
function lastWords(node: PMNode): number | null {
  if (node.isTextblock) return 1 + node.content.size
  let at: number | null = null
  node.descendants((n, p) => {
    if (n.isTextblock) at = p + 2 + n.content.size
    return !n.isTextblock
  })
  return at
}

/**
 * The place in a block (counted from just before it) for a caret at `at` in its text: the mark is put
 * into the text there, and the place counts only if the block, read again with the mark and the mark
 * taken out, is the very same block. A mark just before "# " or inside a [[link]] changes the block, so
 * the nearest place where it doesn't is taken. The block itself is given back as it is, unless a space or
 * a list's new line was just typed there, which it doesn't show.
 */
function within(node: PMNode, body: string, at: number, wrote: boolean): { node: PMNode; pos: number } | null {
  if (body.includes(HERE)) return null
  const bare = stripSids(node)
  const read = (c: number) => {
    const got = parseLoose(body.slice(0, c) + HERE + body.slice(c))
    if (got.childCount !== 1) return null
    let pos = -1
    got.descendants((n, p) => {
      if (pos < 0 && n.isText) {
        const i = n.text!.indexOf(HERE)
        if (i >= 0) pos = p + i
      }
      return pos < 0
    })
    return pos < 0 ? null : { pos, clean: new Transform(got).delete(pos, pos + 1).doc.firstChild! }
  }
  // (each try reads the block again: in a very long one, only so many)
  const most = Math.max(20, Math.min(600, Math.floor(400_000 / (body.length + 1))))
  for (let n = 0, tries = 0; n <= body.length && tries < most; n++) {
    for (const c of n ? [at + n, at - n] : [at]) {
      // (never between the two halves of an emoji or of a line end)
      if (c < 0 || c > body.length || /^(?:[\uD800-\uDBFF][\uDC00-\uDFFF]|\r\n)$/.test(body.slice(c - 1, c + 1))) continue
      tries++
      const got = read(c)
      if (!got) continue
      if (got.clean.eq(bare)) return { node, pos: got.pos }
      // (a list's new line with nothing on it yet, "- ", is only read as one once it has words)
      if (!n && wrote && got.clean.type !== N.secret && (trimmed(got.clean).eq(bare) || fragmentMarkdown(Fragment.from(got.clean)) === body.replace(/[ \t]+$/gm, ''))) {
        return { node: got.clean.type.create({ ...got.clean.attrs, sid: node.attrs.sid }, got.clean.content), pos: got.pos }
      }
    }
  }
  return null
}

/** A block without the spaces at either end of its words, which Markdown doesn't keep. */
function trimmed(node: PMNode): PMNode {
  if (node.isLeaf || node.type.spec.code) return node
  const kids: PMNode[] = []
  node.forEach((k) => kids.push(trimmed(k)))
  if (node.inlineContent) {
    const edge = (i: number, re: RegExp) => {
      const k = kids[i]
      if (!k?.isText) return
      const text = k.text!.replace(re, '')
      kids.splice(i, 1, ...(text ? [schema.text(text, k.marks)] : []))
    }
    edge(0, /^[ \t]+/)
    edge(kids.length - 1, /[ \t]+$/)
  }
  return node.copy(Fragment.fromArray(kids))
}
