import { BOX } from '../wrapBox'
import { useState } from 'react'
import { DeleteCampaignButton } from '../deleteAsk'
import { NothingHere } from '../NothingHere'
import { GamePicker } from '../gamePicker'
import { setCampaignStatus, STATUS_WORDS } from '../campaignStatus'
import { useLiveQuery } from 'dexie-react-hooks'
import { Help } from '../help'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { DraftText, Empty, Skeleton, VisibilityBadge, VisibilityToggle } from '../components'
import { db, type Campaign, type Session } from '../db'
import { useLiveRecording } from '../recordingStore'
import { PartyGlance } from '../partyGlance'
import { AddPartyBox } from '../addParty'
import { StorySoFar } from '../highlights'
import { KeepsakePanel } from '../keepsakePanel'
import { questProgress } from '../quests'
import { isActiveQuest, openQuests } from '../counts'
import { createNextSession, partyOf, sessionFirstTab, sessionStage, type SessionStage } from '../sessions'
import { StartPlayingButton } from '../startPlaying'
import { useFromAddress, useVisibleEntities, useWorld } from '../hooks'
import { SessionScheduler } from '../players/Schedule'
import { useViewMode } from '../viewMode'
import { Ico } from '../icons'
import { Compass, Flag, FlagCheckered, ListChecks, Microphone, Notebook, Play, Shield } from '@phosphor-icons/react'
import { pagePath, typePath, worldPath } from '../paths'
import { canSeeSession, nextSessions } from '../threads'
import { StageChip, usePlayingNow } from '../stage'
import { glide, useKeepScroll } from '../jump'
import { SavedMark, toast } from '../undo'
import { prepCounts } from '../counts'
import { capital, showDay, titleOf } from '../text'
import { sureToShowCampaign } from '../secondCampaign'
import { formatDate } from '../calendar'

/** How many open quests the page lists before “All quests” (SESSION-25). */
const QUESTS_SHOWN = 10

export default function CampaignPage() {
  const { worldId, world } = useWorld()
  const [addingParty, setAddingParty] = useState(false)
  const { campaignId: param = '' } = useParams()
  const { isGM } = useViewMode()
  const navigate = useNavigate()
  // The GM's link to a campaign opens in a player's copy too, and a player's link for the GM.
  const campaign = useFromAddress('campaigns', param)
  const campaignId = campaign?.id ?? param
  const sessions = (useLiveQuery(() => db.sessions.where({ campaignId }).sortBy('number'), [campaignId]) ?? []).filter((s) => canSeeSession(s, campaign, isGM))
  const live = useLiveRecording()
  const recording = !!live && sessions.some((s) => s.id === live.sessionId)
  const entities = useVisibleEntities(worldId)
  const pcs = partyOf(entities, campaignId)
  // Quests belong to the world, not to one campaign: the same list as Home's "Open quests".
  const quests = openQuests(entities)
  const playing = usePlayingNow(worldId)
  useKeepScroll(campaign !== undefined)

  if (campaign === undefined) return <Skeleton />
  if (campaign === null || campaign.worldId !== worldId || (!isGM && campaign.visibility === 'gm')) return <NothingHere what="campaign" />
  const update = (patch: Partial<Campaign>) => db.campaigns.update(campaign.id, patch)
  const w = worldPath(worldId)
  // The same "next session" the Desk shows (a finished campaign still has one here).
  const next = nextSessions([{ ...campaign, status: 'active' }], sessions, playing)[0]?.session

  // A finished campaign offers no next session (“Back on the Desk” at the top opens it again).
  const playOn = isGM && campaign.status !== 'finished'
  const newSession = async (date?: string) => {
    const s = await createNextSession(worldId, campaignId, date)
    navigate(`${w}/s/${s.id}?tab=prep`)
  }

  const allSessions = (
    <section>
      <h2>
        All sessions <Help topic="allSessions" />
      </h2>
      {sessions.length === 0 ? (
        <Empty>
          {isGM ? 'No sessions yet.' : 'No sessions to read yet. Your GM’s recaps will land here.'}
          {playOn && (
            <>
              {' '}
              <button className="primary" onClick={() => newSession()}>
                <Ico as={ListChecks} /> Plan session #1
              </button>
            </>
          )}
        </Empty>
      ) : (
        <ul className="session-rows">
          {[...sessions].reverse().map((s) => {
            const stage = sessionStage(s, playing.includes(s.id))
            return (
              <li key={s.id} className={s.id === next?.id ? 'is-next' : ''}>
                <Link to={`${w}/s/${s.id}${isGM ? `?tab=${sessionFirstTab(s)}` : ''}`}>
                  <span className="session-num">#{s.number}</span>
                  <span className="session-name">{titleOf(s)}</span>
                  <span className="muted small session-date">
                    {s.date ? showDay(s.date) : isGM ? 'no play date' : ''}
                    {/* The other date a session has: when it happens in the world. */}
                    {isGM && s.worldDate && world?.calendar && ` · in the world ${formatDate(world.calendar, s.worldDate, false)}`}
                  </span>
                </Link>
                {isGM && <StageChip stage={stage} />}
                {isGM && s.visibility === 'gm' && <VisibilityBadge value={s.visibility} />}
                {s.recordings.length > 0 && <span title="Has recordings"> <Ico as={Microphone} /></span>}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
  const dates = world && (!isGM || playOn) && (
    <SessionScheduler
      world={world}
      campaign={campaign}
      isGM={isGM}
      heading={isGM ? 'Find a date with your players' : undefined}
      onBook={(s) => navigate(`${w}/s/${s.id}?tab=prep`)}
      // (A session made for the date goes with it, so back to where the dates are.)
      onUnbook={(made) => made && navigate(`${w}/c/${campaignId}`)}
    />
  )

  return (
    <div className="page">
      <header className="page-header">
        <div>
          {isGM ? (
            <>
              <h1 className="sr-only">{campaign.name}</h1>
              <div className="title-with-icon">
                <Ico as={Flag} />
                <DraftText className="title-input" value={campaign.name} aria-label="Campaign name" onCommit={(name) => update({ name })} />
              </div>
            </>
          ) : (
            <h1>
              <Ico as={Flag} /> {campaign.name} <Help topic="campaign" />
            </h1>
          )}
          <div className="muted">
            {campaign.system} · {capital(campaign.status)}
            {isGM && (campaign.status === 'paused' || campaign.status === 'finished') && (
              <>
                {' '}
                <button className="small" onClick={() => setCampaignStatus(campaign, 'active')}>
                  {campaign.status === 'paused' ? 'Carry on' : 'Back on the Desk'}
                </button>
              </>
            )}
            {isGM && campaign.visibility === 'gm' && (
              <>
                {' · '}
                <VisibilityBadge value="gm" />
              </>
            )}
            {/* A door to the keepsake, which only a Finished campaign offers (the owner's 18a); once a session has been played (FIRSTRUN-15). */}
            {isGM && campaign.status !== 'finished' && sessions.some((s) => sessionStage(s) === 'played') && (
              <>
                {' · '}
                <button
                  type="button"
                  className="link small finish-campaign"
                  title={STATUS_WORDS.finished}
                  onClick={async () => {
                    // No question: the note's Undo, or Back on the Desk, puts it back.
                    await setCampaignStatus(campaign, 'finished')
                    // The keepsake appears below once the page has the new status: brought into view when it does.
                    for (let i = 0; i < 20; i++) {
                      const at = document.getElementById('keepsake')
                      if (at) return at.scrollIntoView({ block: 'start', behavior: glide() })
                      await new Promise((r) => setTimeout(r, 100))
                    }
                  }}
                >
                  Finish this campaign
                </button>
                <Help topic="finishCampaign" keep />
              </>
            )}
          </div>
        </div>
        <div className="row wrap campaign-head-acts">
          {/* The whole campaign in one place (History › Summary), for players too once there's a session to read. */}
          {(isGM || sessions.length > 0) && (
            <Link className="button ghost" to={`${w}/summary?c=${campaign.id}`}>
              <Ico as={Notebook} /> Summary
            </Link>
          )}
          {playOn && sessions.length > 0 && (
            <button className="primary" onClick={() => newSession()}>
              + New session
            </button>
          )}
        </div>
      </header>
      {!isGM && campaign.description && <p className="lead campaign-pitch">{campaign.description}</p>}

      {/* What a GM opens this page for between games comes first: the next session, the date to play it, then every session (SESSION-25). */}
      {playOn && sessions.length > 0 && <NextUp worldId={worldId} next={next} stage={next && sessionStage(next, playing.includes(next.id))} onNew={() => newSession()} />}
      {/* With no session yet, planning the first one comes before finding a day for it. */}
      {sessions.length === 0 && allSessions}
      {dates}
      {sessions.length > 0 && allSessions}

      <section>
        <h2>The party <Help topic="partyCampaign" /></h2>
        {pcs.length === 0 && isGM ? (
          <AddPartyBox worldId={worldId} campaignId={campaign.id} />
        ) : pcs.length === 0 ? (
          <Empty>Nobody’s in the party yet. Once your GM adds your characters, they show here.</Empty>
        ) : isGM && world ? (
          <>
            <PartyGlance
              world={world}
              party={pcs}
              footer={
                <button className="small" aria-expanded={addingParty} onClick={() => setAddingParty(!addingParty)}>
                  + Add characters
                </button>
              }
            />
            {addingParty && <AddPartyBox worldId={worldId} campaignId={campaign.id} onDone={() => setAddingParty(false)} />}
          </>
        ) : (
          <ul className="entity-list">
            {pcs.map((e) => (
              <li key={e.id}>
                <Link to={`${pagePath(worldId, e.id)}`}><Ico as={Shield} /> {e.name}</Link>
                {e.summary && <span className="muted"> · {e.summary}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h2>
          {isGM ? 'Open quests in this world' : 'Open leads in this world'} <Help topic="openQuests" />
        </h2>
        {quests.length === 0 ? (
          <Empty>{isGM ? <>None open. <Link to={typePath(worldId, 'quest')}>Add a quest or a hook</Link></> : 'None open just now.'}</Empty>
        ) : (
          <>
            <ul className="entity-list campaign-quests">
              {quests.slice(0, QUESTS_SHOWN).map((e) => (
                <li key={e.id}>
                  <Link to={`${pagePath(worldId, e.id)}`}><Ico as={Compass} /> {e.name}</Link>
                  {isActiveQuest(e) && <span className="muted"> · in play</span>}
                  {questProgress(e, isGM) && <span className="muted"> · {questProgress(e, isGM)}</span>}
                </li>
              ))}
            </ul>
            {quests.length > QUESTS_SHOWN && (
              <p>
                <Link className="button small" to={isGM ? typePath(worldId, 'quest') : `${w}/threads`}>
                  {isGM ? 'All quests' : 'All leads'} ({quests.length})
                </Link>
              </p>
            )}
          </>
        )}
      </section>
      {world && <KeepsakePanel world={world} campaign={campaign} party={pcs} isGM={isGM} />}
      {world && <StorySoFar world={world} campaign={campaign} sessions={sessions} entities={entities} isGM={isGM} />}

      {isGM && (
        <details className="card campaign-settings">
          <summary>Campaign settings</summary>
          <div className="row wrap campaign-facts">
            <span className="row">
              <GamePicker label="Game system" value={campaign.system} onChange={(system) => update({ system })} whenLeft />
              <Help topic="gameSystem" keep />
            </span>
            <span className="row">
              <select aria-label="Status" value={campaign.status} onChange={(e) => setCampaignStatus(campaign, e.target.value as Campaign['status'])}>
                <option value="planning">Planning</option>
                <option value="active">Active</option>
                <option value="paused">Paused</option>
                <option value="finished">Finished</option>
              </select>
              <Help topic="campaignStatus" keep />
            </span>
            <span className="row">
              <VisibilityToggle
                value={campaign.visibility ?? 'players'}
                onChange={async (v) => {
                  // (a second campaign shown splits the world by campaign, so it asks first)
                  if (v === 'players' && !(await sureToShowCampaign(campaign))) return
                  const was = campaign.visibility
                  await update({ visibility: v === 'players' ? undefined : v })
                  toast(v === 'players' ? `Players can see “${campaign.name}” and the sessions you’ve revealed.` : `“${campaign.name}” is GM only now.`, () => update({ visibility: was }))
                }}
              />
              <Help topic="hiddenCampaign" keep />
            </span>
            <SavedMark />
          </div>
          <small className="muted">{STATUS_WORDS[campaign.status] ?? ''}</small>
          <DraftText
            multiline
            rows={3}
            placeholder="Campaign pitch, themes, what the players should know…"
            value={campaign.description}
            onCommit={(description) => update({ description })}
          />
          <small className="muted">{campaign.visibility === 'gm' ? 'This campaign is GM only.' : 'Players can see this. Keep GM-only things out of it.'}</small>
          <div className="row end">
            <DeleteCampaignButton campaign={campaign} recording={recording} onDeleted={() => navigate(worldPath(worldId))} />
          </div>
        </details>
      )}
    </div>
  )
}

/**
 * All sessions › Next session: the session in hand itself, with its stage and the one next step
 * (Prepare, Start playing, Continue or Wrap up), or a way to make the next one.
 */
function NextUp({ worldId, next, stage, onNew }: { worldId: string; next: Session | undefined; stage: SessionStage | undefined; onNew: () => void }) {
  const w = worldPath(worldId)
  if (!next || !stage || stage === 'played')
    return (
      <section className="card next-up">
        <h2>
          Next session <Help topic="nextSession" />
        </h2>
        <p className="muted">{next ? `#${next.number} ${titleOf(next)} is played.` : 'No sessions yet.'}</p>
        <button className="primary" onClick={onNew}>
          <Ico as={ListChecks} /> Plan session #{(next?.number ?? 0) + 1}
        </button>
      </section>
    )
  const { scenes, clues } = prepCounts(next.prep)
  return (
    <section className="card next-up">
      <h2>
        {stage === 'playing' ? 'Playing now' : 'Next session'} <Help topic="nextSession" />
      </h2>
      <div className="row wrap">
        <StageChip stage={stage} />
        <Link className="next-title" to={`${w}/s/${next.id}?tab=${stage === 'playing' ? 'notes' : 'prep'}`}>
          #{next.number} {titleOf(next)}
        </Link>
      </div>
      <p className="muted small">
        {[next.date ? showDay(next.date) : 'No play date yet', scenes.total ? `${scenes.total} scene${scenes.total === 1 ? '' : 's'}, ${clues.total} clue${clues.total === 1 ? '' : 's'} planned` : 'Nothing planned yet'].join(' · ')}
      </p>
      <div className="row wrap">
        {stage === 'playing' ? (
          <>
            <Link className="button primary" to={`${w}/s/${next.id}/lectern`}>
              <Ico as={Play} weight="fill" /> Continue
            </Link>
            <Link className="button" to={`${w}/s/${next.id}?tab=notes&${BOX}`}>
              <Ico as={FlagCheckered} /> Wrap up
            </Link>
          </>
        ) : (
          <>
            <Link className="button primary" to={`${w}/s/${next.id}?tab=prep`}>
              <Ico as={ListChecks} /> Prepare
            </Link>
            <StartPlayingButton session={next} className="" />
          </>
        )}
      </div>
    </section>
  )
}
