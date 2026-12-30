import { useState, type ReactNode } from 'react'
import { DraftText } from './components'
import { GAME_SYSTEMS } from './db'
import { gamesInOrder, notListed } from './firstRun'

/**
 * The list of games, one for every place that asks which game is played. A game that isn't on it
 * goes in by name: picking Other opens “What do you play?”, and what is written there is kept as
 * the game's name itself (`World.system`, `Campaign.system`), so everywhere a game's name shows, it
 * shows. A world or campaign with words of its own keeps a line for them in the list (FRAME-22,
 * WORLDBUILDING-2): what is shown is what is kept.
 */
export const OTHER_GAME = 'Other'

/** A game typed by hand as the list says it (“daggerheart” is Daggerheart), so its rules and sheets are found. */
export const asListed = (typed: string) => {
  const t = typed.trim().replace(/\s+/g, ' ')
  return GAME_SYSTEMS.find((g) => g.toLowerCase() === t.toLowerCase()) ?? (t || OTHER_GAME)
}

export function GamePicker({
  value,
  onChange,
  own = [],
  unpicked,
  label,
  title,
  note,
  id,
  whenLeft,
}: {
  value: string
  onChange: (system: string) => void
  /** Other names in the world's own words to keep a line for. */
  own?: string[]
  /** The line shown while no game is picked (value ''). */
  unpicked?: string
  /** The list's own label, where no words stand over it. */
  label?: string
  /** The words over the list, and a line under it. */
  title?: ReactNode
  note?: ReactNode
  id?: string
  /** Kept when the box is left (a setting), rather than letter by letter (a form with a button of its own). */
  whenLeft?: boolean
}) {
  // Open while Other is picked, and until the screen is left: a box that went as it was left would move what is being pressed.
  const [asked, setAsked] = useState(false)
  const open = asked || value === OTHER_GAME
  const typed = GAME_SYSTEMS.includes(value) ? '' : value
  const box = { placeholder: 'e.g. Savage Worlds', maxLength: 80, autoFocus: asked }
  const list = (
    <select
      aria-label={label}
      value={open ? OTHER_GAME : value}
      onChange={(e) => {
        const next = e.target.value
        setAsked(next === OTHER_GAME)
        // A name written before waits in the box, to be put right.
        if (next !== OTHER_GAME || GAME_SYSTEMS.includes(value) || !value) onChange(next)
      }}
    >
      {unpicked && !value && <option value="">{unpicked}</option>}
      {notListed(GAME_SYSTEMS, ...(open ? [] : [value]), ...own).map((s) => (
        <option key={s}>{s}</option>
      ))}
      {gamesInOrder(GAME_SYSTEMS).map((s) => (
        <option key={s}>{s}</option>
      ))}
    </select>
  )
  return (
    <>
      {title ? (
        <label id={id}>
          {title}
          {list}
          {note}
        </label>
      ) : (
        list
      )}
      {open && (
        <label>
          What do you play?
          {whenLeft ? (
            <DraftText {...box} value={typed} onCommit={(t) => onChange(asListed(t))} />
          ) : (
            <input {...box} value={typed} onChange={(e) => onChange(e.target.value.trim() ? e.target.value : OTHER_GAME)} />
          )}
        </label>
      )}
    </>
  )
}
