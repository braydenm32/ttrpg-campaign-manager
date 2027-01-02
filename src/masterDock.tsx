import { ArrowCounterClockwise, ArrowsOutCardinal, Crosshair, DotsSixVertical, PencilSimple, Ruler as RulerIcon, Shapes } from '@phosphor-icons/react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Help } from './help'
import { Ico } from './icons'

/**
 * The master screen's dock (src/masterScreen.tsx): big buttons for everyone at the table, Move, Ruler,
 * Draw, Ping, Shapes and Undo, in a rounded bar. Its grip drags it to any of the four edges of the
 * screen (a tap on the grip, or Enter, moves it round to the next one), and where it stands is kept on
 * this device. Labels stay upright at every edge; along a side it stands as a column. The tool's own
 * choices (pens, shapes) sit beside it, on the side towards the middle of the screen.
 */

export type DockTool = 'move' | 'ruler' | 'draw' | 'ping' | 'shapes'
export type DockEdge = 'bottom' | 'top' | 'left' | 'right'
export const DOCK_EDGES: readonly DockEdge[] = ['bottom', 'right', 'top', 'left']

const EDGE_KEY = 'atlas.masterDock'

/** Where the dock stands on this device (at the foot until moved). */
export function dockEdgeHere(): DockEdge {
  try {
    const v = localStorage.getItem(EDGE_KEY)
    return DOCK_EDGES.includes(v as DockEdge) ? (v as DockEdge) : 'bottom'
  } catch {
    return 'bottom'
  }
}

export function useDockEdge(): [DockEdge, (e: DockEdge) => void] {
  const [edge, setEdge] = useState<DockEdge>(dockEdgeHere)
  return [
    edge,
    (e) => {
      setEdge(e)
      try {
        localStorage.setItem(EDGE_KEY, e)
      } catch {
        // Storage blocked: it lasts until the page reloads.
      }
    },
  ]
}

/** The edge nearest a point on the screen. */
export function nearestEdge(x: number, y: number, w: number, h: number): DockEdge {
  const d: [DockEdge, number][] = [
    ['top', y],
    ['bottom', h - y],
    ['left', x],
    ['right', w - x],
  ]
  return d.reduce((a, b) => (b[1] < a[1] ? b : a))[0]
}

/** Where the GM button goes: the bottom right corner, unless the dock is along the right side (then the bottom left). */
export const lockCorner = (edge: DockEdge): 'bottom-left' | 'bottom-right' => (edge === 'right' ? 'bottom-left' : 'bottom-right')

/** Where the card saying whose turn it is goes: the top left, out of the dock's way. */
export const cardCorner = (edge: DockEdge) => (edge === 'top' ? 'bottom-left' : edge === 'left' ? 'top-right' : 'top-left')

const TOOLS: { tool: DockTool; label: string; icon: typeof Shapes; title: string }[] = [
  { tool: 'move', label: 'Move', icon: ArrowsOutCardinal, title: 'Drag any token you can see, and drag the map to look about' },
  { tool: 'ruler', label: 'Ruler', icon: RulerIcon, title: 'Press and drag to measure how far' },
  { tool: 'draw', label: 'Draw', icon: PencilSimple, title: 'Draw on the map for everyone looking at it' },
  { tool: 'ping', label: 'Ping', icon: Crosshair, title: 'Tap the map to point at a spot for everyone' },
  { tool: 'shapes', label: 'Shapes', icon: Shapes, title: 'Put a spell’s shape on the map' },
]

export function MasterDock({
  edge,
  setEdge,
  tool,
  setTool,
  off,
  canUndo,
  onUndo,
  undoTitle,
  options,
  note,
  onOff,
}: {
  edge: DockEdge
  setEdge: (e: DockEdge) => void
  tool: DockTool
  setTool: (t: DockTool) => void
  /** Tools that can't be used now, each with why (Draw and Ruler while "Players can draw" is off; Shapes on a map with no scale in feet). */
  off: Partial<Record<DockTool, string>>
  canUndo: boolean
  onUndo: () => void
  undoTitle: string
  /** The tool's own choices, beside the dock. */
  options?: ReactNode
  /** A short note beside the dock (why a move stopped), over the choices. */
  note?: ReactNode
  /** A tool that is off was tapped: says why (a touchscreen shows no tooltip). */
  onOff: (why: string) => void
}) {
  // The grip: dragged, the edge nearest the finger is lit, and the dock goes there when it is let go.
  const [aim, setAim] = useState<DockEdge>()
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean }>(undefined)
  // A drag ends in a click too: that one click doesn't move the dock round.
  const dragged = useRef(false)
  useEffect(() => {
    if (!aim) return
    const up = () => setAim(undefined)
    window.addEventListener('blur', up)
    return () => window.removeEventListener('blur', up)
  }, [aim])
  const next = () => setEdge(DOCK_EDGES[(DOCK_EDGES.indexOf(edge) + 1) % DOCK_EDGES.length])
  return (
    <>
      {aim && <div className={`master-dock-aim edge-${aim}`} aria-hidden="true" />}
      <div className={`master-dock-wrap edge-${edge}`}>
        <nav className="master-dock" aria-label="Table tools">
          <button
            type="button"
            className="master-dock-grip"
            aria-label={`Move the bar of buttons (now along the ${edge === 'bottom' ? 'foot' : edge} of the screen)`}
            title="Drag to another edge of the screen (or tap to move it round)"
            onPointerDown={(e) => {
              dragged.current = false
              drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false }
              try {
                e.currentTarget.setPointerCapture(e.pointerId)
              } catch {
                // (a pointer that is already gone)
              }
            }}
            onPointerMove={(e) => {
              const d = drag.current
              if (!d || d.id !== e.pointerId) return
              if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 12) return
              d.moved = true
              setAim(nearestEdge(e.clientX, e.clientY, window.innerWidth, window.innerHeight))
            }}
            onPointerUp={(e) => {
              const d = drag.current
              drag.current = undefined
              if (!d || d.id !== e.pointerId || !d.moved) return
              dragged.current = true
              setAim(undefined)
              setEdge(nearestEdge(e.clientX, e.clientY, window.innerWidth, window.innerHeight))
            }}
            onPointerCancel={() => {
              drag.current = undefined
              setAim(undefined)
            }}
            onClick={() => {
              // Only a tap, or Enter, moves it round.
              if (dragged.current) {
                dragged.current = false
                return
              }
              next()
            }}
          >
            <Ico as={DotsSixVertical} />
          </button>
          {TOOLS.map((t) => (
            <button
              key={t.tool}
              type="button"
              className={`master-dock-button ${tool === t.tool ? 'on' : ''} ${off[t.tool] ? 'off' : ''}`}
              aria-pressed={tool === t.tool}
              // (not disabled: a tap on it says why it is off)
              aria-disabled={off[t.tool] ? true : undefined}
              title={off[t.tool] ?? t.title}
              onClick={() => {
                const why = off[t.tool]
                if (why) onOff(why)
                else setTool(t.tool)
              }}
            >
              <Ico as={t.icon} />
              <span>{t.label}</span>
            </button>
          ))}
          <button type="button" className="master-dock-button" disabled={!canUndo} title={undoTitle} onClick={onUndo}>
            <Ico as={ArrowCounterClockwise} />
            <span>Undo</span>
          </button>
          <span className="master-dock-help help-keep">
            <Help topic="masterScreen" keep />
          </span>
        </nav>
        {(options || note) && (
          <div className="master-dock-beside">
            {note}
            {options && (
              <div className="master-dock-options" role="group" aria-label={`${TOOLS.find((t) => t.tool === tool)?.label ?? ''} choices`}>
                {options}
              </div>
            )}
          </div>
        )}
      </div>
    </>
  )
}
