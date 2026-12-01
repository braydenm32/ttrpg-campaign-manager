import { useState } from 'react'
import { ArrowDown, ArrowUp, Eye, Lock } from '@phosphor-icons/react'
import { DraftText } from './components'
import { db, type SheetField, type World } from './db'
import { useGameSystem } from './gameSystem'
import { Help } from './help'
import { Ico } from './icons'
import { conditionsFor, GAME_NAMES, gameOf, ownSheet, saveSheet, sheetFor, starterConditions } from './sheetSetup'
import { toast } from './undo'
import './sheetSetup.css'

/** The kinds of field a sheet can have, in plain words. */
export const FIELD_KINDS: { kind: SheetField['kind']; label: string }[] = [
  { kind: 'number', label: 'A number' },
  { kind: 'track', label: 'Now and most (13 / 20)' },
  { kind: 'ticks', label: 'Tick boxes' },
  { kind: 'text', label: 'A word or two' },
  { kind: 'long', label: 'A paragraph' },
]

/** The kinds of page that can have a sheet in this world: characters, people and the world's own types. */
export function sheetKinds(world: World) {
  return [
    { key: 'pc', label: 'Player characters' },
    { key: 'npc', label: 'NPCs and creatures' },
    ...(world.customTypes ?? []).map((c) => ({ key: `custom:${c.id}`, label: c.many })),
  ]
}

/**
 * World settings › Kinds of page › Sheets: the details each kind of page has, of what kind, in which
 * group, and where each shows (the party card, the initiative line, the player's phone).
 */
export function SheetSetupEditor({ world }: { world: World }) {
  const system = useGameSystem(world)
  const kinds = sheetKinds(world)
  const [kind, setKind] = useState('pc')
  const fields = sheetFor(world, kind, system)
  const own = ownSheet(world, kind)
  const save = (next: SheetField[]) => saveSheet(world.id, kind, next)
  const change = (i: number, patch: Partial<SheetField>) => save(fields.map((x, j) => (j === i ? clean({ ...x, ...patch }) : x)))
  const move = (i: number, by: -1 | 1) => {
    const next = [...fields]
    const [x] = next.splice(i, 1)
    next.splice(i + by, 0, x)
    void save(next)
  }
  const [name, setName] = useState('')
  const [newKind, setNewKind] = useState<SheetField['kind']>('number')
  const game = gameOf(system)
  return (
    <div className="sheet-setup">
      <h3>
        Sheets <Help topic="sheetSetup" />
      </h3>
      <div className="row wrap">
        <label className="row">
          <span>Sheet for</span>
          <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Which kind of page">
            {kinds.map((k) => (
              <option key={k.key} value={k.key}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
        <span className="muted small">
          {own ? 'Your own setup.' : game && fields.length ? `The starter set for ${GAME_NAMES[game]}.` : 'No sheet yet: details are free, as you type them.'}
        </span>
        {own && (
          <button
            className="ghost small"
            onClick={async () => {
              const before = fields
              await saveSheet(world.id, kind, null)
              toast('Back to the starter set.', () => saveSheet(world.id, kind, before))
            }}
          >
            Back to the starter set
          </button>
        )}
      </div>
      {fields.length > 0 && (
        <div className="sheet-fields">
          {fields.map((x, i) => (
            <div key={`${i}-${x.name}`} className={`sheet-field ${x.gm ? 'secret' : ''}`}>
              <div className="row wrap sheet-field-main">
                <DraftText value={x.name} onCommit={(v) => v.trim() && change(i, { name: v.trim() })} aria-label="Name of the detail" saveOn="leave" />
                <select value={x.kind} onChange={(e) => change(i, { kind: e.target.value as SheetField['kind'] })} aria-label={`What ${x.name} is`}>
                  {FIELD_KINDS.map((k) => (
                    <option key={k.kind} value={k.kind}>
                      {k.label}
                    </option>
                  ))}
                </select>
                {x.kind === 'ticks' && (
                  <label className="row small">
                    <input
                      className="boxes-input"
                      type="number"
                      min={1}
                      max={20}
                      value={x.boxes ?? 3}
                      onChange={(e) => change(i, { boxes: Math.max(1, Math.min(20, Number(e.target.value) || 1)) })}
                      aria-label={`How many boxes for ${x.name}`}
                    />
                    boxes
                  </label>
                )}
                <DraftText className="group-input" value={x.group ?? ''} onCommit={(v) => change(i, { group: v.trim() || undefined })} placeholder="Group" aria-label={`Group of ${x.name}`} saveOn="leave" />
              </div>
              <div className="row wrap sheet-field-ticks small">
                <label className="row" title="A column on the party card, at the Lectern and on the campaign page">
                  <input type="checkbox" checked={!!x.party} onChange={() => change(i, { party: !x.party || undefined })} /> Party card
                </label>
                <label className="row" title="A small chip on the combatant's line in the initiative order">
                  <input type="checkbox" checked={!!x.turn} onChange={() => change(i, { turn: !x.turn || undefined })} /> Initiative line
                </label>
                {kind === 'pc' && (
                  <label className="row" title={x.gm ? 'GM-only details never go to phones' : 'A tile on the player’s phone (tick boxes they can tap)'}>
                    <input type="checkbox" checked={!!x.phone && !x.gm} disabled={!!x.gm} onChange={() => change(i, { phone: !x.phone || undefined })} /> Player’s phone
                  </label>
                )}
                <button
                  type="button"
                  className={`ghost field-lock ${x.gm ? 'on' : ''}`}
                  title={x.gm ? 'GM only: new details start locked, and players never learn this name. Click to let players know it.' : 'Players know this once a page is revealed. Click to make it GM only.'}
                  aria-label={x.gm ? `${x.name}: GM only` : `${x.name}: players know`}
                  aria-pressed={!!x.gm}
                  onClick={() => change(i, { gm: !x.gm || undefined })}
                >
                  <Ico as={x.gm ? Lock : Eye} />
                </button>
                <span className="sheet-field-move">
                  <button type="button" className="ghost" disabled={i === 0} aria-label={`Move ${x.name} up`} onClick={() => move(i, -1)}>
                    <Ico as={ArrowUp} />
                  </button>
                  <button type="button" className="ghost" disabled={i === fields.length - 1} aria-label={`Move ${x.name} down`} onClick={() => move(i, 1)}>
                    <Ico as={ArrowDown} />
                  </button>
                  <button
                    type="button"
                    className="ghost"
                    aria-label={`Take ${x.name} off the sheet`}
                    onClick={async () => {
                      const before = fields
                      await save(fields.filter((_, j) => j !== i))
                      toast(`${x.name} taken off the sheet. Pages keep their details.`, () => saveSheet(world.id, kind, before))
                    }}
                  >
                    ×
                  </button>
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
      <form
        className="row wrap"
        onSubmit={(e) => {
          e.preventDefault()
          const n = name.trim()
          if (!n) return
          void save([...fields, clean({ name: n, kind: newKind, boxes: newKind === 'ticks' ? 3 : undefined })])
          setName('')
        }}
      >
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="A detail, e.g. Darkvision" aria-label="New detail on the sheet" />
        <select value={newKind} onChange={(e) => setNewKind(e.target.value as SheetField['kind'])} aria-label="What the new detail is">
          {FIELD_KINDS.map((k) => (
            <option key={k.kind} value={k.kind}>
              {k.label}
            </option>
          ))}
        </select>
        <button disabled={!name.trim()}>+ Add to the sheet</button>
      </form>
      <p className="muted small">
        Pages keep their details as they are: the sheet finds them by name. It gives each page of this kind the same details to fill in, in this order, and
        decides what shows on the party card, the initiative line and players’ phones.
      </p>
    </div>
  )
}

/** Drops empty settings so a saved sheet stays small. */
function clean(x: SheetField): SheetField {
  const out = { ...x }
  for (const k of Object.keys(out) as (keyof SheetField)[]) if (out[k] === undefined || out[k] === '') delete out[k]
  if (out.kind !== 'ticks') delete out.boxes
  return out
}

/** World settings › Kinds of page › Conditions: the ones offered on every fighter, for this world's game. */
export function ConditionsEditor({ world }: { world: World }) {
  const system = useGameSystem(world)
  const list = conditionsFor(world, system)
  const own = !!world.gmScreen?.conditions?.length
  const set = (next: string[] | undefined) =>
    db.worlds
      .where('id')
      .equals(world.id)
      .modify((w) => {
        w.gmScreen = { pages: [], rolls: [], ...w.gmScreen, conditions: next }
        if (!next) delete w.gmScreen.conditions
        w.updatedAt = Date.now()
      })
  const [draft, setDraft] = useState('')
  return (
    <div className="conditions-setup">
      <h3>
        Conditions <Help topic="conditionsList" />
      </h3>
      <p className="muted small">{own ? 'Your own list, offered on every combatant.' : `The ready-made list for ${GAME_NAMES[gameOf(system)] ?? 'any game'}, offered on every combatant.`}</p>
      <div className="tags">
        {list.map((k) => (
          <span key={k} className="tag">
            {k}
            <button
              title="Remove"
              aria-label={`Remove the condition ${k}`}
              onClick={async () => {
                const before = world.gmScreen?.conditions
                await set(list.filter((x) => x !== k))
                toast(`${k} taken off the list.`, () => set(before))
              }}
            >
              ✕
            </button>
          </span>
        ))}
      </div>
      <form
        className="row wrap"
        onSubmit={(e) => {
          e.preventDefault()
          const k = draft.trim()
          if (!k || list.some((x) => x.toLowerCase() === k.toLowerCase())) return
          void set([...list, k])
          setDraft('')
        }}
      >
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Another, e.g. Burning" aria-label="New condition" />
        <button disabled={!draft.trim()}>+ Add</button>
        {own && (
          <button type="button" className="ghost small" onClick={() => set(undefined)} title={`Use the ready-made list for ${GAME_NAMES[gameOf(system)] ?? 'any game'} again`}>
            Back to the ready-made list
          </button>
        )}
      </form>
      {!own && starterConditions(system).length === 0 && <p className="muted small">No conditions yet.</p>}
    </div>
  )
}
