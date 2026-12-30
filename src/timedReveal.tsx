import { useEffect, useState } from 'react'
import { CalendarCheck, X } from '@phosphor-icons/react'
import { db, type CalDate, type Entity, type World } from './db'
import { CalDateInput, cleanCalendar, formatDate, toDays } from './calendar'
import { Help } from './help'
import { Ico } from './icons'
import { revealDue } from './revealDue'
import { settleRevealDates } from './revealDates'

/**
 * Timed reveals: a GM-only page can carry a "reveal on" date (Entity.revealAt). From that moment
 * players get it like any revealed page, even with the GM's app closed: the server checks the date
 * (public.reveal_due in supabase/migrations). When the GM next opens the world, the page itself turns
 * "Players can see this" and the date goes, so the GM's own screens say the same.
 */

/** Turns the pages whose date has come into revealed pages. For the GM's own worlds. */
export async function revealDuePages(worldId: string) {
  const now = Date.now()
  await db.entities
    .where({ worldId })
    .filter((e) => revealDue(e, now))
    .modify((e) => {
      if (e.visibility === 'gm') {
        e.visibility = 'players'
        e.updatedAt = now
      }
      delete e.revealAt
    })
  // And a page revealed some other way has no date left to wait for (src/revealDates.ts).
  await settleRevealDates(worldId)
}

/** While a GM's world is open: on opening it, then once a minute. */
export function useTimedReveals(worldId: string | undefined, own: boolean) {
  useEffect(() => {
    if (!worldId || !own) return
    // Started on a fresh task, never from inside a live query's update (React can run this effect while
    // one is delivering), where Dexie refuses writes ("Readwrite transaction in liveQuery context").
    const first = setTimeout(() => void revealDuePages(worldId))
    const t = setInterval(() => !document.hidden && revealDuePages(worldId), 60_000)
    return () => {
      clearTimeout(first)
      clearInterval(t)
    }
  }, [worldId, own])
}

/** "Fri 7 Nov, 19:00". */
export const revealDay = (t: number) => new Date(t).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

/** For a datetime-local box: "2026-11-07T19:00" in this device's time. */
function toLocalInput(t: number) {
  const d = new Date(t)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

/** By a page's visibility, for the GM: "Appears for players on Fri 7 Nov, 19:00", or on a day in the world. */
export function RevealOnChip({ entity: e, world }: { entity: Pick<Entity, 'id' | 'revealAt' | 'visibility'>; world?: World | null }) {
  if (e.visibility !== 'gm') return null
  const c = cleanCalendar(world?.calendar)
  const day = world?.gmScreen?.revealOn?.[e.id]
  if (day && c)
    return (
      <span className="chip reveal-on-chip" title="Players get this page when the world’s date reaches that day (you move the date).">
        <Ico as={CalendarCheck} /> Appears for players on {formatDate(c, day, false)}
      </span>
    )
  if (typeof e.revealAt !== 'number') return null
  return (
    <span className="chip reveal-on-chip" title="Players get this page then, by themselves.">
      <Ico as={CalendarCheck} /> Appears for players on {revealDay(e.revealAt)}
    </span>
  )
}

/** The same day in the world (or neither set). */
export const sameDay = (a: CalDate | undefined, b: CalDate | undefined) => (!a || !b ? !a && !b : a.year === b.year && a.month === b.month && a.day === b.day)

/**
 * In the page editor, for a GM-only page: the day it reveals itself. The world's date comes first
 * ("when the world reaches 20 Ashfall": it happens as you move the date, with the date's Undo, and the
 * day is kept with your GM screen so players never learn it); a real date and time is the second
 * choice (the server reveals it then, even with your app closed).
 *
 * Both are only the editor's draft (`value` and `day`, changed through `onChange` and `onDay`): this
 * box writes nothing. The editor writes them on Save, after the reveal review (src/pages/EntityPage.tsx),
 * so Cancel leaves no page on a timer.
 */
export function RevealOnField({
  value,
  onChange,
  day,
  onDay,
  world,
  pageId,
}: {
  value: number | undefined
  onChange: (t: number | undefined) => void
  /** The day in the world, as the draft has it. */
  day: CalDate | undefined
  onDay: (d: CalDate | undefined) => void
  world?: World | null
  pageId?: string
}) {
  const c = cleanCalendar(world?.calendar)
  const canWorld = !!world && !!pageId && !!c?.today
  // Until the GM chooses, it shows what the page has: open when there is a date, and the real date
  // only when that is the one set or the world has no date of its own (worked out each time, since the
  // world can arrive a moment after the editor opens, and a day already set must not stay folded away).
  // (going from one kind of date to the other is a choice to keep the box open: the date it showed is gone, and it must not fold shut)
  const [chosen, setOpen] = useState<boolean>()
  const [chosenReal, setReal] = useState<boolean>()
  const open = chosen ?? (value !== undefined || !!day)
  const real = chosenReal ?? (value !== undefined || !canWorld)
  if (!open)
    return (
      <p className="reveal-on">
        <button type="button" className="ghost small" onClick={() => setOpen(true)}>
          <Ico as={CalendarCheck} /> Reveal on a date…
        </button>{' '}
        <Help topic="revealOn" />
      </p>
    )
  const close = (
    <button
      type="button"
      className="ghost small"
      aria-label="No reveal date"
      onClick={() => {
        onChange(undefined)
        onDay(undefined)
        setOpen(false)
      }}
    >
      <Ico as={X} />
    </button>
  )
  if (!real && canWorld) {
    const after = !!day && toDays(c!, day) > toDays(c!, c!.today!)
    return (
      <div className="reveal-on row wrap">
        <span className="small">
          <Ico as={CalendarCheck} /> Reveal to players when the world reaches
        </span>
        <CalDateInput calendar={c!} value={day} onChange={onDay} />
        {close}
        <Help topic="revealOn" />
        <span className="small muted">
          {!day
            ? 'Pick a day after today in the world.'
            : after
              ? `In ${toDays(c!, day) - toDays(c!, c!.today!)} days of the world’s time. It happens when you move the date on.`
              : 'That day isn’t after today: pick a later one, or reveal it by hand.'}
        </span>
        <button type="button" className="link small" onClick={() => (onDay(undefined), setReal(true), setOpen(true))}>
          Use a real date and time instead
        </button>
      </div>
    )
  }
  const past = value !== undefined && value <= Date.now()
  return (
    <div className="reveal-on row wrap">
      <label className="small">
        <Ico as={CalendarCheck} /> Reveal to players on{' '}
        <input
          type="datetime-local"
          value={value !== undefined ? toLocalInput(value) : ''}
          onChange={(ev) => {
            const t = ev.target.value ? new Date(ev.target.value).getTime() : NaN
            onChange(isNaN(t) ? undefined : t)
          }}
        />
      </label>
      {close}
      <Help topic="revealOn" />
      <span className="small muted">{past ? 'That time has passed: players get it as soon as you save.' : 'Players get it then, even if your app is closed. Needs cloud sync and your players invited.'}</span>
      {canWorld && (
        <button type="button" className="link small" onClick={() => (onChange(undefined), setReal(false), setOpen(true))}>
          Use a date in the world instead
        </button>
      )}
    </div>
  )
}
