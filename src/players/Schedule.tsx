import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { appLink, cloudErrorMessage } from '../cloud/client'
import { listAvailability, listPlayers, setAvailability, type Member } from '../cloud/players'
import { db, newId, type Availability, type Campaign, type DateOption, type Session, type SharedInfo, type World } from '../db'
import { firstUnplayed } from '../sessions'
import { bookDate, lastPlanner, rememberPlanner, type LastPlanner } from './bookDate'
import { onePress } from '../onePress'
import { Help } from '../help'
import { DiscordButton, getWebhook, postToDiscord } from '../discord'
import { Ico } from '../icons'
import { CalendarBlank, Check, PushPin, Question, ShareNetwork, Star, X } from '@phosphor-icons/react'
import { removeWithUndo, toast } from '../undo'
import { askFirst } from '../review'
import { AddToCalendar } from '../addToCalendar'
import { worldPath } from '../paths'
import { forDevice } from '../onPhone'
import { offerGroupPost } from '../groupPost'
import {
  bestDates,
  DAY_NAMES,
  dayOf,
  fillFromUsual,
  handAnswer,
  handNames,
  isComing,
  isDayOnly,
  localDay,
  nextAnswer,
  setUsualDays,
  startOf,
  stillAhead,
  stretch,
  usualDays,
  verdictLine,
  verdictWords,
  withHand,
  type Planner,
} from './datePlanner'

/**
 * The session date planner. The GM puts a stretch of days on offer (or single dates) on the
 * campaign; everyone says which they can make (the GM, each player who joined the world, and anyone
 * the GM types in by name), and Best dates says which days the group can play. The GM books one.
 * Where each answer is kept: `src/players/datePlanner.ts`.
 */

const ANSWERS: { value: Availability; icon: typeof Check; label: string }[] = [
  { value: 'yes', icon: Check, label: 'Can make it' },
  { value: 'maybe', icon: Question, label: 'Maybe' },
  { value: 'no', icon: X, label: 'Can’t make it' },
]
const answerInfo = (a: Availability | undefined) => ANSWERS.find((x) => x.value === a)

/** The Common Room's address, for the calendar entry (the GM's own world or a joined copy). */
const calendarLinkFor = (worldId: string) => appLink(worldPath(worldId))

/**
 * A suggested date in the viewer's own time. Dates saved with a full timestamp show in each
 * person's time zone (with the zone named), so an online group spread across zones agrees on the hour.
 */
export const showDate = (o: DateOption) => {
  if (isDayOnly(o)) return showDay(o)
  const d = new Date(o.utc ?? o.at)
  if (isNaN(d.getTime())) return o.at
  return d.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', ...(o.utc ? { timeZoneName: 'short' } : {}) })
}

/** Just the day, for the planner's rows ("Fri 8 Jan"). */
const showDay = (o: DateOption) => {
  const d = new Date(startOf(o))
  return isNaN(d.getTime()) ? o.at : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
}
const showTime = (o: DateOption) => {
  const d = new Date(o.utc ?? o.at)
  return isNaN(d.getTime()) ? '' : d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

/** The booked date of a campaign's next session, while it's still ahead (or today). */
export function upcoming(campaign: Campaign) {
  const b = campaign.booked
  if (!b) return undefined
  return isComing(b) ? b : undefined
}

type Answers = NonNullable<SharedInfo['availability']>

const tomorrow = () => {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  return localDay(d)
}

const sortedDates = (campaign: Campaign) => [...(campaign.schedule ?? [])].sort((a, b) => a.at.localeCompare(b.at))
const isSynced = (world: World) => !!world.cloud?.enabled && !world.shared

/**
 * The players and their answers: the GM's device asks the cloud (when the world is synced); a
 * player's copy has them from `member_world`.
 */
function usePlannerAnswers(world: World) {
  const synced = isSynced(world)
  const [members, setMembers] = useState<Member[]>([])
  const [answers, setAnswers] = useState<Answers>([])
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    if (!synced) return
    try {
      const [p, a] = await Promise.all([listPlayers(world.id), listAvailability(world.id)])
      setMembers(p.members.filter((m) => m.role === 'player'))
      setAnswers(a)
      setError('')
    } catch (e) {
      setError(cloudErrorMessage(e, { reader: 'gm', doing: 'refreshing' }))
    }
  }, [synced, world.id])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])
  // Back at the front: ask again, as the Inbox does, so an answer a player gave meanwhile is here without “Refresh answers” (LIVE-5).
  useEffect(() => {
    if (!synced) return
    const onVisible = () => !document.hidden && void load()
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [synced, load])
  const shared = world.shared
  const players = shared ? (shared.members ?? []).filter((m) => m.role === 'player') : members
  const all: Answers = shared ? (shared.availability ?? []) : answers
  return { players, all, load, error }
}

/**
 * The planner's rows and how each answered: you first (so a phone never scrolls sideways to your
 * row), then the GM, the other players, and anyone typed in by name.
 */
function plannerRows(options: DateOption[], players: { userId: string; name: string }[], all: Answers, isGM: boolean, me?: string) {
  const people: Planner[] = [
    ...players.filter((p) => p.userId === me).map((p) => ({ key: `u:${p.userId}`, name: 'You', kind: 'player' as const, you: true })),
    { key: 'gm', name: isGM ? 'You (GM)' : 'GM', kind: 'gm', ...(isGM ? { you: true } : { said: 'your GM' }) },
    ...players.filter((p) => p.userId !== me).map((p) => ({ key: `u:${p.userId}`, name: p.name, kind: 'player' as const })),
    ...handNames(options).map((name) => ({ key: `n:${name}`, name, kind: 'hand' as const })),
  ]
  const answerOf = (o: DateOption, p: Planner): Availability | undefined =>
    p.kind === 'gm' ? handAnswer(o, { gm: true }) : p.kind === 'hand' ? handAnswer(o, { name: p.name }) : all.find((a) => a.optionId === o.id && `u:${a.userId}` === p.key)?.answer
  return { people, answerOf }
}

/**
 * The Desk's line for a campaign still finding a date (the owner's 3b): the best date so far, by
 * the planner's own sums, linking to the planner on the campaign page.
 */
export function BestDateSoFar({ world, campaign, to }: { world: World; campaign: Campaign; to: string }) {
  const options = sortedDates(campaign)
  const { players, all } = usePlannerAnswers(world)
  const { people, answerOf } = plannerRows(options, players, all, true)
  const verdicts = bestDates(options, people, answerOf)
  if (!verdicts.length) return null
  const answered = verdicts.some((v) => v.waiting.length < people.length)
  const everyone = verdicts.filter((v) => v.everyone)
  const best = verdicts[0]
  return (
    <li className="best-so-far">
      <Link to={to}>
        <span className="coming-name">
          <Ico as={CalendarBlank} /> Finding a date: {campaign.name}
        </span>
        <small className="muted">
          {!answered
            ? `${verdicts.length === 1 ? 'One date' : `${verdicts.length} dates`} on offer, no answers yet`
            : everyone.length
              ? `The group can play on ${showDay(everyone[0].option)}${everyone.length > 1 ? ` and ${everyone.length - 1} more` : ''}`
              : `Best so far ${showDay(best.option)}: ${verdictWords(best)}`}
        </small>
      </Link>
    </li>
  )
}

/**
 * A square answers at once, and is kept after: each tap steps on from what the square shows, never
 * from what the server last said, so quick taps all count (LIVE-4). One square sends one answer at a
 * time, and the last tap's answer is always the one it ends on. An answer that can't be kept goes
 * back to what it was, with the reason.
 */
function useTaps(
  options: DateOption[],
  people: Planner[],
  kept: (o: DateOption, p: Planner) => Availability | undefined,
  keep: (o: DateOption, p: Planner, a: Availability | undefined) => Promise<void>,
  onError: (message: string) => void,
) {
  const [shown, setShown] = useState<Record<string, Availability | undefined>>({})
  const wanted = useRef(new Map<string, Availability | undefined>())
  const sending = useRef(new Set<string>())
  const keyOf = (o: DateOption, p: Planner) => `${o.id}|${p.key}`
  const answerOf = (o: DateOption, p: Planner) => (keyOf(o, p) in shown ? shown[keyOf(o, p)] : kept(o, p))
  const tap = async (o: DateOption, p: Planner) => {
    const key = keyOf(o, p)
    const next = nextAnswer(wanted.current.has(key) ? wanted.current.get(key) : kept(o, p))
    wanted.current.set(key, next)
    setShown((s) => ({ ...s, [key]: next }))
    if (sending.current.has(key)) return
    sending.current.add(key)
    onError('')
    try {
      let sent: Availability | undefined
      do {
        sent = wanted.current.get(key)
        await keep(o, p, sent)
      } while (wanted.current.get(key) !== sent)
    } catch (e) {
      wanted.current.delete(key)
      setShown(({ [key]: _gone, ...rest }) => rest)
      onError(cloudErrorMessage(e))
    } finally {
      sending.current.delete(key)
      // One more look, below, now that nothing is on its way.
      setShown((s) => ({ ...s }))
    }
  }
  // Once the answer kept is the one shown, the square follows what is kept again (an answer given on another device).
  useEffect(() => {
    const done = options.flatMap((o) => people.filter((p) => keyOf(o, p) in shown && !sending.current.has(keyOf(o, p)) && kept(o, p) === shown[keyOf(o, p)]).map((p) => keyOf(o, p)))
    if (!done.length) return
    for (const key of done) wanted.current.delete(key)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setShown((s) => Object.fromEntries(Object.entries(s).filter(([key]) => !done.includes(key))))
  })
  return { answerOf, tap }
}

export function SessionScheduler({
  world,
  campaign,
  isGM,
  onBook,
  onUnbook,
  heading = 'Next session',
}: {
  world: World
  campaign: Campaign
  isGM: boolean
  /** Once a date is booked, and once that is undone: where the GM goes. */
  onBook?: (session: Session) => void
  onUnbook?: (madeFor: boolean) => void
  heading?: string
}) {
  const options = sortedDates(campaign)
  const ahead = options.filter((o) => stillAhead(o))
  const past = options.length - ahead.length
  const synced = isSynced(world)
  const { players, all, load, error: loadError } = usePlannerAnswers(world)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const shared = world.shared
  const me = shared?.me
  const canAnswer = isGM || !!shared?.memberOf
  // From the dates saved now: two dates taken off quickly are two, and an answer given meanwhile stays.
  const save = (next: (now: DateOption[]) => DateOption[]) =>
    db.campaigns
      .where('id')
      .equals(campaign.id)
      .modify((c) => void (c.schedule = next(c.schedule ?? [])))
  /** Undo: the dates it took off come back (as they were), beside any added since. */
  const putBack = (gone: DateOption[]) => save((now) => [...now, ...gone.filter((o) => !now.some((x) => x.id === o.id))])
  const { people, answerOf: keptAnswer } = plannerRows(options, players, all, isGM, me)
  const mine = (p: Planner) => (isGM ? p.kind !== 'player' : !!shared?.memberOf && p.key === `u:${me}`)
  const myRow = people.find((p) => (isGM ? p.kind === 'gm' : p.key === `u:${me}`))

  /** Keeps one answer: a player's through the server, the GM's own and typed-in ones on the campaign. */
  const keep = async (o: DateOption, p: Planner, a: Availability | undefined) => {
    if (p.kind === 'player') {
      if (shared?.memberOf) await setAvailability(shared.memberOf, o.id, a ?? null)
      return
    }
    // In one step, so two squares tapped together can't undo each other.
    await db.campaigns
      .where('id')
      .equals(campaign.id)
      .modify((c) => void (c.schedule = c.schedule?.map((x) => (x.id === o.id ? withHand(x, p.kind === 'gm' ? { gm: true } : { name: p.name }, a) : x))))
  }
  const { answerOf, tap } = useTaps(ahead, people, keptAnswer, keep, setError)

  /** The group-chat card: a line and a link that opens the players' Common Room at this planner. */
  const askPlayers = (count: number) =>
    offerGroupPost(world, `When can you play? Your GM has ${count === 1 ? 'a date' : `${count} dates`} on offer for ${campaign.name}: mark the ones you can make.`, 'when')

  const book = async (o: DateOption) => {
    // Named, so the GM knows which session takes the date (SESSION-38): the next one not begun.
    const next = firstUnplayed(await db.sessions.where({ campaignId: campaign.id }).toArray())
    const choice = await askFirst({
      title: `Book ${showDate(o)}?`,
      note: `This puts the date on ${next ? `session #${next.number}` : 'a new session'} and clears the other dates, with everyone’s answers to them.${campaign.visibility === 'gm' ? '' : ' Players see it as the next game.'}`,
      confirm: 'Book it',
      others: getWebhook(world.id) ? [{ label: 'Book it and tell everyone on Discord', value: 'discord' }] : undefined,
    })
    if (!choice) return
    const { session, made, undo } = await onePress(`book:${campaign.id}`, () => bookDate(campaign, o))
    toast(`Booked: ${showDay(o)}, for #${session.number}.`, async () => {
      await undo()
      onUnbook?.(made)
    })
    onBook?.(session)
    if (choice === 'discord')
      postToDiscord(world.id, `Next session: ${showDate(o)}`, `${campaign.name}${o.note ? `\n${o.note}` : ''}`).catch((e) => setError((e as Error).message))
  }

  if (!isGM && !options.length && !upcoming(campaign)) return null
  const plannerPeople = people.map((p) => p.name)
  const verdicts = bestDates(options, people, answerOf)
  const anyAnswer = verdicts.some((v) => v.waiting.length < people.length)
  const top = verdicts.filter((v) => v.yes.length + v.maybe.length > 0).slice(0, 3)
  const everyone = verdicts.filter((v) => v.everyone)
  const booked = upcoming(campaign)

  return (
    <section className="card scheduler">
      <div className="section-header">
        <h2>
          <Ico as={CalendarBlank} /> {heading} <Help topic="schedule" />
        </h2>
        {isGM && synced && (
          <button className="ghost small" onClick={load}>
            Refresh answers
          </button>
        )}
      </div>
      {shared && !shared.memberOf && options.length > 0 && <p className="muted small">Ask your GM for an invite link to answer.</p>}
      {booked && (
        <p>
          <Ico as={PushPin} /> Booked: <strong>{showDate(booked)}</strong>
          {booked.note && <span className="muted small"> · {booked.note}</span>}{' '}
          <AddToCalendar title={campaign.name} at={booked} details={booked.note} link={calendarLinkFor(campaign.worldId)} />
        </p>
      )}
      {ahead.length === 0 && (
        <p className="muted small">
          {isGM ? 'No dates on offer yet. Put a few weeks of days on offer below, everyone marks the ones they can make, and the best dates come up here.' : 'No other dates on offer.'}
        </p>
      )}

      {ahead.length > 0 && (
        <div className="best-dates" aria-live="polite">
          <h3>
            <Ico as={Star} /> Best dates
          </h3>
          {!anyAnswer ? (
            <p className="muted small">No answers yet.</p>
          ) : everyone.length ? (
            <p>
              <strong>The group can play on {everyone.length === 1 ? showDay(everyone[0].option) : `${everyone.length} dates`}.</strong>
            </p>
          ) : (
            <p className="muted small">No date suits everyone yet. The closest:</p>
          )}
          {anyAnswer && (
            <ul className="best-list">
              {(everyone.length ? everyone.slice(0, 5) : top).map((v) => (
                <li key={v.option.id} className={v.everyone ? 'everyone' : ''}>
                  <div>
                    <strong>{showDate(v.option)}</strong>
                    {v.option.note && <span className="muted small"> · {v.option.note}</span>}
                    <div className="small">{verdictLine(v)}</div>
                  </div>
                  {isGM && (
                    <button className={`small${v.everyone ? ' primary' : ''}`} onClick={() => book(v.option)}>
                      Book it
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {ahead.length > 0 && (
        <>
          {canAnswer && <p className="muted small">{forDevice('Click a square to answer: can make it, maybe, can’t, then blank again.')}</p>}
          <div className="planner-scroll">
            <table className="planner">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  {people.map((p) => (
                    <th key={p.key} scope="col" className={mine(p) ? 'mine' : ''}>
                      <span className="planner-name">{p.name}</span>
                      {isGM && p.kind === 'hand' && (
                        <button
                          className="ghost small"
                          aria-label={`Take ${p.name} out of the planner`}
                          onClick={() =>
                            removeWithUndo(
                              `${p.name} taken out of the planner.`,
                              () => save((now) => now.map((o) => ({ ...o, hand: (o.hand ?? []).filter((h) => h.gm || h.name !== p.name) }))),
                              () => save((now) => now.map((o) => ({ ...o, hand: [...(o.hand ?? []), ...(options.find((x) => x.id === o.id)?.hand ?? []).filter((h) => !h.gm && h.name === p.name && !o.hand?.some((y) => !y.gm && y.name === h.name))] }))),
                            )
                          }
                        >
                          ×
                        </button>
                      )}
                    </th>
                  ))}
                  {isGM && (
                    <th scope="col">
                      <span className="sr-only">Book or remove</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {ahead.map((o) => {
                  const v = verdicts.find((x) => x.option.id === o.id)
                  return (
                    <tr key={o.id} className={v?.everyone ? 'everyone' : ''}>
                      <th scope="row">
                        {showDay(o)}
                        <span className="planner-time muted small">{showTime(o)}</span>
                        {o.note && <div className="muted small">{o.note}</div>}
                      </th>
                      {people.map((p) => {
                        const a = answerOf(o, p)
                        const info = answerInfo(a)
                        const label = `${p.name}, ${showDay(o)}: ${info ? info.label : 'not answered'}`
                        return (
                          <td key={p.key} className={`cell ${a ?? 'none'}`}>
                            {mine(p) ? (
                              <button className="planner-cell" aria-label={`${label}. Change`} title={info?.label ?? 'Not answered'} onClick={() => void tap(o, p)}>
                                {info && <Ico as={info.icon} weight="bold" />}
                              </button>
                            ) : (
                              <span className="planner-cell" role="img" aria-label={label} title={info?.label ?? 'Not answered'}>
                                {info && <Ico as={info.icon} weight="bold" />}
                              </span>
                            )}
                          </td>
                        )
                      })}
                      {isGM && (
                        <td className="planner-acts">
                          <button className="ghost small" onClick={() => book(o)}>
                            Book
                          </button>
                          <button
                            className="ghost small"
                            aria-label={`Remove ${showDay(o)}`}
                            onClick={() => removeWithUndo(`${showDate(o)} removed.`, () => save((now) => now.filter((x) => x.id !== o.id)), () => putBack([o]))}
                          >
                            ×
                          </button>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="planner-key muted small" aria-hidden>
            <span className="cell yes"><Ico as={Check} weight="bold" /></span> can make it · <span className="cell maybe"><Ico as={Question} weight="bold" /></span> maybe ·{' '}
            <span className="cell no"><Ico as={X} weight="bold" /></span> can’t · blank: not answered yet
          </p>
          {canAnswer && myRow && (
            <UsualDays
              busy={busy}
              onFill={async (usual) => {
                const fills = fillFromUsual(options, usual, (o) => answerOf(o, myRow))
                if (!fills.length) return toast('Every date already has your answer.')
                setBusy(true)
                try {
                  if (myRow.kind === 'player') {
                    for (const f of fills) await setAvailability(shared!.memberOf!, f.option.id, f.answer)
                  } else {
                    const by = new Map(fills.map((f) => [f.option.id, f.answer]))
                    await save((now) => now.map((x) => (by.has(x.id) && !handAnswer(x, { gm: true }) ? withHand(x, { gm: true }, by.get(x.id)) : x)))
                  }
                  toast(`${fills.length === 1 ? 'One date' : `${fills.length} dates`} filled in.`)
                } catch (e) {
                  setError(cloudErrorMessage(e))
                } finally {
                  setBusy(false)
                }
              }}
            />
          )}
        </>
      )}

      {isGM && ahead.length > 0 && (
        <AddSomeone
          taken={people.map((p) => p.name.toLowerCase())}
          onAdd={async (name) => {
            await save((now) => {
              const fresh = [...now].sort((a, b) => a.at.localeCompare(b.at))
              const first = fresh.findIndex((o) => stillAhead(o))
              if (first >= 0) fresh[first] = withHand(fresh[first], { name }, undefined)
              return fresh
            })
          }}
        />
      )}

      {isGM && ahead.length > 0 && synced && (
        <div className="row wrap send-to-players">
          <button className="primary" onClick={() => askPlayers(ahead.length)}>
            <Ico as={ShareNetwork} /> Send to your players
          </button>
          <span className="muted small">A line and a link for your group chat that opens right here for them.</span>
        </div>
      )}
      {isGM && ahead.length > 0 && (
        <DiscordButton
          worldId={world.id}
          title={`When can you play? (${campaign.name})`}
          label="Ask on Discord"
          text={() =>
            [
              ...(ahead.length <= 14
                ? ahead.map((o) => `• **${showDate(o)}**${o.note ? ` (${o.note})` : ''}`)
                : [`${ahead.length} dates from **${showDay(ahead[0])}** to **${showDay(ahead[ahead.length - 1])}**.`]),
              '',
              synced ? 'Mark the ones you can make in the Warded Atlas (the campaign’s “When can you play?”).' : 'Reply with the dates you can make.',
            ].join('\n')
          }
        />
      )}

      {isGM && (
        <OfferDates
          options={options}
          last={lastPlanner(world, campaign.id)}
          onAdd={async (more, people) => {
            // The same people as last time ride on the first date, as one typed in by name does.
            const taken = new Set(plannerPeople.map((n) => n.toLowerCase()))
            const again = people.filter((n) => !taken.has(n.toLowerCase()))
            await save((now) => [...now, ...more.map((o, i) => (i ? o : again.reduce((x, name) => withHand(x, { name }, undefined), o)))])
            // New dates are a good moment to tell the group: the card offers it, the GM decides.
            askPlayers(ahead.length + more.length)
          }}
        />
      )}
      {isGM && (past > 0 || ahead.length > 0) && (
        <div className="row wrap">
          {past > 0 && (
            <button className="ghost small" onClick={() => removeWithUndo(`${past === 1 ? 'A past date' : `${past} past dates`} cleared.`, () => save((now) => now.filter((o) => stillAhead(o))), () => putBack(options))}>
              Clear {past === 1 ? 'the past date' : `${past} past dates`}
            </button>
          )}
          {options.length > 1 && (
            <button className="ghost small" onClick={() => removeWithUndo('Every date cleared.', async () => (await rememberPlanner(world.id, campaign.id, options), await save(() => [])), () => putBack(options))}>
              Clear every date
            </button>
          )}
        </div>
      )}
      {isGM && !synced && (
        <p className="muted small">So players can answer for themselves, turn on cloud sync and invite them (World settings). Until then, add them by name and fill in what they tell you.</p>
      )}
      {(error || loadError) && <p className="error small" role="alert">{error || loadError}</p>}
    </section>
  )
}

/** "Usually free on": the days of the week, kept on this device, that fill in the dates not answered yet. */
function UsualDays({ busy, onFill }: { busy: boolean; onFill: (usual: number[]) => void }) {
  const [usual, setUsual] = useState(usualDays)
  const toggle = (d: number) => {
    const next = usual.includes(d) ? usual.filter((x) => x !== d) : [...usual, d]
    setUsual(next)
    setUsualDays(next)
  }
  return (
    <div className="usual-days row wrap">
      <span className="small">I’m usually free on</span>
      <div className="segmented day-pick" role="group" aria-label="Days you’re usually free">
        {[1, 2, 3, 4, 5, 6, 0].map((d) => (
          <button key={d} className={usual.includes(d) ? 'on' : ''} aria-pressed={usual.includes(d)} onClick={() => toggle(d)}>
            {DAY_NAMES[d]}
          </button>
        ))}
      </div>
      <button className="small" disabled={!usual.length || busy} onClick={() => onFill(usual)}>
        {busy ? 'Filling in…' : 'Fill in my blanks'}
      </button>
    </div>
  )
}

/** The GM adds someone who isn't in the app, to fill in what they said. */
function AddSomeone({ taken, onAdd }: { taken: string[]; onAdd: (name: string) => Promise<void> }) {
  const [name, setName] = useState('')
  const clean = name.trim().slice(0, 40)
  const clash = !!clean && taken.includes(clean.toLowerCase())
  return (
    <form
      className="row wrap planner-add"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!clean || clash) return
        await onAdd(clean)
        setName('')
      }}
    >
      <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Someone not in the app, e.g. Jo" aria-label="Name of someone not in the app" />
      <button className="small" disabled={!clean || clash}>
        + Add a person
      </button>
      {clash && <span className="muted small">{clean} is already in the planner.</span>}
    </form>
  )
}

/** Put dates on offer: a stretch of days in one go, or one date. */
function OfferDates({ options, last, onAdd }: { options: DateOption[]; last?: LastPlanner; onAdd: (more: DateOption[], people: string[]) => unknown }) {
  const lastTime = options.length ? options[options.length - 1].at.slice(11, 16) : ''
  const [from, setFrom] = useState(tomorrow)
  const [weeks, setWeeks] = useState(4)
  // Last time's days, hour and people, so most groups only press Offer (SESSION-46).
  const [days, setDays] = useState<number[]>(() => (last?.days.length ? last.days : [5, 6]))
  const [time, setTime] = useState(lastTime || last?.time || '19:00')
  const [same, setSame] = useState(true)
  const people = !options.length ? (last?.people ?? []) : []
  const again = same ? people : []
  const [one, setOne] = useState('')
  const [note, setNote] = useState('')
  const coming = stretch({ from, weeks, days, time, have: options })
  return (
    <details className="offer-dates" open={!options.some((o) => stillAhead(o))}>
      <summary>Put dates on offer</summary>
      <form
        className="offer-stretch"
        onSubmit={(e) => {
          e.preventDefault()
          if (!coming.length) return
          onAdd(coming, again)
          toast(`${coming.length === 1 ? 'One date' : `${coming.length} dates`} on offer.`)
        }}
      >
        <div className="row wrap">
          <label>
            From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label>
            for{' '}
            <select value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>
              {[1, 2, 3, 4, 6, 8, 12].map((n) => (
                <option key={n} value={n}>
                  {n === 1 ? '1 week' : `${n} weeks`}
                </option>
              ))}
            </select>
          </label>
          <label>
            at <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
        </div>
        {people.length > 0 && (
          <label className="inline-check same-people">
            <input type="checkbox" checked={same} onChange={(e) => setSame(e.target.checked)} />
            <span>With the same people as last time: {people.length > 1 ? `${people.slice(0, -1).join(', ')} and ${people[people.length - 1]}` : people[0]}</span>
          </label>
        )}
        <div className="row wrap">
          <div className="segmented day-pick" role="group" aria-label="Days of the week to offer">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => (
              <button
                type="button"
                key={d}
                className={days.includes(d) ? 'on' : ''}
                aria-pressed={days.includes(d)}
                onClick={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d])}
              >
                {DAY_NAMES[d]}
              </button>
            ))}
          </div>
          <button className="primary" disabled={!coming.length}>
            {coming.length ? `Offer ${coming.length === 1 ? 'this day' : `these ${coming.length} days`}` : 'Pick a day of the week'}
          </button>
        </div>
      </form>
      <form
        className="row wrap one-date"
        onSubmit={(e) => {
          e.preventDefault()
          if (!one) return
          const utc = new Date(one)
          onAdd([{ id: newId(), at: one, ...(isNaN(utc.getTime()) ? {} : { utc: utc.toISOString() }), ...(note.trim() ? { note: note.trim() } : {}) }], again)
          setOne('')
          setNote('')
        }}
      >
        <input type="datetime-local" value={one} onChange={(e) => setOne(e.target.value)} aria-label="One date and time" />
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional), e.g. online" aria-label="Note for this date" />
        <button disabled={!one || options.some((o) => dayOf(o) === one.slice(0, 10) && o.at === one)}>+ One date</button>
      </form>
    </details>
  )
}
