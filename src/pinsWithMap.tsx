import { useState, type ReactNode } from 'react'
import { reachesPlayer, withheldCampaigns } from './campaignRule'
import { db, type Entity, type Pin, type WorldMap } from './db'
import { linkWordsOnly, secretNamesInPlain } from './links'
import { stripSecrets } from './Markdown'
import { gmOnly } from './mapDrawing'
import { playersPin } from './mapTime'
import { publishable } from './publishGaps'

/**
 * “Also show the 3 pins of pages players can already see” (the owner's 7.2a, JOURNEYS-7): a map revealed
 * on its own leaves every pin on it GM only, the places players already read about too. The review of a
 * map (its own visibility control and “Show this map (live)” on a GM-only map) offers them in one tick,
 * on to start. A pin with a note goes out note and all, and the note may be a spoiler, so each of those
 * has a tick of its own, off to start, with its words beside it. It never reveals a page, and never offers
 * a pin that would tell players something new by being there: see `offered`.
 */

/**
 * Whether a GM-only pin may go out with its map: it stands for a page every player can read now, and
 * nothing on it says more than that. Never a pin of a GM-only page (or of a campaign's page some players
 * don't get), a pin of no page, a token, the party marker, a Hex key note, a pin shown to some players by
 * name, one whose day in the world hasn't come, one on a drawn piece that is itself GM only, or one whose
 * name, note or layer has a GM-only page's name in it. Under fog only a spot counts: a road or a region
 * comes whole once one bend of it is uncovered, so that stays the GM's own choice.
 */
function offered(p: Pin, map: WorldMap, pages: ReadonlyMap<string, Entity>, all: Entity[], reaches: (e: Entity) => boolean, today: Parameters<typeof playersPin>[1]) {
  if (p.visibility !== 'gm' || !publishable(p) || p.revealedTo?.length) return false
  const page = p.entityId ? pages.get(p.entityId) : undefined
  if (!page || page.template || page.visibility !== 'players' || !reaches(page)) return false
  if (!playersPin(p, today)) return false
  if (map.fog?.on && !p.position) return false
  if (p.pieceId && map.drawing?.shapes.some((s) => s.id === p.pieceId && gmOnly(s))) return false
  return !secretNamesInPlain([p.label, stripSecrets(p.note ?? ''), p.category ?? ''].join('\n'), all).length
}

/** The words of a pin's note as players would read them: nothing when it has none, or only a GM-only passage. */
const noteOf = (p: Pin) => linkWordsOnly(stripSecrets(p.note ?? '')).trim()

async function pinsOf(mapId: string) {
  const map = await db.maps.get(mapId)
  if (!map) return []
  const [pins, all, campaigns, world] = await Promise.all([
    db.pins.where({ mapId }).toArray(),
    db.entities.where({ worldId: map.worldId }).filter((e) => !e.template).toArray(),
    db.campaigns.where({ worldId: map.worldId }).toArray(),
    db.worlds.get(map.worldId),
  ])
  // (a player with no character gets the least: what reaches them reaches everyone)
  const withheld = withheldCampaigns(campaigns, [])
  const pages = new Map(all.map((e) => [e.id, e]))
  return pins.filter((p) => offered(p, map, pages, all, (e) => reachesPlayer(e, withheld), world?.calendar))
}

/** What a map's review shows of them, how many pins stay kept, and the reveal itself once the GM said yes. */
export interface PinsWithMap {
  count: number
  node: ReactNode
  /** Shows the ticked pins to players (none, unticked): how many, and the way back. */
  done: () => Promise<{ count: number; undo: () => Promise<void> } | undefined>
}

/** The tick for this map's review; undefined when it has no such pin. */
export async function pinsWithMap(mapId: string, building?: boolean): Promise<PinsWithMap | undefined> {
  const pins = await pinsOf(mapId)
  if (!pins.length) return undefined
  const names = new Map((await db.entities.bulkGet(pins.map((p) => p.entityId!))).flatMap((e) => (e ? [[e.id, e.name] as const] : [])))
  const bare = pins.filter((p) => !noteOf(p))
  const noted = pins.filter(noteOf)
  const choice: Choice = { on: bare.length > 0, noted: new Set() }
  return {
    count: pins.length,
    node: <PinsTick bare={bare} noted={noted} nameOf={(p) => p.label.trim() || names.get(p.entityId!) || 'Pin'} building={building} choice={choice} />,
    done: async () => {
      // Looked at again as they are now: a page hidden while the question was open keeps its pin, and so
      // does a pin whose note isn't the one that was read (or that had none).
      const asked = new Map([...(choice.on ? bare : []), ...noted.filter((p) => choice.noted.has(p.id))].map((p) => [p.id, noteOf(p)]))
      if (!asked.size) return undefined
      const go = (await pinsOf(mapId)).filter((p) => asked.get(p.id) === noteOf(p)).map((p) => p.id)
      if (!go.length) return undefined
      await db.pins.where('id').anyOf(go).modify({ visibility: 'players' })
      return {
        count: go.length,
        undo: async () => void (await db.pins.where('id').anyOf(go).modify({ visibility: 'gm' })),
      }
    },
  }
}

/** What is ticked: the pins with no note in one, each one with a note by itself. */
interface Choice {
  on: boolean
  noted: ReadonlySet<string>
}

function PinsTick({ bare, noted, nameOf, building, choice }: { bare: Pin[]; noted: Pin[]; nameOf: (p: Pin) => string; building?: boolean; choice: Choice }) {
  const [on, setOn] = useState(choice.on)
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const one = bare.length === 1
  const layersOf = (pins: Pin[]) => [...new Set(pins.flatMap((p) => (p.category?.trim() ? [p.category.trim()] : [])))]
  const layers = layersOf(bare)
  const reads = building ? 'readers' : 'players'
  return (
    <div className="pins-with-map">
      {bare.length > 0 && (
        <>
          <label className="inline-check">
            <input
              type="checkbox"
              checked={on}
              onChange={(e) => {
                setOn(e.target.checked)
                choice.on = e.target.checked
              }}
            />{' '}
            {building ? `Also make public the ${one ? 'pin' : `${bare.length} pins`} of ${one ? 'a page' : 'pages'} readers can already see` : `Also show the ${one ? 'pin' : `${bare.length} pins`} of ${one ? 'a page' : 'pages'} players can already see`}
          </label>
          <ul className="small muted">
            {bare.map((p) => (
              <li key={p.id}>{nameOf(p)}</li>
            ))}
            {layers.length > 0 && <li>{layers.length === 1 ? 'The name of their layer' : 'The names of their layers'}: {layers.map((l) => `“${l}”`).join(', ')}</li>}
          </ul>
        </>
      )}
      {/* (a pin's note goes out with it, so its words are here to be read first, and nothing is ticked) */}
      {noted.length > 0 && (
        <div role="group" aria-label={noted.length === 1 ? 'A pin with a note' : 'Pins with a note'} className="pins-noted">
          <p className="small">
            {noted.length === 1 ? `This pin has a note, which goes out with it. Tick it if ${reads} may read it:` : `These pins have a note each, which goes out with them. Tick the ones ${reads} may read:`}
          </p>
          {noted.map((p) => (
            <label key={p.id} className="inline-check">
              <input
                type="checkbox"
                checked={ticked.has(p.id)}
                onChange={(e) => {
                  const next = new Set(ticked)
                  if (e.target.checked) next.add(p.id)
                  else next.delete(p.id)
                  setTicked(next)
                  choice.noted = next
                }}
              />
              <span>
                {nameOf(p)}
                <span className="muted small">
                  “{noteOf(p)}”{layersOf([p]).map((l) => ` On the layer “${l}”.`)}
                </span>
              </span>
            </label>
          ))}
        </div>
      )}
    </div>
  )
}
