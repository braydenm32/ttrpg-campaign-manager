/**
 * Map builder extras: the panel for several things picked at once, the world's saved groups of
 * pieces, and a map's own colours. The sums are in src/mapPicks.ts and src/mapDrawing.ts.
 */
import { useState, type ReactNode } from 'react'
import { Help } from './help'
import { forDevice, onTouch } from './onPhone'
import { toast } from './undo'
import { tintOf } from './mapArt/classic'
import { hexColour, LAYERS, MAP_COLOURS, mapColours, type Drawing, type MapColour } from './mapDrawing'
import { GROUP_MOST, GROUPS_MOST, saveGroups, type PieceGroup } from './mapPicks'

/** What shows in place of a piece's own panel while several things are picked. */
export function PickedPanel({ count, shapes, full, onDuplicate, onDelete, onSave, onClose }: {
  /** Everything picked, and how many of those are pieces, lines and labels (rooms and brush strokes can't be copied or saved). */
  count: number
  shapes: number
  /** The world already keeps as many saved groups as it may. */
  full: boolean
  onDuplicate: () => void
  onDelete: () => void
  onSave: (name: string) => void
  onClose: () => void
}) {
  const [name, setName] = useState('')
  const [naming, setNaming] = useState(false)
  return (
    <div className="form picked-panel">
      <header>
        <h2>
          {count} things picked <Help topic="pickSeveral" />
        </h2>
        <button className="ghost" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>
      <p className="muted small">Drag any one of them to move them all.{onTouch() ? '' : ' R turns the pieces, lines and labels together (Shift+R turns them back). Shift+click adds a thing or takes it out.'}</p>
      <div className="row">
        <button onClick={onDuplicate} disabled={!shapes} title="A copy of the pieces, lines and labels, a little to one side (Ctrl+D)">
          Duplicate
        </button>
        <button onClick={() => setNaming(true)} disabled={!shapes || naming || full} title={full ? `A world keeps ${GROUPS_MOST} saved groups: remove one under Select, in Saved groups, to save another` : undefined}>
          Save as a group…
        </button>
      </div>
      {naming && (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            if (!name.trim()) return
            onSave(name)
            setNaming(false)
            setName('')
          }}
        >
          <input
            autoFocus
            aria-label="Name for the group"
            placeholder="A name, such as Market stalls"
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return
              e.stopPropagation()
              setNaming(false)
            }}
          />
          <button className="primary" disabled={!name.trim()}>
            Save
          </button>
          <button type="button" onClick={() => setNaming(false)}>
            Cancel
          </button>
        </form>
      )}
      {shapes < count && <p className="muted small">Rooms and painted strokes move and delete with the rest, but only pieces, lines and labels are copied or saved in a group.</p>}
      {shapes > GROUP_MOST && <p className="muted small">A group keeps the first {GROUP_MOST} things.</p>}
      {full && <p className="muted small">This world already keeps {GROUPS_MOST} saved groups: remove one under Select, in Saved groups, to save another.</p>}
      <button className="danger" onClick={onDelete}>
        Delete all {count}
      </button>
    </div>
  )
}

/** The Select tool's own options: the switch for picking several, and the world's saved groups to drop on the map. */
export function SelectOptions({ worldId, groups, others, several, setSeveral, onPlace, children }: {
  worldId: string
  /** The saved groups made on this kind of map, and how many more were made on other kinds. */
  groups: PieceGroup[]
  others: number
  several: boolean
  setSeveral: (on: boolean) => void
  onPlace: (g: PieceGroup) => void
  /** What else Select offers, above the saved groups. */
  children?: ReactNode
}) {
  const [renaming, setRenaming] = useState<string>()
  const [name, setName] = useState('')
  const remove = async (g: PieceGroup) => {
    await saveGroups(worldId, (list) => list.filter((x) => x.id !== g.id))
    toast(`“${g.name}” is no longer saved. Copies already on maps stay.`, () => saveGroups(worldId, (list) => (list.some((x) => x.id === g.id) ? list : [g, ...list])))
  }
  return (
    <section className="select-options">
      <label className="check">
        <input type="checkbox" checked={several} onChange={(e) => setSeveral(e.target.checked)} /> Pick several <Help topic="pickSeveral" />
      </label>
      <p className="muted small">{several ? forDevice('Click things to add them or take them out. Drag across the map to pick everything in a box.') : onTouch() ? 'Press “Pick several”, then tap things or drag a box round them.' : 'Or hold Shift: click to add a thing, drag to pick everything in a box.'}</p>
      {children}
      <h3>
        Saved groups <Help topic="pieceGroups" />
      </h3>
      {groups.length ? (
        <ul className="plain group-list">
          {groups.map((g) =>
            renaming === g.id ? (
              <li key={g.id}>
                <form
                  className="row"
                  onSubmit={(e) => {
                    e.preventDefault()
                    const next = name.trim().slice(0, 60)
                    if (next) void saveGroups(worldId, (list) => list.map((x) => (x.id === g.id ? { ...x, name: next } : x)))
                    setRenaming(undefined)
                  }}
                >
                  <input
                    autoFocus
                    aria-label="New name for the group"
                    maxLength={60}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== 'Escape') return
                      e.stopPropagation()
                      setRenaming(undefined)
                    }}
                  />
                  <button className="small">Save</button>
                  <button type="button" className="ghost small" onClick={() => setRenaming(undefined)}>
                    Cancel
                  </button>
                </form>
              </li>
            ) : (
              <li key={g.id} className="row">
                <button className="group-place" onClick={() => onPlace(g)} title="Puts a copy in the middle of the view, picked, ready to drag into place">
                  + {g.name} <span className="muted small">({g.shapes.length})</span>
                </button>
                <button
                  className="ghost small"
                  onClick={() => {
                    setRenaming(g.id)
                    setName(g.name)
                  }}
                  aria-label={`Rename ${g.name}`}
                >
                  Rename
                </button>
                <button className="ghost small" onClick={() => void remove(g)} aria-label={`Remove the saved group ${g.name}`}>
                  ×
                </button>
              </li>
            ),
          )}
        </ul>
      ) : (
        <p className="muted small">None yet for this kind of map. Pick several pieces, then “Save as a group…”, to keep a market, a camp or a row of houses to drop onto other maps.</p>
      )}
      {others > 0 && (
        <p className="muted small">
          {others} more saved on other kinds of map (a town’s pieces are far too small for a battle map, so each group shows on the kind of map it was made on).
        </p>
      )}
      {groups.length + others >= GROUPS_MOST && <p className="muted small">A world keeps {GROUPS_MOST} groups: remove one to save another.</p>}
    </section>
  )
}

/** A map's own colours for the coloured look, over its biome's. */
export function OwnColours({ drawing, onChange }: { drawing: Drawing; onChange: (colours: Drawing['colours']) => void }) {
  const own = mapColours(drawing)
  const tint = tintOf(drawing)
  const any = Object.keys(own).length > 0
  // open to start with when the map has colours of its own, and then as the GM leaves it
  const [open, setOpen] = useState(any)
  const set = (key: MapColour, value: string | undefined) => {
    const next = { ...own }
    const v = hexColour(value)
    if (v) next[key] = v
    else delete next[key]
    onChange(Object.keys(next).length ? next : undefined)
  }
  return (
    <details className="own-colours" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        Your own colours{any ? ` (${Object.keys(own).length})` : ''} <Help topic="mapColours" keep />
      </summary>
      {drawing.look !== 'colour' && <p className="muted small">These show in the Coloured look. This map is ink only, so pick “Coloured” under Look to see them.</p>}
      <div className="colour-grid">
        {MAP_COLOURS.map(({ key, label }) => (
          <label key={key} className="colour-row">
            <input type="color" value={tint[key]} onChange={(e) => set(key, e.target.value)} aria-label={`${label} colour`} />
            <span>{label}</span>
            {own[key] && (
              <button type="button" className="ghost small" onClick={() => set(key, undefined)} aria-label={`${label}: back to the biome’s colour`}>
                Reset
              </button>
            )}
          </label>
        ))}
      </div>
      {any && (
        <button type="button" className="small" onClick={() => onChange(undefined)}>
          Back to the biome’s colours
        </button>
      )}
    </details>
  )
}

/** A label's own colour: the map's ink, a few inks that sit well on parchment, or any colour. */
const INKS: [string, string][] = [
  ['#7a1f1f', 'Oxblood red'],
  ['#1f3f6b', 'Deep blue'],
  ['#2f5a2a', 'Forest green'],
  ['#6b4a1a', 'Brown'],
  ['#5a2a66', 'Purple'],
  ['#f4ecd8', 'Cream'],
]
export function LabelInk({ value, onChange }: { value: string | undefined; onChange: (ink: string | undefined) => void }) {
  const ink = hexColour(value)
  return (
    <div className="label-ink">
      <span>
        Colour <Help topic="labelInk" keep />
      </span>
      <div className="row">
        <button type="button" className={`ink-dot map-ink ${ink ? '' : 'on'}`} onClick={() => onChange(undefined)} aria-pressed={!ink} title="The map’s own ink">
          Ink
        </button>
        {INKS.map(([c, name]) => (
          <button key={c} type="button" className={`ink-dot ${ink === c ? 'on' : ''}`} style={{ background: c }} onClick={() => onChange(c)} aria-pressed={ink === c} aria-label={name} title={name} />
        ))}
        <input type="color" value={ink ?? '#3a2814'} onChange={(e) => onChange(hexColour(e.target.value))} aria-label="Any colour" />
      </div>
    </div>
  )
}

/** The builder's layers as its kind of map names them: a battle map has no rivers, and its lines are rooms and walls. */
export const layersFor = (scene: Drawing['scene']) =>
  scene === 'battle'
    ? LAYERS.filter((l) => l.id !== 'rivers').map((l) => ({ ...l, label: l.id === 'land' ? 'Ground & water' : l.id === 'paths' ? 'Rooms, walls & fences' : l.label }))
    : scene === 'city'
      ? LAYERS.map((l) => ({ ...l, label: l.id === 'land' ? 'Ground, coast & water' : l.id === 'paths' ? 'Streets, walls & fences' : l.label }))
      : LAYERS
