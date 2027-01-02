import { createPortal } from 'react-dom'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { NotePencil, FilePlus } from '@phosphor-icons/react'
import { cloudErrorMessage } from '../cloud/client'
import { listMySuggestions, suggestPage, withdrawSuggestion, type PageSuggestion, type SuggestedPage } from '../cloud/players'
import { localIdOf } from '../cloud/table'
import { schedule } from '../cloud/sync'
import { Modal } from '../components'
import { blankEntity, db, deleteEntity, ENTITY_LABELS, saveEntity, type Entity, type EntityType, type World } from '../db'
import { Help } from '../help'
import { Ico } from '../icons'
import { pagePath, storyPath } from '../paths'
import { chaptersOf, countWords, isStory, newChapter, pieceStory, wordsLabel } from '../story'
import { useLiveQuery } from 'dexie-react-hooks'
import { holdPictures } from '../heldPictures'
import { diffLines, linesOf, mergeSuggestion, withoutNewPictures, type DiffOp } from '../suggestions'
import { afterUndo, toast } from '../undo'
import { answerSuggestionLater, holdSuggestion, takenHere } from './inboxActions'
import { TextArea } from '../stretch'
import { useSoftWords } from '../softWords'
import { SoftWordsNote } from '../softWordsUi'
import { addToPart, partsOf, partWords } from './suggestParts'
import { readKind, SUGGEST_KINDS, withKind } from './suggestKind'

/**
 * Players suggesting changes to the world: an edit to a page they can see, or a page that isn't
 * there yet. Nothing changes until the GM takes it in the Inbox; the GM's app then makes the change
 * (only the lines the player changed, see src/suggestions.ts) or turns it down with a note.
 */

// ——— Players ———

/** For a player, by a page's Edit-shaped spot: write what the page should say, and send it. */
export function SuggestEditButton({ world, entity, className = '' }: { world: World; entity: Entity; className?: string }) {
  const [open, setOpen] = useState(false)
  if (!world.shared?.memberOf || entity.type === 'table') return null
  return (
    <>
      <button className={`suggest-edit ${className}`} onClick={() => setOpen(true)}>
        <Ico as={NotePencil} /> Suggest an edit
      </button>
      {/* (at the top of the page: the button may sit in the More menu, which shuts as the form opens) */}
      {open && createPortal(<SuggestForm world={world} entity={entity} onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}

/** For a player in the Journal: suggest a page that isn't in the world yet. */
export function SuggestNewPageButton({ world }: { world: World }) {
  const [open, setOpen] = useState(false)
  if (!world.shared?.memberOf) return null
  return (
    <>
      <button className="small" onClick={() => setOpen(true)}>
        <Ico as={FilePlus} /> Suggest a new page
      </button>
      {open && <SuggestForm world={world} onClose={() => setOpen(false)} />}
    </>
  )
}

/**
 * The form. A new page: what it is, its name, a line and what the player knows. An edit (PLAYERS-2):
 * a plain box for what should change or be added, under a part of the page the player picks (its words
 * quoted), which goes in at the end of that part (src/players/suggestParts.ts); “Edit the page's text
 * itself” opens the page's name, line and whole text as before. Either way what travels is the text the
 * player saw and the text they want, so the GM's review reads it as it always has.
 */
function SuggestForm({ world, entity, onClose }: { world: World; entity?: Entity; onClose: () => void }) {
  const base = entity ? { name: entity.name, summary: entity.summary ?? '', body: entity.body ?? '' } : undefined
  const [page, setPage] = useState({ name: base?.name ?? '', summary: base?.summary ?? '', body: base?.body ?? '' })
  const [whole, setWhole] = useState(false)
  const [words, setWords] = useState('')
  const parts = base ? partsOf(base.body) : []
  const [at, setAt] = useState('')
  const part = at === '' ? undefined : parts[Number(at)]
  const [kind, setKind] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (patch: Partial<typeof page>) => setPage((p) => ({ ...p, ...patch }))
  const plain = !!base && !whole
  const changed = !base || (plain ? !!words.trim() : page.name !== base.name || page.summary !== base.summary || page.body !== base.body)
  const cloudId = world.shared!.memberOf!
  return (
    <Modal title={entity ? `Suggest an edit to ${entity.name}` : 'Suggest a new page'} onClose={onClose}>
      <form
        className="form suggest-form"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setError('')
          try {
            const s: SuggestedPage = base
              ? plain
                ? { ...base, body: addToPart(base.body, words, part), base }
                : { ...page, name: page.name.trim(), base }
              : { ...page, name: page.name.trim(), body: withKind(kind, page.body) }
            await suggestPage(cloudId, entity?.id ?? '', s)
            tellMine()
            toast(entity ? 'Sent to your GM. The page changes if they take it.' : 'Sent to your GM. The page appears if they take it.')
            onClose()
          } catch (err) {
            setError(cloudErrorMessage(err))
          } finally {
            setBusy(false)
          }
        }}
      >
        <p className="muted small">
          {entity
            ? 'Fix something, or add what your character knows. Only your GM sees this, and nothing changes until they take it.'
            : 'A place, a person or anything else your character has come across that the world doesn’t have a page for yet. Only your GM sees this until they take it.'}{' '}
          <Help topic="suggestEdit" keep />
        </p>
        {!base && (
          <label>
            What is it?
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">Not sure</option>
              {SUGGEST_KINDS.map((k) => (
                <option key={k.label} value={k.label}>
                  {k.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {plain ? (
          <>
            {parts.length > 1 && (
              <label>
                Where on the page
                <select value={at} onChange={(e) => setAt(e.target.value)}>
                  <option value="">At the end of the page</option>
                  {parts.map((p, i) => (
                    <option key={i} value={i}>
                      {p.title ? `Under “${p.title}”` : 'At the top'}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {part && partWords(base!.body, part) && <blockquote className="suggest-quote small pre-wrap">{partWords(base!.body, part)}</blockquote>}
            <label>
              What should change or be added?
              <TextArea rows={4} value={words} onChange={(e) => setWords(e.target.value)} maxLength={5000} autoFocus placeholder="Write it as the page would say it, like “Ada said her husband kept a second tin.” Or say what’s wrong." />
            </label>
            <p className="muted small">If your GM takes it, these words go into the page {part ? 'at the end of that part' : 'at its end'}. They can change them first, or just fix the page themselves.</p>
            <button type="button" className="link small" onClick={() => setWhole(true)}>
              Edit the page’s text itself
            </button>
          </>
        ) : (
          <>
            <label>
              Name
              <input value={page.name} onChange={(e) => set({ name: e.target.value })} maxLength={120} required={!entity} autoFocus={!entity} />
            </label>
            <label>
              In one line
              <input value={page.summary} onChange={(e) => set({ summary: e.target.value })} maxLength={300} />
            </label>
            <label>
              {entity ? 'The page' : 'About it'}
              <TextArea rows={10} value={page.body} onChange={(e) => set({ body: e.target.value })} maxLength={50000} autoFocus={!!entity} />
            </label>
            {base && (
              <button type="button" className="link small" onClick={() => setWhole(false)}>
                Just say what should change
              </button>
            )}
          </>
        )}
        {error && <p className="error small" role="alert">{error}</p>}
        <div className="row">
          <button className="primary" disabled={busy || !changed || (!entity && !page.name.trim())}>
            {busy ? 'Sending…' : 'Send to my GM'}
          </button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  )
}

// Every list of a player's suggestions on screen reloads when one is sent or taken back.
const mineListeners = new Set<() => void>()
const tellMine = () => mineListeners.forEach((l) => l())
/** A suggestion was sent from another screen (a chapter for a story): the lists reload. */
export const tellMySuggestions = tellMine

/** A player's own suggestions: all of them (the Journal), or just a page's (under the page). */
export function MySuggestions({ world, entityId, entities, story }: { world: World; entityId?: string; entities: Entity[]; /** Only the chapters sent for this story (the GM's id of it). */ story?: string }) {
  const cloudId = world.shared?.memberOf
  const me = world.shared?.me
  const [list, setList] = useState<PageSuggestion[]>([])
  const load = useCallback(async () => {
    if (!cloudId || !me) return
    try {
      setList(await listMySuggestions(cloudId, me))
    } catch {
      // Offline, or the server doesn't know suggestions yet: nothing to show for now.
    }
  }, [cloudId, me])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
    mineListeners.add(load)
    return () => void mineListeners.delete(load)
    // An answer arrives with the world's next refresh.
  }, [load, world.shared?.fetchedAt])
  if (!cloudId) return null
  const gmId = entityId?.replace(/@m[0-9a-f]{8}$/, '')
  const shown = story !== undefined ? list.filter((s) => pieceStory(s.suggestion) === story) : gmId === undefined ? list : list.filter((s) => s.entityId === gmId && s.suggestion.base)
  if (!shown.length) return null
  const nameOf = (s: PageSuggestion) => {
    const local = s.entityId ? entities.find((e) => e.id === localIdOf(cloudId, s.entityId)) : undefined
    const name = local?.name ?? (s.suggestion.base?.name || s.suggestion.name)
    return local && gmId === undefined ? <Link to={pagePath(world.id, local.id)}>{name}</Link> : <b>{name}</b>
  }
  return (
    <ul className="my-suggestions">
      {shown.map((s) => {
        const edit = !!s.suggestion.base
        // A chapter written for a story travels as a new page (src/story.ts).
        const fresh = pieceStory(s.suggestion) ? 'chapter,' : 'new page,'
        return (
          <li key={s.id} className={`small suggestion-status ${s.status}`}>
            <Ico as={edit ? NotePencil : FilePlus} />{' '}
            {s.status === 'pending' ? (
              <>Your {edit ? 'edit to' : fresh} {nameOf(s)}{edit ? ' is' : ','} waiting for your GM.</>
            ) : s.status === 'accepted' ? (
              <>Your GM took your {edit ? 'edit to' : fresh} {nameOf(s)}{s.gmNote ? `: “${s.gmNote}”` : '.'}</>
            ) : (
              <>Your GM turned down your {edit ? 'edit to' : fresh} {nameOf(s)}{s.gmNote ? `: “${s.gmNote}”` : '.'}</>
            )}{' '}
            <button
              className="link small"
              onClick={async () => {
                const gone = await withdrawSuggestion(s.id).then(
                  () => true,
                  () => false,
                )
                tellMine()
                if (!gone) toast('Couldn’t reach your GM’s world. Check your connection.')
                // A waiting one can be sent again with Undo; an answered one is only being cleared away.
                else if (s.status === 'pending')
                  toast('Suggestion taken back.', () =>
                    suggestPage(cloudId, s.entityId ? localIdOf(cloudId, s.entityId) : '', s.suggestion).then(tellMine, () => toast('Couldn’t send it again. Check your connection.')),
                  )
              }}
            >
              {s.status === 'pending' ? 'Take it back' : 'Clear'}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

// ——— The GM ———

/** Lines that changed, with a little of what's around them, as red and green lines. */
export function LineChanges({ before, after }: { before: string; after: string }) {
  const soft = useSoftWords()
  const ops = diffLines(linesOf(before), linesOf(after))
  const near = new Set<number>()
  ops.forEach((op, i) => {
    if (op.kind !== 'same') for (let j = i - 2; j <= i + 2; j++) near.add(j)
  })
  const rows: (DiffOp | 'gap')[] = []
  ops.forEach((op, i) => {
    if (op.kind !== 'same' || near.has(i)) rows.push(op)
    else if (rows[rows.length - 1] !== 'gap') rows.push('gap')
  })
  if (!ops.some((o) => o.kind !== 'same')) return <p className="muted small">No change.</p>
  return (
    <div className="line-changes" role="group" aria-label="Changes">
      {rows.map((r, i) =>
        r === 'gap' ? (
          <div key={i} className="line gap" aria-hidden="true">
            ⋯
          </div>
        ) : (
          <div key={i} className={`line ${r.kind}`}>
            <span className="sign" aria-label={r.kind === 'del' ? 'Taken out' : r.kind === 'add' ? 'Put in' : undefined}>
              {r.kind === 'del' ? '−' : r.kind === 'add' ? '+' : ' '}
            </span>
            {(r.kind === 'add' ? soft(r.text) : r.text) || ' '}
          </div>
        ),
      )}
    </div>
  )
}

const NEW_PAGE_TYPES = ['location', 'npc', 'faction', 'item', 'event', 'quest', 'shop', 'deity', 'lore'] as const satisfies readonly EntityType[]

/** A player's suggestion, to read and then take (the app changes or makes the page) or turn down with a note. */
export function ReviewSuggestion({ world, suggestion, player, onClose, onDone }: { world: World; suggestion: PageSuggestion; player: string; onClose: () => void; onDone: () => Promise<unknown> | void }) {
  const sent = suggestion.suggestion
  const soft = useSoftWords()
  const base = sent.base
  // A new page names its kind on its first line (src/players/suggestKind.ts): picked here, and left out of the page.
  const asked = base ? { body: sent.body } : readKind(sent.body)
  const [page, setPage] = useState<Entity | null>()
  useEffect(() => {
    if (!base) return
    let live = true
    db.entities.get(suggestion.entityId).then((e) => live && setPage(e ?? null))
    return () => {
      live = false
    }
  }, [base, suggestion.entityId])
  // A chapter a player wrote for a story (src/story.ts): it becomes a chapter under that story, marked as theirs.
  const storyId = pieceStory(sent)
  const story = useLiveQuery(async () => (storyId ? ((await db.entities.get(storyId)) ?? null) : null), [storyId])
  const chapterFor = story && isStory(story) && story.worldId === world.id ? story : undefined
  // A picture on another website that the page hasn't already comes in as a link, for the GM to show or not
  // (LEAKS-10). A story's chapter stays the player's own words, whose pictures are always links.
  // Which pictures the page has is read off the GM's own page as it is now, never off what the player's app says it
  // showed them (`base`): one made up could name any picture whose id they know, and a yes would put it on the page.
  const words = withoutNewPictures(asked.body, page?.body)
  const s = { ...sent, body: chapterFor ? words : holdPictures(words, page?.body ?? ''), summary: withoutNewPictures(sent.summary, page?.summary) }
  const [intoStory, setIntoStory] = useState(false)
  const [note, setNote] = useState('')
  const [type, setType] = useState<EntityType>(asked.type ?? 'lore')
  const [forPlayers, setForPlayers] = useState(true)
  const merged = base && page ? mergeSuggestion(page.body ?? '', base.body, s.body) : undefined
  const nameChanged = !!base && s.name.trim() !== base.name.trim() && !!s.name.trim()
  const summaryChanged = !!base && s.summary !== base.summary
  // Taken here already, but the answer never reached the server: only the answer goes now.
  const already = takenHere(suggestion.id)
  const take = async () => {
    if (already !== undefined) {
      holdSuggestion(suggestion.id, true)
      onClose()
      await answerSuggestionLater(world.id, suggestion, true, note, base ? '' : already, onDone)
      return
    }
    if (base) {
      if (!page || !merged) return
      const before = page
      const next: Entity = { ...page, body: merged.text, updatedAt: Date.now() }
      if (nameChanged) next.name = s.name.trim()
      if (summaryChanged) next.summary = s.summary
      await saveEntity(next)
      schedule(200)
      holdSuggestion(suggestion.id, true)
      onClose()
      afterUndo(
        `${next.name} changed as ${player} suggested.`,
        () => answerSuggestionLater(world.id, suggestion, true, note, '', onDone),
        async () => {
          await saveEntity({ ...before, updatedAt: Date.now() })
          schedule(200)
          holdSuggestion(suggestion.id, false)
        },
      )
    } else {
      const made: Entity = chapterFor
        ? {
            ...newChapter(chapterFor, chaptersOf(chapterFor.id, await db.entities.where({ parentId: chapterFor.id }).toArray()), s.name.trim()),
            body: s.body,
            storyBy: player,
            // Beside the story until the GM adds it in (now, with the tick, or later from the story).
            storyAside: intoStory ? undefined : true,
            visibility: forPlayers ? 'players' : 'gm',
          }
        : { ...blankEntity(world.id, type, s.name.trim()), summary: storyId ? '' : s.summary, body: s.body, visibility: forPlayers ? 'players' : 'gm' }
      await db.entities.add(made)
      schedule(200)
      holdSuggestion(suggestion.id, true)
      onClose()
      afterUndo(
        chapterFor ? `${player}’s chapter “${made.name}” is ${intoStory ? 'in' : 'beside'} ${chapterFor.name || 'the story'}.` : `${made.name} made from ${player}’s suggestion.`,
        () => answerSuggestionLater(world.id, suggestion, true, note, made.id, onDone),
        async () => {
          await deleteEntity(made.id)
          schedule(200)
          holdSuggestion(suggestion.id, false)
        },
      )
    }
  }
  const turnDown = () => {
    holdSuggestion(suggestion.id, true)
    onClose()
    afterUndo(
      `${player}’s suggestion turned down.`,
      () => answerSuggestionLater(world.id, suggestion, false, note, '', onDone),
      () => holdSuggestion(suggestion.id, false),
    )
  }
  return (
    <Modal title={base ? `${player}’s edit to ${page?.name ?? base.name}` : chapterFor ? `${player}’s chapter for ${chapterFor.name || 'your story'}` : `${player}’s new page`} onClose={onClose}>
      <div className="review-suggestion">
        {base ? (
          page === null ? (
            <p className="notice small">That page isn’t in your world any more, so there’s nothing to change. You can still turn it down with a note.</p>
          ) : page ? (
            <>
              <p className="muted small">
                What {player} changed in their copy of <Link to={pagePath(world.id, page.id)}>{page.name}</Link>. Taking it changes only these lines on your page: your secret passages and GM notes stay as they are. <Help topic="suggestionsGm" />
              </p>
              {nameChanged && (
                <p className="small">
                  <b>Name:</b> <del>{base.name}</del> → <ins>{soft(s.name.trim())}</ins>
                </p>
              )}
              {summaryChanged && (
                <p className="small">
                  <b>In one line:</b> {base.summary ? <del>{base.summary}</del> : <i className="muted">nothing</i>} → {s.summary ? <ins>{soft(s.summary)}</ins> : <i className="muted">nothing</i>}
                </p>
              )}
              <LineChanges before={base.body} after={s.body} />
              {merged && merged.missed.length > 0 && (
                <div className="notice small suggestion-missed">
                  <p>
                    {merged.applied ? `${merged.missed.length === 1 ? 'One change' : `${merged.missed.length} changes`} can’t be made for you` : 'This can’t be made for you'}: those lines on your page have changed since {player} saw them, or sit in a secret passage. Taking it makes {merged.applied ? 'the rest' : 'only the name and line, if they changed'}; copy these in by hand if you want them:
                  </p>
                  {merged.missed.map((h, i) => (
                    <blockquote key={i} className="pre-wrap">
                      {h.lines.length ? soft(h.lines.join('\n')) : <i>Take out: {h.removed.join(' / ')}</i>}
                    </blockquote>
                  ))}
                </div>
              )}
            </>
          ) : null
        ) : (
          <>
            <h3>{soft(s.name)}</h3>
            {chapterFor ? (
              <p className="muted small">
                {wordsLabel(countWords(s.body))}, written by {player} for <Link to={storyPath(world.id, chapterFor.id)}>{chapterFor.name || 'your story'}</Link>. Taking it makes it a chapter marked “Written by {player}”. <Help topic="storyPlayers" />
              </p>
            ) : storyId ? (
              <p className="notice small">{player} wrote this as a chapter for a story that isn’t in your world any more. You can still take it as a page.</p>
            ) : (
              s.summary && <p className="lead">{soft(s.summary)}</p>
            )}
            {s.body && <p className="pre-wrap">{soft(s.body)}</p>}
            <div className="row wrap">
              {chapterFor ? (
                <label className="check">
                  <input type="checkbox" checked={intoStory} onChange={(e) => setIntoStory(e.target.checked)} /> Add it to the story now (unticked, it waits beside the story)
                </label>
              ) : (
                <label className="form">
                  Kind of page
                  <select value={type} onChange={(e) => setType(e.target.value as EntityType)}>
                    {NEW_PAGE_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {ENTITY_LABELS[t].one}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="check">
                <input type="checkbox" checked={forPlayers} onChange={(e) => setForPlayers(e.target.checked)} /> Players can see it
              </label>
            </div>
          </>
        )}
        <SoftWordsNote texts={[s.name, s.summary, s.body]} />
        {already !== undefined && (
          <p className="notice small" role="status">
            You took this already and your page has the change, but your answer didn’t reach {player}. Take it again to send the answer (nothing changes twice).
          </p>
        )}
        <label className="form">
          A note for {player} (optional)
          <TextArea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Thanks! Or: your character wouldn’t know that yet." />
        </label>
        <div className="row wrap">
          <button className="primary" disabled={!!base && !page} onClick={take}>
            ✓ {base ? 'Take it and change the page' : chapterFor ? 'Take it as a chapter' : 'Take it and make the page'}
          </button>
          <button onClick={turnDown}>Turn down</button>
        </div>
      </div>
    </Modal>
  )
}
