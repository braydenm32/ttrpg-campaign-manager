import { db, newId, type WorldMap } from './db'
import { Help } from './help'
import { numberPins } from './mapKey'
import { PIN_COLOURS } from './mapLineKinds'
import { forDevice } from './onPhone'

/**
 * Number the rooms (17c): with the Pin tool picked and “Number rooms” ticked, each click puts down the
 * next number of the map's key (“Room 4”), one after another, with no box to answer. It is an ordinary
 * GM-only point pin with `number`, and the map's numbers and key come on with the first one, so
 * nothing new is kept and players get a room only when it is revealed, as any pin.
 */
export async function putRoomNumber(map: WorldMap, worldId: string, at: [number, number]): Promise<{ n: number; undo: () => Promise<void> }> {
  const turnedOn = !map.numbers
  // the numbers come on first, so the pins already there keep the key's order and this one follows them
  if (turnedOn) {
    await db.maps.update(map.id, { numbers: true })
    await numberPins(map.id, map.height)
  }
  const id = newId()
  const n = await db.transaction('rw', db.pins, async () => {
    const pins = (await db.pins.where({ mapId: map.id }).toArray()).filter((p) => p.kind !== 'line' && !p.party && !p.token && !p.picture)
    const next = Math.max(0, ...pins.map((p) => p.number ?? 0)) + 1
    await db.pins.add({ id, worldId, mapId: map.id, label: `Room ${next}`, kind: 'point', position: at, color: PIN_COLOURS[0], visibility: 'gm', note: '', number: next })
    return next
  })
  return {
    n,
    undo: async () => {
      await db.pins.delete(id)
      if (turnedOn) await db.maps.update(map.id, { numbers: undefined })
    },
  }
}

/** The tick beside the Pin tool. */
export function RoomNumbersTick({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <>
      <label className="inline-check small room-numbers">
        <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} /> Number rooms <Help topic="roomNumbers" keep />
      </label>
      {on && <span className="muted small mark-how">{forDevice('Each click puts down the next number of the key.')}</span>}
    </>
  )
}
