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
 * on to start. It never reveals a page, and never offers a pin that would tell players something new by
 * being there: see `offered`.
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
  const choice = { on: true }
  return {
    count: pins.length,
    node: <PinsTick pins={pins} nameOf={(p) => p.label.trim() || names.get(p.entityId!) || 'Pin'} building={building} onChange={(on) => (choice.on = on)} />,
    done: async () => {
      if (!choice.on) return undefined
      // (looked at again as they are now: a page hidden while the question was open keeps its pin)
      const asked = new Set(pins.map((p) => p.id))
      const go = (await pinsOf(mapId)).filter((p) => asked.has(p.id)).map((p) => p.id)
      if (!go.length) return undefined
      await db.pins.where('id').anyOf(go).modify({ visibility: 'players' })
      return {
        count: go.length,
        undo: async () => void (await db.pins.where('id').anyOf(go).modify({ visibility: 'gm' })),
      }
    },
  }
}

function PinsTick({ pins, nameOf, building, onChange }: { pins: Pin[]; nameOf: (p: Pin) => string; building?: boolean; onChange: (on: boolean) => void }) {
  const [on, setOn] = useState(true)
  const one = pins.length === 1
  const layers = [...new Set(pins.flatMap((p) => (p.category?.trim() ? [p.category.trim()] : [])))]
  const noteOf = (p: Pin) => linkWordsOnly(stripSecrets(p.note ?? '')).trim()
  return (
    <div className="pins-with-map">
      <label className="inline-check">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            setOn(e.target.checked)
            onChange(e.target.checked)
          }}
        />{' '}
        {building ? `Also make public the ${one ? 'pin' : `${pins.length} pins`} of ${one ? 'a page' : 'pages'} readers can already see` : `Also show the ${one ? 'pin' : `${pins.length} pins`} of ${one ? 'a page' : 'pages'} players can already see`}
      </label>
      {/* (a pin's note goes out with it, so its words are here to be read first) */}
      <ul className="small muted">
        {pins.map((p) => (
          <li key={p.id}>
            {nameOf(p)}
            {noteOf(p) && <>, with its note: “{noteOf(p)}”</>}
          </li>
        ))}
        {layers.length > 0 && <li>{layers.length === 1 ? 'The name of their layer' : 'The names of their layers'}: {layers.map((l) => `“${l}”`).join(', ')}</li>}
      </ul>
    </div>
  )
}
