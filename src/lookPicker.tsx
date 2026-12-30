import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { useBuilding } from './building'
import type { World } from './db'
import { NotesStayTick, TextSizePicker } from './easierToUse'
import { Help } from './help'
import { lookName, LOOKS, WORLD_LOOKS, wornLook, type Look } from './looks'
import { worldPath } from './paths'
import { setTheme, setUseWorldLooks, useLook } from './theme'
import { onToastChange, toast, undoShowing } from './undo'

/**
 * Where a look is picked: the device's own, with “Use each world's own look” over it (World settings › This
 * device for a GM, Me for a player, the foot of the front page for a reader of a public link), and the look a
 * GM gives a world (World settings › The world). What is worn is worked out in src/theme.tsx.
 */

interface Card<T extends string> {
  id: T
  name: string
  line: string
  /** The looks its small picture wears; none: an empty box. */
  samples: Look[]
}

/** Looks as small cards, each wearing its own colours: a page with a bar beside it, a heading, a line of words and a button. */
function LookCards<T extends string>({ cards, value, onPick, labelledBy }: { cards: Card<T>[]; value: T; onPick: (id: T) => void; labelledBy: string }) {
  return (
    <div className="look-cards" role="radiogroup" aria-labelledby={labelledBy}>
      {cards.map(({ id, name, line, samples }, at) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          tabIndex={value === id ? 0 : -1}
          className={value === id ? 'look-card on' : 'look-card'}
          onClick={() => onPick(id)}
          onKeyDown={(e) => {
            // A radio group is one Tab stop; the arrow keys move the choice.
            const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
            if (!step) return
            e.preventDefault()
            const next = (at + step + cards.length) % cards.length
            onPick(cards[next].id)
            ;(e.currentTarget.parentElement?.querySelectorAll('button')[next] as HTMLElement | undefined)?.focus()
          }}
        >
          <span className={samples.length ? 'look-samples' : 'look-samples none'} aria-hidden="true">
            {samples.map((look) => (
              <span key={look} className="look-sample" data-theme={look}>
                <span className="look-sample-bar" />
                <span className="look-sample-page">
                  <b />
                  <i />
                  <i />
                  <em />
                </span>
              </span>
            ))}
          </span>
          <span className="look-name">{name}</span>
          <span className="look-line muted">{line}</span>
        </button>
      ))}
    </div>
  )
}

const cardOf = (l: (typeof LOOKS)[number]): Card<Look> => ({ id: l.id, name: l.name, line: l.line, samples: [l.id] })

/** The device's own choice. `folded` keeps the cards behind a button, where the choice stands among other things (a player's Me, a reader's front page). */
export function DeviceLook({ world, folded }: { world: World; folded?: boolean }) {
  const { choice, useWorlds, own, wantsContrast, given, worn } = useLook(world)
  const label = useId()
  const [open, setOpen] = useState(!folded)
  const clearest = LOOKS.find((l) => l.id === own)?.contrast
  // What the two choices come to in this world: without it, a card picked here can look as if it did nothing.
  const now = !given
    ? 'This world has no look of its own, so you see yours.'
    : clearest
      ? `This world has the look ${lookName(given)}, but you wear High contrast, which always comes first.`
      : !useWorlds
        ? `This world has the look ${lookName(given)}. You keep your own.`
        : worn === own
          ? `This world has the look ${lookName(given)}, the same as yours.`
          : `This world wears ${lookName(given)}. Untick this to wear your own look here too.`
  return (
    <div className="theme-picker">
      <label className="check look-worlds">
        <input type="checkbox" checked={useWorlds} onChange={(e) => setUseWorldLooks(e.target.checked)} />
        <span>Use each world’s own look</span>
      </label>
      <p className="muted small look-now" role="status">
        {now}
      </p>
      {/* (one piece inside, since a label lays its parts one under another) */}
      <span className="label" id={label}>
        <span>
          {!useWorlds || clearest ? 'Your own look, worn everywhere' : given ? 'Your own look, for everywhere else' : 'Your own look'}
          {!open && (
            <>
              : <b>{choice === 'system' ? `Match this device (${lookName(own)})` : lookName(own)}</b>
            </>
          )}
        </span>
      </span>
      {folded && (
        <div className="row">
          <button type="button" className="small" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Done' : 'Change your own look…'}
          </button>
        </div>
      )}
      {open && (
        <LookCards
          labelledBy={label}
          value={choice}
          onPick={setTheme}
          cards={[
            {
              id: 'system' as const,
              name: 'Match this device',
              line: 'Light, dark or High contrast, as your device asks',
              samples: [wornLook('system', { light: false, contrast: wantsContrast }), wornLook('system', { light: true, contrast: wantsContrast })],
            },
            ...LOOKS.map(cardOf),
          ]}
        />
      )}
    </div>
  )
}

/** The same choice where a player or a reader meets it: their copy of a world has no settings to open. */
export function OwnLook({ world }: { world: World }) {
  if (!world.shared) return null
  return (
    <section className="card room-card own-look" id="own-look">
      <h2 className="room-card-title">
        The look on this device <Help topic="ownLook" />
      </h2>
      <DeviceLook world={world} folded />
      <TextSizePicker />
      <NotesStayTick />
    </section>
  )
}

/** World settings › The world: the look everyone who opens the world sees, unless they keep their own. */
export function WorldsLookSetting({ world, update }: { world: World; update: (patch: Partial<World>) => unknown }) {
  const building = useBuilding(world)
  const { useWorlds, own, given, worn } = useLook(world)
  const label = useId()
  const settings = <Link to={`${worldPath(world.id)}/settings?tab=device&at=theme`}>This device</Link>
  return (
    <section className="worlds-look" id="settings-look">
      <h2 id={label}>
        The world’s look <Help topic="lookOfWorld" />
      </h2>
      <p className="muted small">
        {building ? 'You and your readers see it' : 'You and your players see it'} inside this world. Anyone can keep their own look on their device.
      </p>
      <LookCards
        labelledBy={label}
        value={given ?? 'none'}
        onPick={(id) => {
          // Whoever picks it needs no note to say it is worn.
          markSaid()
          return update({ look: id === 'none' ? undefined : id })
        }}
        cards={[{ id: 'none' as const, name: 'None', line: 'Everyone sees their own look', samples: [] }, ...WORLD_LOOKS.map(cardOf)]}
      />
      {given && worn !== given && (
        <p className="muted small look-now" role="status">
          You don’t see it here yourself: {useWorlds ? `you wear ${lookName(own)}, which always comes first` : 'this device keeps its own look'} ({settings}).
        </p>
      )}
    </section>
  )
}

/** Said once on a device: the first time a world's look takes the place of the person's own. */
const SAID = 'theme.worlds.said'
let saidNow = false
const said = () => {
  try {
    return saidNow || localStorage.getItem(SAID) === '1'
  } catch {
    return saidNow
  }
}
function markSaid() {
  saidNow = true
  try {
    localStorage.setItem(SAID, '1')
  } catch {
    // Storage refused: it is said again next time.
  }
}

export function WorldLookNote({ world }: { world: World }) {
  const { own, given, worn } = useLook(world)
  const from = world.shared
  useEffect(() => {
    if (!given || worn !== given || worn === own || said()) return
    // One note at a time: this one waits for an Undo on the screen, which it would otherwise take away.
    const say = () => {
      if (undoShowing() || said()) return
      stop()
      markSaid()
      toast(`This world wears ${lookName(given)}. You can keep your own look: ${from?.token ? 'see the foot of the front page' : from ? 'see “The look on this device” under Me' : 'see World settings › This device'}.`)
    }
    const stop = onToastChange(say)
    say()
    return stop
  }, [given, worn, own, from])
  return null
}
