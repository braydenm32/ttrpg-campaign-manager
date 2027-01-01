import { CaretRight, Door, Eye, LockSimple, LockSimpleOpen, MapPin, Pause, SelectionSlash, SignOut, X } from '@phosphor-icons/react'
import { useCallback, useEffect, useState, type KeyboardEvent, type ReactNode } from 'react'
import { pinsForPlayers } from './cloud/liveMap'
import { useDialog } from './components'
import { db, type FogShape, type Pin, type World, type WorldMap } from './db'
import { circleShape, pinRevealed } from './fog'
import { addFogShapes, roomShapesAt } from './fogAt'
import { Help } from './help'
import { HEX_KEY_LAYER } from './hexcrawl'
import { Ico } from './icons'
import { foeSeenBy, isFoe, partyView } from './mapSight'
import { lentTo } from './mapTokens'
import { inApp } from './saveFile'
import { inTableWindow } from './appKind'
import { nowDay, pinAt, playersPin } from './mapTime'
import { afterTry, hasPin, keepTries, MOST_WRONG, nextWait, PIN_LONGEST, PIN_SHORTEST, pinLength, pinMatches, triesHere, waitFor, waitLeft, waitWords, type Tries } from './masterPin'
import { setTokenHidden } from './partySight'
import { fightFor } from './tableReferee'
import { sightNow } from './sightNow'

/**
 * The GM corner of the master screen (src/masterScreen.tsx): a round "GM" button in a corner that asks
 * for the PIN (src/masterPin.ts) on a big number pad, and, with the right PIN, a panel that stays open
 * until Lock: Uncover, Cover again, Reveal tokens here, Reveal pins here, Hold still, Next turn, Leave.
 * Everything here writes as the GM's own app does (the fog's shapes, a pin's or token's visibility, the
 * GM's switches, the fight on the Lectern), and nothing GM-only is ever drawn: no list of hidden things,
 * no names but the ones players are told (a reveal names what came out, as players now get it). Its notes are its own (MasterToast): the app's
 * usual note isn't on this page, so nothing written for the GM's own screen (a condition running out on
 * a foe's real name) shows up here.
 */

type Point = [number, number]

/** What a tap or drag on the map does while the corner is open (none: tokens move, freely). */
export type CornerTool = 'uncover' | 'cover' | 'reveal' | 'pins'

export const CORNER_TOOLS: Record<CornerTool, { label: string; hint: string; icon: typeof Eye }> = {
  uncover: { label: 'Uncover', hint: 'Tap a room, or drag a circle', icon: Door },
  cover: { label: 'Cover again', hint: 'Tap a room to hide it', icon: SelectionSlash },
  // (tokens and pins apart, so a tap for a hidden foe never brings out a key note standing by it)
  reveal: { label: 'Reveal tokens here', hint: 'Tap a spot: a hidden token there appears', icon: Eye },
  pins: { label: 'Reveal pins here', hint: 'Tap a spot: a hidden pin there appears', icon: MapPin },
}

/** What a reveal tool brings out: tokens only, or pins only. */
export type RevealWhat = 'tokens' | 'pins'

// ---------- the screen's own note, with Undo ----------

export interface MasterNote {
  id: number
  text: string
  undo?: () => unknown
  /** Stays up (its Undo with it) until the next tap on the map, not for NOTE_FOR. */
  stay?: boolean
}

let noteIds = 1

/** The master screen's own note (never the app's: see above), with Undo when given. */
export function useMasterToast() {
  const [note, setNote] = useState<MasterNote>()
  const say = useCallback((text: string, undo?: () => unknown, stay?: boolean) => setNote({ id: noteIds++, text, undo, stay }), [])
  const clear = useCallback(() => setNote(undefined), [])
  /** A tap on the map: a note that stays until then goes. */
  const tapped = useCallback(() => setNote((n) => (n?.stay ? undefined : n)), [])
  return { note, say, clear, tapped }
}

/** How long a note stays: long enough to reach for Undo across the table. */
const NOTE_FOR = 8000

export function MasterToastView({ note, clear }: { note: MasterNote | undefined; clear: () => void }) {
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!note || note.stay) return
    const t = setTimeout(clear, NOTE_FOR)
    return () => clearTimeout(t)
  }, [note, clear])
  return (
    <div className="master-toast-wrap" role="status" aria-live="polite" aria-atomic="true">
      {note && (
        <div key={note.id} className="master-toast">
          <span>{note.text}</span>
          {note.undo && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  await note.undo!()
                } finally {
                  setBusy(false)
                  clear()
                }
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  )
}

// ---------- what the corner's tools do ----------

/**
 * Uncover or Cover again at a spot: the room under a tap (the fog's Room tool, every door counted shut,
 * as on the GM's map), or a circle dragged. Ordinary fog shapes (src/fogAt.ts). The words for a spot that
 * isn't a room never say why (a secret room is just "No room there").
 */
export async function fogHere(map: WorldMap, mode: FogShape['mode'], at: Point, radius?: number): Promise<{ ids: string[] } | { note: string }> {
  if (radius) return { ids: await addFogShapes(map.id, [circleShape(at, radius, mode)]) }
  const found = await roomShapesAt(map, at, mode)
  if (found === 'no-rooms') return { note: 'This map has no rooms to find. Drag a circle instead.' }
  if (found === 'open') return { note: 'The walls don’t close that spot in. Drag a circle instead.' }
  if (found === 'none' || found === 'secret') return { note: 'No room there. Tap on a room’s floor, or drag a circle.' }
  return { ids: await addFogShapes(map.id, found) }
}

const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])

/**
 * What the two reveal tools may bring out: a hidden token or a hidden point pin, and nothing else. Never a
 * region, a road or other line, a realm, a key note on the layer "Hex key", the party marker, a piece of
 * a drawn map, or a pin revealed to one player (`revealedTo`: left wholly alone, that list is the GM's).
 */
export const revealable = (p: Pick<Pin, 'kind' | 'position' | 'visibility' | 'party' | 'pieceId' | 'secretForYou' | 'revealedTo' | 'category'>) =>
  p.kind === 'point' && !!p.position && p.visibility !== 'players' && !p.party && !p.pieceId && !p.secretForYou && !p.revealedTo?.length && p.category !== HEX_KEY_LAYER

/**
 * Of these hidden pins, the ones players would get right now were each shown: the very sum pinsForPlayers
 * makes for a pin with "Players can see this" (src/cloud/liveMap.ts): uncovered by the fog, its day come
 * (as players have it, where it stands today), and in Party's view a foe only while a character sees it
 * (one lent to a player is one of the party's eyes once shown, so it always sees itself), by the rule the
 * write itself goes by (foeSeenBy: one carrying a light on a dark map by the eyes' clear line alone), so
 * this and unticking Hidden on the laptop always give the same answer.
 */
async function wouldShow(map: WorldMap, hidden: Pin[]) {
  const fog = map.fog?.on ? map.fog : undefined
  const world = await db.worlds.get(map.worldId)
  const calendar = world?.calendar
  const loans = world?.gmScreen?.tokenLoans
  const now = nowDay(calendar)
  // (the sight is asked for whether there is anything to look at or not, so a spot with hidden things
  // takes no longer to answer than an empty one)
  const sight = partyView(map) ? await sightNow(map, await db.pins.where({ mapId: map.id }).toArray()).catch(() => null) : undefined
  return hidden.filter((p) => {
    const shown: Pin = { ...p, visibility: 'players' }
    if (!pinRevealed(fog, shown)) return false
    const theirs = playersPin(shown, calendar)
    const q = theirs && pinAt(theirs, calendar, now)
    if (!q || (q !== shown && !pinRevealed(fog, q))) return false
    return sight === undefined || !isFoe(q) || (!!sight && (lentTo(loans, q.id).length > 0 || foeSeenBy(sight, map.fog)(q)))
  })
}

/**
 * Reveal tokens here (`what` 'tokens') or Reveal pins here ('pins'): hidden tokens, or hidden point
 * pins, of the map within `r` of the spot (revealable) come out, but only those players would see there and then. Anything that would stay hidden anyway (under
 * the fog, a foe no character sees in Party's view, a pin whose day hasn't come) is left exactly as it was,
 * so a tap on it changes nothing and reads as a tap on an empty spot: the table can't tell a hidden thing
 * is there. A token goes through the token card's own Hidden box (setTokenHidden), a pin by "Players can
 * see this" (as its own editor does); a pin's page is never revealed by this. Each one written is looked at
 * again as players get the map, and one that didn't come out after all is put back at once. Returns how
 * many appeared, their names as players now get them, and what puts them back.
 */
export async function revealNear(mapId: string, at: Point, r: number, what: RevealWhat = 'tokens') {
  const map = await db.maps.get(mapId)
  if (!map) return { appeared: 0, names: [] as string[], undo: async () => {} }
  const near = (await db.pins.where({ mapId }).toArray()).filter((p) => revealable(p) && !!p.token === (what === 'tokens') && dist(p.position!, at) <= r)
  const coming = await wouldShow(map, near)
  const backs = new Map<string, () => Promise<unknown>>()
  for (const p of coming) {
    if (p.token) {
      backs.set(p.id, await setTokenHidden(map, p, false))
      continue
    }
    const was = p.visibility
    await db.pins.update(p.id, { visibility: 'players' })
    backs.set(p.id, () => db.pins.update(p.id, { visibility: was }))
  }
  // (what players now get, by the names they get: never a hidden page's name)
  const out = backs.size ? new Map((await pinsForPlayers(await db.maps.get(mapId), undefined, undefined, { showNames: (await fightFor(map.worldId, 'table')).showNames })).map((p) => [p.id, p.label])) : new Map<string, string | undefined>()
  // (one that didn't come out after all, the map having changed meanwhile: back as it was, at once)
  for (const [id, back] of [...backs]) {
    if (out.has(id)) continue
    await back()
    backs.delete(id)
  }
  const kept = [...backs.values()]
  return {
    appeared: kept.length,
    names: [...backs.keys()].map((id) => out.get(id)?.trim() || (what === 'tokens' ? 'A token' : 'A pin')),
    undo: async () => {
      for (const b of kept.reverse()) await b()
    },
  }
}

/**
 * The note after a reveal: what appeared, by the names players now get on the map (the table sees them
 * anyway); with none, the very words of an empty spot, whichever button it was.
 */
export function revealWords(names: readonly string[]) {
  if (!names.length) return 'Nothing hidden here.'
  const most = 3
  const named = names.length > most ? [...names.slice(0, most - 1), `${names.length - most + 1} more`] : names
  const list = named.length === 1 ? named[0] : `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}`
  return `${list} appeared.`
}

/** Either reveal answers no sooner than this after the tap, whatever it found, so how long it took says nothing. */
export const REVEAL_ANSWER_AFTER = 700

// ---------- the PIN pad ----------

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9']

/** What is left of the pad's wait: "29" (seconds), or "1:45" past a minute. */
const leftWords = (ms: number) => {
  const s = Math.ceil(ms / 1000)
  return s < 60 ? `${s}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/**
 * The big number pad: dots for each digit typed, Cancel and Delete. With the PIN's length known it tries
 * as soon as that many are typed; every try counts (five wrong in a row and the pad waits 30 seconds, each
 * five more 1, 2 and then 5 minutes, on this device), so a tap-by-tap guess can't go uncounted.
 */
export function PinPad({ world, onRight, onCancel }: { world: World; onRight: () => void; onCancel: () => void }) {
  const kept = world.gmScreen?.masterPin
  const length = pinLength(kept)
  const [digits, setDigits] = useState('')
  const [tries, setTries] = useState<Tries>(() => triesHere(world.id))
  const [now, setNow] = useState(() => Date.now())
  const [checking, setChecking] = useState(false)
  const [note, setNote] = useState('')
  const ref = useDialog(onCancel)
  const left = waitLeft(tries, now)
  const waiting = left > 0
  useEffect(() => {
    if (!waiting) return
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [waiting])
  const check = async (d: string) => {
    setChecking(true)
    const right = await pinMatches(kept, d)
    const t = afterTry(triesHere(world.id), right)
    keepTries(world.id, t)
    setTries(t)
    setNow(Date.now())
    setChecking(false)
    setDigits('')
    if (right) return onRight()
    setNote(t.until ? '' : MOST_WRONG - t.wrong <= 2 ? `That isn’t the PIN. ${MOST_WRONG - t.wrong} more wrong and the pad waits ${waitWords(nextWait(t))}.` : 'That isn’t the PIN.')
  }
  const press = (k: string) => {
    if (waiting || checking) return
    const d = (digits + k).slice(0, PIN_LONGEST)
    setDigits(d)
    setNote('')
    if (length ? d.length === length : d.length === PIN_LONGEST) void check(d)
  }
  const back = () => !checking && setDigits((d) => d.slice(0, -1))
  const onKey = (e: KeyboardEvent) => {
    if (/^[0-9]$/.test(e.key)) press(e.key)
    else if (e.key === 'Backspace') back()
    else if (e.key === 'Enter' && !length && digits.length >= PIN_SHORTEST && !waiting && !checking) void check(digits)
    else return
    e.preventDefault()
  }
  const dots = length ?? Math.max(PIN_SHORTEST, digits.length)
  return (
    <div className="modal-backdrop master-pin-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="master-pin-pad" role="dialog" aria-modal="true" aria-label="GM corner: your PIN" ref={ref} tabIndex={-1} onKeyDown={onKey}>
        <h2>
          <Ico as={LockSimple} /> GM corner
        </h2>
        <p className="master-pin-why">Your PIN, so only you can reach this at the table.</p>
        <div className="master-pin-dots" role="img" aria-label={`${digits.length} digit${digits.length === 1 ? '' : 's'} typed`}>
          {Array.from({ length: dots }, (_, i) => (
            <span key={i} className={i < digits.length ? 'on' : ''} />
          ))}
        </div>
        <p className="master-pin-note" role="status">
          {waiting ? `${(tries.waits ?? 1) > 1 ? 'Five more wrong tries' : 'Five wrong tries in a row'}. The pad waits ${waitWords(waitFor(tries.waits ?? 1))}: ${leftWords(left)} left.` : note}
        </p>
        <div className="master-pin-keys">
          {KEYS.map((k) => (
            <button key={k} type="button" onClick={() => press(k)} disabled={waiting || checking}>
              {k}
            </button>
          ))}
          <button type="button" className="word" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" onClick={() => press('0')} disabled={waiting || checking}>
            0
          </button>
          <button type="button" className="word" onClick={back} disabled={!digits || checking}>
            Delete
          </button>
        </div>
        {!length && (
          <button type="button" className="primary master-pin-open" disabled={digits.length < PIN_SHORTEST || waiting || checking} onClick={() => void check(digits)}>
            Open
          </button>
        )}
      </div>
    </div>
  )
}

// ---------- the corner itself ----------

export type CornerSpot = 'bottom-right' | 'bottom-left'

/**
 * The round "GM" button and, once the PIN is right, the panel. `map` is the map shown (none: the ordinary
 * table screen, where the map's own tools aren't offered). `fight`: players are told of a fight, so Next
 * turn is offered; `turn` says whose turn it is in the words players are told it ("Now Wren, then Enemy 1";
 * none when the turn order names nobody, as in the turn of a foe players can't see).
 */
export function GmCorner({
  world,
  spot,
  open,
  onOpen,
  onLock,
  tool,
  setTool,
  map,
  fight,
  turn,
  onNext,
  hold,
  onHold,
  onLeave,
  more,
  folded,
  setFolded,
  note,
  clearNote,
}: {
  world: World
  spot: CornerSpot
  open: boolean
  onOpen: () => void
  onLock: () => void
  tool: CornerTool | undefined
  setTool: (t: CornerTool | undefined) => void
  map: WorldMap | undefined
  fight: boolean
  turn: string | undefined
  onNext: () => void
  hold: boolean
  onHold: (on: boolean) => void
  onLeave: () => void
  /** Over the button (the full-screen button, on the ordinary table screen). */
  more?: ReactNode
  /** The panel folded away while the corner stays open (the GM button brings it back). */
  folded: boolean
  setFolded: (f: boolean) => void
  /** The screen's own note (MasterToast), shown by the corner, clear of its panel. */
  note: MasterNote | undefined
  clearNote: () => void
}) {
  const [asking, setAsking] = useState(false)
  const [noPin, setNoPin] = useState(false)
  const pinSet = hasPin(world.gmScreen?.masterPin)
  useEffect(() => {
    if (!noPin) return
    const t = setTimeout(() => setNoPin(false), 6000)
    return () => clearTimeout(t)
  }, [noPin])
  const press = () => {
    if (open) {
      // (a tool in use is put down; else the panel folds away or comes back)
      if (tool) return setTool(undefined)
      return setFolded(!folded)
    }
    if (!pinSet) return setNoPin(true)
    setAsking(true)
  }
  const fogOn = !!map?.fog?.on
  const fogWhy = 'The fog is off on this map: switch it on from your own map first.'
  const panel = open && !tool && !folded
  return (
    <div className={`gm-corner at-${spot} ${open ? 'open' : ''} ${panel ? 'with-panel' : ''} ${open && tool ? 'with-tool' : ''}`}>
      <MasterToastView note={note} clear={clearNote} />
      {panel && (
        <section className="gm-corner-panel" aria-label="GM corner">
          <header>
            <h2>
              GM corner <Help topic="gmCorner" />
            </h2>
            <button type="button" className="gm-corner-lock" onClick={onLock}>
              <Ico as={LockSimple} /> Lock
            </button>
          </header>
          {map && (
            <>
              {(['uncover', 'cover'] as const).map((t) => {
                const off = !fogOn
                return (
                  <button key={t} type="button" className="gm-corner-row" disabled={off} title={off ? fogWhy : undefined} onClick={() => setTool(t)}>
                    <Ico as={CORNER_TOOLS[t].icon} />
                    <span>
                      <strong>{CORNER_TOOLS[t].label}</strong>
                      <small>{off ? 'The fog is off on this map.' : CORNER_TOOLS[t].hint}</small>
                    </span>
                  </button>
                )
              })}
              {/* (the two reveals side by side, their hints in the bar once picked, so the panel is no taller) */}
              <div className="gm-corner-pair">
                {(['reveal', 'pins'] as const).map((t) => (
                  <button key={t} type="button" className="gm-corner-row" title={CORNER_TOOLS[t].hint} onClick={() => setTool(t)}>
                    <Ico as={CORNER_TOOLS[t].icon} />
                    <span>
                      <strong>{CORNER_TOOLS[t].label}</strong>
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
          <button type="button" role="switch" aria-checked={hold} className={`gm-corner-row gm-corner-switch ${hold ? 'on' : ''}`} onClick={() => onHold(!hold)}>
            <Ico as={Pause} />
            <span>
              <strong>Hold still</strong>
              <small>Freeze the players’ tokens</small>
            </span>
            <span className="gm-corner-pill">{hold ? 'On' : 'Off'}</span>
          </button>
          {fight && (
            <button type="button" className="gm-corner-row" onClick={onNext}>
              <Ico as={CaretRight} />
              <span>
                <strong>Next turn</strong>
                {turn && <small>{turn}</small>}
              </span>
            </button>
          )}
          <button type="button" className="gm-corner-row" onClick={onLeave}>
            <Ico as={SignOut} />
            <span>
              <strong>Leave the table screen</strong>
              <small>Back to your own app, at the Desk</small>
            </span>
          </button>
        </section>
      )}
      {open && tool && (
        <div className="gm-corner-tool" role="status">
          <Ico as={CORNER_TOOLS[tool].icon} />
          <span>
            <strong>{CORNER_TOOLS[tool].label}</strong>
            <small>{CORNER_TOOLS[tool].hint}</small>
          </span>
          <button type="button" onClick={() => setTool(undefined)}>
            Done
          </button>
        </div>
      )}
      {noPin && !pinSet && (
        <p className="gm-corner-nopin" role="status">
          Set a PIN to open the GM corner: World settings › Features › Table screen with touch
          {/* In the app's one window this screen has no tab or window to close (src/appShell.ts). */}
          {inApp() && !inTableWindow() && <button type="button" onClick={onLeave}>Leave the table screen</button>}
          <button type="button" className="ghost" aria-label="Close" onClick={() => setNoPin(false)}>
            <Ico as={X} />
          </button>
        </p>
      )}
      <div className="gm-corner-buttons">
        {more}
        <button
          type="button"
          className="gm-corner-button"
          aria-label={open ? (panel ? 'GM corner: fold the panel away' : 'GM corner: show the panel') : pinSet ? 'GM corner (asks for your PIN)' : 'GM corner (set a PIN in World settings first)'}
          aria-expanded={open ? panel : undefined}
          title={open ? 'The GM corner is open until you press Lock' : pinSet ? 'GM corner: asks for your PIN' : 'Set a PIN in World settings to open the GM corner'}
          onClick={press}
        >
          <Ico as={open ? LockSimpleOpen : LockSimple} />
          <span>GM</span>
        </button>
      </div>
      {asking && (
        <PinPad
          world={world}
          onCancel={() => setAsking(false)}
          onRight={() => {
            setAsking(false)
            // (opened again: the whole panel)
            setFolded(false)
            onOpen()
          }}
        />
      )}
    </div>
  )
}
