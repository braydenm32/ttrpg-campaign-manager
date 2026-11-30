import { Eye, Lock } from '@phosphor-icons/react'
import type { Entity, SheetField } from './db'
import { Ico } from './icons'
import { isField, sheetGroups, ticksOf, ticksText, trackOf, trackText } from './sheetSetup'
import './sheetSetup.css'

type Detail = Entity['fields'][number]

/** Which of a page's details each sheet field uses (the first one it finds by name), by detail index. */
export function sheetMatches(details: Detail[], sheet: SheetField[]) {
  const used = new Map<number, SheetField>()
  for (const x of sheet) {
    const i = details.findIndex((d, j) => !used.has(j) && isField(x, d.key))
    if (i >= 0) used.set(i, x)
  }
  return used
}

/**
 * The page's sheet in the editor: each detail of its kind's sheet, in its group, ready to fill in.
 * Typing into one the page doesn't have yet adds it (locked, if the sheet says GM only); emptying
 * it takes it off again, so a page only keeps the details it has.
 */
export function SheetSlots({ details, sheet, onChange }: { details: Detail[]; sheet: SheetField[]; onChange: (next: Detail[]) => void }) {
  if (!sheet.length) return null
  const matches = sheetMatches(details, sheet)
  const indexOf = (x: SheetField) => [...matches.entries()].find(([, y]) => y === x)?.[0]
  const write = (x: SheetField, value: string) => {
    const i = indexOf(x)
    if (i === undefined) {
      if (value.trim()) onChange([...details, { key: x.name, value, ...(x.gm ? { gm: true } : {}) }])
      return
    }
    if (!value.trim()) onChange(details.filter((_, j) => j !== i))
    else onChange(details.map((d, j) => (j === i ? { ...d, value } : d)))
  }
  const lock = (i: number) => onChange(details.map((d, j) => (j === i ? { ...d, gm: !d.gm || undefined } : d)))
  return (
    <div className="sheet-slots" role="group" aria-label="Sheet">
      {sheetGroups(sheet).map((g) => (
        <div key={g.name || '-'} className="sheet-slots">
          {g.name && <div className="label sheet-group-name">{g.name}</div>}
          {g.fields.map((x) => {
            const i = indexOf(x)
            const d = i === undefined ? undefined : details[i]
            const value = d?.value ?? ''
            return (
              <div key={x.name} className={`sheet-slot ${d ? '' : 'missing'} ${(d?.gm ?? x.gm) ? 'gm-field' : ''}`}>
                <span className="sheet-slot-name">{d && d.key !== x.name ? `${x.name} (${d.key})` : x.name}</span>
                <SlotInput x={x} value={value} onChange={(v) => write(x, v)} />
                {d ? (
                  <button
                    type="button"
                    className={`ghost field-lock ${d.gm ? 'on' : ''}`}
                    title={d.gm ? 'GM only: players never see this. Click so players know it once the page is revealed.' : 'Players know this once the page is revealed. Click to make it GM only.'}
                    aria-label={d.gm ? `${x.name}: GM only` : `${x.name}: players know`}
                    aria-pressed={!!d.gm}
                    onClick={() => lock(i!)}
                  >
                    <Ico as={d.gm ? Lock : Eye} />
                  </button>
                ) : (
                  <span className="muted small" title={x.gm ? 'Starts GM only' : 'Not on this page yet'}>
                    {x.gm ? <Ico as={Lock} /> : ''}
                  </span>
                )}
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}

const noEnter = (e: React.KeyboardEvent) => e.key === 'Enter' && e.preventDefault()

function SlotInput({ x, value, onChange }: { x: SheetField; value: string; onChange: (v: string) => void }) {
  if (x.kind === 'track') {
    const t = trackOf(value)
    return (
      <span className="track-inputs">
        <input inputMode="numeric" value={t.now} placeholder="now" aria-label={`${x.name}: now`} onKeyDown={noEnter} onChange={(e) => onChange(trackText(e.target.value, t.max))} />
        <span className="muted">/</span>
        <input inputMode="numeric" value={t.max} placeholder="most" aria-label={`${x.name}: most`} onKeyDown={noEnter} onChange={(e) => onChange(trackText(t.now, e.target.value))} />
      </span>
    )
  }
  if (x.kind === 'ticks') {
    const t = ticksOf(value, x.boxes)
    return <TickBoxes n={t.n} max={t.max || x.boxes || 3} label={x.name} onSet={(n) => onChange(n || value ? ticksText(n, t.max || x.boxes || 3) : '')} />
  }
  if (x.kind === 'long') return <textarea rows={2} value={value} aria-label={x.name} onChange={(e) => onChange(e.target.value)} />
  return <input inputMode={x.kind === 'number' ? 'numeric' : undefined} value={value} aria-label={x.name} onKeyDown={noEnter} onChange={(e) => onChange(e.target.value)} />
}

/**
 * Tick boxes ("2 / 6"): a row of small squares. With onSet they can be tapped: a box ticks it and
 * every one before it, and tapping the last ticked box takes one off.
 */
export function TickBoxes({ n, max, label, onSet, busy }: { n: number; max: number; label: string; onSet?: (n: number) => void; busy?: boolean }) {
  const boxes = Array.from({ length: Math.max(0, Math.min(20, max)) }, (_, i) => i)
  if (!onSet)
    return (
      <span className="tick-boxes" role="img" aria-label={`${label}: ${n} of ${max}`} title={`${n} of ${max}`}>
        {boxes.map((i) => (
          <span key={i} className={`tick-box ${i < n ? 'on' : ''}`} />
        ))}
      </span>
    )
  return (
    <span className="tick-boxes tappable" role="group" aria-label={`${label}: ${n} of ${max}`}>
      {boxes.map((i) => (
        <button
          key={i}
          type="button"
          className={`tick-box ${i < n ? 'on' : ''}`}
          disabled={busy}
          aria-pressed={i < n}
          aria-label={`${label} ${i + 1}`}
          onClick={() => onSet(i + 1 === n ? i : i + 1)}
        />
      ))}
    </span>
  )
}
