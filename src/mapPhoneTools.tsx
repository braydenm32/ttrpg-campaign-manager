import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { DotsThreeOutline } from '@phosphor-icons/react'
import { Ico } from './icons'
import { Help } from './help'
import { toast } from './undo'
import { canPrint } from './appKind'
import { PrintElsewhere } from './printButton'
export { useNarrow } from './narrow'
import './mapPhoneTools.css'
import './mapSideways.css'

/**
 * The map's tools on a phone (src/pages/MapView.tsx; a laptop has its toolbar, Build | Play, src/mapToolbar.tsx):
 *
 *  - a bar of five tools along the foot of the map, in thumb reach, and “All tools” for the rest,
 *    in a sheet of tiles in three groups (At the table, Mark the map, This map);
 *  - holding a tile (or “Change the bar”, then a tap) puts it on the bar or takes it off. Which five
 *    is a choice of this device (never in the world);
 *  - a player has five tools at most, so theirs are all on the bar and there is no “All tools” (the
 *    owner's question 29: it opened a sheet with the same four);
 *  - the tool picked puts its options in one sheet over the foot of the map, half open, with a handle
 *    to drag it taller or fold it down to one line, so the map stays in view.
 */

/** One tool, as the bar and the All tools sheet show it. */
export interface MapTool {
  /** Kept in the device's choice of bar, so it never changes. */
  id: string
  label: string
  icon: ReactNode
  group: 'table' | 'mark' | 'map'
  /** Picked or showing now. */
  on?: boolean
  run?: () => void
  /** A link instead of a button (a player's Print, Edit map). */
  to?: string
  /** A button of its own (Show this map (live)), drawn in place of the tile's. */
  node?: ReactNode
  title?: string
}

const GROUPS: { id: MapTool['group']; label: string }[] = [
  { id: 'table', label: 'At the table' },
  { id: 'mark', label: 'Mark the map' },
  { id: 'map', label: 'This map' },
]

/** How many tools the bar holds (the sixth place is All tools). */
const BAR_SIZE = 5
/** The bar until it is changed: the first five of these this map has. */
const FIRST_BAR = ['select', 'tokens', 'measure', 'pin', 'see', 'ping', 'trip', 'print']

// ---------- Which tools are on the bar: this device's own choice ----------

const BAR_KEY = 'codex.mapBar.gm'
const BAR_EVENT = 'codex-map-bar'
/** Tools gone into another (the owner's 12b: Fog and Light into What players see; question 29: Export into Export or print): a bar that had one has the new one in its place. */
const BECAME: Record<string, string> = { fog: 'see', light: 'see', export: 'print' }

function readBar(): string[] | undefined {
  try {
    const raw = localStorage.getItem(BAR_KEY)
    if (!raw) return undefined
    const ids = JSON.parse(raw)
    if (!Array.isArray(ids)) return undefined
    const now = ids.filter((x): x is string => typeof x === 'string').map((id) => BECAME[id] ?? id)
    return now.filter((id, i) => now.indexOf(id) === i).slice(0, BAR_SIZE)
  } catch {
    return undefined
  }
}

/** The tools on the bar, in order: the device's choice (those this map has), or the first five. */
function barOf(tools: MapTool[], chosen = readBar()): MapTool[] {
  const byId = new Map(tools.map((t) => [t.id, t]))
  const ids = chosen ?? FIRST_BAR
  return ids.map((id) => byId.get(id)).filter((t): t is MapTool => !!t).slice(0, BAR_SIZE)
}

/**
 * The bar's tools and a way to put one on or take it off. Putting one on a full bar takes the last
 * one's place. Every bar on the device hears the change (the dock and the sheet are two of them).
 */
export function useMapBar(tools: MapTool[]) {
  const [chosen, setChosen] = useState(readBar)
  useEffect(() => {
    const again = () => setChosen(readBar())
    again()
    window.addEventListener(BAR_EVENT, again)
    window.addEventListener('storage', again)
    return () => {
      window.removeEventListener(BAR_EVENT, again)
      window.removeEventListener('storage', again)
    }
  }, [])
  const bar = barOf(tools, chosen)
  const toggle = useCallback(
    (tool: MapTool) => {
      // (start from what the device has: tools this map lacks stay on the bar for the maps that have them)
      const now = readBar() ?? barOf(tools, undefined).map((t) => t.id)
      let next: string[]
      if (now.includes(tool.id)) next = now.filter((id) => id !== tool.id)
      else {
        // a full bar of tools this map has: the new one takes the last one's place
        const here = now.filter((id) => tools.some((t) => t.id === id))
        const keep = here.length >= BAR_SIZE ? now.filter((id) => id !== here[here.length - 1]) : now
        next = [...keep, tool.id].slice(-BAR_SIZE * 2)
      }
      try {
        localStorage.setItem(BAR_KEY, JSON.stringify(next))
      } catch {
        // storage blocked: the bar stays as it was
      }
      window.dispatchEvent(new Event(BAR_EVENT))
      toast(next.includes(tool.id) ? `${tool.label} is on the bar now.` : `${tool.label} is off the bar.`)
    },
    [tools],
  )
  const reset = useCallback(() => {
    try {
      localStorage.removeItem(BAR_KEY)
    } catch {
      // storage blocked
    }
    window.dispatchEvent(new Event(BAR_EVENT))
  }, [])
  return { bar, toggle, reset, changed: !!chosen }
}

// ---------- A tile: a tap runs it, a hold puts it on the bar or takes it off ----------

const HOLD_MS = 500

function useHold(onHold: (() => void) | undefined) {
  const timer = useRef<number>(undefined)
  const start = useRef<[number, number]>(undefined)
  const held = useRef(false)
  const stop = () => {
    window.clearTimeout(timer.current)
    timer.current = undefined
  }
  useEffect(() => stop, [])
  /** Whether the press that ends in this click was a hold (and forget it). */
  const wasHeld = () => {
    const was = held.current
    held.current = false
    return was
  }
  if (!onHold) return { wasHeld }
  return {
    wasHeld,
    onPointerDown: (e: ReactPointerEvent) => {
      held.current = false
      start.current = [e.clientX, e.clientY]
      stop()
      timer.current = window.setTimeout(() => {
        held.current = true
        timer.current = undefined
        onHold()
      }, HOLD_MS)
    },
    onPointerMove: (e: ReactPointerEvent) => {
      if (start.current && Math.hypot(e.clientX - start.current[0], e.clientY - start.current[1]) > 10) stop()
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onPointerLeave: stop,
    // (a long press on a phone opens the browser's own menu otherwise)
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  }
}

function Tile({ tool, onRan, onHold, picking, onBar }: { tool: MapTool; onRan?: () => void; onHold?: () => void; picking?: boolean; onBar?: boolean }) {
  const { wasHeld, ...hold } = useHold(onHold)
  const inner = (
    <>
      {tool.icon}
      <span className="tool-word">{tool.label}</span>
    </>
  )
  const cls = `map-tool${tool.on ? ' on' : ''}${picking && onBar ? ' on-bar' : ''}`
  return (
    <span
      className={`map-tool-cell${tool.node ? ' own' : ''}${picking ? ' picking' : ''}${picking && onBar ? ' on-bar' : ''}`}
      {...hold}
      onClickCapture={(e) => {
        // a hold has done its work already; in “Change the bar” a tap puts it on or takes it off
        const held = wasHeld()
        if (held || picking) {
          e.preventDefault()
          e.stopPropagation()
          if (picking && !held) onHold?.()
        }
      }}
    >
      {tool.node && !picking ? (
        tool.node
      ) : tool.to && !picking ? (
        <Link className={`button ${cls}`} to={tool.to} title={tool.title} onClick={onRan}>
          {inner}
        </Link>
      ) : (
        <button type="button" className={cls} aria-pressed={picking ? !!onBar : tool.run ? !!tool.on : undefined} title={tool.title} onClick={
            picking
              ? undefined
              : () => {
                  // (the tool first, then the sheet closes; Show this map (live) keeps it up, as its question about a name waits in it)
                  tool.run?.()
                  onRan?.()
                }
          }
        >
          {inner}
        </button>
      )}
    </span>
  )
}

/** The bar along the foot of the map: a player's few tools, or the GM's five and All tools (holding one takes it off the bar). */
export function MapDock({ bar, all }: { bar: MapTool[]; all?: { open: boolean; onAll: () => void; onPicked: () => void; toggle: (t: MapTool) => void } }) {
  if (!all)
    return (
      <nav className="map-dock" aria-label="Map tools">
        {bar.map((t) => (
          <Tile key={t.id} tool={t} />
        ))}
      </nav>
    )
  return (
    <nav className="map-dock" aria-label="Map tools">
      {bar.map((t) => (
        <Tile key={t.id} tool={t} onRan={all.onPicked} onHold={() => all.toggle(t)} />
      ))}
      <span className="map-tool-cell">
        <button type="button" className={`map-tool${all.open ? ' on' : ''}`} aria-expanded={all.open} onClick={all.onAll}>
          <Ico as={DotsThreeOutline} />
          <span className="tool-word">All tools</span>
        </button>
      </span>
    </nav>
  )
}

/** Every tool this map has, in three groups. A tap runs one and closes the sheet; a hold changes the bar. */
export function AllToolsSheet({
  tools,
  bar,
  toggle,
  reset,
  changed,
  onClose,
  help,
  building,
}: {
  /** A worldbuilding world: marking the map comes first, and the first group is called what it is there (17i). */
  building?: boolean
  tools: MapTool[]
  bar: MapTool[]
  toggle: (t: MapTool) => void
  reset: () => void
  changed: boolean
  onClose: () => void
  help: ReactNode
}) {
  const [picking, setPicking] = useState(false)
  const onBar = new Set(bar.map((t) => t.id))
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])
  return (
    <>
      <div className="map-sheet-shade" onClick={onClose} aria-hidden />
      <section className="map-all-tools" role="dialog" aria-label="All map tools">
        <header className="map-sheet-head">
          <h2>All map tools</h2> {help}
          <button type="button" className="ghost map-sheet-x" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        <p className="muted small map-all-hint">
          {picking ? 'Tap a tool to put it on the bar or take it off.' : 'Hold a tool to put it on the map’s bar, or take it off.'}{' '}
          <Help topic="mapToolBar" keep />
        </p>
        {(building ? [GROUPS[1], GROUPS[2], { ...GROUPS[0], label: 'Measure and show' }] : GROUPS).map((g) => {
          const here = tools.filter((t) => t.group === g.id)
          if (!here.length) return null
          return (
            <div key={g.id} className="map-tool-group">
              <h3>{g.label}</h3>
              <div className="map-tool-grid">
                {here.map((t) => (
                  <Tile key={t.id} tool={t} onRan={onClose} onHold={() => toggle(t)} picking={picking} onBar={onBar.has(t.id)} />
                ))}
              </div>
            </div>
          )
        })}
        {!canPrint() && (
          <p className="muted small map-all-hint">
            <PrintElsewhere />
          </p>
        )}
        <div className="row wrap map-all-foot">
          <button type="button" className={`small${picking ? ' primary' : ''}`} aria-pressed={picking} onClick={() => setPicking(!picking)}>
            {picking ? 'Done' : 'Change the bar'}
          </button>
          {changed && (
            <button type="button" className="small ghost" onClick={reset}>
              Put back the usual tools
            </button>
          )}
        </div>
      </section>
    </>
  )
}

/** How open a tool's sheet is: one line, half the map, or most of it. */
type Stop = 'folded' | 'half' | 'tall'
const STOPS: Record<Exclude<Stop, 'folded'>, number> = { half: 0.46, tall: 0.86 }

/**
 * A tool's options over the foot of the map: its name, a handle to drag (or tap to fold), and ×.
 * It opens half way whenever another tool is picked.
 */
export function ToolSheet({ title, icon, help, onClose, toolKey, children }: { title: string; icon?: ReactNode; /** The tool's “?”, beside its name. */ help?: ReactNode; onClose: () => void; toolKey: string; children: ReactNode }) {
  const [stop, setStop] = useState<Stop>('half')
  const [dragH, setDragH] = useState<number>()
  const [lastKey, setLastKey] = useState(toolKey)
  if (lastKey !== toolKey) {
    setLastKey(toolKey)
    setStop('half')
  }
  const box = useRef<HTMLElement>(null)
  const drag = useRef<{ y: number; h: number; moved: boolean }>(undefined)
  const room = () => box.current?.parentElement?.clientHeight ?? 600
  const down = (e: ReactPointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('button:not(.map-sheet-grip)')) return
    drag.current = { y: e.clientY, h: box.current?.offsetHeight ?? 0, moved: false }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  const move = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current
    if (!d) return
    const dy = d.y - e.clientY
    if (Math.abs(dy) > 6) d.moved = true
    if (d.moved) setDragH(Math.max(56, Math.min(room() * STOPS.tall, d.h + dy)))
  }
  const up = () => {
    const d = drag.current
    drag.current = undefined
    if (!d) return
    if (!d.moved) {
      // a tap on the handle folds it, or opens it again
      setStop((s) => (s === 'folded' ? 'half' : 'folded'))
    } else {
      const h = (dragH ?? d.h) / room()
      setStop(h < 0.2 ? 'folded' : h < (STOPS.half + STOPS.tall) / 2 ? 'half' : 'tall')
    }
    setDragH(undefined)
  }
  // (half way is at most half the map: a short bar like Fog's takes only its own height)
  const size = dragH != null ? { height: `${dragH}px` } : stop === 'tall' ? { height: `${STOPS.tall * 100}%` } : stop === 'half' ? { maxHeight: `${STOPS.half * 100}%` } : undefined
  return (
    <section ref={box} className={`map-tool-sheet ${stop}${dragH != null ? ' dragging' : ''}`} style={size} aria-label={title}>
      <header className="map-sheet-head grip" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <button
          type="button"
          className="map-sheet-grip"
          aria-expanded={stop !== 'folded'}
          aria-label={stop === 'folded' ? `Open ${title}’s options` : `Fold ${title}’s options down`}
          onClick={(e) => e.preventDefault()}
        >
          {icon} <strong>{title}</strong>
        </button>
        {/* (its own taps: they don't take hold of the sheet) */}
        {help && (
          <span className="help-keep map-sheet-help" onPointerDown={(e) => e.stopPropagation()}>
            {help}
          </span>
        )}
        <button type="button" className="ghost map-sheet-x" onClick={onClose} aria-label={`Put ${title} away`}>
          ×
        </button>
      </header>
      <div className="map-sheet-body">{children}</div>
    </section>
  )
}
