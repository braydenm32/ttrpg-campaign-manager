import { CaretLeft, CaretRight, ClockCounterClockwise, Lock, Pause, Play } from '@phosphor-icons/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useWords } from './building'
import { monthDays } from './calendar'
import { db, type Pin, type PinStage, type PinWhen, type WorldCalendar } from './db'
import { Help } from './help'
import { Ico } from './icons'
import { cleanWhen, dayText, endOf, eventAt, existsAt, hasTime, keptBack, nowDay, snapDay as snap, stageAt, stagesOf, startOf, whenOfDay, whenText, withStage, type BarEvent, type MapChange } from './mapTime'
import { pagePath } from './paths'
import './mapTime.css'

/**
 * Maps through time, on screen: the time bar under a map, and the "Through time" part of a pin's
 * editor. The sums are in src/mapTime.ts.
 *
 * The bar only ever draws from what it is handed, and the map hands it the pins and timeline events
 * the reader can see: a GM-only thing's dates never mark the bar in the player view.
 */

type Cal = WorldCalendar | undefined

/** How long Play takes to cross the whole bar, and how often it moves. */
const PLAY_MS = 14000
const TICK_MS = 100

/**
 * The bar under the map: Play, a step back and forward to the next change, the slider, the date it
 * is on (with what the timeline says about that date), a list to jump from, and the way back to today.
 *
 * `onPick` is told a day (or nothing, for today). While the slider is dragged or Play runs the bar
 * keeps the moving date to itself and only tells the map when what is drawn would change, so a busy
 * map isn't redrawn a hundred times on the way.
 */
export function TimeBar({
  worldId,
  calendar,
  range,
  t,
  isNow,
  changes,
  events,
  onPick,
  onPlaying,
  canEdit,
}: {
  worldId: string
  calendar: Cal
  /** The stretch of time the bar covers; nothing when nothing on the map is dated yet. */
  range?: { lo: number; hi: number }
  /** The day the map is showing. */
  t: number
  /** Showing today (the map as it is now). */
  isNow: boolean
  /** The days something changes, with what, oldest first. */
  changes: MapChange[]
  /** The timeline's events inside the bar's stretch. */
  events: BarEvent[]
  onPick: (day: number | undefined) => void
  /** Told when Play starts and stops (the map lets pins glide to their next spots while it runs). */
  onPlaying?: (on: boolean) => void
  /** The world's owner: told how to give things dates when nothing has any. */
  canEdit: boolean
}) {
  const [live, setLive] = useState<number>()
  const [playing, setPlaying] = useState(false)
  const days = useMemo(() => changes.map((x) => x.t), [changes])
  // how many changes have happened by a day: while that stays the same, the map draws the same things
  const stepOf = (day: number) => days.filter((d) => d <= day).length
  const today = nowDay(calendar)
  const hasToday = Number.isFinite(today)
  const shown = live ?? (range ? Math.min(Math.max(t, range.lo), range.hi) : t)

  const told = useRef(t)
  useEffect(() => {
    told.current = t
  }, [t])
  const move = (day: number) => {
    setLive(day)
    if (stepOf(day) !== stepOf(told.current)) {
      told.current = day
      onPick(day)
    }
  }
  const settle = (day: number | undefined) => {
    setLive(undefined)
    if (day !== undefined) onPick(day)
  }

  // Play: the date runs from where it is to the end of the bar (from the start, when it is at the end already).
  const at = useRef(shown)
  useEffect(() => {
    at.current = shown
  }, [shown])
  const moveRef = useRef(move)
  const settleRef = useRef(settle)
  useEffect(() => {
    moveRef.current = move
    settleRef.current = settle
  })
  const tellPlaying = useRef(onPlaying)
  useEffect(() => {
    tellPlaying.current = onPlaying
  })
  useEffect(() => {
    tellPlaying.current?.(playing)
    return () => {
      if (playing) tellPlaying.current?.(false)
    }
  }, [playing])
  useEffect(() => {
    if (!playing || !range) return
    const step = Math.max(1, (range.hi - range.lo) / (PLAY_MS / TICK_MS))
    const id = setInterval(() => {
      const next = Math.min(range.hi, at.current + step)
      at.current = next
      if (next >= range.hi) {
        setPlaying(false)
        settleRef.current(next)
      } else moveRef.current(next)
    }, TICK_MS)
    return () => clearInterval(id)
  }, [playing, range])

  if (!range) {
    return (
      <div className="map-time empty" role="group" aria-label="The map through time">
        <strong className="time-title">
          <Ico as={ClockCounterClockwise} /> Through time
        </strong>
        <Help topic="mapTime" />
        <span className="muted small">{canEdit ? 'Nothing on this map has dates yet. Pick a pin, road or realm, choose Edit, and fill in “Through time”: when it appears, when it is gone, and where it stood before.' : 'Nothing on this map changes with time yet.'}</span>
      </div>
    )
  }

  const span = range.hi - range.lo || 1
  const pct = (day: number) => `${Math.max(0, Math.min(100, ((day - range.lo) / span) * 100))}%`
  const cur = live ?? t
  const before = [...days].reverse().find((d) => d < Math.min(cur, range.hi + 1) && d >= range.lo)
  const after = days.find((d) => d > cur && d <= range.hi)
  const moving = live !== undefined
  const label = isNow && !moving ? (hasToday ? `Today, ${dayText(calendar, today)}` : 'Now') : dayText(calendar, shown)
  const said = isNow && !moving && !hasToday ? undefined : eventAt(events, Math.min(cur, range.hi))
  const toggle = () => {
    if (playing) {
      setPlaying(false)
      return settle(at.current)
    }
    if (shown >= range.hi - 1) {
      at.current = range.lo
      move(range.lo)
    }
    setPlaying(true)
  }
  const stop = () => {
    if (playing) setPlaying(false)
  }
  return (
    <div className={`map-time${isNow && !moving ? ' now' : ''}`} role="group" aria-label="The map through time">
      <div className="time-controls">
        <button type="button" className="time-play" onClick={toggle} aria-pressed={playing} aria-label={playing ? 'Stop' : 'Play'} title={playing ? 'Stop' : 'Play: watch the map change from this date on'}>
          <Ico as={playing ? Pause : Play} /> <span className="time-play-word">{playing ? 'Stop' : 'Play'}</span>
        </button>
        <button
          type="button"
          className="time-step"
          disabled={before === undefined}
          aria-label="Back to the change before"
          title="Back to the change before"
          onClick={() => {
            stop()
            settle(before)
          }}
        >
          <Ico as={CaretLeft} />
        </button>
        <button
          type="button"
          className="time-step"
          disabled={after === undefined}
          aria-label="On to the next change"
          title="On to the next change"
          onClick={() => {
            stop()
            settle(after)
          }}
        >
          <Ico as={CaretRight} />
        </button>
      </div>
      <div className="time-track">
        <div className="time-marks" aria-hidden>
          {events.slice(0, 80).map((x) => (
            <i key={x.e.id} className={`time-event${x.t2 !== undefined ? ' span' : ''}`} style={{ left: pct(x.t), ...(x.t2 !== undefined ? { width: `calc(${pct(x.t2)} - ${pct(x.t)})` } : {}) }} />
          ))}
          {days
            .filter((d) => d >= range.lo && d <= range.hi)
            .map((d) => (
              <i key={d} className="time-change" style={{ left: pct(d) }} />
            ))}
          {hasToday && today >= range.lo && today <= range.hi && <i className="time-today" style={{ left: pct(today) }} />}
        </div>
        <input
          type="range"
          className="time-slider"
          min={0}
          max={1000}
          step={1}
          value={Math.round(((shown - range.lo) / span) * 1000)}
          aria-label="The date the map shows"
          aria-valuetext={label}
          onChange={(e) => {
            stop()
            move(snap(calendar, range.lo + (Number(e.target.value) / 1000) * span, range, days))
          }}
          // The arrow keys do what ‹ and › do. (Moved a step along the bar, the date went back to the nearest
          // change and stuck there.)
          onKeyDown={(e) => {
            const way = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : 0
            if (!way || e.altKey || e.ctrlKey || e.metaKey) return
            e.preventDefault()
            const to = way < 0 ? before : after
            // (past the last change, on to today)
            const home = way > 0 && to === undefined && !isNow && (!hasToday || today > cur)
            if (to === undefined && !home) return
            stop()
            settle(to)
            if (home) onPick(undefined)
          }}
          onPointerUp={() => live !== undefined && settle(live)}
          onKeyUp={() => live !== undefined && settle(live)}
          onBlur={() => live !== undefined && settle(live)}
        />
      </div>
      <div className="time-said">
        <span className="time-when">
          <strong className="time-date" aria-live="polite">
            {label}
          </strong>
          <Help topic="mapTime" />
        </span>
        {said && (
          <span className="muted small time-caption">
            <span>{said.how === 'day' ? 'The day of ' : said.how === 'during' ? 'During ' : 'After '}</span>
            {/* the name is cut short inside the link, so the link's tap area (taller on a phone) isn't cut with it */}
            <Link className="time-about" to={pagePath(worldId, said.event.e.id)}>
              <span>{said.event.e.name}</span>
            </Link>
          </span>
        )}
      </div>
      <div className="time-jump">
        <select
          value=""
          aria-label="Jump to a date"
          onChange={(e) => {
            stop()
            const v = e.target.value
            if (v === 'now') {
              setLive(undefined)
              onPick(undefined)
            } else if (v) settle(Number(v))
          }}
        >
          <option value="">Jump to…</option>
          <option value="now">{hasToday ? 'Today' : 'Now'}</option>
          {changes.length > 0 && (
            <optgroup label="Changes on this map">
              {changes.map((x) => (
                <option key={`c${x.t}`} value={x.t}>
                  {dayText(calendar, x.t)}: {x.text}
                </option>
              ))}
            </optgroup>
          )}
          {events.length > 0 && (
            <optgroup label="From the timeline">
              {events.slice(0, 200).map((x) => (
                <option key={`e${x.e.id}`} value={x.t}>
                  {dayText(calendar, x.t)}: {x.e.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        {!isNow && (
          <button
            type="button"
            className="time-now"
            onClick={() => {
              stop()
              setLive(undefined)
              onPick(undefined)
            }}
            title="Back to the map as it is now"
          >
            {hasToday ? 'Today' : 'Now'}
          </button>
        )}
      </div>
    </div>
  )
}


/** A date on a pin: a year, and with a calendar a month and a day when it matters. Empty means no date. */
export function WhenInput({ calendar, value, onChange, label }: { calendar: Cal; value?: PinWhen; onChange: (w: PinWhen | undefined) => void; label: string }) {
  const [draft, setDraft] = useState<string>()
  const w = cleanWhen(value)
  const commit = (text: string) => {
    setDraft(undefined)
    const year = text.trim() === '' ? undefined : Math.round(Number(text))
    if (year === undefined || !Number.isFinite(year)) return onChange(undefined)
    if (year !== w?.year) onChange({ ...(w ?? {}), year })
  }
  const months = calendar?.months ?? []
  const month = w?.month !== undefined && months[w.month] ? w.month : undefined
  const days = calendar && w && month !== undefined ? Math.max(1, monthDays(calendar, month, w.year)) : 0
  return (
    <span className="row wrap when-input">
      <input
        type="number"
        className="year-input"
        aria-label={`${label}: year`}
        placeholder="Year"
        value={draft ?? (w ? String(w.year) : '')}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => draft !== undefined && commit(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      {calendar?.era && <span className="muted">{calendar.era}</span>}
      {calendar && w && months.length > 1 && (
        <select aria-label={`${label}: month`} value={month ?? ''} onChange={(e) => onChange(e.target.value === '' ? { year: w.year } : { year: w.year, month: Number(e.target.value) })}>
          <option value="">Any month</option>
          {months.map((m, i) =>
            monthDays(calendar, i, w.year) > 0 || i === month ? (
              <option key={i} value={i}>
                {m.name}
              </option>
            ) : null,
          )}
        </select>
      )}
      {calendar && w && month !== undefined && days > 1 && (
        <select aria-label={`${label}: day`} value={w.day ?? ''} onChange={(e) => onChange(e.target.value === '' ? { year: w.year, month } : { year: w.year, month, day: Number(e.target.value) })}>
          <option value="">Any day</option>
          {Array.from({ length: days }, (_, i) => (
            <option key={i} value={i + 1}>
              {i + 1}
            </option>
          ))}
        </select>
      )}
    </span>
  )
}

/** The tick that keeps one date, or one later spot, the GM's own: players never get it (playersPin, and the server's player_pin). */
function KeepMine({ on, what, only, onChange }: { on: boolean; what: string; only: string; onChange: (on: boolean) => void }) {
  return (
    <label className="pin-times-mine" title={`Keep ${what} to yourself`}>
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} aria-label={`${only}: ${what}`} />
      <Ico as={Lock} /> {only}
    </label>
  )
}

/**
 * "Through time" in a pin's editor: when it appears and when it is gone, and its moves (a pin) or
 * changes of shape (a line, a region, a realm). Moving or reshaping it on the map changes the stage
 * that is showing at the bar's date; this is where a new stage is begun and an old one removed.
 */
export function PinTimes({ pin, calendar, t, isNow, onShow }: { pin: Pin; calendar: Cal; t: number; isNow: boolean; onShow: (day: number | undefined) => void }) {
  const [open, setOpen] = useState(() => hasTime(pin) || !isNow)
  const [draft, setDraft] = useState<PinWhen | undefined>(() => (isNow ? undefined : whenOfDay(calendar, t)))
  const [added, setAdded] = useState<PinWhen>()
  const update = (patch: Partial<Pin>) => db.pins.update(pin.id, patch)
  // Its moves are changed on the pin as it is saved, never written back from the pin as it was drawn: a tick on one and a Remove on
  // another, pressed quickly, would put the first back without its “GM only”. A move is known by its date, which no two share.
  const changeStages = (fn: (now: Pin) => PinStage[]) =>
    db.pins
      .where('id')
      .equals(pin.id)
      .modify((p) => {
        p.stages = fn(p)
      })
  const sameWhen = (a: PinStage, b: PinStage) => JSON.stringify(cleanWhen(a.at)) === JSON.stringify(cleanWhen(b.at))
  const since = cleanWhen(pin.since)
  const until = cleanWhen(pin.until)
  const stages = stagesOf(pin, calendar)
  const showing = stageAt(pin, calendar, t)
  const point = pin.kind === 'point'
  const backwards = since && until && startOf(calendar, since) > endOf(calendar, until)
  const here = existsAt(pin, calendar, t)
  // What players get of it: only what has happened by today in the world, and nothing ticked as the GM's own.
  const words = useWords()
  const only = words.building ? 'Private' : 'GM only'
  const them = words.building ? 'Readers' : 'Players'
  const kept = keptBack(pin, calendar)
  const today = calendar?.today ? dayText(calendar, nowDay(calendar)) : ''
  return (
    <details className="pin-times" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        Through time {hasTime(pin) && <span className="chip">dated</span>}
        {kept.marked && (
          <span className="chip">
            <Ico as={Lock} /> some {only}
          </span>
        )}{' '}
        <Help topic="mapTime" />
      </summary>
      <div className="pin-times-body">
        <div className="label">
          <span>On the map from</span>
          <WhenInput calendar={calendar} label="On the map from" value={since} onChange={(w) => void update(w ? { since: w } : { since: w, sinceGm: undefined })} />
          {since && <KeepMine on={!!pin.sinceGm} what="the day it appears" only={only} onChange={(on) => void update({ sinceGm: on || undefined })} />}
          <small className="muted">{since && pin.sinceGm ? `${them} aren’t told when: once it is on the map, it looks to them as if it always was.` : 'Empty: it has always been there.'}</small>
        </div>
        <div className="label">
          <span>Until</span>
          <WhenInput calendar={calendar} label="Until" value={until} onChange={(w) => void update(w ? { until: w } : { until: w, untilGm: undefined })} />
          {until && <KeepMine on={!!pin.untilGm} what="its last day" only={only} onChange={(on) => void update({ untilGm: on || undefined })} />}
          <small className="muted">{until && pin.untilGm ? `${them} aren’t told it is gone: for them it is still there.` : 'Empty: it is still there. Its last day counts.'}</small>
        </div>
        {backwards && <p className="small warn-text">It ends before it begins, so it never shows.</p>}
        {!here && !backwards && <p className="small muted">Not on the map at the date showing ({dayText(calendar, t)}): it is drawn faint while you edit it.</p>}
        <div className="label">
          <span>{point ? 'Where it stands' : 'Its shape'}</span>
          <ul className="stage-list">
            <li className={showing < 0 ? 'on' : ''}>
              <span>{since ? `From ${whenText(calendar, since)}` : 'At first'}</span>
              {stages.length > 0 && (
                <button type="button" className="small" onClick={() => onShow(stages[0].t - 1)} aria-label="Show how it starts">
                  Show
                </button>
              )}
            </li>
            {stages.map((s) => (
              <li key={s.i} className={showing === s.i ? 'on' : ''}>
                <span>From {whenText(calendar, cleanWhen(s.stage.at))}</span>
                <button type="button" className="small" onClick={() => onShow(s.t)} aria-label={`Show it from ${whenText(calendar, cleanWhen(s.stage.at))}`}>
                  Show
                </button>
                <button type="button" className="small" onClick={() => void changeStages((p) => (p.stages ?? []).filter((x) => !sameWhen(x, s.stage)))} aria-label={`Remove the ${point ? 'move' : 'change'} of ${whenText(calendar, cleanWhen(s.stage.at))}`}>
                  Remove
                </button>
                <KeepMine
                  on={!!s.stage.gm}
                  what={`the ${point ? 'move' : 'change'} of ${whenText(calendar, cleanWhen(s.stage.at))}`}
                  only={only}
                  onChange={(on) => void changeStages((p) => (p.stages ?? []).map((x) => (sameWhen(x, s.stage) ? (({ gm: _gm, ...rest }) => (on ? { ...rest, gm: true } : rest))(x) : x)))}
                />
              </li>
            ))}
          </ul>
          {stages.length > 0 && <small className="muted">{point ? 'Dragging the pin' : 'Reshaping it'} changes the one that is showing (marked). Slide the time bar, or press Show, to work on another.</small>}
        </div>
        <div className="label">
          <span>{point ? 'It moves from' : 'Its shape changes from'}</span>
          <WhenInput calendar={calendar} label={point ? 'It moves from' : 'Its shape changes from'} value={draft} onChange={setDraft} />
          <button
            type="button"
            disabled={!draft}
            onClick={async () => {
              if (!draft) return
              await changeStages((p) => withStage(p, calendar, draft))
              onShow(startOf(calendar, draft))
              setAdded(draft)
              setDraft(undefined)
            }}
          >
            {point ? 'Add this move' : 'Add this change'}
          </button>
          {added && (
            <small className="muted">
              The map now shows {whenText(calendar, added)}. {point ? 'Drag the pin to where it stands from then on.' : 'Press Reshape and move its bends: that is its shape from then on.'} Earlier dates keep the old {point ? 'spot' : 'shape'}.
            </small>
          )}
        </div>
        <div className="label pin-times-them help-keep">
          <span>
            What {them.toLowerCase()} get <Help topic="pinDates" />
          </span>
          <small className="muted">
            {pin.visibility !== 'players'
              ? `Nothing while this is ${only}. Once it is ${words.building ? 'Public' : 'revealed'}: `
              : ''}
            {today
              ? `${pin.visibility !== 'players' ? 'only' : 'Only'} what has happened by today (${today}). A date or a ${point ? 'move' : 'change'} still to come reaches them when its day comes${kept.later ? ', and some of this is still to come' : ''}.`
              : `${pin.visibility !== 'players' ? 'every' : 'Every'} date here, later ones too, because this world has no date set for today. Set one on the calendar to hold the future back.`}{' '}
            Tick {only} beside a date or a {point ? 'move' : 'change'} to keep it from them for good.
          </small>
        </div>
      </div>
    </details>
  )
}
