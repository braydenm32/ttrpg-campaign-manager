import { useState } from 'react'
import { Navigate, useLocation, useSearchParams } from 'react-router-dom'
import { Help } from '../help'
import { Empty } from '../components'
import { PagePicker } from '../PagePicker'
import { gmBlock } from '../Markdown'
import { db, QUEST_STAGE, QUEST_STAGES, stageOf, type Entity, type QuestStage, type Session } from '../db'
import { QuestCard } from '../QuestCard'
import { COLD_AFTER, newQuest, nextSessions, questLinks, sessionInHand, sessionsSinceTouched, URGENCY, useCampaigns, useWorldSessions } from '../threads'
import { useKeepScroll } from '../jump'
import { isOpenQuest } from '../counts'
import { useVisibleEntities, useWorld } from '../hooks'
import { LeadsView } from '../players/Leads'
import { useViewMode } from '../viewMode'
import { Ico, URGENCY_ICONS } from '../icons'
import { Graph, Spiral } from '@phosphor-icons/react'
import { useCampaignFilter } from '../campaignPages'
import { useWords, useReading } from '../building'
import { FoldedCards } from '../questColumn'
import { fold } from '../text'
import { onePress } from '../onePress'
import { onPhone } from '../onPhone'

const URGENCY_ORDER = { high: 0, normal: 1, low: 2 }

/**
 * The old loose threads board's address (/threads). Loose threads are quests now, so the GM lands on
 * the Quests board, with whatever it was searching for. Players keep their Leads here, the same list
 * as the Common Room's Journal.
 */
export default function OldThreads() {
  const { isGM } = useViewMode()
  const { search } = useLocation()
  return isGM ? <Navigate to={`../quests${search}`} replace /> : <PlayerLeads />
}

function PlayerLeads() {
  const { worldId, world } = useWorld()
  const reading = useReading(world)
  const entities = useVisibleEntities(worldId)
  // What the party is chasing is the table's business, not a public wiki link's.
  if (reading) return <Empty>Leads are for the players at the table.</Empty>
  return (
    <div className="page">
      <header className="page-header">
        <h1>
          <Ico as={Spiral} /> Leads <Help topic="leads" />
        </h1>
      </header>
      <LeadsView worldId={worldId} entities={entities} />
    </div>
  )
}

/**
 * The GM's quests on one board, a column for each stage: hooks, in play, and (with "Show finished")
 * done, failed and dropped. Loose threads used to have this board to themselves; they are quests now.
 * `quests` are the ones the list's tag leaves; `entities` are all the pages.
 * `query` is the list's "Filter…" box (folded): it matches a quest's name, its summary or the name of
 * a page it involves.
 */
export function QuestBoard({ worldId, quests: tagged, entities, query = '' }: { worldId: string; quests: Entity[]; entities: Entity[]; query?: string }) {
  const sessions = useWorldSessions(worldId)
  const campaigns = useCampaigns(worldId)
  const [name, setName] = useState('')
  const [involves, setInvolves] = useState('')
  // The hook just added from the quick form: first in its column, lit, even when the column is folded.
  const [justAdded, setJustAdded] = useState<string>()
  const [urgency, setUrgency] = useState<NonNullable<Entity['threadUrgency']>>('normal')
  // The filter and the switches live in the address, so Back from a quest comes back to the same board.
  const [params, setParams] = useSearchParams()
  const showClosed = params.get('closed') === '1'
  const onlyNext = params.get('next') === '1'
  const setParam = (k: string, v: string) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v)
    else next.delete(k)
    setParams(next, { replace: true })
  }
  useKeepScroll(entities.length > 0)

  const others = entities.filter((e) => e.type !== 'quest')
  const quests = query ? tagged.filter((t) => fold(t.name).includes(query) || fold(t.summary).includes(query) || questLinks(t, entities, true).some((e) => fold(e.name).includes(query))) : tagged
  // The GM's Campaign box: a new hook is that campaign's, raised in that campaign's session in hand.
  const { campaignId } = useCampaignFilter(worldId)
  // A worldbuilding world has no table to play at: the board speaks of neither sessions nor players.
  const words = useWords()
  const latest = campaignId ? sessionInHand(campaigns.filter((c) => c.id === campaignId), sessions.filter((s) => s.campaignId === campaignId)) : sessionInHand(campaigns, sessions)
  // The next session's plan: quests touching what's in it are the ones that matter now.
  const coming = nextSessions(campaigns, sessions)[0]?.session
  const upNext = new Set(coming ? quests.filter((t) => inPlan(t, coming, entities)).map((t) => t.id) : [])
  const shown = quests.filter((t) => !onlyNext || upNext.has(t.id))
  const cold = quests.filter((t) => isOpenQuest(t) && sessionsSinceTouched(t, sessions) >= COLD_AFTER).length
  const columns = showClosed ? QUEST_STAGES : QUEST_STAGES.slice(0, 2)
  const sorted = (stage: QuestStage) =>
    shown
      .filter((t) => stageOf(t) === stage)
      .sort(
        (a, b) =>
          Number(upNext.has(b.id)) - Number(upNext.has(a.id)) ||
          URGENCY_ORDER[a.threadUrgency ?? 'normal'] - URGENCY_ORDER[b.threadUrgency ?? 'normal'] ||
          b.updatedAt - a.updatedAt,
      )

  const add = async () => {
    if (!name.trim()) return
    const t = newQuest(worldId, name.trim(), latest?.id, campaignId)
    t.threadUrgency = urgency
    const target = others.find((e) => e.id === involves)
    if (target?.type === 'location') t.parentId = target.id
    // A page the players can't see is named only in a secret passage, so revealing the quest doesn't give it away.
    else if (target?.visibility === 'players') t.summary = `Involves [[${target.name}]].`
    else if (target) t.body = gmBlock(`Involves [[${target.name.replace(/\s+/g, ' ')}]].`)
    await db.entities.add(t)
    setJustAdded(t.id)
    // Empty again for the next one, all three: the page picked for this hook was tied to the one after it, without a word (CAMPAIGN-10).
    // (What was typed or picked for the next while this one was being saved stays.)
    setName((now) => (now.trim() === t.name ? '' : now))
    setInvolves((now) => (now === involves ? '' : now))
    setUrgency((now) => (now === urgency ? 'normal' : now))
  }

  return (
    <>
      <p className="muted small">Quests, hooks you’ve planted, mysteries the players noticed, promises and grudges. Keep them here so nothing gets forgotten.</p>
      <form
        className="thread-add card"
        onSubmit={(e) => {
          e.preventDefault()
          void onePress(`quest:${worldId}`, add)
        }}
      >
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={onPhone() ? 'What’s left hanging?' : 'What’s left hanging? e.g. Who sent the assassin?'} aria-label="Quick hook" />
        <PagePicker entities={others} value={involves} onPick={setInvolves} placeholder="Involves… (optional)" />
        <select value={urgency} onChange={(e) => setUrgency(e.target.value as typeof urgency)} title="How pressing it is" aria-label="How pressing it is">
          {(['high', 'normal', 'low'] as const).map((u) => (
            <option key={u} value={u}>
              {URGENCY[u].label}
            </option>
          ))}
        </select>
        <button className="primary" disabled={!name.trim()}>
          + Quick hook
        </button>
        {words.building ? (
          <span className="muted small">New quests start {words.hidden}.</span>
        ) : (
          <span className="muted small">
            {latest && `Will be marked as raised in #${latest.number} ${latest.title}. `}New quests start GM only.
          </span>
        )}
      </form>

      <div className="row wrap thread-filters">
        {coming && (
          <label className="row small thread-switch" title={`Quests that touch a place, person or page in the plan for #${coming.number} ${coming.title}`}>
            <input type="checkbox" checked={onlyNext} onChange={(e) => setParam('next', e.target.checked ? '1' : '')} /> Only ones for next session ({upNext.size})
          </label>
        )}
        <label className="row small thread-switch">
          <input type="checkbox" checked={showClosed} onChange={(e) => setParam('closed', e.target.checked ? '1' : '')} /> Show finished (done, failed, dropped)
        </label>
        {cold > 0 && (
          <span className="thread-cold small">
            <Ico as={Graph} /> {cold} {cold === 1 ? 'quest hasn’t' : 'quests haven’t'} moved in {COLD_AFTER}+ sessions
          </span>
        )}
      </div>
      <p className="muted small thread-legend">
        Columns say where a quest stands{words.building ? '' : ' with the players'}; <Ico as={URGENCY_ICONS.high} /> pressing, <Ico as={URGENCY_ICONS.normal} /> normal and <Ico as={URGENCY_ICONS.low} /> slow burn say how soon it bites, and order each column.
        {coming && (
          <>
            {' '}
            <span className="tag up-next">Next session</span> marks the ones that touch the plan for #{coming.number} {coming.title}.
          </>
        )}
      </p>

      {quests.length === 0 ? (
        <Empty>{entities.some((e) => e.type === 'quest') ? 'No quest matches.' : words.building ? 'No quests yet. Add one above.' : 'No quests yet. Add a hook above, or from the Lectern during a game.'}</Empty>
      ) : (
        <div className="thread-board" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}>
          {columns.map((stage) => {
            const list = sorted(stage)
            return (
              <section key={stage} className={`thread-column status-${stage}`} aria-label={QUEST_STAGE[stage].label}>
                <h2 title={QUEST_STAGE[stage].hint}>
                  {QUEST_STAGE[stage].label} <span className="count">{list.length}</span>
                </h2>
                <p className="muted small">{QUEST_STAGE[stage].hint}</p>
                <FoldedCards
                  worldId={worldId}
                  stage={stage}
                  list={list}
                  justAdded={justAdded}
                  card={(t, isNew) => <QuestCard quest={t} entities={entities} sessions={sessions} worldId={worldId} currentSessionId={latest?.id} highlight={isNew ? 'Just added' : upNext.has(t.id) ? 'Next session' : undefined} />}
                />
              </section>
            )
          })}
        </div>
      )}
      {quests.length > 0 && <p className="muted small">Open a quest to write more about it, add its steps and rewards, link pages with [[Name]], or {words.building ? 'make it Public' : 'reveal it to players'}.</p>}
    </>
  )
}

/** Whether a quest touches the plan for a session: its own name, or a page it involves, in the plan's text, places, people or fights. */
function inPlan(thread: Entity, session: Session, entities: Entity[]) {
  const prep = session.prep
  if (!prep) return false
  const ids = new Set(questLinks(thread, entities, true).map((e) => e.id))
  const placed = prep.scenes.some((s) => (s.placeId && ids.has(s.placeId)) || s.presentIds?.some((id) => ids.has(id))) || prep.encounters.some((x) => x.foes.some((f) => f.entityId && ids.has(f.entityId)))
  if (placed) return true
  const text = [prep.strongStart, ...prep.scenes.map((s) => `${s.text}\n${s.readAloud ?? ''}`), ...prep.clues.map((c) => c.text), ...prep.encounters.map((x) => `${x.name}\n${x.notes}`)].join('\n').toLowerCase()
  const names = [thread.name, ...questLinks(thread, entities, true).map((e) => e.name)].map((n) => n.trim().toLowerCase()).filter((n) => n.length > 3)
  return names.some((n) => text.includes(n))
}
