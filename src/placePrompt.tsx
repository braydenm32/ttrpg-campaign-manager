import { useMemo, useState } from 'react'
import { Modal } from './components'
import { blankEntity, db, ENTITY_LABELS, kindLabel, typeLabel, type Entity, type EntityType, type Pin, type WorldMap } from './db'
import { Help } from './help'
import { useWords } from './building'
import { isPlace } from './nesting'
import { NewDrawnMap } from './newDrawnMap'
import { askOnPlace, isNewName, mapKindUnder, placePicks, setAskOnPlace } from './placeLink'
import { useTemplateChoice } from './templateChoice'
import './placePrompt.css'

/** What was chosen: a page, a map, or both; `drawn` when the map was made just now, to be drawn. */
export interface PlaceChoice {
  entity?: Entity
  map?: WorldMap
  drawn?: boolean
  /** A region that is a faction's: the caller draws it as a realm. */
  realm?: boolean
}

/**
 * "What is here?": opens when a pin is put down, and as "What is this?" when a region, a road or
 * another line is drawn. Pick the place (or the map) it stands for, or type a new name to make the
 * place, and its map too (for a realm, the page it makes is a faction). The pin itself is the caller's: this only finds or
 * makes what it links, and hands that back.
 */
export function PlacePrompt({
  worldId,
  map,
  entities,
  maps,
  pins,
  kind,
  title = 'What is here?',
  makeAs = 'location',
  orRealm,
  startText = '',
  plain,
  onDone,
  onClose,
  onCancel,
}: {
  worldId: string
  /** The map the pin stands on. */
  map: WorldMap
  entities: Entity[]
  maps: WorldMap[]
  /** The pins already on this map: what they link is offered last. */
  pins: Pin[]
  /** What was put down, in a word ("Town", "road", "realm"), when it isn't a plain pin. */
  kind?: string
  /** What the box is called ("What is this?" for a region or a line). */
  title?: string
  /** The kind of page a new name makes: a place, unless it is a realm's (a faction). */
  makeAs?: EntityType
  /** A plain region: a faction can be made for it too (and one picked counts), which hands it back as a realm. */
  orRealm?: boolean
  /** The name the pin has already, to begin the search with. */
  startText?: string
  /** What the way out is called: "Just a pin" or "Leave it unlinked". */
  plain: string
  onDone: (choice: PlaceChoice) => void
  /** The way out ("Just a pin", "Leave it unlinked"): closed without choosing. */
  onClose: () => void
  /** × or Escape: never mind. Without it, the same as the way out. */
  onCancel?: () => void
}) {
  const words = useWords()
  const [text, setText] = useState(startText)
  const [ask, setAsk] = useState(askOnPlace)
  const [busy, setBusy] = useState(false)
  const { choice, blank } = useTemplateChoice(worldId, makeAs)
  /** The place whose map is about to be drawn (the "Draw a new map" box is showing). */
  const [drawFor, setDrawFor] = useState<Entity>()
  const here = useMemo(
    () => ({
      mapId: map.id,
      // (a token's page isn't a place on this map: src/mapTokens.ts)
      taken: new Set(pins.flatMap((p) => (p.entityId && !p.token ? [p.entityId] : []))),
      takenMaps: new Set(pins.flatMap((p) => (p.childMapId && !p.token ? [p.childMapId] : []))),
      ...(makeAs !== 'location' ? { first: (e: Entity) => e.type === makeAs } : {}),
    }),
    [map.id, pins, makeAs],
  )
  // a faction picked for a plain region makes the region its realm
  const done = (choice: PlaceChoice) => onDone(orRealm && choice.entity?.type === 'faction' ? { ...choice, realm: true } : choice)
  const freshFaction = !!orRealm && isNewName(text, entities, (e) => e.type === 'faction')
  const makeFaction = async () => {
    const e = blankEntity(worldId, 'faction', text.trim())
    await db.entities.add(e)
    return e
  }
  const picks = useMemo(() => placePicks(text, entities, maps, here), [text, entities, maps, here])
  const asPlace = makeAs === 'location'
  const fresh = isNewName(text, entities, asPlace ? undefined : (e) => e.type === makeAs)
  const one = kindLabel(makeAs, worldId).one.toLowerCase()
  const name = text.trim()
  // A new place goes inside the place this map shows: a town put on the continent's map is in the continent.
  const parent = asPlace && map.locationId ? entities.find((e) => e.id === map.locationId && isPlace(e)) : undefined

  const make = async () => {
    const e = blank(name)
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
    <Modal title={title} onClose={onCancel ?? onClose}>
      <form
        className="form place-prompt"
        data-no-ask
        onSubmit={(e) => {
          e.preventDefault()
          // Enter takes the best fit; a name nothing fits is a new place
          if (picks.length && name) done(picks[0])
          else if (fresh) void once(async () => onDone({ entity: await make() }))
        }}
      >
        <label>
          <span>
            {kind ? `The ${asPlace ? 'place' : 'page'} or map this ${kind.toLowerCase()} stands for` : 'The place or map this stands for'} <Help topic="placePrompt" />
          </span>
          <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Find or name a place" maxLength={120} />
        </label>
        {picks.length > 0 && (
          <ul className="place-picks" aria-label={name ? 'What fits that name' : 'Your places and maps'}>
            {picks.map((p) => {
              const e = p.entity
              const what = [e ? typeLabel(e, { id: worldId }).one : 'Map', e && p.map ? 'has a map' : '', p.taken ? 'already on this map' : ''].filter(Boolean).join(' · ')
              return (
                <li key={e?.id ?? p.map!.id}>
                  <button type="button" className="place-pick" onClick={() => done(p)}>
                    <span aria-hidden="true">{e ? (ENTITY_LABELS[e.type]?.icon ?? '📄') : '🗺️'}</span>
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
            {choice}
            <button type="button" className="primary" disabled={busy} onClick={() => once(async () => onDone({ entity: await make() }))}>
              + New {one} “{name}”
            </button>
            {asPlace && (
              <button type="button" disabled={busy} onClick={() => once(async () => setDrawFor(await make()))}>
                + New place, and draw its map
              </button>
            )}
            {freshFaction && (
              <button type="button" disabled={busy} onClick={() => once(async () => onDone({ entity: await makeFaction(), realm: true }))}>
                + New {kindLabel('faction', worldId).one.toLowerCase()} “{name}”: it is their realm
              </button>
            )}
            <small className="muted">
              A new {one} starts {words.hidden}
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
