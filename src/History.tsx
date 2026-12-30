import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { Empty, Modal } from './components'
import { db, isStoryPage, restoreDeletedPage, saveEntity, typeLabel, type Entity, type PageVersion } from './db'
import { restoreStoryPage } from './storyActions'
import { renameLinks } from './links'
import { Help } from './help'
import { binSize, deleteFromBin, emptyBin, restoreFromBin, useBin } from './bin'
import { alsoOnNextNote, toast, warnUntilClosed } from './undo'
import { pagePath } from './paths'
import { sure } from './review'
import { formatBytes, useWorld } from './hooks'
import { Ico, PageIcon } from './icons'
import { whatChanged, type Change } from './historyDiff'
import { Markdown } from './Markdown'
import { useWordsHere } from './building'
import { ArrowsSplit, BookOpen, ClockCounterClockwise, Cloud, DiceFive, Folder, MapPin, MapTrifold, MusicNote, PushPin, type Icon as PhosphorIcon } from '@phosphor-icons/react'

/**
 * Page history: every save keeps the version it replaced, on this device. Changes that arrive from
 * another device are kept too, and so are deleted pages, so nothing is ever more than a click away.
 */

const REASON: Record<PageVersion['reason'], string> = {
  edit: 'Before an edit',
  synced: 'Before a change from another device',
  deleted: 'When it was deleted',
  conflict: 'Another device’s version, when both changed the same part',
}

const when = (t: number, seconds = false) => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: seconds ? 'medium' : 'short' })

/** How many changes a version's line shows before “and N more” (PAGES-8). */
const FEW = 4

/** What changed between an old version and the page now: which part, and the words either side (15e, PAGES-8). */
function Changes({ old, now }: { old: Entity; now: Entity | undefined }) {
  const [all, setAll] = useState(false)
  const list = whatChanged(old, now)
  if (!now) return null
  if (!list.length) return <div className="muted small">Same as now.</div>
  const shown = all ? list : list.slice(0, FEW)
  return (
    <ul className="history-changes small">
      {shown.map((c, i) => (
        <li key={i}>
          <ChangeLine c={c} />
        </li>
      ))}
      {list.length > FEW && (
        <li>
          <button type="button" className="link small" onClick={() => setAll(!all)}>
            {all ? 'Fewer' : `and ${list.length - FEW} more`}
          </button>
        </li>
      )}
    </ul>
  )
}

/** One change: its place, then the words before, what it was (struck), what it is now (lit) and the words after. */
function ChangeLine({ c }: { c: Change }) {
  return (
    <>
      <b>{c.where}</b>
      {c.note && <span className="muted">: {c.note}</span>}
      {(c.was || c.now || c.before || c.after) && ': '}
      {c.before && <span className="muted">{c.before} </span>}
      {c.was && <del title="Then">{c.was}</del>}
      {c.was && c.now && ' '}
      {c.now && <ins title="Now">{c.now}</ins>}
      {c.after && <span className="muted"> {c.after}</span>}
    </>
  )
}

export function HistoryButton({ entity }: { entity: Entity }) {
  const [open, setOpen] = useState(false)
  const count = useLiveQuery(() => db.history.where({ entityId: entity.id }).count(), [entity.id]) ?? 0
  if (!count) return null
  return (
    <>
      <button className="ghost" title="Earlier versions of this page" onClick={() => setOpen(true)}>
        <Ico as={ClockCounterClockwise} /> History
      </button>
      {/* At the top of the page, over the bars, not inside the More menu's own layer. */}
      {open && createPortal(<HistoryModal entity={entity} onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}

/**
 * Puts a page back the way an old version had it. Only the GM's writing comes back: who can see it
 * stays as now (an old version must never quietly reveal the page again), and so does what the
 * player wrote and their inspiration. A different name takes the links to the page with it. Gives back
 * the page as it was a moment before, for Undo (which goes through here too, so it can't reveal it either).
 */
async function restoreVersion(entity: Entity, v: PageVersion) {
  const now = (await db.entities.get(entity.id)) ?? entity
  const restored: Entity = {
    ...v.entity,
    visibility: now.visibility,
    revealedTo: now.revealedTo,
    playerBody: now.playerBody,
    inspiration: now.inspiration,
    updatedAt: Date.now(),
  }
  await saveEntity(restored)
  if (!restored.template && restored.name.trim() !== now.name.trim()) {
    const note = await renameLinks(now.worldId, now, restored)
    if (note) warnUntilClosed(note)
  }
  return now
}

export function HistoryModal({ entity, onClose, plain }: { entity: Entity; onClose: () => void; /** Look shows the old text as it is written (a page that would not open). */ plain?: boolean }) {
  const versions = useLiveQuery(() => db.history.where({ entityId: entity.id }).reverse().sortBy('at'), [entity.id]) ?? []
  const pages = useLiveQuery(() => (plain ? [] : db.entities.where({ worldId: entity.worldId }).toArray()), [entity.worldId, plain]) ?? []
  const words = useWordsHere()
  const [peek, setPeek] = useState<string>()
  // Two versions in the same minute say their seconds too.
  const minute = (t: number) => Math.floor(t / 60000)
  const shared = new Set(versions.map((v) => minute(v.at)).filter((m, i, all) => all.indexOf(m) !== i))
  return (
    <Modal title={`History of ${entity.name}`} onClose={onClose}>
      <p className="muted small">
        Earlier versions, newest first, kept on this device. Restoring one keeps the current version here too, so you can always go
        back. <Help topic="history" />
      </p>
      <ul className="history-list">
        {versions.map((v) => (
          <li key={v.id}>
            <div className="row spread">
              <div>
                <strong>{when(v.at, shared.has(minute(v.at)))}</strong> <span className="muted small">· {REASON[v.reason]}</span>
                <Changes old={v.entity} now={entity} />
              </div>
              <div className="row">
                <button className="ghost small" onClick={() => setPeek(peek === v.id ? undefined : v.id)}>
                  {peek === v.id ? 'Hide' : 'Look'}
                </button>
                <button
                  className="small"
                  onClick={async () => {
                    const pc = entity.type === 'pc' || !!entity.playerBody
                    if (
                      !(await sure({
                        title: `Put “${entity.name}” back the way it was on ${when(v.at)}?`,
                        note: `Its name, description, GM notes, details and tags come back. Who can see it stays as it is now${pc ? ', and so does what the player wrote (in their own words) and their inspiration' : ''}. The version it has now stays in this history, so you can go back to it.`,
                        confirm: 'Put this version back',
                      }))
                    )
                      return
                    const was = await restoreVersion(entity, v)
                    onClose()
                    toast(`“${v.entity.name || 'Untitled'}” is back as it was on ${when(v.at)}.`, () => restoreVersion(was, { ...v, entity: was }))
                  }}
                >
                  Restore
                </button>
              </div>
            </div>
            {peek === v.id && !plain && (
              <div className="history-peek history-look">
                <h3>{v.entity.name}</h3>
                {v.entity.summary && <p className="muted">{v.entity.summary}</p>}
                {v.entity.body ? <Markdown text={v.entity.body} entities={pages} worldId={entity.worldId} showSecrets /> : <p className="muted">(no description)</p>}
                {v.entity.entries?.length ? <pre>{v.entity.entries.join('\n')}</pre> : null}
                {v.entity.gmNotes && (
                  <div className="secret">
                    <strong>{words.notes}</strong>
                    <Markdown text={v.entity.gmNotes} entities={pages} worldId={entity.worldId} showSecrets />
                  </div>
                )}
              </div>
            )}
            {peek === v.id && plain && (
              <pre className="history-peek">
                {v.entity.name}
                {v.entity.summary && `\n${v.entity.summary}`}
                {'\n\n'}
                {v.entity.body || '(no description)'}
                {v.entity.entries?.length ? `\n\n${v.entity.entries.join('\n')}` : ''}
                {v.entity.gmNotes && `\n\nGM notes:\n${v.entity.gmNotes}`}
              </pre>
            )}
          </li>
        ))}
      </ul>
    </Modal>
  )
}

const BIN_ICON: Record<string, PhosphorIcon> = { session: BookOpen, campaign: DiceFive, file: Folder, board: PushPin, sound: MusicNote, map: MapTrifold, pin: MapPin, elsewhere: Cloud, conflict: ArrowsSplit, reset: ClockCounterClockwise }

/** How many of each list show before "Show all". */
const SHORT_LIST = 30

/** World settings: things deleted on this device (or on another one), with a way to bring them back. */
export function RecentlyDeleted() {
  const { worldId, world } = useWorld()
  const navigate = useNavigate()
  const [all, setAll] = useState(false)
  const deleted =
    useLiveQuery(async () => {
      const vs = await db.history.where('[worldId+reason]').equals([worldId, 'deleted']).reverse().sortBy('at')
      const still = new Set((await db.entities.bulkGet(vs.map((v) => v.entityId))).flatMap((e) => (e ? [e.id] : [])))
      const seen = new Set<string>()
      // Newest deletion of each page that hasn't come back since.
      return vs.filter((v) => !still.has(v.entityId) && !seen.has(v.entityId) && seen.add(v.entityId))
    }, [worldId]) ?? []
  const bin = useBin(worldId)
  const size = bin.reduce((n, b) => n + binSize(b), 0)
  const more = bin.length > SHORT_LIST || deleted.length > SHORT_LIST
  return (
    <section>
      <h2>
        Recently deleted <Help topic="recentlyDeleted" />
      </h2>
      {bin.length > 0 && (
        <>
          <ul className="entity-list">
            {(all ? bin : bin.slice(0, SHORT_LIST)).map((b) => (
              <li key={b.id} className="row spread">
                <span>
                  {BIN_ICON[b.kind] && <Ico as={BIN_ICON[b.kind]} />} {b.label || 'Untitled'}{' '}
                  <span className="muted small">
                    · {b.kind === 'elsewhere' ? 'deleted on another device' : b.kind === 'conflict' ? 'changed on another device' : b.kind === 'reset' ? 'replaced by the one-shot reset' : 'deleted'} {when(b.at)}
                    {binSize(b) ? ` · ${formatBytes(binSize(b))}` : ''}
                  </span>
                </span>
                <span className="row">
                  <button
                    className="small"
                    title={b.kind === 'conflict' ? 'Use the other device’s version of these parts instead of this one' : undefined}
                    onClick={async () => {
                      const said = await restoreFromBin(b.id)
                      if (said === 'no map') toast('That pin’s map is in Recently deleted too. Restore the map first, then the pin.')
                      if (said === 'map gone') toast('That pin’s map was deleted for good, so the pin can’t go back on it.')
                      if (!said) toast(b.kind === 'conflict' ? 'The other device’s version is in use now.' : `“${b.label || 'Untitled'}” is back.`)
                    }}
                  >
                    {b.kind === 'conflict' ? 'Use this version' : 'Restore'}
                  </button>
                  <button className="small ghost" onClick={async () =>
                      (await sure({ title: `Delete “${b.label || 'Untitled'}” for good?`, note: 'It can’t be brought back.', confirm: 'Delete forever', danger: true })) && deleteFromBin(b.id)
                    }>
                    Delete forever
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <p className="row small">
            <span className="muted">
              Kept for a month{size ? `, taking ${formatBytes(size)} on this device` : ''}.
            </span>
            <button
              className="small ghost"
              onClick={async () =>
                (await sure({
                  title: 'Delete everything listed here for good?',
                  note: 'Nothing in it can be brought back afterwards. Deleted pages below are kept.',
                  confirm: 'Delete all for good',
                  danger: true,
                })) && emptyBin(worldId)
              }
            >
              Delete all for good
            </button>
          </p>
        </>
      )}
      {deleted.length === 0 ? (
        bin.length === 0 && <Empty>Nothing deleted on this device.</Empty>
      ) : (
        <ul className="entity-list">
          {(all ? deleted : deleted.slice(0, SHORT_LIST)).map((v) => (
            <li key={v.id} className="row spread">
              <span>
                <PageIcon page={v.entity} world={world} /> {v.entity.name || (isStoryPage(v.entity) ? `Untitled ${typeLabel(v.entity).one.toLowerCase()}` : 'Untitled')}{' '}
                <span className="muted small">
                  · {isStoryPage(v.entity) ? `${typeLabel(v.entity).one.toLowerCase()}, ` : ''}deleted {when(v.at)}
                </span>
              </span>
              <span className="row">
                <button
                  className="small"
                  // A story comes back with its chapters, and a chapter with its story.
                  onClick={async () => {
                    const said = `“${v.entity.name || 'Untitled'}” is back.`
                    if (isStoryPage(v.entity)) {
                      await restoreStoryPage(v, deleted)
                      return void toast(said)
                    }
                    await restoreDeletedPage(v)
                    alsoOnNextNote({ label: 'Open it', run: async () => void navigate(pagePath(worldId, v.entityId)) }, said)
                    toast(said)
                  }}
                >
                  Restore
                </button>
                <button
                  className="small ghost"
                  onClick={async () =>
                    (await sure({ title: `Delete “${v.entity.name}” for good?`, note: 'It goes with all its earlier versions, and can’t be brought back.', confirm: 'Delete forever', danger: true })) &&
                    db.history.where({ entityId: v.entityId }).delete()
                  }
                >
                  Delete forever
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {more && (
        <button className="small ghost" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all (${bin.length + deleted.length})`}
        </button>
      )}
      {deleted.length > 0 && (
        <p className="muted small">
          Restoring a page also puts back the places inside it, what it carried and its map pins, unless they’ve been linked
          somewhere else since.
        </p>
      )}
    </section>
  )
}
