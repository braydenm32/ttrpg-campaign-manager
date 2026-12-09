import type { Node as PMNode } from 'prosemirror-model'
import { Plugin, PluginKey, TextSelection, type EditorState } from 'prosemirror-state'
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view'

/**
 * Comments in the margin (the story writer): each is on some words of the text, found again by those
 * words, so nothing is kept in the text itself and the saved Markdown never changes. The words a
 * comment is on are marked while the formatted text is showing; a click on them opens the comment.
 * When the words are rewritten past finding, the comment stays, marked as no longer found.
 */

/** A comment as the text needs it: which words, and which time they appear when they appear more than once. */
export interface MarginNote {
  id: string
  quote: string
  nth?: number
  /** The comment open beside the text: its words are marked more strongly. */
  active?: boolean
}

/** What the screen around the editor does with comments. */
export interface Margin {
  notes: MarginNote[]
  /** The writer chose some words to comment on (the Comment button, or Ctrl+Alt+M). */
  onAdd: (at: { quote: string; nth: number }) => void
  /** The ids of the comments whose words are in the text, in the order they come; null when the formatted text closes (Markdown is showing, so nobody can tell). */
  onFound?: (ids: string[] | null) => void
  /** A click on marked words. */
  onOpen?: (id: string) => void
  /** Filled in with a way to show a comment's words (selected and scrolled to); false when they aren't in the text. */
  show?: { current: ((id: string) => boolean) | null }
}

/** The longest quote a comment keeps. */
export const QUOTE_MOST = 400

const leaf = (n: PMNode) => (n.type.name === 'wikilink' ? String(n.attrs.label ?? n.attrs.target ?? '') : '￼')

/** A text block's words with where each piece sits in the document. */
interface Line {
  text: string
  /** Each piece: where it starts in `text`, its length there, where it sits in the document, and whether it is one thing (a page link) rather than letters. */
  bits: { at: number; len: number; pos: number; atom: boolean }[]
}

function linesOf(doc: PMNode): Line[] {
  const out: Line[] = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    const line: Line = { text: '', bits: [] }
    node.forEach((child, offset) => {
      const t = child.isText ? child.text! : leaf(child)
      line.bits.push({ at: line.text.length, len: t.length, pos: pos + 1 + offset, atom: !child.isText })
      line.text += t
    })
    out.push(line)
    return false
  })
  return out
}

/** Where a place in a line's words is in the document: the start of some words (`end` false) or their end. A page link counts whole. */
function posIn(line: Line, at: number, end: boolean) {
  for (const b of line.bits) {
    const inside = end ? at > b.at && at <= b.at + b.len : at >= b.at && at < b.at + b.len
    if (!inside) continue
    if (b.atom) return end ? b.pos + 1 : b.pos
    return b.pos + (at - b.at)
  }
  const last = line.bits[line.bits.length - 1]
  return last ? last.pos + (last.atom ? 1 : last.len) : 0
}

/** Every place some words appear in the text, in order. */
export function findAll(doc: PMNode, quote: string): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = []
  if (!quote) return out
  for (const line of linesOf(doc)) {
    for (let i = line.text.indexOf(quote); i >= 0; i = line.text.indexOf(quote, i + Math.max(1, quote.length))) {
      out.push({ from: posIn(line, i, false), to: posIn(line, i + quote.length, true) })
    }
  }
  return out
}

/** Where a comment's words are now: the nth time they appear, or the last time when there are fewer. */
export function findNote(doc: PMNode, note: MarginNote) {
  const all = findAll(doc, note.quote)
  return all[Math.min(note.nth ?? 0, all.length - 1)]
}

/** The words picked to comment on (inside one paragraph: a choice running past it stops at its end), and which time they appear. */
export function pickedWords(state: EditorState): { quote: string; nth: number } | null {
  const { from, $from, to } = state.selection
  if (state.selection.empty) return null
  const end = Math.min(to, $from.end())
  let quote = state.doc.textBetween(from, end, ' ', leaf)
  // Spaces at either end only make the words harder to find again.
  const lead = quote.length - quote.trimStart().length
  quote = quote.trim().slice(0, QUOTE_MOST).trim()
  if (!quote.replace(/￼/g, '').trim()) return null
  const start = from + lead
  // Which time these words appear: the one nearest where the choice starts.
  const all = findAll(state.doc, quote)
  let nth = 0
  all.forEach((r, i) => {
    if (Math.abs(r.from - start) < Math.abs(all[nth].from - start)) nth = i
  })
  return { quote, nth }
}

interface MarginState {
  set: DecorationSet
  /** The comments found, in the order their words come. */
  found: { id: string; from: number; to: number }[]
}

export const marginKey = new PluginKey<MarginState>('margin')

/** The marks on the words comments are on, and the keys and clicks that go with them. */
export function marginPlugin(margin: { current: Margin | null }) {
  const build = (doc: PMNode): MarginState => {
    const found: (MarginState['found'][number] & { active?: boolean })[] = []
    for (const n of margin.current?.notes ?? []) {
      const r = findNote(doc, n)
      if (r && r.to > r.from) found.push({ id: n.id, active: n.active, ...r })
    }
    found.sort((a, b) => a.from - b.from)
    return { found, set: DecorationSet.create(doc, found.map((f) => Decoration.inline(f.from, f.to, { class: f.active ? 'margin-mark on' : 'margin-mark', 'data-comment': f.id }))) }
  }
  return new Plugin<MarginState>({
    key: marginKey,
    state: {
      init: (_, state) => build(state.doc),
      apply: (tr, old, _before, state) => (tr.docChanged || tr.getMeta(marginKey) ? build(state.doc) : old),
    },
    props: {
      decorations: (state) => marginKey.getState(state)?.set,
      handleKeyDown(view, ev) {
        // Ctrl+Alt+M, as in Word and Google Docs.
        if (!margin.current || !(ev.altKey && (ev.ctrlKey || ev.metaKey) && ev.code === 'KeyM')) return false
        const picked = pickedWords(view.state)
        if (picked) margin.current?.onAdd(picked)
        return true
      },
      handleClick(view, pos) {
        const hit = marginKey.getState(view.state)?.found.find((f) => pos >= f.from && pos <= f.to)
        if (!hit) return false
        margin.current?.onOpen?.(hit.id)
        return false
      },
    },
  })
}

/** The comments found in the text now, in order. */
export const foundIn = (state: EditorState) => marginKey.getState(state)?.found.map((f) => f.id) ?? []

/** Selects a comment's words and brings them into sight. */
export function showNote(view: EditorView, id: string) {
  const hit = marginKey.getState(view.state)?.found.find((f) => f.id === id)
  if (!hit) return false
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, hit.from, hit.to)).scrollIntoView())
  view.focus()
  return true
}
