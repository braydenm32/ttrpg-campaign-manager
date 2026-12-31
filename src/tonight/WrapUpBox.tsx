import { useEffect, useRef, useState } from 'react'
import { titleOf } from '../text'
import { Link } from 'react-router-dom'
import { CheckCircle, FlagCheckered, House, ListChecks, NotePencil, Plus, Sparkle, Stop, Trophy, X } from '@phosphor-icons/react'
import { changeInspiration } from '../inspiration'
import { awardExample, hasInspiration } from '../gameWords'
import { useGameSystem } from '../gameSystem'
import { blankPrep, db, newId, type Entity, type Session, type SessionHighlight, type SessionPrep, type World } from '../db'
import { Modal } from '../components'
import { TextArea } from '../stretch'
import { Help } from '../help'
import { Ico } from '../icons'
import { lastNoteLines } from '../playing'
import { addHappened, leftoversFor } from '../sessions'
import { takeLine } from '../inPlay'
import { useFinish, useNextSession } from '../EndSession'
import { endRecording, useLiveRecording } from '../recordingStore'
import { oneShotOf } from '../oneShot'
import { ResetButton, ResetDialog } from '../oneShotPanel'
import { atTheTop, offTheTop } from '../planTop'
import { worldPath } from '../paths'
import './tonight.css'
import { toast, warnUntilClosed } from '../undo'

/** “a, b and c”. */
const inWords = (parts: string[]) => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0] ?? '')
const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`

/**
 * What carries over to the next session when this one is marked played (the owner's 14a): the same sum
 * `markPlayed` carries (`leftoversFor`), so what is already waiting in the next session isn't counted
 * again; with none waiting, the new one starts with all of it.
 */
export function carriedWords(session: Session, next: Session | undefined) {
  const { clues, scenes, toFight, running } = leftoversFor(session, next)
  const fights = toFight.fights.length + toFight.there
  return inWords([scenes.length ? n(scenes.length, 'unplayed scene') : '', clues.length ? n(clues.length, 'unfound clue') : '', fights ? n(fights, 'fight not yet fought', 'fights not yet fought') : '', running ? 'the fight still going' : ''].filter(Boolean))
}

/** Puts a session's plan back as the box found it, only where it is still as the box left it. */
const prepBack = (now: SessionPrep | undefined, was: SessionPrep | undefined, wrote: string): SessionPrep | undefined => {
  if (!now || now.strongStart !== wrote) return now
  // A plan the box made only to hold the opening, untouched since: none again.
  if (!was && JSON.stringify(now) === JSON.stringify({ ...blankPrep(), strongStart: wrote })) return undefined
  const back = { ...now }
  if (was && 'strongStart' in was) back.strongStart = was.strongStart
  else back.strongStart = ''
  return back
}

/**
 * The two-minute wrap-up (the owner's 5b): what happened in a line or two (tonight's notes listed
 * above it, already saved), the awards (inspiration as the party panel gives it, and awards as the
 * Wrap up tab's Highlights keep them), and what's next (what carries over, and one line for how next
 * time opens). “Finish the night” is Mark as played itself (`useFinish`: ending the live session,
 * clearing players' screens, pausing the clock, the carry-over), with this box's writes inside its one
 * Undo. What players see: inspiration at once (it is on their characters, with its own Undo here), and
 * the awards once the session is revealed (at once, if it is already); the line about the night and
 * next time's opening are the GM's alone. The box is a form, so the shared dialog asks before
 * throwing away anything typed in it (Escape, a tap outside).
 *
 * Every “Wrap up” opens it while the session is being played (src/wrapBox.tsx; JOURNEYS-8). Once finished, the
 * box is a short card (SESSION-30): that night is done, with the ways on. A one-shot finishes and resets (SESSION-34).
 */
export function WrapUpBox({ session, world, party, onClose, wholeChecklist }: { session: Session; world: World; party: Entity[]; onClose: () => void; wholeChecklist: () => void }) {
  const [finished, setFinished] = useState<Session>()
  const [resetting, setResetting] = useState(false)
  const [line, setLine] = useState('')
  const [award, setAward] = useState('')
  const [who, setWho] = useState('')
  const [awards, setAwards] = useState<SessionHighlight[]>([])
  const [opener, setOpener] = useState('')
  const { finish, busy, blocked } = useFinish(session)
  const system = useGameSystem(world, session.campaignId)
  // The game's own awards (JOURNEYS-34): no inspiration in Call of Cthulhu, unless somebody has some to take back.
  const inspires = hasInspiration(system)
  const inspired = party.filter((e) => inspires || !!e.inspiration)
  const recording = useLiveRecording()
  const [stopping, setStopping] = useState(false)
  const next = useNextSession(session)
  const notes = lastNoteLines(session.happened, 4).reverse()
  const carry = next === undefined ? undefined : carriedWords(session, next ?? undefined)
  const nextName = next ? `#${next.number} ${titleOf(next)}` : `#${session.number + 1}`
  const shown = session.visibility === 'players'
  // Inspiration as the party panel gives it: players see it on their characters at once, so each change has its Undo.
  const give = async (e: Entity, by: number) => {
    const changed = await changeInspiration(e.id, by)
    if (!changed) return
    const { was, now } = changed
    toast(`${e.name}: ${now ?? 0} inspiration (players see it).`, async () => {
      // Only while it is still as this left it.
      if ((await db.entities.get(e.id))?.inspiration === now) await db.entities.update(e.id, { inspiration: was, updatedAt: Date.now() })
    })
  }
  const addAward = () => {
    if (!award.trim()) return
    setAwards([...awards, { id: newId(), kind: 'award', text: award.trim(), who: who || undefined }])
    setAward('')
  }

  const done = async (reset = false) => {
    // An award typed but not added is added: it was meant.
    const all = award.trim() ? [...awards, { id: newId(), kind: 'award' as const, text: award.trim(), who: who || undefined }] : awards
    const short = line.trim()
    const opening = opener.trim().replace(/\s+/g, ' ')
    const said = short ? `- In short: ${short.replace(/\s*\n\s*/g, ' ')}` : ''
    let after: Session | undefined
    const ok = await finish({
      // What wasn't saved, if the writes below fail: the GM's own words, to write again.
      lost: () =>
        inWords([said ? `the line “${short}”` : '', all.length ? `the awards (${all.map((a) => a.text).join(', ')})` : '', opening ? `next time’s opening “${opening}”` : ''].filter(Boolean)) || 'nothing of the box',
      also: async (nextSession) => {
        after = nextSession
        let where = ''
        let made: { prep?: SessionPrep; strongStart?: string; note?: string } = {}
        // All of it or none of it: one write.
        await db.transaction('rw', db.sessions, async () => {
          if (said || all.length)
            await db.sessions
              .where('id')
              .equals(session.id)
              .modify((s) => {
                if (said) addHappened(s, said)
                if (all.length) s.highlights = [...(s.highlights ?? []), ...all]
              })
          // Next time's opening: its strong start when it has none yet, else a line in its plan.
          const was = opening ? await db.sessions.get(nextSession.id) : undefined
          if (!was || !opening) return
          if (!was.prep?.strongStart?.trim()) {
            made = { prep: was.prep, strongStart: opening }
            await db.sessions.update(was.id, { prep: { ...(was.prep ?? blankPrep()), strongStart: opening } })
            where = `It opens #${was.number} as its strong start.`
          } else {
            const note = `- Next time opens with: ${opening}`
            made = { note }
            await db.sessions.update(was.id, { notes: atTheTop(was.notes, note) })
            where = `#${was.number} has a strong start already, so the opening is at the top of its Plan.`
          }
        })
        const ids = new Set(all.map((a) => a.id))
        return {
          words: where,
          undo: async () => {
            if (said) await takeLine(session.id, said)
            if (ids.size)
              await db.sessions
                .where('id')
                .equals(session.id)
                .modify((s) => {
                  const kept = (s.highlights ?? []).filter((h) => !ids.has(h.id))
                  s.highlights = kept.length ? kept : undefined
                })
            // Only what the box changed, and only while it is as the box left it (an untouched new session can then still go with the rest of the Undo).
            if (made.strongStart)
              await db.sessions
                .where('id')
                .equals(nextSession.id)
                .modify((s) => {
                  const back = prepBack(s.prep, made.prep, made.strongStart!)
                  if (back) s.prep = back
                  else delete s.prep
                })
            if (made.note) await db.sessions.where('id').equals(nextSession.id).modify((s) => void (s.notes = offTheTop(s.notes ?? '', made.note!)))
          },
        }
      },
    })
    // Not marked played (it said why): the box stays, with every word in it.
    if (!ok) return
    if (reset) setResetting(true)
    if (after) setFinished(after)
    else onClose()
  }
  const oneShot = !!oneShotOf(world)
  const stop = async () => {
    setStopping(true)
    try {
      await endRecording()
    } catch (err) {
      warnUntilClosed(`The recording couldn’t be stopped. Try again from the Recording panel. (${err instanceof Error ? err.message : String(err)})`)
    } finally {
      setStopping(false)
    }
  }

  // Taken back with Undo: the night isn't over, so the card that says so goes.
  const wasPlayed = useRef(false)
  useEffect(() => {
    if (!finished) return
    if (session.playedAt) wasPlayed.current = true
    else if (wasPlayed.current) onClose()
  }, [finished, session.playedAt, onClose])
  if (finished && resetting) return <ResetDialog world={world} onClose={() => setResetting(false)} />
  if (finished) return <NightDone session={session} next={finished} world={world} oneShot={oneShot} onClose={onClose} />

  return (
    <Modal title="Wrap up the night" onClose={onClose}>
      {/* A form, so the dialog asks before throwing away what was typed; Finish the night sends it. */}
      <form
        className="tonight-wrap"
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy && !blocked) void done(oneShot)
        }}
      >
        <p className="muted small">
          Two minutes, then you’re done. {inspired.length ? 'Inspiration reaches players at once; awards reach them' : 'Awards reach players'} with this session ({shown ? 'at once' : 'once you reveal it'}). The line about the night and next time’s opening are yours alone. <Help topic="tonightWrap" />
        </p>
        {shown && <p className="notice small">Players can already see this session, so they see the awards as soon as you finish.</p>}
        <section>
          <h3>
            <span className="tonight-wrap-n">1</span> What happened, in a line or two
          </h3>
          {notes.length > 0 && (
            <ul className="tonight-notes small" aria-label="Tonight’s notes, already saved">
              {notes.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          )}
          <TextArea rows={2} value={line} onChange={(e) => setLine(e.target.value)} placeholder="The pay came to nothing, and a drowned man walked out of the river…" aria-label="What happened, in a line or two" />
        </section>
        <section>
          <h3>
            <span className="tonight-wrap-n">2</span> Awards
          </h3>
          {inspired.length > 0 && (
            <ul className="tonight-awards">
              {inspired.map((e) => (
                <li key={e.id}>
                  <span className="grow">{e.name}</span>
                  <button type="button" className="ghost small" aria-label={`Take inspiration from ${e.name}`} disabled={!e.inspiration} onClick={() => void give(e, -1)}>
                    −
                  </button>
                  <span className={e.inspiration ? 'inspired' : 'muted'} title="Inspiration (players can see it)">
                    <Ico as={Sparkle} /> {e.inspiration ?? 0} <span className="small">inspiration</span>
                  </span>
                  <button type="button" className="ghost small" aria-label={`Give ${e.name} inspiration`} onClick={() => void give(e, 1)}>
                    +
                  </button>
                </li>
              ))}
            </ul>
          )}
          {awards.length > 0 && (
            <ul className="tonight-award-list small">
              {awards.map((a) => (
                <li key={a.id}>
                  <Ico as={Trophy} /> <b>{a.text}</b>
                  {a.who && <> · {a.who}</>}
                  <button type="button" className="ghost small" aria-label={`Take away the award ${a.text}`} onClick={() => setAwards(awards.filter((x) => x.id !== a.id))}>
                    <Ico as={X} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="row wrap tonight-award-add">
            <input value={award} onChange={(e) => setAward(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addAward())} placeholder={awardExample(system)} aria-label="An award" />
            <select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Who won it">
              <option value="">The party</option>
              {party.map((e) => (
                <option key={e.id} value={e.name}>
                  {e.name}
                </option>
              ))}
            </select>
            <button type="button" disabled={!award.trim()} onClick={addAward}>
              <Ico as={Plus} /> Add
            </button>
          </div>
        </section>
        <section>
          <h3>
            <span className="tonight-wrap-n">3</span> What’s next
          </h3>
          {oneShot ? (
            <p className="small">This world is a one-shot: after the reset the next table starts where this one did. You see what goes back before anything changes.</p>
          ) : (
            <>
              {carry !== undefined && <p className="small">{carry ? <>Carries over to {nextName}: {carry}.</> : <>Nothing left over: {nextName} starts clean.</>}</p>}
              <TextArea rows={2} value={opener} onChange={(e) => setOpener(e.target.value)} placeholder="Next time opens with… (the next session’s strong start)" aria-label="Next time opens with" />
            </>
          )}
        </section>
        <div className="tonight-wrap-foot">
          <button type="submit" className="primary" disabled={busy || !!blocked} title={blocked}>
            <Ico as={FlagCheckered} /> {blocked ?? (oneShot ? 'Finish and reset for the next table' : 'Finish the night')}
          </button>
          {oneShot && !blocked && (
            <button type="button" disabled={busy} onClick={() => void done()}>
              Only finish
            </button>
          )}
          {blocked && recording?.sessionId === session.id && (
            <button type="button" className="danger" disabled={stopping} onClick={() => void stop()}>
              <Ico as={Stop} /> Stop recording
            </button>
          )}
          <button type="button" className="link" onClick={wholeChecklist}>
            The whole checklist
          </button>
        </div>
        <p className="muted small">
          Finish ends the live session, clears players’ screens and marks #{session.number} played, with one Undo. The recording, the players’ recap and updating your pages wait in the whole checklist, for tomorrow.
        </p>
      </form>
    </Modal>
  )
}

/** The end of the evening (SESSION-30): that night is done, and the three ways on. The note under it still has the Undo. */
function NightDone({ session, next, world, oneShot, onClose }: { session: Session; next: Session; world: World; oneShot: boolean; onClose: () => void }) {
  const w = worldPath(world.id)
  return (
    <Modal title={`That’s #${session.number} done`} onClose={onClose}>
      <div className="tonight-wrap night-done">
        <p>
          <Ico as={CheckCircle} /> <strong>{session.title.trim() || `Session ${session.number}`}</strong> is played. {oneShot ? 'Reset the world when the next table is on its way.' : 'The recording, the recap and your pages can wait until tomorrow.'}
        </p>
        <div className="night-done-ways">
          {oneShot ? (
            <ResetButton world={world} className="primary" label="Reset for the next table" />
          ) : (
            <Link className="button primary" to={`${w}/s/${next.id}?tab=prep`} onClick={onClose}>
              <Ico as={ListChecks} /> Prepare #{next.number}
            </Link>
          )}
          <Link className="button" to={`${w}/s/${session.id}?tab=recap`} onClick={onClose}>
            <Ico as={NotePencil} /> Write the recap
          </Link>
          <Link className="button" to={w} onClick={onClose}>
            <Ico as={House} /> Back to the Desk
          </Link>
        </div>
      </div>
    </Modal>
  )
}
