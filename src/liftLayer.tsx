import { useEffect, useMemo, useRef, useState } from 'react'
import { Stack } from '@phosphor-icons/react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Pin, type WorldMap } from './db'
import { Help } from './help'
import { Ico } from './icons'
import { keepFocus } from './keepFocus'
import { besideOf, isLiftPin, liftsOn, ordinaryOf, type Lift } from './liftPins'
import { namesOf } from './pictureLayerList'
import { Said } from './said'
import './liftLayer.css'

/**
 * “Lift a layer”: on a player's own view of a map (and the GM's view as one), the layers they may take off it,
 * the top one first (src/liftPins.ts). Choosing one shows the picture with it and every one above it that can be
 * lifted off; pins, tokens and lines stay as they are. The choice is this device's own, kept nowhere in the world
 * and never sent: it goes when the page is loaded again, or when that layer can't be lifted any more.
 */

/** What is lifted on each map, by the map's id, while the app is open. */
const lifted = new Map<string, { n: number; name: string }>()

/** What this reader can lift off a map, and what they have. `pins`: the map's, as this reader has them (undefined: not read yet). `off`: for the GM, whose map has the layers themselves. */
export function useLifts(map: Pick<WorldMap, 'id' | 'fog' | 'imageId' | 'playerImageId'>, pins: readonly Pin[] | undefined, off: boolean) {
  const some = !off && !!pins?.some(isLiftPin)
  const ordinary = ordinaryOf(map)
  // The picture of the map they have now, by its time and size: a lifted one made beside another isn't offered.
  const read = useLiveQuery(async () => ({ of: ordinary, beside: some ? besideOf(await db.assets.get(ordinary)) : undefined, some }), [some, ordinary])
  // (the answer to the question before this one is none)
  const looked = read?.of === ordinary && read.some === some
  const beside = looked ? read.beside : undefined
  const lifts = useMemo(() => (off ? [] : liftsOn(pins ?? [], { fog: map.fog }, beside)), [off, pins, map.fog, beside])
  const [, again] = useState(0)
  const was = off ? undefined : lifted.get(map.id)
  const on = was && lifts.find((l) => l.n === was.n && l.name === was.name)
  useEffect(() => {
    if (pins && looked && was && !on) lifted.delete(map.id)
  }, [pins, looked, was, on, map.id])
  const lift = (l: Lift | undefined) => {
    if (l) lifted.set(map.id, { n: l.n, name: l.name })
    else lifted.delete(map.id)
    again((x) => x + 1)
  }
  return { lifts, on, lift }
}

/**
 * `ready`: the picture with that layer off is on this device. It lies over the map, beside Leaflet's own box and not in
 * it: in there two quick taps (open the list, choose) were a double tap to Leaflet, and the map zoomed in.
 */
export function LiftLayer({ lifts, on, lift, ready }: ReturnType<typeof useLifts> & { ready: boolean }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const above = (l: Lift) => lifts.filter((x) => x.n < l.n)
  const off = on ? namesOf([...above(on), on]) : ''
  const putBack = () => {
    keepFocus(() => box.current?.querySelector<HTMLElement>('.lift-open'))
    lift(undefined)
  }
  return (
    <div className="lift-layer" ref={box} onKeyDown={(e) => {
      if (e.key !== 'Escape' || !open) return
      e.stopPropagation()
      setOpen(false)
      box.current?.querySelector<HTMLElement>('.lift-open')?.focus()
    }}>
      <button type="button" className="lift-open" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Ico as={Stack} /> Lift a layer
      </button>
      {open && (
        <div className="lift-list" role="group" aria-label="Lift a layer">
          <span className="lift-head muted small">
            See what is under <Help topic="liftLayer" keep />
          </span>
          {lifts.map((l) => (
            <button key={l.n} type="button" aria-pressed={on?.n === l.n} className={on?.n === l.n ? 'on' : ''} onClick={() => lift(l)}>
              {l.name}
              {l.n > lifts[0].n && <span className="small">and {namesOf(above(l))}</span>}
            </button>
          ))}
        </div>
      )}
      {on && (
        <div className="lift-now">
          <span className="small">{ready ? `Without ${off}` : `Fetching the map without ${off}…`}</span>
          <button type="button" onClick={putBack}>
            Put it back
          </button>
        </div>
      )}
      <Said text={on ? (ready ? `The map without ${off}` : '') : 'Every layer is on the map'} />
    </div>
  )
}
