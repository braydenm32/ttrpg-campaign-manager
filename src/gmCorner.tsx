import { CaretRight, Door, Eye, LockSimple, LockSimpleOpen, Pause, SelectionSlash, SignOut, X } from '@phosphor-icons/react'
import { useCallback, useEffect, useState, type KeyboardEvent, type ReactNode } from 'react'
import { pinsForPlayers } from './cloud/liveMap'
import { useDialog } from './components'
import { db, type FogShape, type Pin, type World, type WorldMap } from './db'
import { circleShape } from './fog'
import { addFogShapes, roomShapesAt } from './fogAt'
import { Help } from './help'
import { Ico } from './icons'
import { afterTry, hasPin, keepTries, MOST_WRONG, PIN_LONGEST, PIN_SHORTEST, pinLength, pinMatches, triesHere, waitLeft, type Tries } from './masterPin'
import { setTokenHidden } from './partySight'

/**
 * The GM corner of the master screen (src/masterScreen.tsx): a round "GM" button in a corner that asks
 * for the PIN (src/masterPin.ts) on a big number pad, and, with the right PIN, a panel that stays open
 * until Lock: Uncover, Cover again, Reveal what's here, Hold still, Next turn, Leave the master screen.
 * Everything here writes as the GM's own app does (the fog's shapes, a pin's or token's visibility, the
 * GM's switches, the fight on the Lectern), and nothing GM-only is ever drawn: no list of hidden things,
 * no names but the ones players are told, only counts. Its notes are its own (MasterToast): the app's
 * usual note isn't on this page, so nothing written for the GM's own screen (a condition running out on
 * a foe's real name) shows up here.
 */

type Point = [number, number]

/** What a tap or drag on the map does while the corner is open (none: tokens move, freely). */
export type CornerTool = 'uncover' | 'cover' | 'reveal'

export const CORNER_TOOLS: Record<CornerTool, { label: string; hint: string; icon: typeof Eye }> = {
  uncover: { label: 'Uncover', hint: 'Tap a room, or drag a circle', icon: Door },
  cover: { label: 'Cover again', hint: 'Tap a room to hide it', icon: SelectionSlash },
  reveal: { label: 'Reveal what’s here', hint: 'Tap a spot: anything hidden there appears', icon: Eye },
}

// ---------- the screen's own note, with Undo ----------

export interface MasterNote {
  id: number
  text: string
  undo?: () => unknown
}

let noteIds = 1

/** The master screen's own note (never the app's: see above), with Undo when given. */
export function useMasterToast() {
  const [note, setNote] = useState<MasterNote>()
  const say = useCallback((text: string, undo?: () => unknown) => setNote({ id: noteIds++, text, undo }), [])
  const clear = useCallback(() => setNote(undefined), [])
  return { note, say, clear }
}

/** How long a note stays: long enough to reach for Undo across the table. */
const NOTE_FOR = 8000

export function MasterToastView({ note, clear }: { note: MasterNote | undefined; clear: () => void }) {
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!note) return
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

/** How far a point is from a line between two others. */
function toSegment(p: Point, a: Point, b: Point) {
  const dy = b[0] - a[0]
  const dx = b[1] - a[1]
  const len = dy * dy + dx * dx
  const t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dy + (p[1] - a[1]) * dx) / len)) : 0
  return dist(p, [a[0] + t * dy, a[1] + t * dx])
}

/** Whether a point is inside an outline. */
function inside(p: Point, pts: readonly Point[]) {
  let yes = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [yi, xi] = pts[i]
    const [yj, xj] = pts[j]
    if (yi > p[0] !== yj > p[0] && p[1] < ((xj - xi) * (p[0] - yi)) / (yj - yi) + xi) yes = !yes
  }
  return yes
}

/** Whether a pin is within `r` of a spot: a point by its spot, a region when the spot is inside it or near its edge, a line near any part of it. */
export function pinNear(p: Pick<Pin, 'kind' | 'position' | 'points'>, at: Point, r: number) {
  if (p.position && dist(p.position, at) <= r) return true
  const pts = p.points
  if (!pts?.length || p.kind === 'point') return false
  if (p.kind === 'region' && pts.length >= 3 && inside(at, pts)) return true
  const ring = p.kind === 'region' ? [...pts, pts[0]] : pts
  return ring.some((q, i) => (i ? toSegment(at, ring[i - 1], q) : dist(q, at)) <= r)
}

/**
 * Reveal what's here: every hidden token and pin of the map within `r` of the spot comes out. A token
 * through the token card's own Hidden box (setTokenHidden: in Party's view a foe no character sees stays
 * out of sight until one does), a pin by "Players can see this" (as its own editor does). A pin's page is
 * never revealed by this, nor a piece of a drawn map. Returns how many were hidden there, how many
 * players see now, and what puts them all back.
 */
export async function revealNear(mapId: string, at: Point, r: number) {
  const map = await db.maps.get(mapId)
  if (!map) return { found: 0, appeared: 0, undo: async () => {} }
  const hidden = (await db.pins.where({ mapId }).toArray()).filter((p) => p.visibility !== 'players' && !p.pieceId && !p.secretForYou && pinNear(p, at, r))
  const backs: (() => Promise<unknown>)[] = []
  for (const p of hidden) {
    if (p.token) {
      backs.push(await setTokenHidden(map, p, false))
      continue
    }
    const was = { visibility: p.visibility, revealedTo: p.revealedTo }
    await db.pins.update(p.id, { visibility: 'players', revealedTo: undefined })
    backs.push(() => db.pins.update(p.id, was))
  }
  const ids = new Set(hidden.map((p) => p.id))
  const appeared = hidden.length ? (await pinsForPlayers(await db.maps.get(mapId))).filter((p) => ids.has(p.id)).length : 0
  return {
    found: hidden.length,
    appeared,
    undo: async () => {
      for (const b of backs.reverse()) await b()
    },
  }
}

/** The note after Reveal what's here: how many appeared, never what. */
export function revealWords(found: number, appeared: number) {
  if (!found) return 'Nothing hidden here.'
  if (!appeared) return 'Nothing appeared.'
  return appeared === 1 ? '1 thing appeared.' : `${appeared} things appeared.`
}

// ---------- the PIN pad ----------

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9']

/**
 * The big number pad: dots for each digit typed, Cancel and Delete. With the PIN's length known it tries
 * as soon as that many are typed; every try counts (five wrong in a row and the pad waits 30 seconds, on
 * this device), so a tap-by-tap guess can't go uncounted.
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
    setNote(t.until ? '' : MOST_WRONG - t.wrong <= 2 ? `That isn’t the PIN. ${MOST_WRONG - t.wrong} more wrong and the pad waits 30 seconds.` : 'That isn’t the PIN.')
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
          {waiting ? `Five wrong tries in a row. The pad waits 30 seconds: ${Math.ceil(left / 1000)} left.` : note}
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
 * table screen, where the map's own tools aren't offered). `turn` is the fight players are told about,
 * in the words they are told it ("Now Wren, then Enemy 1"; none: no such fight, so no Next turn).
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
              {(['uncover', 'cover', 'reveal'] as const).map((t) => {
                const off = t !== 'reveal' && !fogOn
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
          {turn && (
            <button type="button" className="gm-corner-row" onClick={onNext}>
              <Ico as={CaretRight} />
              <span>
                <strong>Next turn</strong>
                <small>{turn}</small>
              </span>
            </button>
          )}
          <button type="button" className="gm-corner-row" onClick={onLeave}>
            <Ico as={SignOut} />
            <span>
              <strong>Leave the master screen</strong>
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
          Set a PIN in World settings to open the GM corner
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
