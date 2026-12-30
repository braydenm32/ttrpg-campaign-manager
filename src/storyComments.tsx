import { useEffect, useRef, useState } from 'react'
import { ArrowCounterClockwise, Check, PencilSimple, Trash } from '@phosphor-icons/react'
import type { StoryComment } from './db'
import { Ico } from './icons'
import { TextArea } from './stretch'
import { changeComment } from './storyActions'
import { saveFailed, toast } from './undo'
import { onTouch } from './onPhone'

/**
 * Comments in the margin of a chapter: the writer's notes to themself on some words ("check her age
 * here", "too slow"), kept with the writer's own notes on the chapter (gmScreen.storyNotes), never in
 * the chapter, so they are in no file, no print and nothing a reader gets. The words they are on are
 * marked in the formatted text (src/editor/margin.ts); a click on either side finds the other.
 */

export interface Picked {
  quote: string
  nth: number
}

const day = (at: number) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

export function MarginComments({
  worldId,
  chapterId,
  comments,
  found,
  active,
  pending,
  onActive,
  onShow,
  onPendingDone,
}: {
  worldId: string
  chapterId: string
  comments: StoryComment[]
  /** The comments whose words are in the text, in order; null when that can't be told (Markdown is showing). */
  found: string[] | null
  active: string | undefined
  /** Words just picked, waiting for their comment. */
  pending: Picked | undefined
  onActive: (id: string | undefined) => void
  /** Selects a comment's words in the text; false when they aren't there. */
  onShow: (id: string) => boolean
  onPendingDone: () => void
}) {
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState<string>()
  const [edit, setEdit] = useState('')
  const form = useRef<HTMLFormElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const pendingKey = pending ? `${pending.quote}#${pending.nth}` : ''
  // New words picked: a fresh comment for them, in sight (the panel may be below the chapter on a narrow screen).
  const [draftFor, setDraftFor] = useState(pendingKey)
  if (draftFor !== pendingKey) {
    setDraftFor(pendingKey)
    setDraft('')
  }
  useEffect(() => {
    if (pendingKey) form.current?.scrollIntoView({ block: 'nearest' })
  }, [pendingKey])
  // A click on marked words brings its comment into sight.
  useEffect(() => {
    if (active) list.current?.querySelector(`[data-comment="${CSS.escape(active)}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const change = async (id: string, patch: Partial<StoryComment> | null) => {
    try {
      await changeComment(worldId, chapterId, id, patch)
    } catch (err) {
      saveFailed('the comment', err)
    }
  }
  const save = async () => {
    if (!pending || !draft.trim()) return
    try {
      await changeComment(worldId, chapterId, crypto.randomUUID(), { quote: pending.quote, nth: pending.nth, text: draft.trim(), at: Date.now() })
      setDraft('')
      onPendingDone()
    } catch (err) {
      saveFailed('the comment', err)
    }
  }

  const open = comments.filter((c) => !c.done)
  const done = comments.filter((c) => c.done)
  // In the order their words come in the chapter; ones whose words are gone come after.
  const at = (c: StoryComment) => {
    const i = found?.indexOf(c.id) ?? -1
    return i < 0 ? Infinity : i
  }
  const ordered = [...open].sort((a, b) => at(a) - at(b) || a.at - b.at)

  const show = (c: StoryComment) => {
    onActive(c.id)
    if (!onShow(c.id)) toast(found === null ? 'Switch the chapter to Formatted to see the words this comment is on.' : 'Those words aren’t in the chapter any more: they were changed or taken out.')
  }

  const row = (c: StoryComment) => {
    const gone = found !== null && !found.includes(c.id) && !c.done
    return (
      <li key={c.id} data-comment={c.id} className={`margin-comment ${c.id === active ? 'on' : ''} ${c.done ? 'done' : ''}`}>
        <button type="button" className="margin-quote" onClick={() => show(c)} title="Show these words in the chapter">
          “{c.quote.length > 120 ? `${c.quote.slice(0, 120)}…` : c.quote}”
        </button>
        {gone && <span className="small muted">These words have changed since.</span>}
        {editing === c.id ? (
          <form
            className="form margin-edit"
            onSubmit={async (e) => {
              e.preventDefault()
              if (!edit.trim()) return
              await change(c.id, { text: edit.trim() })
              setEditing(undefined)
            }}
          >
            <TextArea rows={3} value={edit} onChange={(e) => setEdit(e.target.value)} aria-label="Comment" autoFocus box="margin-comment" />
            <span className="row">
              <button className="small primary" disabled={!edit.trim()}>
                Save
              </button>
              <button type="button" className="small" onClick={() => setEditing(undefined)}>
                Cancel
              </button>
            </span>
          </form>
        ) : (
          <p className="margin-text">{c.text}</p>
        )}
        <span className="row margin-acts">
          <span className="small muted">{day(c.at)}</span>
          <span className="grow" />
          {c.done ? (
            <button type="button" className="small ghost" onClick={() => change(c.id, { done: undefined })} title="Mark its words again">
              <Ico as={ArrowCounterClockwise} /> Reopen
            </button>
          ) : (
            <>
              <button type="button" className="small ghost" aria-label="Change this comment" title="Change" onClick={() => (setEditing(c.id), setEdit(c.text))}>
                <Ico as={PencilSimple} />
              </button>
              <button type="button" className="small" onClick={() => change(c.id, { done: true })} title="Dealt with: keep it, but stop marking its words">
                <Ico as={Check} /> Done
              </button>
            </>
          )}
          <button
            type="button"
            className="small ghost"
            aria-label="Delete this comment"
            title="Delete"
            onClick={async () => {
              await change(c.id, null)
              toast('Comment deleted.', () => changeComment(worldId, chapterId, c.id, c))
            }}
          >
            <Ico as={Trash} />
          </button>
        </span>
      </li>
    )
  }

  return (
    <div className="story-from margin-comments">
      {pending && (
        <form
          ref={form}
          className="form margin-new"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <span className="margin-quote">“{pending.quote.length > 160 ? `${pending.quote.slice(0, 160)}…` : pending.quote}”</span>
          <TextArea
            rows={3}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Your comment: a question, a reminder, something to fix…"
            aria-label="Your comment"
            autoFocus
            box="margin-comment"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault()
                void save()
              }
              if (e.key === 'Escape') onPendingDone()
            }}
          />
          <span className="row">
            <button className="small primary" disabled={!draft.trim()}>
              Comment
            </button>
            <button type="button" className="small" onClick={onPendingDone}>
              Cancel
            </button>
          </span>
        </form>
      )}
      {!open.length && !pending && <p className="small muted">No comments on this chapter. Pick some words in it and press Comment{onTouch() ? '' : ' (or Ctrl+Alt+M)'} to leave yourself a note in the margin.</p>}
      {ordered.length > 0 && (
        <ul className="story-bits margin-list" ref={list}>
          {ordered.map(row)}
        </ul>
      )}
      {done.length > 0 && (
        <details className="margin-done">
          <summary className="small muted">
            Done ({done.length})
          </summary>
          <ul className="story-bits margin-list">{done.map(row)}</ul>
        </details>
      )}
      <p className="small muted story-panel-foot">Only you see comments. They are never part of the chapter, its files or its print.</p>
    </div>
  )
}
