import { Play } from '@phosphor-icons/react'
import { isOpenQuest } from './counts'
import { db, QUEST_STAGE, stageOf, type Entity, type QuestStage } from './db'
import { Ico } from './icons'
import { sessionInHand, setStage, useCampaigns, useWorldSessions } from './threads'
import { toast } from './undo'

/**
 * One tap moves a quest along (In play, Done, Failed, Drop, or Reopen); the note at the bottom offers
 * Undo, since the buttons sit side by side. The board's cards, the Lectern and the quest's own page
 * (CAMPAIGN-12) all use it.
 */
export async function moveQuest(t: Entity, to: QuestStage, sessionId?: string) {
  const was = { questStatus: t.questStatus, tiedOffIn: t.tiedOffIn, updatedAt: t.updatedAt }
  await setStage(t, to, sessionId)
  toast(`“${t.name}”: ${QUEST_STAGE[to].label.toLowerCase()}.`, () => db.entities.update(t.id, was))
}

/** The stage buttons themselves. `sessionId`: the session to record when the quest ends. */
export function StageButtons({ quest: t, sessionId, className = 'ghost small' }: { quest: Entity; sessionId?: string; className?: string }) {
  const stage = stageOf(t)
  const open = isOpenQuest(t)
  return (
    <>
      {stage === 'open' && (
        <button type="button" className={className} onClick={() => moveQuest(t, 'active')} title={QUEST_STAGE.active.hint} aria-label={`In play: ${t.name}`}>
          <Ico as={Play} /> In play
        </button>
      )}
      {open && (
        <button type="button" className={className} onClick={() => moveQuest(t, 'done', sessionId)} title={QUEST_STAGE.done.hint} aria-label={`Done: ${t.name}`}>
          ✓ Done
        </button>
      )}
      {stage === 'active' && (
        <button type="button" className={className} onClick={() => moveQuest(t, 'failed', sessionId)} title={QUEST_STAGE.failed.hint} aria-label={`Failed: ${t.name}`}>
          ✗ Failed
        </button>
      )}
      {open && (
        <button type="button" className={className} onClick={() => moveQuest(t, 'dropped', sessionId)} title={QUEST_STAGE.dropped.hint} aria-label={`Drop: ${t.name}`}>
          ✕ Drop
        </button>
      )}
      {!open && (
        <button type="button" className={className} onClick={() => moveQuest(t, 'open')} aria-label={`Reopen: ${t.name}`}>
          ↺ Reopen
        </button>
      )}
    </>
  )
}

/** The same on the quest's own page: where it stands, and once every step is ticked, whether it is done. */
export function QuestStageRow({ quest }: { quest: Entity }) {
  const campaigns = useCampaigns(quest.worldId)
  const sessions = useWorldSessions(quest.worldId)
  const own = campaigns.filter((c) => c.id === quest.campaignId)
  const inHand = own.length ? sessionInHand(own, sessions.filter((s) => s.campaignId === quest.campaignId)) : sessionInHand(campaigns, sessions)
  const steps = quest.objectives ?? []
  const allDone = isOpenQuest(quest) && steps.length > 0 && steps.every((o) => o.done)
  return (
    <>
      <div className="row wrap quest-stage" role="group" aria-label="Where this quest stands">
        <strong>{QUEST_STAGE[stageOf(quest)].label}</strong>
        <StageButtons quest={quest} sessionId={inHand?.id} className="small" />
      </div>
      {allDone && (
        <p className="row wrap notice quest-all-done" role="status">
          All steps done. Mark the quest done?
          <button type="button" className="small primary" onClick={() => moveQuest(quest, 'done', inHand?.id)}>
            Mark it done
          </button>
        </p>
      )}
    </>
  )
}
