import { useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { Entity, SheetField, World } from './db'
import { Help } from './help'
import { useTooWide } from './tooWide'
import { pagePath, worldPath } from './paths'
import { useGameSystem } from './gameSystem'
import { isField, ownSheet, saveSheet, sheetFor, sheetValue, ticksOf, sheetDetails } from './sheetSetup'
import { TickBoxes } from './sheetSlots'
import { detailKey, detailOf } from './encounters'
import { StatusBadge } from './status'

/**
 * The party at a glance: one row per character, with the details the GM picked as columns (AC,
 * passive Perception, languages, darkvision…). The columns are the world's, so they follow the GM
 * from the campaign page to the Lectern. Details are matched by name, ignoring case.
 */

const norm = detailKey

export { detailOf }

/** Details too long for a column (whole stat lines, backstory). */
const isLong = (party: Entity[], key: string) => {
  const values = party.map((e) => detailOf(e, key)).filter(Boolean)
  return values.length > 0 && values.reduce((n, v) => n + v.length, 0) / values.length > 30
}

/** Every detail name the party has, most common first. */
function partyKeys(party: Entity[]) {
  const count = new Map<string, { key: string; n: number }>()
  for (const e of party)
    for (const f of e.fields) {
      const k = norm(f.key)
      if (!k) continue
      const c = count.get(k) ?? { key: f.key.trim(), n: 0 }
      c.n++
      count.set(k, c)
    }
  return [...count.values()].sort((a, b) => b.n - a.n || a.key.localeCompare(b.key)).map((c) => c.key)
}

/**
 * The columns to show: the GM's old choice (world.partyFields, until they change the sheet), else
 * the player character sheet's "On the party card" details (src/sheetSetup.ts). While the sheet is
 * still the starter set, only the ones someone in the party has, and until then up to four details
 * most of the party has.
 */
export function glanceColumns(world: World, party: Entity[], sheet: SheetField[] = []) {
  if (world.partyFields) return world.partyFields
  const ticked = sheet.filter((x) => x.party)
  if (ownSheet(world, 'pc')) return ticked.map((x) => x.name)
  const had = ticked.filter((x) => party.some((e) => sheetValue(e, x)))
  if (had.length) return had.map((x) => x.name)
  const most = (k: string) => party.filter((e) => detailOf(e, k)).length >= Math.max(1, Math.ceil(party.length / 2))
  const picked = partyKeys(party).filter((k) => most(k) && !isLong(party, k))
  // Armour and hit points come first, as details of their own or written inside a stat line.
  const first = ['AC', 'HP'].filter(most)
  return [...first, ...picked.filter((p) => !first.some((k) => norm(k) === norm(p)))].slice(0, 4)
}

/** A character's value for a column: by the sheet's names for it (AC finds "Armor Class"), else by the column's name. */
function columnValue(e: Entity, key: string, sheet: SheetField[]) {
  const x = sheet.find((y) => isField(y, key))
  return x ? sheetValue(e, x) : detailOf(e, key)
}

export function PartyGlance({
  world,
  party,
  extra,
  footer,
}: {
  world: World
  party: Entity[]
  extra?: (e: Entity) => ReactNode
  /** More next to "Choose columns" (the Lectern's "Show 1 not playing"). */
  footer?: ReactNode
}) {
  const [choosing, setChoosing] = useState(false)
  const table = useRef<HTMLDivElement>(null)
  const system = useGameSystem(world, party[0]?.campaignId)
  const sheet = sheetFor(world, 'pc', system)
  const columns = glanceColumns(world, party, sheet)
  // Where a column would be out of sight (a phone, a narrow panel, bigger words) each character is a block, every number beside its name.
  const stacked = useTooWide(table, columns.join('|'))
  // (drawn as blocks a table is no table to some screen readers, so it says what it is)
  const role = (r: string) => (stacked ? { role: r } : {})
  // What can be a column: the sheet's details, then any other detail the party has.
  const keys = [...sheetDetails(sheet).map((x) => x.name), ...partyKeys(party).filter((k) => !sheet.some((x) => isField(x, k)))]
  // Choosing columns ticks "On the party card" on the player character sheet, so they follow the GM everywhere.
  const setColumns = (next: string[]) => {
    const on = (x: SheetField) => next.some((k) => isField(x, k))
    const fields: SheetField[] = sheet.map((x) => ({ ...x, party: on(x) || undefined }))
    for (const k of next) if (!fields.some((x) => isField(x, k))) fields.push({ name: k, kind: 'text', party: true })
    return saveSheet(world.id, 'pc', fields.map((x) => (x.party ? x : (({ party: _p, ...rest }) => rest)(x))))
  }
  const sameColumn = (a: string, b: string) => norm(a) === norm(b) || sheet.some((x) => isField(x, a) && isField(x, b))
  // The ready-made columns (AC, HP, Level) nobody has a number for yet: ticked in the list, and kept
  // when another is chosen, so the first number written down shows (CAMPAIGN-6).
  const waiting = world.partyFields || ownSheet(world, 'pc') ? [] : sheet.filter((x) => x.party && !columns.some((c) => sameColumn(c, x.name))).map((x) => x.name)
  const ticked = [...columns, ...waiting]
  const cell = (e: Entity, k: string) => columnValue(e, k, sheet)
  const ticksField = (k: string) => sheet.find((x) => x.kind === 'ticks' && isField(x, k))
  return (
    <div className="party-glance">
      <div className="table-scroll" ref={table}>
        <table className={stacked ? 'stacked' : undefined} {...role('table')}>
          <thead {...role('rowgroup')}>
            <tr {...role('row')}>
              <th {...role('columnheader')}>Character</th>
              {columns.map((k) => (
                <th key={k} {...role('columnheader')}>
                  {k}
                </th>
              ))}
              {extra && <th aria-label="More" {...role('columnheader')} />}
            </tr>
          </thead>
          <tbody {...role('rowgroup')}>
            {party.map((e) => (
              <tr key={e.id} {...role('row')}>
                <td className="party-glance-who" {...role('cell')}>
                  <Link to={pagePath(world.id, e.id)}>{e.name}</Link> <StatusBadge entity={e} />
                </td>
                {columns.map((k) => (
                  <td key={k} data-name={k} {...role('cell')}>
                    {cell(e, k) && ticksField(k) ? (
                      <TickBoxes n={ticksOf(cell(e, k), ticksField(k)!.boxes).n} max={ticksOf(cell(e, k), ticksField(k)!.boxes).max} label={k} />
                    ) : cell(e, k) ? (
                      <span className="party-glance-value" title={cell(e, k)}>
                        {cell(e, k)}
                      </span>
                    ) : (
                      <span className="muted">–</span>
                    )}
                  </td>
                ))}
                {extra && <td className="party-glance-extra" {...role('cell')}>{extra(e)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row wrap small">
        <button className="link" onClick={() => setChoosing(!choosing)} aria-expanded={choosing}>
          {choosing ? 'Done' : 'Choose columns'}
        </button>
        <Help topic="partyGlance" keep />
        {footer}
      </div>
      {choosing && (
        <div className="party-glance-choose small">
          {keys.length === 0 && <p className="muted">The characters have no details yet. Add some (AC, Passive Perception, Languages…) on their pages.</p>}
          {keys.map((k) => {
            const on = ticked.some((c) => sameColumn(c, k))
            return (
              <label key={k} className="row">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => setColumns(on ? ticked.filter((c) => !sameColumn(c, k)) : [...ticked, k])}
                />
                {k}
                {waiting.includes(k) && <span className="muted"> (once someone has it)</span>}
              </label>
            )
          })}
          <AddColumn onAdd={(k) => !ticked.some((c) => sameColumn(c, k)) && setColumns([...ticked, k])} />
          <p className="muted">
            These are the “Party card” ticks of the player character sheet. <Link to={`${worldPath(world.id)}/settings?at=sheets`}>Set up the sheet</Link>
          </p>
        </div>
      )}
    </div>
  )
}

/** A column for a detail no character has yet, so the GM can see who's missing it. */
function AddColumn({ onAdd }: { onAdd: (k: string) => void }) {
  const [k, setK] = useState('')
  return (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault()
        if (!k.trim()) return
        onAdd(k.trim())
        setK('')
      }}
    >
      <input value={k} onChange={(e) => setK(e.target.value)} placeholder="Another detail, e.g. Darkvision" aria-label="Add a column" />
      <button disabled={!k.trim()}>Add</button>
    </form>
  )
}
