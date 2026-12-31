import { useState } from 'react'
import { Link } from 'react-router-dom'
import { VisibilityBadge } from './components'
import { db, QUEST_STAGE, stageOf, type Entity, type QuestStage, type Session } from './db'
import { COLD_AFTER, questLinks, sessionsSinceTouched, setStage, URGENCY } from './threads'
import { isOpenQuest } from './counts'
import { questProgress } from './quests'
import { plainLinks } from './text'
import { useViewMode } from './viewMode'
import { Ico, TypeIcon, URGENCY_ICONS } from './icons'
import { Graph, Play } from '@phosphor-icons/react'
import { pagePath } from './paths'
import { toast } from './undo'

const sessionName = (sessions: Session[], id?: string) => {
  const s = id && sessions.find((x) => x.id === id)
  return s ? `#${s.number} ${s.title}` : ''
}

/** How many names a card shows before “and 36 more” (CAMPAIGN-21: one quest names more than forty pages). */
const NAMES = 6

/** One quest on the board or at the Lectern: what it is, who and where it involves, and (for the GM) buttons to move it along. */
export function QuestCard({
  quest: t,
  entities,
  sessions,
  worldId,
  currentSessionId,
  highlight,
}: {
  quest: Entity
  entities: Entity[]
  sessions: Session[]
  worldId: string
  /** The session to record when the quest ends (defaults to none). */
  currentSessionId?: string
  /** Shown as a small note, e.g. "here" in the Lectern. */
  highlight?: string
}) {
  const { isGM } = useViewMode()
  const stage = stageOf(t)
  const links = questLinks(t, entities, isGM)
  const [every, setEvery] = useState(false)
  // (a seventh is simply shown: “and 1 more” takes the same room)
  const names = every || links.length <= NAMES + 1 ? links : links.slice(0, NAMES)
  const idle = sessionsSinceTouched(t, sessions)
  const open = isOpenQuest(t)
  const urgency = URGENCY[t.threadUrgency ?? 'normal']
  const raised = sessionName(sessions, t.raisedIn)
  const ended = sessionName(sessions, t.tiedOffIn)
  const progress = questProgress(t)
  const cold = isGM && open && idle >= COLD_AFTER
  // One tap moves it; the note at the bottom offers Undo, since the buttons sit side by side.
  const move = async (to: QuestStage, sessionId?: string) => {
    const was = { questStatus: t.questStatus, tiedOffIn: t.tiedOffIn, updatedAt: t.updatedAt }
    await setStage(t, to, sessionId)
    toast(`“${t.name}”: ${QUEST_STAGE[to].label.toLowerCase()}.`, () => db.entities.update(t.id, was))
  }

  return (
    <div className={`thread-card status-${stage} urgency-${t.threadUrgency ?? 'normal'}`}>
      <div className="row spread">
        <Link to={`${pagePath(worldId, t.id)}`} className="thread-name">
          {/* Only pressing and slow burn are marked on a card, so they stand out; the pickers show all three. */}
          {t.threadUrgency && t.threadUrgency !== 'normal' && <span className="thread-urgency" title={urgency.label}><Ico as={URGENCY_ICONS[t.threadUrgency]} /><span className="sr-only">{urgency.label}:</span> </span>}
          {t.name}
        </Link>
        {isGM && <VisibilityBadge value={t.visibility} />}
      </div>
      {t.summary && <div className="small">{plainLinks(t.summary)}</div>}
      {links.length > 0 && (
        <div className="tags">
          {names.map((e) => (
            <Link key={e.id} className="tag" to={`${pagePath(worldId, e.id)}`}>
              <TypeIcon type={e.type} /> {e.name}
            </Link>
          ))}
          {links.length > NAMES + 1 && (
            <button type="button" className="link small quest-more-names" aria-expanded={every} onClick={() => setEvery(!every)}>
              {every ? 'Show fewer' : `and ${links.length - NAMES} more`}
            </button>
          )}
        </div>
      )}
      <div className="muted small">
        {highlight && <span className="thread-highlight">{highlight}{progress || raised || ended || cold ? ' · ' : ''}</span>}
        {progress && <>{progress}</>}
        {raised && <>{progress ? ' · ' : ''}Raised in {raised}</>}
        {ended && <>{progress || raised ? ' · ' : ''}Ended in {ended}</>}
        {cold && (
          <span className="thread-cold" title="No change to this quest for a while. Bring it back, or drop it.">
            {progress || raised || ended ? ' · ' : ''}<Ico as={Graph} /> untouched for {idle} sessions
          </span>
        )}
      </div>
      {isGM && (
        <div className="row wrap thread-actions">
          {stage === 'open' && (
            <button className="ghost small" onClick={() => move('active')} title={QUEST_STAGE.active.hint} aria-label={`In play: ${t.name}`}>
              <Ico as={Play} /> In play
            </button>
          )}
          {open && (
            <button className="ghost small" onClick={() => move('done', currentSessionId)} title={QUEST_STAGE.done.hint} aria-label={`Done: ${t.name}`}>
              ✓ Done
            </button>
          )}
          {stage === 'active' && (
            <button className="ghost small" onClick={() => move('failed', currentSessionId)} title={QUEST_STAGE.failed.hint} aria-label={`Failed: ${t.name}`}>
              ✗ Failed
            </button>
          )}
          {open && (
            <button className="ghost small" onClick={() => move('dropped', currentSessionId)} title={QUEST_STAGE.dropped.hint} aria-label={`Drop: ${t.name}`}>
              ✕ Drop
            </button>
          )}
          {!open && (
            <button className="ghost small" onClick={() => move('open')} aria-label={`Reopen: ${t.name}`}>
              ↺ Reopen
            </button>
          )}
          {open && idle >= COLD_AFTER && (
            <button className="ghost small" title="Mark it as still alive" aria-label={`Still alive: ${t.name}`} onClick={() => db.entities.update(t.id, { updatedAt: Date.now() })}>
              Still alive
            </button>
          )}
        </div>
      )}
    </div>
  )
}
