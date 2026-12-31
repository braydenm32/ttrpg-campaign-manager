import { useLiveQuery } from 'dexie-react-hooks'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { WorldToday } from './calendar'
import { db, type Campaign, type Entity, type Session, type World } from './db'
import { Help } from './help'
import { featuredInPlay, inHand, markPlayed, notesFromPlay, unmarkPlayed } from './sessions'
import { dayIsOver } from './playDate'
import { Ico } from './icons'
import { Broadcast, CheckCircle, Eye, EyeSlash, FlagCheckered, ListChecks, Lock } from '@phosphor-icons/react'
import { worldPath } from './paths'
import { liveEndedHere, liveSessionOf, setLiveSession, useLiveSession } from './cloud/table'
import { useLiveRecording } from './recordingStore'
import { prepCounts } from './counts'
import { stripSecrets } from './Markdown'
import { toast, warnUntilClosed } from './undo'
import { showDay } from './text'
import { jumpTo } from './jump'
import { WhoWasThere } from './attendance'
import { linkInNote } from './groupPost'
import { pauseGameClock } from './gameClock'
import { clearPlayersScreens, onScreensNow } from './showing'
import { ResetButton } from './oneShotPanel'
import { sureToShowCampaign } from './secondCampaign'
import { oneShotOf } from './oneShot'
import { LetThemSee, metInPlay, theirNames } from './theyMet'

/**
 * "End the live session", the first step of the Wrap up checklist (and the only place it happens
 * besides "Mark as played"): the live link to players ends and what's on their screens (the in-game
 * time too) comes off, with Undo. No button called "Wrap up" does this by itself: they only open
 * the checklist.
 */
async function endLiveSession(worldId: string, sessionId: string) {
  const wasLive = liveSessionOf(worldId) === sessionId
  if (wasLive) setLiveSession(worldId, undefined)
  const unclear = await clearPlayersScreens(worldId)
  if (!wasLive && !unclear) return
  toast(wasLive ? `The live session has ended.${unclear ? ' Players’ screens are clear.' : ''}` : 'Players’ screens are clear.', async () => {
    if (wasLive) setLiveSession(worldId, sessionId)
    await unclear?.()
  })
}

/**
 * Finishing a session: "Mark as played" ends the live link to players, clears their screens (the
 * in-game clock too), marks it played and gets the next session ready (see markPlayed), with Undo. Shared by the strip at the top of Wrap up and the
 * checklist at its end. Blocked while this session is still recording.
 */
export function useFinish(session: Session) {
  const live = useLiveSession(session.worldId)
  const recording = useLiveRecording()
  const [busy, setBusy] = useState(false)
  const blocked = recording?.sessionId === session.id ? 'Stop the recording first' : undefined
  /**
   * `sure`: the GM has just said they played it (the Desk's "Did you play it?"), so players' screens stay as they are.
   * `also`: more to do once it is marked played (Tonight's two-minute box: its lines, awards and the next session's opening),
   * whose Undo runs first inside the same one Undo, and whose words end the note. If `also` fails, the session is still
   * marked played with its Undo, and `lost` (what was not saved, in the GM's words) is told plainly.
   * Gives back whether the session was marked played; it never rejects.
   */
  const finish = async ({ sure = false, also, lost }: { sure?: boolean; also?: (next: Session) => Promise<{ undo: () => Promise<void>; words?: string } | undefined>; lost?: () => string } = {}) => {
    if (blocked || busy) return false
    // Not started yet: no question first, since the note's Undo puts it all back.
    setBusy(true)
    // Players' Common Room stops showing this session as being played.
    const wasLive = live === session.id
    try {
      if (wasLive) setLiveSession(session.worldId, undefined)
      let marked: Awaited<ReturnType<typeof markPlayed>>
      try {
        marked = await markPlayed(session)
      } catch (err) {
        if (wasLive) setLiveSession(session.worldId, session.id)
        warnUntilClosed(`#${session.number} couldn’t be marked played, so nothing changed. Try again. (${err instanceof Error ? err.message : String(err)})`)
        return false
      }
      // From here on it is played: whatever else fails, the note and its Undo still come.
      const { next, undo, carried } = marked
      let more: Awaited<ReturnType<NonNullable<typeof also>>> | undefined
      try {
        more = await also?.(next)
      } catch (err) {
        warnUntilClosed(`#${session.number} is marked played, but ${lost?.() || 'the rest'} wasn’t saved. (${err instanceof Error ? err.message : String(err)})`)
      }
      // The in-game clock stops with the session, so it hasn't run on for days by next time.
      // Nor do players go on reading today as the next game (a day set on the Desk; src/playDate.ts).
      const dayBack = await dayIsOver({ campaignId: session.campaignId, date: session.date }).catch(() => undefined)
      const paused = await pauseGameClock(session.worldId).catch(() => undefined)
      // The table is over: the last handout and the clock come off players' screens (Undo puts them back).
      // Not when the GM is only answering about a day gone by: what's up now belongs to another night.
      const unclear = sure ? undefined : await clearPlayersScreens(session.worldId).catch(() => undefined)
      const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`
      const parts = [carried.clues ? n(carried.clues, 'unfound clue') : '', carried.scenes ? n(carried.scenes, 'unplayed scene') : '', carried.fights ? n(carried.fights, 'fight not yet fought', 'fights not yet fought') : '', carried.fightGoing ? 'the fight still going' : ''].filter(Boolean)
      const brought = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0] ?? ''
      toast(`#${session.number} marked played. Next up: #${next.number} ${next.title}${brought ? `, with ${brought} carried over` : ''}.${unclear ? ' Players’ screens are clear.' : ''}${paused ? ' The time of day is paused.' : ''}${more?.words ? ` ${more.words}` : ''}`, async () => {
        await more?.undo()
        await undo()
        await dayBack?.()
        await unclear?.()
        if (wasLive) setLiveSession(session.worldId, session.id)
      })
      return true
    } finally {
      setBusy(false)
    }
  }
  return { finish, busy, blocked }
}

/** The session that comes after this one is marked played (see inHand), if it's made yet. */
export function useNextSession(session: Session) {
  return useLiveQuery(
    async () => inHand((await db.sessions.where({ campaignId: session.campaignId }).toArray()).filter((s) => s.id !== session.id)) ?? null,
    [session.campaignId, session.id],
  )
}

const words = (text: string) => text.split(/\s+/).filter(Boolean).length

/**
 * Showing a session to players, with a short look at what they'll get first: the title, the recap
 * (secret passages left out), highlights and who featured. Hiding it again is one tap, with Undo.
 * Every "Reveal to players" goes through this review, the Desk's too.
 */
export function ShowToPlayers({
  session,
  campaign,
  entities,
  startOpen = false,
  onNotYet,
}: {
  session: Session
  campaign: Campaign | null | undefined
  entities: Entity[]
  /** Open with the review already showing (the Desk's "Reveal to players…" lands here). */
  startOpen?: boolean
  /** What “Not yet” does where the review was opened by another button (the keepsake's). */
  onNotYet?: () => void
}) {
  const [review, setReview] = useState(startOpen)
  // A session of a campaign still GM only reaches nobody: the reveal offers the campaign too (JOURNEYS-1).
  // Ticked to start with only while players see no other campaign: a second visible campaign splits
  // the world by campaign (src/campaignRule.ts), so there it is the GM's own tick to make.
  const othersSee = useLiveQuery(async () => (await db.campaigns.where({ worldId: session.worldId }).toArray()).some((c) => c.id !== session.campaignId && c.visibility !== 'gm'), [session.worldId, session.campaignId])
  const [ticked, setCampaignToo] = useState<boolean>()
  const campaignToo = ticked ?? !othersSee
  const set = (visibility: Session['visibility']) => db.sessions.update(session.id, { visibility })
  const hiddenCampaign = campaign?.visibility === 'gm' ? campaign : undefined
  const showCampaign = async () => {
    if (!hiddenCampaign || !(await sureToShowCampaign(hiddenCampaign))) return
    await db.campaigns.update(hiddenCampaign.id, { visibility: 'players' })
    toast(`Players can see “${hiddenCampaign.name}” and the sessions you’ve revealed.`, () => db.campaigns.update(hiddenCampaign.id, { visibility: 'gm' }))
  }
  if (session.visibility === 'players')
    return (
      <div className="row wrap show-players">
        <span className="chip shown-chip">
          <Ico as={Eye} /> Players can see this
        </span>
        {hiddenCampaign && (
          <>
            <span className="notice small">But the campaign “{hiddenCampaign.name}” is still GM only, so players can’t see it yet.</span>
            <button type="button" onClick={showCampaign}>
              <Ico as={Eye} /> Reveal the campaign
            </button>
          </>
        )}
        <button
          type="button"
          onClick={async () => {
            await set('gm')
            toast(`#${session.number} is GM only again.`, () => set('players'))
          }}
        >
          <Ico as={EyeSlash} /> Hide from players
        </button>
      </div>
    )
  if (!review)
    return (
      <div className="row wrap show-players">
        <span className="chip"><Ico as={Lock} /> GM only</span>
        <button type="button" onClick={() => setReview(true)}>
          <Ico as={Eye} /> Reveal to players…
        </button>
      </div>
    )
  const recap = stripSecrets(session.recap).trim()
  const featured = entities.filter((e) => session.entityIds.includes(e.id) && e.visibility === 'players')
  const highlights = session.highlights?.length ?? 0
  return (
    <div className="reveal-review" role="group" aria-label="What players will see">
      <strong>
        Players will see <Help topic="revealRecap" />
      </strong>
      <ul>
        <li>
          the title “#{session.number} {session.title}”{session.date && `, ${session.playedAt ? 'played' : 'on'} ${showDay(session.date)}`}
        </li>
        <li>{recap ? `the recap, ${words(recap)} words (GM-only passages left out)` : 'no recap yet: it shows here once you write one'}</li>
        {highlights > 0 && <li>{highlights === 1 ? '1 highlight' : `${highlights} highlights`}</li>}
        {featured.length > 0 && <li>who featured, only pages they can already see: {featured.slice(0, 6).map((e) => e.name).join(', ')}{featured.length > 6 && ` and ${featured.length - 6} more`}</li>}
      </ul>
      <p className="muted small">Your notes (Plan and What happened), the prep, the recording and its transcript stay yours.</p>
      {hiddenCampaign && (
        <label className="inline-check notice small">
          <input type="checkbox" checked={campaignToo} onChange={(e) => setCampaignToo(e.target.checked)} /> Reveal the campaign “{hiddenCampaign.name}” too. It is still GM only, so without it players won’t see this session.
          {othersSee && ' Players already see another campaign: with two revealed, each player gets only the campaign their character plays in.'}
        </label>
      )}
      <div className="row wrap">
        <button
          type="button"
          className="primary"
          onClick={async () => {
            const withCampaign = !!hiddenCampaign && campaignToo
            await set('players')
            if (withCampaign) await db.campaigns.update(hiddenCampaign.id, { visibility: 'players' })
            setReview(false)
            // (before the note, which takes the button)
            if (!hiddenCampaign || withCampaign) linkInNote(await db.worlds.get(session.worldId), `The recap of #${session.number} ${session.title} is up in the Common Room.`)
            toast(
              withCampaign ? `Players can read #${session.number} and see “${hiddenCampaign.name}” now.` : hiddenCampaign ? `#${session.number} is revealed, but players won’t see it until “${hiddenCampaign.name}” is.` : `Players can read #${session.number} now.`,
              async () => {
                await set('gm')
                if (withCampaign) await db.campaigns.update(hiddenCampaign.id, { visibility: 'gm' })
              },
            )
          }}
        >
          <Ico as={Eye} /> Reveal to players
        </button>
        <button type="button" onClick={() => (onNotYet ? onNotYet() : setReview(false))}>
          Not yet
        </button>
      </div>
    </div>
  )
}

type WrapStep = { done: boolean; label: ReactNode; detail?: ReactNode; optional?: boolean }
type WrapProps = { world: World; session: Session; campaign: Campaign | null | undefined; entities: Entity[] }

/**
 * The first step, "End the live session": to do while players still see this session as being played
 * or something is still on their screens; done once neither is so. A session that never went live
 * (and has nothing up) has nothing to end, so the step isn't counted. Not this session's business
 * when another one is live, or once it's been marked played. The live link belongs to the tab that
 * went live: a session that went live (Session.liveAt) but not from this tab, and wasn't ended here,
 * may still be live on another device, so the step says so without counting it.
 */
function liveStep(world: World, session: Session, live: string | undefined): WrapStep {
  const liveNow = live === session.id
  const up = (live && !liveNow) || session.playedAt ? '' : onScreensNow(world)
  if (!liveNow && !up) {
    if (!session.liveAt) return { done: true, optional: true, label: 'Not live to players this time' }
    if (session.playedAt || liveEndedHere(session.id)) return { done: true, label: 'The live session has ended' }
    return {
      done: false,
      optional: true,
      label: 'Live from another device',
      detail: <p>This session went live from another device or tab. If players still see it as being played, end it there: Wrap up on that device, or Stop at its Lectern.</p>,
    }
  }
  const label = liveNow ? 'End the live session' : 'Clear players’ screens'
  return {
    done: false,
    label,
    detail: (
      <>
        <p>
          {liveNow ? `Players’ Common Room still shows #${session.number} as being played.${up ? ` On their screens: ${up}.` : ''}` : `Still on players’ screens: ${up}.`}{' '}
          {liveNow ? 'Ending it clears their screens too, the time of day as well.' : 'This takes it off, the time of day as well.'} Handouts stay in Handouts.
        </p>
        <button type="button" className="primary" onClick={() => endLiveSession(world.id, session.id)}>
          <Ico as={Broadcast} /> {label}
        </button>
      </>
    ),
  }
}

/** What's done and what's left at the end of a session, and what carries over to the next. `live` is the session that's live to players now. */
function wrapSteps({ world, session, campaign, entities, live }: WrapProps & { live: string | undefined }) {
  const recorded = session.recordings.length
  const transcribed = session.recordings.filter((r) => r.transcript && !r.transcript.pending).length
  const transcribing = session.recordings.some((r) => r.transcript?.pending)
  const { clues: { left: leftClues }, scenes: { left: leftScenes } } = prepCounts(session.prep)
  // Pages that came up in play (not just the ones linked while planning), and only ones still there: a page deleted since keeps its id in the session.
  const inPlay = new Set(featuredInPlay(session))
  const featured = entities.filter((e) => inPlay.has(e.id)).length
  const linked = entities.filter((e) => session.entityIds.includes(e.id)).length
  // What happened, not the plan written before the game.
  const notes = notesFromPlay(session).trim()
  const jump = (id: string, text: ReactNode) => (
    <button type="button" className="link" onClick={() => jumpTo(id)}>
      {text}
    </button>
  )
  const steps: WrapStep[] = [
    liveStep(world, session, live),
    {
      done: !!notes,
      label: notes ? 'What happened is written down' : 'Write down what happened',
      detail: !notes && jump('notes', 'In “What happened”, at the top'),
    },
    {
      // Nothing recorded is nothing to do: it isn't counted as a step done.
      done: recorded > 0 && transcribed === recorded,
      optional: !recorded,
      label: recorded ? (transcribed === recorded ? `Recording transcribed${recorded > 1 ? ` (${recorded})` : ''}` : 'Transcribe the recording') : 'No recording this time',
      detail: recorded > transcribed && (transcribing ? 'Transcribing now…' : jump('recording', 'Transcribe it (on this device, or with AssemblyAI)')),
    },
    {
      done: !!session.recap.trim(),
      label: session.recap.trim() ? 'Player recap written' : session.recapDraft ? 'A recap draft from Claude is waiting' : 'Write the players’ recap',
      detail: !session.recap.trim() && jump(session.recapDraft ? 'writeup' : 'recap', session.recapDraft ? 'Review the draft and use it' : 'Yourself, or with Claude from your notes or the transcript'),
    },
    {
      done: !!session.ledger?.length,
      label: session.ledger?.length
        ? `${session.ledger.length} change${session.ledger.length === 1 ? '' : 's'} made to the world`
        : session.recapDraft?.updates?.length && !session.recapDraft.updatesDone
          ? `Claude suggested ${session.recapDraft.updates.length} updates to your pages`
          : 'Update your pages from the session',
      detail: !session.ledger?.length && jump('writeup', session.recapDraft?.updates?.length ? 'Tick the ones you want' : 'Claude suggests them along with the write-up'),
    },
    {
      // A check, not a job: unticked, the whole party counts as there.
      done: !!session.present,
      optional: true,
      label: 'Who was there',
      detail: <WhoWasThere session={session} entities={entities} />,
    },
    {
      done: featured > 0,
      label: featured ? `${featured} ${featured === 1 ? 'page' : 'pages'} came up in play` : 'Nobody has come up in play yet',
      detail:
        !featured &&
        `${linked ? `The ${linked} under “Featured in this session” ${linked === 1 ? 'was' : 'were'} linked while planning, so ${linked === 1 ? 'it isn’t' : 'they aren’t'} counted here. ` : ''}People you put in a scene at the Lectern are added by themselves. Add others under “Featured in this session”.`,
    },
    {
      // Revealed in a campaign still GM only reaches nobody yet, so it isn't ticked (JOURNEYS-1).
      done: session.visibility === 'players' && campaign?.visibility !== 'gm',
      label: session.visibility !== 'players' ? 'Show the recap to players' : campaign?.visibility === 'gm' ? 'Players can read the recap once the campaign is revealed' : 'Players can read the recap',
      detail: <ShowToPlayers session={session} campaign={campaign} entities={entities} />,
    },
  ]
  const met = metInPlay(session, entities)
  // Straight before the recap goes out: the recap names them (JOURNEYS-9). A question, not a job, so it isn't counted.
  if (met.length)
    steps.splice(-1, 0, {
      done: false,
      optional: true,
      label: `They met ${theirNames(met)}. Let players see ${met.length === 1 ? 'the page' : 'their pages'}?`,
      detail: <LetThemSee people={met} />,
    })
  if (world.calendar?.today) steps.push({ done: false, optional: true, label: 'Move the world’s date on, if time passed', detail: <WorldToday world={world} isGM /> })
  const inWords = (parts: (string | 0 | false | undefined)[]) =>
    parts
      .filter(Boolean)
      .join(', ')
      .replace(/, ([^,]*)$/, ' and $1')
  const left = [leftClues && `${leftClues} unfound clue${leftClues > 1 ? 's' : ''}`, leftScenes && `${leftScenes} unplayed scene${leftScenes > 1 ? 's' : ''}`]
  // A session made new also opens on the current scene; one that's already written keeps its own.
  const carry = inWords([...left, session.lectern?.sceneId && 'the current scene and who’s there'])
  const carryOn = inWords(left)
  return { steps, carry, carryOn }
}

/** "1 unplayed scene carries over", "2 unfound clues and 1 unplayed scene carry over". */
const carries = (words: string) => (/^1 /.test(words) && !/ and |, /.test(words) ? 'carries' : 'carry')

/** “3 of 7 done” and what's next, as a slim line beside the title; the checklist itself is at the end. */
export function WrapProgress(props: WrapProps) {
  const live = useLiveSession(props.world.id)
  const steps = wrapSteps({ ...props, live }).steps.filter((s) => !s.optional)
  const done = steps.filter((s) => s.done).length
  const left = steps.find((s) => !s.done)
  return (
    <p className="wrap-progress small" role="status">
      <Ico as={ListChecks} /> <strong>Before you finish:</strong> {done} of {steps.length} done
      {left ? <> · next: {left.label}</> : ' · ready to mark it played'}{' '}
      <button type="button" className="link" onClick={() => jumpTo('finish')}>
        See the list
      </button>
    </p>
  )
}

/**
 * The Wrap up checklist, at the end of Wrap up: what's done and what's left (each with a jump to its
 * part of the page), from "End the live session" to "Mark as played", after which it shows the next
 * session. While the game runs every "Wrap up" opens the two-minute box over it first (src/wrapBox.tsx); neither ends anything by itself.
 */
export function WrapUpChecklist(props: WrapProps & { played: boolean }) {
  const { world, session, played } = props
  const { finish, busy, blocked } = useFinish(session)
  const next = useNextSession(session)
  const w = worldPath(world.id)
  const live = useLiveSession(world.id)
  const { steps, carry, carryOn } = wrapSteps({ ...props, live })

  return (
    <section className="card end-session" id="finish">
      <h2>
        <Ico as={FlagCheckered} /> Before you finish <Help topic="endSession" />
      </h2>
      <ol className="end-steps">
        {steps.map((s, i) => (
          <li key={i} className={s.done ? 'done' : ''}>
            <span className="end-tick" aria-hidden>
              {s.done ? '✓' : s.optional ? '·' : '○'}
            </span>
            <div>
              <strong>{s.label}</strong>
              {s.detail && <div className="small">{s.detail}</div>}
            </div>
          </li>
        ))}
      </ol>
      <div className="finish-row">
        {played ? (
          <>
            <p>
              <Ico as={CheckCircle} /> <strong>#{session.number} is played.</strong>{' '}
              {next ? (
                <>
                  Next up: <Link to={`${w}/s/${next.id}?tab=prep`}>#{next.number} {next.title}</Link>.
                </>
              ) : (
                'There’s no next session yet.'
              )}
            </p>
            <div className="row wrap">
              {next && (
                <Link className="button primary" to={`${w}/s/${next.id}?tab=prep`}>
                  <Ico as={ListChecks} /> Prepare #{next.number}
                </Link>
              )}
              {oneShotOf(world) && <ResetButton world={world} className="primary" />}
              {session.playedAt && (
                <button
                  type="button"
                  onClick={async () => {
                    const undo = await unmarkPlayed(session)
                    toast(`#${session.number} is not played yet.`, undo)
                  }}
                >
                  Not played yet
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <p className="small muted">
              {next ? `Then #${next.number} ${next.title} becomes the next session.` : `Then session #${session.number + 1} is made, ready to prepare.`}{' '}
              {next ? carryOn && `${carryOn[0].toUpperCase()}${carryOn.slice(1)} ${carries(carryOn)} over to the end of its plan.` : carry && `${carry[0].toUpperCase()}${carry.slice(1)} ${carries(carry)} over.`}
            </p>
            <button type="button" className="primary big" disabled={busy || !!blocked} title={blocked} onClick={() => finish()}>
              <Ico as={CheckCircle} /> Mark as played
            </button>
            <Help topic="markPlayed" keep />
          </>
        )}
      </div>
    </section>
  )
}
