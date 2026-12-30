import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowDown, ArrowUp, Eye, Lock } from '@phosphor-icons/react'
import { useBuilding, wordsFor } from './building'
import { DraftText } from './components'
import { db, kindLabel, PICKER_TYPES, type EntityType, type SheetField, type World } from './db'
import { useGameSystem } from './gameSystem'
import { Help } from './help'
import { Ico } from './icons'
import { cleanOptions, conditionsFor, GAME_NAMES, gameOf, ownSheet, saveSheet, sheetFor, starterConditions, withHeadings } from './sheetSetup'
import { toast } from './undo'
import { forDevice } from './onPhone'
import './sheetSetup.css'

/** The kinds of field a sheet can have, in plain words. */
export const FIELD_KINDS: { kind: SheetField['kind']; label: string }[] = [
  { kind: 'text', label: 'A word or two' },
  { kind: 'long', label: 'A paragraph' },
  { kind: 'number', label: 'A number' },
  { kind: 'link', label: 'A link to a page' },
  { kind: 'date', label: 'A date' },
  { kind: 'pick', label: 'Pick from a list' },
  { kind: 'check', label: 'Yes or no (one tick box)' },
  { kind: 'track', label: 'Now and most (13 / 20)' },
  { kind: 'ticks', label: 'Tick boxes to count (2 of 6)' },
  { kind: 'heading', label: 'A heading' },
]

/** Kinds of page that are only for a game: a worldbuilding world doesn't list them. */
const GAME_KINDS: EntityType[] = ['pc', 'shop', 'quest']
/** Every built-in kind of page that can have a sheet, in the order they're offered. Random tables have none. */
const SHEET_TYPES: EntityType[] = ['pc', 'npc', 'location', 'shop', 'faction', 'item', 'event', 'deity', 'lore', 'quest']

/** The kinds of page that can have a sheet in this world: its built-in kinds and the world's own types. */
export function sheetKinds(world: World, building = false) {
  return [
    ...SHEET_TYPES.filter((t) => !building || !GAME_KINDS.includes(t)).map((t) => ({
      key: t as string,
      label: t === 'pc' ? 'Player characters' : kindLabel(t, world.id).many,
    })),
    ...(world.customTypes ?? []).map((c) => ({ key: `custom:${c.id}`, label: c.many })),
  ]
}

/** Which kinds a link can be kept to: any page, or one kind of page. */
const linkKinds = (world: World, building = false, used: (string | undefined)[] = []) => [
  // A world with no game leaves the game's kinds out (WORLDBUILDING-2 p), but never one a detail already offers first.
  ...PICKER_TYPES.filter((t) => t !== 'table' && (!building || !GAME_KINDS.includes(t) || used.includes(t))).map((t) => ({ key: t as string, label: kindLabel(t, world.id).many })),
  ...(world.customTypes ?? []).map((c) => ({ key: `custom:${c.id}`, label: c.many })),
]

/**
 * World settings › Kinds of page › Sheets: the details each kind of page has, of what kind, under
 * which heading, and where each shows (the party card, the initiative line, the player's phone).
 */
export function SheetSetupEditor({ world }: { world: World }) {
  const system = useGameSystem(world)
  const building = useBuilding(world)
  const words = wordsFor(building)
  const kinds = sheetKinds(world, building)
  // "?kind=faction" opens on that kind's sheet (the link under a page's details).
  const [params] = useSearchParams()
  const asked = params.get('kind') ?? ''
  const [picked, setKind] = useState(asked)
  const kind = kinds.some((k) => k.key === picked) ? picked : kinds[0].key
  const kindName = (kinds.find((k) => k.key === kind)?.label ?? 'pages').toLowerCase()
  // Headings are rows here, wherever the sheet came from; saving keeps them that way.
  const fields = withHeadings(sheetFor(world, kind, system))
  const own = ownSheet(world, kind)
  // Each change is made to the sheet as it is saved at that moment, so leaving one box by clicking another loses neither.
  const edit = (fn: (now: SheetField[]) => SheetField[]) => saveSheet(world.id, kind, fn, system)
  const change = (i: number, patch: Partial<SheetField>) => edit((now) => now.map((x, j) => (j === i ? clean({ ...x, ...patch }) : x)))
  const move = (i: number, by: -1 | 1) =>
    void edit((now) => {
      const next = [...now]
      const [x] = next.splice(i, 1)
      next.splice(i + by, 0, x)
      return next
    })
  const [name, setName] = useState('')
  const [newKind, setNewKind] = useState<SheetField['kind']>('text')
  const game = gameOf(system)
  // The party card and the initiative line are for characters and creatures; a phone tile for player characters.
  const atTable = !building && (kind === 'pc' || kind === 'npc' || kind.startsWith('custom:'))
  const pages = linkKinds(world, building, fields.map((x) => x.of))
  const lockTitle = (x: SheetField) =>
    x.kind === 'heading'
      ? x.gm
        ? `${building ? 'Private' : 'GM only'}: ${building ? 'readers' : 'players'} never get this heading. The details under it they know show with no heading. Click to show it to them.`
        : `${building ? 'Readers' : 'Players'} see this heading on a page that has a detail under it they know. Click to keep the heading to yourself.`
      : building
      ? x.gm
        ? 'Private: new details for it start locked, and nobody else learns this name. Click to make it public with the page.'
        : 'Public with the page. Click to keep it private.'
      : x.gm
        ? 'GM only: new details start locked, and players never learn this name. Click to let players know it.'
        : 'Players know this once a page is revealed. Click to make it GM only.'
  const tools = (x: SheetField, i: number) => (
    <>
      <button type="button" className={`ghost field-lock ${x.gm ? 'on' : ''}`} title={forDevice(lockTitle(x))} aria-label={x.gm ? `${x.name}: ${words.hidden}` : `${x.name}: ${building ? 'public' : 'players know'}`} aria-pressed={!!x.gm} onClick={() => change(i, { gm: !x.gm || undefined })}>
        <Ico as={x.gm ? Lock : Eye} />
        {/* Written on every row, a heading's and a detail's alike (PAGES-17). */}
        <span className="small"> {x.gm ? words.hidden : building ? 'Public' : 'Players know'}</span>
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
            await edit((now) => now.filter((_, j) => j !== i))
            toast(`${x.name} taken off the sheet. Pages keep their details.`, () => saveSheet(world.id, kind, own ? before : null))
          }}
        >
          ×
        </button>
      </span>
    </>
  )
  const kindSelect = (x: SheetField, i: number) => (
    <select value={x.kind} onChange={(e) => change(i, { kind: e.target.value as SheetField['kind'] })} aria-label={`What ${x.name} is`}>
      {FIELD_KINDS.map((k) => (
        <option key={k.kind} value={k.kind}>
          {k.label}
        </option>
      ))}
    </select>
  )
  return (
    <div className="sheet-setup">
      <h3>
        Sheet setup <Help topic="sheetSetup" />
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
          {fields.map((x, i) =>
            x.kind === 'heading' ? (
              <div key={`${i}-${x.name}`} className={`sheet-heading row wrap ${x.gm ? 'secret' : ''}`}>
                <DraftText value={x.name} onCommit={(v) => v.trim() && change(i, { name: v.trim() })} aria-label="Name of the heading" saveOn="leave" />
                {kindSelect(x, i)}
                {tools(x, i)}
              </div>
            ) : (
              <div key={`${i}-${x.name}`} className={`sheet-field ${x.gm ? 'secret' : ''}`}>
                <div className="row wrap sheet-field-main">
                  <DraftText value={x.name} onCommit={(v) => v.trim() && change(i, { name: v.trim() })} aria-label="Name of the detail" saveOn="leave" />
                  {kindSelect(x, i)}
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
                  {x.kind === 'link' && (
                    <select value={pages.some((p) => p.key === x.of) ? x.of : ''} onChange={(e) => change(i, { of: e.target.value || undefined })} aria-label={`Which pages ${x.name} offers first`}>
                      <option value="">Any page</option>
                      {pages.map((p) => (
                        <option key={p.key} value={p.key}>
                          {p.label} first
                        </option>
                      ))}
                    </select>
                  )}
                  {x.kind === 'pick' && (
                    <DraftText
                      className="options-input"
                      value={(x.options ?? []).join(', ')}
                      onCommit={(v) => change(i, { options: cleanOptions(v.split(/[,\n]/)) })}
                      placeholder="The choices, with commas: Rising, Holding, Fallen"
                      aria-label={`Choices for ${x.name}`}
                      saveOn="leave"
                    />
                  )}
                  {!atTable && kind !== 'pc' && tools(x, i)}
                </div>
                {(atTable || kind === 'pc') && (
                <div className="row wrap sheet-field-ticks small">
                  {atTable && (
                    <>
                      <label className="row" title="A column on the party card, at the Lectern and on the campaign page">
                        <input type="checkbox" checked={!!x.party} onChange={() => change(i, { party: !x.party || undefined })} /> Party card
                      </label>
                      <label className="row" title="A small chip on the combatant’s line in the initiative order">
                        <input type="checkbox" checked={!!x.turn} onChange={() => change(i, { turn: !x.turn || undefined })} /> Initiative line
                      </label>
                    </>
                  )}
                  {kind === 'pc' && (
                    <label className="row" title={x.gm ? 'GM-only details never go to phones' : 'A tile on the player’s phone (tick boxes they can tap)'}>
                      <input type="checkbox" checked={!!x.phone && !x.gm} disabled={!!x.gm} onChange={() => change(i, { phone: !x.phone || undefined })} /> Player’s phone
                    </label>
                  )}
                  {tools(x, i)}
                </div>
                )}
              </div>
            ),
          )}
        </div>
      )}
      <form
        className="row wrap sheet-add"
        onSubmit={(e) => {
          e.preventDefault()
          const n = name.trim()
          if (!n) return
          void edit((now) => [...now, clean({ name: n, kind: newKind, boxes: newKind === 'ticks' ? 3 : undefined })])
          setName('')
        }}
      >
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={newKind === 'heading' ? 'A heading, e.g. Rule' : 'A detail, e.g. Ruler'} aria-label="New detail on the sheet" />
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
        Pages keep their details as they are: the sheet finds them by name. It gives every page of this kind the same details to fill in, in this order, and
        they become the columns when you look at {kindName} as a table.{atTable ? ' It also decides what shows on the party card, the initiative line and players’ phones.' : ''}
      </p>
    </div>
  )
}

/** Drops empty settings so a saved sheet stays small. */
function clean(x: SheetField): SheetField {
  const out = { ...x }
  for (const k of Object.keys(out) as (keyof SheetField)[]) if (out[k] === undefined || out[k] === '') delete out[k]
  if (out.kind !== 'ticks') delete out.boxes
  if (out.kind !== 'link') delete out.of
  if (out.kind !== 'pick') delete out.options
  // A heading is only its name (and whether it is kept from players).
  if (out.kind === 'heading') return { name: out.name, kind: 'heading', ...(out.gm ? { gm: true } : {}) }
  delete out.group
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
