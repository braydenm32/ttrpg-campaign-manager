import { useMemo, useState } from 'react'
import { Modal } from './components'
import { blankEntity, db, ENTITY_LABELS, typeLabel, type Entity, type Pin, type WorldMap } from './db'
import { Help } from './help'
import { useWords } from './building'
import { isPlace } from './nesting'
import { NewDrawnMap } from './newDrawnMap'
import { askOnPlace, isNewName, mapKindUnder, placePicks, setAskOnPlace } from './placeLink'
import './placePrompt.css'

/** What was chosen: a page, a map, or both; `drawn` when the map was made just now, to be drawn. */
export interface PlaceChoice {
  entity?: Entity
  map?: WorldMap
  drawn?: boolean
}

/**
 * "What is here?": opens when a pin is put down. Pick the place (or the map) it stands for, or type
 * a new name to make the place, and its map too. The pin itself is the caller's: this only finds or
 * makes what it links, and hands that back.
 */
export function PlacePrompt({
  worldId,
  map,
  entities,
  maps,
  pins,
  kind,
  startText = '',
  plain,
  onDone,
  onClose,
}: {
  worldId: string
  /** The map the pin stands on. */
  map: WorldMap
  entities: Entity[]
  maps: WorldMap[]
  /** The pins already on this map: what they link is offered last. */
  pins: Pin[]
  /** What was put down, in a word ("Town"), when it's a piece of the drawing. */
  kind?: string
  /** The name the pin has already, to begin the search with. */
  startText?: string
  /** What the way out is called: "Just a pin" or "Leave it unlinked". */
  plain: string
  onDone: (choice: PlaceChoice) => void
  /** Closed without choosing. */
  onClose: () => void
}) {
  const words = useWords()
  const [text, setText] = useState(startText)
  const [ask, setAsk] = useState(askOnPlace)
  const [busy, setBusy] = useState(false)
  /** The place whose map is about to be drawn (the "Draw a new map" box is showing). */
  const [drawFor, setDrawFor] = useState<Entity>()
  const here = useMemo(
    () => ({
      mapId: map.id,
      taken: new Set(pins.map((p) => p.entityId).filter((id): id is string => !!id)),
      takenMaps: new Set(pins.map((p) => p.childMapId).filter((id): id is string => !!id)),
    }),
    [map.id, pins],
  )
  const picks = useMemo(() => placePicks(text, entities, maps, here), [text, entities, maps, here])
  const fresh = isNewName(text, entities)
  const name = text.trim()
  // A new place goes inside the place this map shows: a town put on the continent's map is in the continent.
  const parent = map.locationId ? entities.find((e) => e.id === map.locationId && isPlace(e)) : undefined

  const make = async () => {
    const e = blankEntity(worldId, 'location', name)
    if (parent) e.parentId = parent.id
    await db.entities.add(e)
    return e
  }
  const once = async (work: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    try {
      await work()
    } finally {
      setBusy(false)
    }
  }

  if (drawFor)
    return (
      <NewDrawnMap
        worldId={worldId}
        startName={drawFor.name}
        startAs={mapKindUnder(map)}
        locationId={drawFor.id}
        lede={`A map of “${drawFor.name}”. It opens from the pin on “${map.name}” and from the place’s page.`}
        // backing out keeps the place: it is linked, and its map can be drawn another day
        onClose={() => onDone({ entity: drawFor })}
        onCreated={async (id) => onDone({ entity: drawFor, map: await db.maps.get(id), drawn: true })}
      />
    )

  return (
    <Modal title="What is here?" onClose={onClose}>
      <form
        className="form place-prompt"
        onSubmit={(e) => {
          e.preventDefault()
          // Enter takes the best fit; a name nothing fits is a new place
          if (picks.length && name) onDone(picks[0])
          else if (fresh) void once(async () => onDone({ entity: await make() }))
        }}
      >
        <label>
          <span>
            {kind ? `The place or map this ${kind.toLowerCase()} stands for` : 'The place or map this stands for'} <Help topic="placePrompt" />
          </span>
          <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Find one by name, or type a new name" maxLength={120} />
        </label>
        {picks.length > 0 && (
          <ul className="place-picks" aria-label={name ? 'What fits that name' : 'Your places and maps'}>
            {picks.map((p) => {
              const e = p.entity
              const what = [e ? typeLabel(e, { id: worldId }).one : 'Map', e && p.map ? 'has a map' : '', p.taken ? 'already on this map' : ''].filter(Boolean).join(' · ')
              return (
                <li key={e?.id ?? p.map!.id}>
                  <button type="button" className="place-pick" onClick={() => onDone(p)}>
                    <span aria-hidden="true">{e ? ENTITY_LABELS[e.type].icon : '🗺️'}</span>
                    <span className="place-name">{e?.name ?? p.map!.name}</span>
                    <small className="muted">{what}</small>
                  </button>
                  {e && isPlace(e) && !p.map && (
                    <button type="button" className="small place-draw" aria-label={`Link “${e.name}” and draw its map`} onClick={() => setDrawFor(e)}>
                      Draw its map
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {name && !picks.length && <p className="muted small">Nothing has that name yet.</p>}
        {fresh && (
          <div className="place-new">
            <button type="button" className="primary" disabled={busy} onClick={() => once(async () => onDone({ entity: await make() }))}>
              + New place “{name}”
            </button>
            <button type="button" disabled={busy} onClick={() => once(async () => setDrawFor(await make()))}>
              + New place, and draw its map
            </button>
            <small className="muted">
              A new place starts {words.hidden}
              {parent ? `, inside “${parent.name}”` : ''}.
            </small>
          </div>
        )}
        <div className="row spread place-foot">
          <label className="inline-check small">
            <input
              type="checkbox"
              checked={ask}
              onChange={(e) => {
                setAsk(e.target.checked)
                setAskOnPlace(e.target.checked)
              }}
            />{' '}
            Ask this each time
          </label>
          <button type="button" onClick={onClose}>
            {plain}
          </button>
        </div>
      </form>
    </Modal>
  )
}
