import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { useBuilding } from './building'
import type { Entity } from './db'
import { ErrorBoundary } from './ErrorBoundary'
import { Help } from './help'
import { Ico } from './icons'
import { Markdown } from './Markdown'
import { SecretTextarea } from './SecretTextarea'
import { ArrowsIn, ArrowsOut, Eye } from '@phosphor-icons/react'
import { TextArea } from './stretch'
import { typedWhileWaiting } from './waitingText'
import type { Inserter } from './editor/FormattedEditor'
import type { Handover } from './editor/handover'
import type { Margin } from './editor/margin'

/** The formatted editor and the library under it are fetched only when an editor opens. */
const FormattedEditor = lazy(() => import('./editor/FormattedEditor'))

type Mode = 'formatted' | 'markdown'
const KEY = 'editor.mode'
const listeners = new Set<() => void>()

/** How this device likes to write: formatted (the default) or as Markdown. */
function readMode(): Mode {
  try {
    return localStorage.getItem(KEY) === 'markdown' ? 'markdown' : 'formatted'
  } catch {
    return 'formatted'
  }
}
function saveMode(mode: Mode) {
  try {
    localStorage.setItem(KEY, mode)
  } catch {
    // Storage blocked: the choice lasts until the page is left.
    fallback = mode
  }
  listeners.forEach((l) => l())
}
let fallback: Mode | null = null
const useMode = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => fallback ?? readMode(),
  )

/** The plain box that stands in while the formatted editor is fetched: it takes typing (never into a passage's marker: src/waitingText.ts), and hands its words and caret on (src/editor/handover.ts). */
function Waiting({ handover, value, onChange, rows, label }: { handover: RefObject<Handover | null>; value: string; onChange: (v: string) => void; rows: number; label: string }) {
  const box = useRef<HTMLTextAreaElement>(null)
  // What is typed shows at once: the saved text can come back a moment later, and would drop letters.
  const [typed, setTyped] = useState<string>()
  const caret = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    if (caret.current !== undefined) box.current?.setSelectionRange(caret.current, caret.current)
    caret.current = undefined
  })
  useLayoutEffect(() => {
    const el = box.current!
    handover.current = null
    // (runs just before the box leaves the page, while it still has the focus)
    return () => {
      if (document.activeElement === el) handover.current = { ...handover.current, caret: [el.selectionStart, el.selectionEnd] }
    }
  }, [handover])
  return (
    <TextArea
      ref={box}
      rows={rows}
      value={typed ?? value}
      aria-label={label}
      aria-busy="true"
      onChange={(ev) => {
        // (a text box gives every line end back as \n)
        const kept = typedWhileWaiting((typed ?? value).replace(/\r\n?/g, '\n'), ev.target.value, ev.target.selectionStart)
        if (!kept) return
        if (kept.text !== ev.target.value) caret.current = kept.caret
        handover.current = { text: kept.text }
        setTyped(kept.text)
        onChange(kept.text)
      }}
    />
  )
}

/** The formatted editor couldn't be fetched: the plain box after it gets the caret back, so typing goes on. */
function CaretBack({ handover, root }: { handover: RefObject<Handover | null>; root: RefObject<HTMLElement | null> }) {
  useLayoutEffect(() => {
    const caret = handover.current?.caret
    handover.current = null
    const el = caret && root.current?.querySelector('textarea')
    if (!el) return
    el.focus()
    el.setSelectionRange(caret[0], caret[1])
  }, [handover, root])
  return null
}

/**
 * A long piece of the GM's writing (a page's description, its GM notes), edited one of two ways:
 *  - Formatted: the text as it will look, with a toolbar (src/editor/FormattedEditor.tsx).
 *  - Markdown: the plain text box, as before, for anyone who prefers it or wants to type something exotic.
 * Both edit the same Markdown text, so switching loses nothing, and the choice is remembered on this
 * device. "As players see it" shows the text read-only, exactly as the page will show it to players.
 */
export function TextEditor({
  worldId,
  value,
  onChange,
  label,
  rows = 10,
  placeholder,
  secrets = true,
  preview,
  everyHeading,
  inserter,
  margin,
}: {
  worldId: string
  value: string
  onChange: (v: string) => void
  /** What the box is, for screen readers ("Description"). */
  label: string
  rows?: number
  placeholder?: string
  /** False for GM notes: all of it is GM only, so no secret-passage buttons and no players' view. */
  secrets?: boolean
  /** The world's pages, to show the text as players will see it. */
  preview?: Entity[]
  /** A story's chapter: readers get its every heading, also one with nothing under it (src/emptyHeadings.ts). */
  everyHeading?: boolean
  /** Filled in, while the formatted text is showing, with a way to put Markdown in where the caret is (see FormattedEditor). */
  inserter?: RefObject<Inserter | null>
  /** Comments in the margin (the story writer): marked in the formatted text only. See src/editor/margin.ts. */
  margin?: Margin
}) {
  const mode = useMode()
  const building = useBuilding()
  const [asPlayers, setAsPlayers] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const handover = useRef<Handover | null>(null)
  // Only ever for the editor that takes the waiting box's place, not for one opened later on.
  useEffect(() => {
    handover.current = null
  }, [mode, asPlayers])
  // "Write full screen": the box takes the whole window, for a long sitting. Esc or Done puts it back.
  const [full, setFull] = useState(false)
  useEffect(() => {
    if (!full) return
    const key = (e: KeyboardEvent) => {
      // Esc first closes whatever is open inside the text (a link list); a second press leaves full screen.
      if (e.key === 'Escape' && !e.defaultPrevented) setFull(false)
    }
    document.addEventListener('keydown', key)
    document.body.classList.add('writing-full')
    return () => {
      document.removeEventListener('keydown', key)
      document.body.classList.remove('writing-full')
    }
  }, [full])
  const plain = secrets ? (
    <SecretTextarea worldId={worldId} building={building} rows={rows} value={value} onChange={onChange} placeholder={placeholder} aria-label={label} />
  ) : (
    <TextArea rows={rows} value={value} onChange={(ev) => onChange(ev.target.value)} placeholder={placeholder} aria-label={label} />
  )
  const pick = (m: Mode) => {
    setAsPlayers(false)
    saveMode(m)
  }
  return (
    <div ref={root} className={`text-editor ${full ? 'full' : ''}`}>
      <div className="row wrap text-editor-modes">
        <div className="segmented" role="group" aria-label={`How to write the ${label.toLowerCase()}`}>
          <button type="button" className={!asPlayers && mode === 'formatted' ? 'on' : ''} aria-pressed={!asPlayers && mode === 'formatted'} onClick={() => pick('formatted')}>
            Formatted
          </button>
          <button type="button" className={!asPlayers && mode === 'markdown' ? 'on' : ''} aria-pressed={!asPlayers && mode === 'markdown'} onClick={() => pick('markdown')}>
            Markdown
          </button>
          {preview && (
            <button type="button" className={asPlayers ? 'on' : ''} aria-pressed={asPlayers} onClick={() => setAsPlayers(true)}>
              <Ico as={Eye} /> {building ? 'As readers see it' : 'As players see it'}
            </button>
          )}
        </div>
        <Help topic="formattedEditor" keep />
        <button type="button" className="ghost small text-editor-full" aria-pressed={full} onClick={() => setFull((f) => !f)}>
          <Ico as={full ? ArrowsIn : ArrowsOut} /> {full ? 'Done' : 'Write full screen'}
        </button>
        <Help topic="textBoxes" keep />
      </div>
      {asPlayers && preview ? (
        <div className="text-editor-preview">
          {value.trim() ? <Markdown text={value} entities={preview} worldId={worldId} showSecrets={false} allHeadings={everyHeading} /> : <p className="muted">Nothing written yet.</p>}
          <p className="small muted">{building ? 'This is the text a reader of your shared wiki gets once the page is Public. Private passages are left out.' : 'This is the text players get once the page is revealed. GM-only passages are left out; a secret for some characters shows only to their players.'}</p>
        </div>
      ) : mode === 'formatted' ? (
        // If the editor can't be fetched or breaks, the plain box is still there, with the same text.
        <ErrorBoundary
          quiet
          fallback={
            <>
              {plain}
              <CaretBack handover={handover} root={root} />
            </>
          }
        >
          <Suspense fallback={<Waiting handover={handover} rows={rows} value={value} onChange={onChange} label={label} />}>
            <FormattedEditor handover={handover} worldId={worldId} value={value} onChange={onChange} label={label} rows={rows} placeholder={placeholder} secrets={secrets} building={building} inserter={inserter} margin={margin} />
          </Suspense>
        </ErrorBoundary>
      ) : (
        plain
      )}
    </div>
  )
}
