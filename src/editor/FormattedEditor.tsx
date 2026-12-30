import { ArrowUUpLeft, ArrowUUpRight, At, ChatText, EyeClosed, Image, Link, ListBullets, ListNumbers, Lock, Minus, Quotes, Shield, Table, TextB, TextItalic } from '@phosphor-icons/react'
import { Grip } from '../stretch'
import { toggleMark } from 'prosemirror-commands'
import { dropCursor } from 'prosemirror-dropcursor'
import { gapCursor } from 'prosemirror-gapcursor'
import { history, redo, redoDepth, undo, undoDepth } from 'prosemirror-history'
import type { Node as PMNode } from 'prosemirror-model'
import { type Command, EditorState, NodeSelection, Plugin, TextSelection } from 'prosemirror-state'
import { EditorView, type NodeView, type ViewMutationRecord } from 'prosemirror-view'
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { db } from '../db'
import { Help } from '../help'
import { saveFileAsAsset } from '../hooks'
import { Ico, TypeIcon } from '../icons'
import { findLinkPages, shortNames, useLinkPages, type LinkPage } from '../linkPages'
import { forNames } from '../secretText'
import { saveFailed, toast } from '../undo'
import { markersOf } from '../waitingText'
import {
  addColumn,
  addRow,
  closeSecret,
  deleteColumn,
  deleteRow,
  deleteTable,
  depthOf,
  editorKeys,
  inCode,
  insertInline,
  insertRule,
  insertSecret,
  insertTable,
  lastLine,
  linkAround,
  markActive,
  markdownSlice,
  needsLastLine,
  removeLink,
  setLink,
  setSecretNames,
  setTextType,
  tableAt,
  textType,
  toggleList,
  toggleQuote,
  typedPageLinks,
  typingRules,
  unwrapSecret,
  wordsGuard,
} from './commands'
import './editor.css'
import type { Handover } from './handover'
import { foundIn, marginKey, marginPlugin, pickedWords, showNote, type Margin } from './margin'
import { fragmentMarkdown, parseMarkdown, schema, serializeMarkdown, type Sources } from './markdownDoc'

const N = schema.nodes
const M = schema.marks

export interface FormattedEditorProps {
  worldId: string
  value: string
  onChange: (v: string) => void
  /** What the box is, for screen readers ("Description"). */
  label: string
  /** The least height, in lines (as the plain text box's rows). */
  rows?: number
  placeholder?: string
  /** False for GM notes: every word there is GM only already, so no secret-passage buttons. */
  secrets?: boolean
  /** A worldbuilding world: the hidden passage is called Private, and there are no players to keep a secret for. */
  building?: boolean
  /**
   * Filled in with a way to put Markdown into the text from outside (the story writer's "Add" on a
   * moment from a session): as a paragraph of its own after the one the caret is in, or at the end
   * when the text was never clicked into; `inline` puts it in the line itself, right at the caret (a
   * link to a page). It answers false when it couldn't (the caller then adds it to the end of the
   * text itself).
   */
  inserter?: RefObject<Inserter | null>
  /** Comments in the margin (the story writer): the words they are on are marked, and a Comment button is added. See margin.ts. */
  margin?: Margin
  /** What was typed in the plain box that stood here while this was being fetched, and where its caret was: taken once, as the editor opens. */
  handover?: RefObject<Handover | null>
}

/** A mark nobody types, put where the caret was to find the same place in the document. */
const HERE = '\uE0C5'

/**
 * Where a caret in the Markdown text is in the document. `typed`: words were typed there, so the block
 * it is in is kept as read with the mark in it (a space or a line just typed stays); otherwise the
 * document is the text as it is, and only the place is taken from the mark.
 */
function caretIn(text: string, at: number, typed: boolean): { doc?: PMNode; pos: number; sources?: Sources } | undefined {
  if (text.includes(HERE)) return undefined
  const marked = text.slice(0, at) + HERE + text.slice(at)
  // (on a passage's own marker line the mark would break the passage: then it only says about where)
  const whole = markersOf(marked) === markersOf(text)
  const { doc, sources } = parseMarkdown(marked)
  let pos = -1
  doc.descendants((n, p) => {
    if (pos < 0 && n.isText) {
      const i = n.text!.indexOf(HERE)
      if (i >= 0) pos = p + i
    }
    return pos < 0
  })
  if (pos < 0) return undefined
  if (!typed || !whole) return { pos }
  const clean = EditorState.create({ doc }).tr.delete(pos, pos + 1).doc
  return serializeMarkdown(clean, sources).safe ? { doc: clean, pos, sources } : { pos }
}

/** Puts Markdown into the text from outside the editor. */
export type Inserter = (markdown: string, inline?: boolean) => boolean

/**
 * How much of the window's top and bottom the bars over the text take right now: the formatting
 * buttons (with the jump row above them) and the page editor's Save bar, when they stick. Read each
 * time the caret moves, since on a phone the Save bar steps aside while you type.
 */
const clearOfBars = (host: RefObject<HTMLElement | null>) => {
  const stuck = (el: Element | null | undefined) => (el && getComputedStyle(el).position === 'sticky' ? el.getBoundingClientRect() : undefined)
  return {
    left: 0,
    right: 0,
    get top() {
      const r = stuck(host.current?.closest('.pm-editor')?.querySelector('.pm-top'))
      return r && r.top < window.innerHeight / 2 ? Math.max(5, r.bottom + 5) : 5
    },
    get bottom() {
      const r = stuck(host.current?.closest('form')?.querySelector('.editor-bar'))
      return r ? Math.max(5, window.innerHeight - r.top + 5) : 5
    },
  }
}

/** What the blocks inside the text need from the screen around them. */
interface Around {
  pcs: LinkPage[]
  secrets: boolean
  building: boolean
  listeners: Set<() => void>
}

/**
 * The formatted editor: the GM writes the page as it will look, with a toolbar, and the page is
 * still saved as the same Markdown text (see markdownDoc.ts for how nothing is lost). GM-only
 * passages and secrets for some characters are boxes with their own heading; page links and
 * pictures sit in the text as they will on the page.
 *
 * Loaded only when an editor opens (src/TextEditor.tsx), so the rest of the app stays light.
 */
export default function FormattedEditor({ worldId, value, onChange, label, rows = 10, placeholder, secrets = true, building = false, inserter, margin, handover }: FormattedEditorProps) {
  const host = useRef<HTMLDivElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const sources = useRef<Sources | null>(null)
  /** The text last read in or handed out: a `value` that differs came from somewhere else. */
  const current = useRef(value)
  /** `value` has caught up with what was handed out (it can lag where saving takes a moment). */
  const caught = useRef(true)
  const change = useRef(onChange)
  change.current = onChange
  const marginNow = useRef<Margin | null>(margin ?? null)
  marginNow.current = margin ?? null
  /** The comments last reported as found, so the screen hears only of a change. */
  const reported = useRef('')
  const report = (state: EditorState) => {
    const ids = foundIn(state)
    const key = ids.join('|')
    if (key === reported.current) return
    reported.current = key
    marginNow.current?.onFound?.(ids)
  }
  const [, redraw] = useState(0)
  const [linkDraft, setLinkDraft] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState(-1)
  const [active, setActive] = useState(0)
  const pages = useLinkPages(worldId)
  const around = useRef<Around>({ pcs: [], secrets, building, listeners: new Set() })
  const pcs = pages.filter((p) => p.type === 'pc')
  const pcKey = pcs.map((p) => p.id + p.name).join('|')
  useEffect(() => {
    around.current.pcs = pcs
    around.current.listeners.forEach((l) => l())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pcKey])

  /** What the suggestion keys act on (set on every draw, read by the key handler). */
  const suggest = useRef<{ hits: ReturnType<typeof findLinkPages>; from: number; to: number; pick: (name: string) => void } | null>(null)
  const openLink = useRef(() => {})

  /** What a document is written as (kept for the document it was worked out for: the check and the hand-over use the same one). */
  const written = useRef(new WeakMap<PMNode, ReturnType<typeof serializeMarkdown>>())
  const writeOut = (doc: PMNode) => {
    let out = written.current.get(doc)
    if (!out) {
      out = serializeMarkdown(doc, sources.current)
      written.current.set(doc, out)
    }
    return out
  }

  const withLastLine = (doc: PMNode) => (needsLastLine(doc) ? doc.copy(doc.content.addToEnd(N.paragraph.create())) : doc)
  const read = (text: string) => {
    written.current = new WeakMap()
    const { doc, sources: s } = parseMarkdown(text)
    sources.current = s
    return withLastLine(doc)
  }

  // (a layout effect: the plain box before it has just gone, and the next key must find the editor)
  useLayoutEffect(() => {
    let refusedAt = 0
    // What was typed before this was here, which the saved text may not have caught up with yet.
    const handed = handover?.current
    if (handover) handover.current = null
    if (handed?.text !== undefined) {
      current.current = handed.text
      caught.current = handed.text === value
    }
    const caret = handed?.caret && caretIn(current.current, handed.caret[1], handed.text !== undefined)
    let doc = read(current.current)
    if (caret?.doc) {
      doc = withLastLine(caret.doc)
      sources.current = caret.sources!
    }
    const plugins = [
      typingRules(),
      ...editorKeys(() => openLink.current()),
      history(),
      gapCursor(),
      dropCursor({ color: 'var(--accent)' }),
      wordsGuard(() => {
        if (Date.now() - refusedAt < 4000) return
        refusedAt = Date.now()
        toast('That would have moved words into or out of a GM-only passage, so nothing was changed. Cut and paste them, or use the passage’s own button.')
      }),
      // The last word on secrets: a change whose text wouldn't keep every line in the block it's shown
      // in (see serializeMarkdown) isn't made at all, so the editor never holds text it can't save.
      new Plugin({
        filterTransaction(tr) {
          if (!tr.docChanged || writeOut(tr.doc).safe) return true
          if (Date.now() - refusedAt >= 4000) {
            refusedAt = Date.now()
            toast('That change would have moved the edge of a GM-only passage, so it wasn’t made. Nothing you wrote was lost. To make it anyway, switch to Markdown.')
          }
          return false
        },
      }),
      lastLine,
      typedPageLinks,
      marginPlugin(marginNow),
    ]
    const v = new EditorView(host.current!, {
      state: EditorState.create({ doc, plugins, selection: caret ? TextSelection.near(doc.resolve(Math.min(caret.pos, doc.content.size))) : undefined }),
      // Keep the line being typed clear of what sticks over the text: the buttons above it, the Save bar below (PAGES-6).
      scrollThreshold: clearOfBars(host),
      scrollMargin: clearOfBars(host),
      attributes: { class: 'pm-text markdown', role: 'textbox', 'aria-multiline': 'true', 'aria-label': label },
      nodeViews: {
        secret: (node, pmView, getPos) => new SecretView(node, pmView, getPos, around.current),
        image: (node) => new PictureView(node),
      },
      dispatchTransaction(tr) {
        const state = v.state.apply(tr)
        v.updateState(state)
        report(state)
        if (tr.docChanged) {
          const out = writeOut(state.doc)
          // A text that wouldn't keep its secrets as shown is never handed on (see serializeMarkdown);
          // the check above means there is none, but this stays as a second lock.
          if (out.safe && out.text !== current.current) {
            current.current = out.text
            caught.current = false
            change.current(out.text)
          }
        }
        redraw((n) => n + 1)
      },
      // Plain text that is pasted or dropped is Markdown: a ":::gm" passage in it stays one.
      clipboardTextParser: (text) => markdownSlice(text),
      clipboardTextSerializer: (slice) => fragmentMarkdown(slice.content),
      handlePaste(_v, ev) {
        const files = [...(ev.clipboardData?.files ?? [])]
        if (!files.some((f) => f.type.startsWith('image/'))) return false
        void addPictures(files)
        return true
      },
      handleDrop(_v, ev) {
        const files = [...((ev as DragEvent).dataTransfer?.files ?? [])]
        if (!files.some((f) => f.type.startsWith('image/'))) return false
        ev.preventDefault()
        void addPictures(files)
        return true
      },
      handleKeyDown(_v, ev) {
        const s = suggest.current
        if (!s?.hits.length) return false
        const n = s.hits.length
        if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') setActive((a) => (Math.min(a, n - 1) + (ev.key === 'ArrowDown' ? 1 : n - 1)) % n)
        else if (ev.key === 'Enter' || ev.key === 'Tab') s.pick(s.hits[Math.min(activeNow.current, n - 1)].link)
        else if (ev.key === 'Escape') setDismissed(s.from)
        else return false
        ev.preventDefault()
        return true
      },
      // A ticked or empty box at the start of a list line: a click on it ticks or clears it.
      handleClickOn(pmView, _pos, node, nodePos, ev, direct) {
        if (!direct || node.type !== N.list_item || node.attrs.checked === null) return false
        const li = pmView.nodeDOM(nodePos) as HTMLElement | null
        if (!li || ev.clientX > li.getBoundingClientRect().left + 4) return false
        pmView.dispatch(pmView.state.tr.setNodeMarkup(nodePos, null, { checked: !node.attrs.checked }))
        return true
      },
    })
    view.current = v
    // Whether the writer has put the caret anywhere yet: until then "where the caret is" means nothing.
    let touched = false
    const touch = () => {
      touched = true
    }
    v.dom.addEventListener('focus', touch)
    if (inserter)
      inserter.current = (markdown, inline) => {
        const slice = markdownSlice(markdown.trim())
        const content = slice.content
        if (!content.childCount) return false
        const { state } = v
        const $from = state.selection.$from
        if (inline && touched && !inCode(state)) {
          const before = state.doc
          v.dispatch(state.tr.replaceSelection(slice).scrollIntoView())
          if (v.state.doc === before) return false
          v.focus()
          return true
        }
        let tr = state.tr
        let at: number
        if (touched && $from.depth >= 1) {
          const block = $from.node(1)
          // An empty line is where it goes; otherwise it follows the paragraph (or box) the caret is in.
          if (block.type === N.paragraph && !block.content.size) {
            at = $from.before(1)
            tr = tr.replaceWith(at, $from.after(1), content)
          } else {
            at = $from.after(1)
            tr = tr.insert(at, content)
          }
        } else {
          // At the end, over the empty last line if there is one.
          const last = state.doc.lastChild
          const empty = !!last && last.type === N.paragraph && !last.content.size
          at = state.doc.content.size - (empty ? last.nodeSize : 0)
          tr = empty ? tr.replaceWith(at, state.doc.content.size, content) : tr.insert(at, content)
        }
        const end = Math.min(tr.doc.content.size, at + content.size)
        tr = tr.setSelection(TextSelection.near(tr.doc.resolve(end), -1)).scrollIntoView()
        const before = v.state.doc
        v.dispatch(tr)
        if (v.state.doc === before) return false
        touched = true
        v.focus()
        return true
      }
    // The screen's own hooks for comments (they stay the same while the editor is open).
    const hooks = marginNow.current
    const setShow = (to: ((id: string) => boolean) | null) => {
      if (hooks?.show) hooks.show.current = to
    }
    setShow((id) => showNote(v, id))
    report(v.state)
    if (handed?.caret) v.focus()
    redraw((n) => n + 1)
    return () => {
      if (inserter) inserter.current = null
      setShow(null)
      hooks?.onFound?.(null)
      v.dom.removeEventListener('focus', touch)
      v.destroy()
      view.current = null
    }
    // Made once: later changes to the text come in through the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The text changed somewhere else (a prompt's answer, a restored draft, another device): read it in afresh.
  useEffect(() => {
    if (value === current.current) {
      caught.current = true
      return
    }
    // Still on its way back from being saved: what's here is newer.
    if (!caught.current) return
    current.current = value
    const v = view.current
    if (!v) return
    v.updateState(EditorState.create({ doc: read(value), plugins: v.state.plugins }))
    report(v.state)
    redraw((n) => n + 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  // Comments added, changed or dealt with: mark their words afresh.
  const notesKey = JSON.stringify(margin?.notes ?? [])
  useEffect(() => {
    const v = view.current
    if (!v) return
    v.dispatch(v.state.tr.setMeta(marginKey, true))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notesKey])

  useEffect(() => {
    around.current.secrets = secrets
    around.current.building = building
    around.current.listeners.forEach((l) => l())
  }, [secrets, building])

  const activeNow = useRef(0)
  activeNow.current = active

  /** Runs a command and gives the text back the caret. */
  const run = (command: Command) => {
    const v = view.current
    if (!v) return
    command(v.state, v.dispatch, v)
    v.focus()
  }
  const can = (command: Command) => !!view.current && command(view.current.state)

  /** Pictures pasted, dropped or picked go into the world's files and into the text where the caret is. */
  const addPictures = async (files: File[]) => {
    const nodes: PMNode[] = []
    for (const f of files.filter((x) => x.type.startsWith('image/'))) {
      const name = f.name && f.name !== 'image.png' ? f.name.replace(/\.[^.]+$/, '') : 'Picture'
      try {
        nodes.push(N.image.create({ src: `asset:${await saveFileAsAsset(worldId, f, f.name || 'Pasted picture.png', ['in text'])}`, alt: name.replace(/[[\]]/g, '') }))
      } catch (err) {
        saveFailed(`the picture “${name}”`, err)
      }
    }
    run(insertInline(nodes))
  }

  const state = view.current?.state
  const code = !state || inCode(state)
  const table = state ? tableAt(state) : null
  const link = state ? linkAround(state) : null
  const picked = state?.selection instanceof NodeSelection ? state.selection : null
  const pageLink = picked?.node.type === N.wikilink ? picked : null
  openLink.current = () => setLinkDraft(link?.href ?? '')

  // "@Bro" or "[[Bro" just before the caret: suggest pages to link to.
  suggest.current = null
  if (state && state.selection.empty && !code) {
    const { $from } = state.selection
    const before = $from.parent.textBetween(Math.max(0, $from.parentOffset - 60), $from.parentOffset, undefined, '￼')
    const m = before.match(/(?:^|[\s(])(@|\[\[)([^@\n[\]|￼]{1,40})$/)
    if (m) {
      const from = $from.pos - m[1].length - m[2].length
      const hits = dismissed === from ? [] : findLinkPages(pages, m[2].toLowerCase())
      const pick = (name: string) => {
        const v = view.current!
        // "[[" may already have its closing "]]" after the caret.
        const closed = m[1] === '[[' && v.state.doc.textBetween($from.pos, Math.min($from.pos + 2, $from.end())) === ']]' ? 2 : 0
        v.dispatch(v.state.tr.replaceWith(from, $from.pos + closed, N.wikilink.create({ target: name })).scrollIntoView())
        v.focus()
        setActive(0)
      }
      suggest.current = { hits, from, to: $from.pos, pick }
    }
  }
  const hits = suggest.current?.hits ?? []
  // Which page suggestion is lit, told to a screen reader on the text itself: the focus stays there (A11Y-7).
  const hitsId = useId()
  const litHit = hits.length ? `${hitsId}-${Math.min(active, hits.length - 1)}` : ''
  useEffect(() => {
    const dom = view.current?.dom
    if (!dom) return
    if (litHit) {
      dom.setAttribute('aria-controls', hitsId)
      dom.setAttribute('aria-activedescendant', litHit)
    } else {
      dom.removeAttribute('aria-controls')
      dom.removeAttribute('aria-activedescendant')
    }
  }, [litHit, hitsId])
  const empty = !!state && state.doc.childCount === 1 && state.doc.firstChild!.type === N.paragraph && state.doc.firstChild!.content.size === 0

  const applyLink = () => {
    run((linkDraft ?? '').trim() ? setLink(linkDraft!) : removeLink)
    setLinkDraft(null)
  }
  // A toolbar button keeps the text's selection: pressing it mustn't take the caret away.
  const keep = { onMouseDown: (ev: React.MouseEvent) => ev.preventDefault() }
  const tool = (name: string, icon: React.ReactNode, command: Command, on = false, keys = '') => (
    <button type="button" className={`pm-tool ${on ? 'on' : ''}`} title={keys ? `${name} (${keys})` : name} aria-label={name} aria-pressed={on} disabled={!can(command)} {...keep} onClick={() => run(command)}>
      {icon}
    </button>
  )
  const mod = typeof navigator !== 'undefined' && /Mac|iP(hone|[oa]d)/.test(navigator.platform) ? '⌘' : 'Ctrl+'

  return (
    <div className="pm-editor">
      {/* The buttons, and whatever they open, stay in sight while a long text scrolls under them. */}
      <div className="pm-top">
      <div className="pm-toolbar" role="toolbar" aria-label={`Formatting for ${label}`}>
        {tool('Undo', <Ico as={ArrowUUpLeft} />, state && undoDepth(state) ? undo : () => false, false, `${mod}Z`)}
        {tool('Redo', <Ico as={ArrowUUpRight} />, state && redoDepth(state) ? redo : () => false, false, `${mod}Y`)}
        <select
          className="pm-type"
          aria-label="Kind of text"
          title="Ordinary text or a heading"
          value={state ? textType(state) : '0'}
          disabled={!state || textType(state) === ''}
          onChange={(ev) => run(setTextType(Number(ev.target.value)))}
        >
          <option value="0">Text</option>
          <option value="1">Heading 1</option>
          <option value="2">Heading 2</option>
          <option value="3">Heading 3</option>
          {state && Number(textType(state)) > 3 && <option value={textType(state)}>Heading {textType(state)}</option>}
        </select>
        {tool('Bold', <Ico as={TextB} weight="bold" />, code ? () => false : toggleMark(M.strong), !!state && markActive(state, M.strong), `${mod}B`)}
        {tool('Italic', <Ico as={TextItalic} />, code ? () => false : toggleMark(M.em), !!state && markActive(state, M.em), `${mod}I`)}
        {tool('Bulleted list', <Ico as={ListBullets} />, toggleList(N.bullet_list), !!state && depthOf(state, [N.bullet_list, N.ordered_list]) >= 0 && state.selection.$from.node(depthOf(state, [N.bullet_list, N.ordered_list])).type === N.bullet_list)}
        {tool('Numbered list', <Ico as={ListNumbers} />, toggleList(N.ordered_list), !!state && depthOf(state, [N.bullet_list, N.ordered_list]) >= 0 && state.selection.$from.node(depthOf(state, [N.bullet_list, N.ordered_list])).type === N.ordered_list)}
        {tool('Quote', <Ico as={Quotes} />, toggleQuote, !!state && depthOf(state, N.blockquote) >= 0)}
        <button type="button" className={`pm-tool ${link ? 'on' : ''}`} title={`Web link (${mod}K)`} aria-label="Web link" aria-pressed={!!link} disabled={code} {...keep} onClick={() => setLinkDraft(linkDraft === null ? (link?.href ?? '') : null)}>
          <Ico as={Link} />
        </button>
        <button
          type="button"
          className="pm-tool"
          title="Link to a page of this world (or type @ and its name)"
          aria-label="Link to a page"
          disabled={code}
          {...keep}
          onClick={() =>
            run((s, dispatch) => {
              // "@" needs a space before it to count, as when it is typed.
              const lead = s.selection.$from.parentOffset > 0 && !/[\s(]$/.test(s.selection.$from.parent.textBetween(0, s.selection.$from.parentOffset, undefined, '￼')) ? ' ' : ''
              if (dispatch) dispatch(s.tr.insertText(`${lead}@`))
              return true
            })
          }
        >
          <Ico as={At} />
        </button>
        {tool('Table', <Ico as={Table} />, insertTable)}
        {tool('Line across the page', <Ico as={Minus} />, insertRule)}
        <label className={`button pm-tool ${code ? 'disabled' : ''}`} title="Put a picture in the text (you can also paste or drop one)">
          <Ico as={Image} />
          <span className="sr-only">Picture</span>
          <input
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            disabled={code}
            onChange={(e) => {
              void addPictures([...(e.target.files ?? [])])
              e.target.value = ''
            }}
          />
        </label>
        <Help topic="pictures" keep />
        {margin && (
          <button
            type="button"
            className="pm-tool wide"
            title="Comment on the words you have picked, in the margin (Ctrl+Alt+M). Comments are notes to yourself, never part of the text."
            {...keep}
            onClick={() => {
              const picked = view.current && pickedWords(view.current.state)
              if (picked) margin.onAdd(picked)
              else toast('Pick some words first, then press Comment.')
            }}
          >
            <Ico as={ChatText} /> Comment
          </button>
        )}
        {secrets && (
          <>
            <button type="button" className="pm-tool wide" title={building ? 'Keep a passage to yourself: it is never in a wiki you share' : 'Hide a passage from every player'} {...keep} onClick={() => run(insertSecret('gm', () => {}))}>
              <Ico as={Lock} /> {building ? 'Private passage' : 'GM-only passage'}
            </button>
            {!building && <button
              type="button"
              className="pm-tool wide"
              title="A passage only the players of the characters you name will see"
              {...keep}
              onClick={() => run(insertSecret('for', () => toast('A secret inside a GM-only passage would reach no one, so it starts just after that passage.')))}
            >
              <Ico as={EyeClosed} /> Secret for…
            </button>}
          </>
        )}
      </div>
      {table && (
        <div className="pm-bar" role="group" aria-label="Table">
          <span className="small muted">Table:</span>
          <button type="button" className="small" {...keep} onClick={() => run(addRow)}>
            + Row
          </button>
          <button type="button" className="small" {...keep} onClick={() => run(addColumn)}>
            + Column
          </button>
          <button type="button" className="small" {...keep} onClick={() => run(deleteRow)}>
            Remove row
          </button>
          <button type="button" className="small" {...keep} onClick={() => run(deleteColumn)}>
            Remove column
          </button>
          <button type="button" className="small" {...keep} onClick={() => run(deleteTable)}>
            Remove table
          </button>
        </div>
      )}
      {linkDraft !== null ? (
        // Not a <form>: the editor sits inside the page's own form, and Enter here mustn't save the page.
        <div className="pm-bar" role="group" aria-label="Web link">
          <label className="small muted" htmlFor="pm-link-address">
            Web address
          </label>
          <input
            id="pm-link-address"
            type="url"
            inputMode="url"
            autoFocus
            value={linkDraft}
            placeholder="https://…"
            onChange={(ev) => setLinkDraft(ev.target.value)}
            onKeyDown={(ev) => {
              if (ev.key !== 'Enter' && ev.key !== 'Escape') return
              ev.preventDefault()
              if (ev.key === 'Enter') applyLink()
              else {
                setLinkDraft(null)
                view.current?.focus()
              }
            }}
          />
          <button type="button" className="small primary" onClick={applyLink}>
            {link ? 'Change link' : 'Add link'}
          </button>
          {link && (
            <button
              type="button"
              className="small"
              onClick={() => {
                run(removeLink)
                setLinkDraft(null)
              }}
            >
              Remove link
            </button>
          )}
        </div>
      ) : link ? (
        <div className="pm-bar">
          <span className="small muted">Web link:</span>
          <span className="small pm-address">{link.href}</span>
          <button type="button" className="small" {...keep} onClick={() => setLinkDraft(link.href)}>
            Change
          </button>
          <button type="button" className="small" {...keep} onClick={() => run(removeLink)}>
            Remove link
          </button>
        </div>
      ) : null}
      {pageLink && (
        <div className="pm-bar">
          <span className="small muted">Links to the page “{pageLink.node.attrs.target}”. Shown as:</span>
          <input
            aria-label="The words shown for this link"
            value={pageLink.node.attrs.label ?? ''}
            placeholder={pageLink.node.attrs.target}
            onKeyDown={(ev) => {
              if (ev.key !== 'Enter') return
              ev.preventDefault()
              view.current?.focus()
            }}
            onChange={(ev) => {
              const v = view.current!
              const tr = v.state.tr.setNodeMarkup(pageLink.from, null, { ...pageLink.node.attrs, label: ev.target.value.replace(/[\]|\n]/g, '') || null })
              v.dispatch(tr.setSelection(NodeSelection.create(tr.doc, pageLink.from)))
            }}
          />
        </div>
      )}
      {hits.length > 0 && (
        <div className="name-suggestions page-suggestions" role="listbox" id={hitsId} aria-label="Link to a page">
          <span className="small muted">Link to:</span>
          {hits.map((p, i) => (
            <button key={p.id} id={`${hitsId}-${i}`} type="button" role="option" aria-selected={i === Math.min(active, hits.length - 1)} className={`chip ${i === Math.min(active, hits.length - 1) ? 'on' : ''}`} {...keep} onClick={() => suggest.current?.pick(p.link)}>
              <TypeIcon type={p.type} /> {p.name}
              {/* Found by another name: say which. */}
              {p.alias && <span className="muted"> ({p.alias})</span>}
            </button>
          ))}
          <span className="small muted">↑↓ to choose, Enter to link, Esc to close</span>
        </div>
      )}
      </div>
      <div ref={sheet} className="pm-page" style={{ minHeight: `${rows * 1.5 + 1.2}em` }} onMouseDown={(ev) => ev.target === ev.currentTarget && (ev.preventDefault(), view.current?.focus())}>
        {empty && placeholder && (
          <span className="pm-placeholder" aria-hidden="true">
            {placeholder}
          </span>
        )}
        <div ref={host} className="pm-host" />
      </div>
      <Grip target={sheet} name={label} fit="auto" />
    </div>
  )
}

/**
 * A secret passage in the text: a box with a heading that says who reads it, and its own buttons.
 * The heading is the app's, not the GM's text: it can't be typed in or deleted by Backspace.
 */
class SecretView implements NodeView {
  dom: HTMLElement
  contentDOM: HTMLElement
  private head: HTMLElement
  private root: Root
  private node: PMNode
  private view: EditorView
  private getPos: () => number | undefined
  private around: Around

  constructor(node: PMNode, view: EditorView, getPos: () => number | undefined, around: Around) {
    this.node = node
    this.view = view
    this.getPos = getPos
    this.around = around
    this.dom = document.createElement('div')
    this.head = this.dom.appendChild(document.createElement('div'))
    this.head.className = 'pm-secret-head'
    this.head.contentEditable = 'false'
    this.contentDOM = this.dom.appendChild(document.createElement('div'))
    this.contentDOM.className = 'pm-secret-body'
    this.root = createRoot(this.head)
    this.draw()
  }

  private draw() {
    const { kind, names } = this.node.attrs
    this.dom.className = `pm-secret ${kind}`
    this.dom.dataset.secret = kind
    this.dom.dataset.names = names
    const pos = this.getPos()
    // A secret for some characters inside a GM-only passage reaches nobody.
    let inGm = false
    if (pos !== undefined) {
      const $pos = this.view.state.doc.resolve(Math.min(pos, this.view.state.doc.content.size))
      for (let d = 1; d <= $pos.depth; d++) if ($pos.node(d).type === N.secret && $pos.node(d).attrs.kind === 'gm') inGm = true
    }
    const act = (command: (pos: number) => Command) => {
      const at = this.getPos()
      if (at === undefined) return
      command(at)(this.view.state, this.view.dispatch)
      this.view.focus()
    }
    this.root.render(
      <SecretHead
        kind={kind}
        names={names}
        unclosed={!!this.node.attrs.unclosed}
        inGm={inGm}
        around={this.around}
        onNames={(n) => act((p) => setSecretNames(p, n))}
        onClose={() => act(closeSecret)}
        onShow={() => {
          act(unwrapSecret)
          toast(this.around.secrets ? (kind === 'gm' ? 'Revealed: that passage is no longer GM only, so players can read it once the page is revealed. Undo, above the text, puts the passage back.' : 'Revealed to all players: that passage is no longer for some characters only. Undo, above the text, puts the passage back.') : 'The words are an ordinary part of your notes now.')
        }}
      />,
    )
  }

  update(node: PMNode) {
    if (node.type !== N.secret) return false
    this.node = node
    this.draw()
    return true
  }
  /** Clicks and typing in the heading are the heading's own business. */
  stopEvent(ev: Event) {
    return this.head.contains(ev.target as Node)
  }
  ignoreMutation(m: ViewMutationRecord) {
    return m.type === 'selection' ? false : !this.contentDOM.contains(m.target) || m.target === this.dom
  }
  destroy() {
    // Not in the middle of React's own drawing.
    setTimeout(() => this.root.unmount())
  }
}

function SecretHead({
  kind,
  names,
  unclosed,
  inGm,
  around,
  onNames,
  onClose,
  onShow,
}: {
  kind: string
  names: string
  unclosed: boolean
  inGm: boolean
  around: Around
  onNames: (names: string) => void
  onClose: () => void
  onShow: () => void
}) {
  const pcs = useSyncExternalStore(
    (l) => {
      around.listeners.add(l)
      return () => around.listeners.delete(l)
    },
    () => around.pcs,
  )
  const keep = { onMouseDown: (ev: React.MouseEvent) => ev.preventDefault() }
  const listed = forNames(names)
  const shorts = shortNames(pcs)
  const has = (i: number) => listed.some((n) => [shorts[i], pcs[i].name.trim()].some((x) => x.toLowerCase() === n.toLowerCase()))
  // Names on the line that aren't a player character's (a typo, or a character not made yet).
  const others = listed.filter((n) => !pcs.some((p, i) => [shorts[i], p.name.trim()].some((x) => x.toLowerCase() === n.toLowerCase())))
  const toggle = (i: number) => onNames((has(i) ? listed.filter((n) => ![shorts[i], pcs[i].name.trim()].some((x) => x.toLowerCase() === n.toLowerCase())) : [...listed, shorts[i]]).join(', '))
  return (
    <>
      <div className="pm-secret-title">
        {kind === 'gm' ? (
          <>
            <Ico as={Lock} /> <strong>{around.building ? 'Private' : 'GM only'}</strong> <span className="pm-secret-note">{around.building ? 'only you see this' : 'players never see this'}</span>
          </>
        ) : kind === 'for' ? (
          <>
            <Ico as={EyeClosed} /> <strong>Only for</strong>
            {pcs.map((p, i) => (
              <button key={p.id} type="button" className={`chip ${has(i) ? 'on' : ''}`} aria-pressed={has(i)} {...keep} onClick={() => toggle(i)}>
                <Ico as={Shield} /> {p.name}
              </button>
            ))}
            {others.map((n) => (
              <button key={n} type="button" className="chip on" aria-pressed="true" title="No player character has this name. Press to take it off." {...keep} onClick={() => onNames(listed.filter((x) => x !== n).join(', '))}>
                {n} ×
              </button>
            ))}
            {!pcs.length && !others.length && <span className="pm-secret-note">Add your players’ characters as player character pages to pick them here.</span>}
          </>
        ) : (
          <>
            <Ico as={EyeClosed} /> <strong>Just for the player reading</strong>
          </>
        )}
        <button type="button" className="ghost small pm-secret-show" title="Open the passage up and keep its words, for everyone to read" {...keep} onClick={onShow}>
          {around.secrets ? (kind === 'gm' ? (around.building ? 'Make public' : 'Reveal to players') : 'Reveal to all players') : 'Make it ordinary text'}
        </button>
      </div>
      {kind === 'for' && inGm ? (
        <div className="pm-secret-warn">This secret is inside a GM-only passage, so no player sees it. Move it out of the GM-only passage to share it.</div>
      ) : kind === 'for' && !listed.length ? (
        <div className="pm-secret-warn">Nobody is picked yet, so no player sees this.</div>
      ) : null}
      {unclosed && (
        <div className="pm-secret-warn">
          This passage has no closing line (:::) in the text, so it runs to the end: everything after it is hidden too.{' '}
          <button type="button" className="small" {...keep} onClick={onClose}>
            Close it here
          </button>
        </div>
      )}
    </>
  )
}

/** A picture in the text: one of the world's files (read from this device) or one from the web. */
class PictureView implements NodeView {
  dom: HTMLElement
  private url?: string
  private gone = false

  constructor(node: PMNode) {
    const src = String(node.attrs.src)
    const alt = String(node.attrs.alt ?? '')
    const asset = src.match(/^asset:([0-9a-fA-F-]{36})$/)
    // As on the page: a picture from the web shows only from an https address.
    if (!asset && !/^(https:\/\/|data:image\/)/i.test(src)) {
      this.dom = document.createElement('span')
      this.dom.className = 'pm-picture-missing'
      this.dom.textContent = alt || 'picture'
      return
    }
    const img = document.createElement('img')
    this.dom = img
    img.className = 'inline-picture pm-picture'
    img.alt = alt
    if (node.attrs.title) img.title = node.attrs.title
    if (!asset) {
      img.src = src
      return
    }
    void db.assets.get(asset[1]).then((a) => {
      if (this.gone) return
      if (!a) return void (img.alt = alt ? `${alt} (picture not on this device yet)` : 'Picture not on this device yet')
      this.url = URL.createObjectURL(a.blob)
      img.src = this.url
    })
  }
  destroy() {
    this.gone = true
    if (this.url) URL.revokeObjectURL(this.url)
  }
}
