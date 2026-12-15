/**
 * The way to the drawing code (`drawing.ts`), which is fetched the first time a shield is shown
 * and kept. A page with no arms on it never asks for it.
 */
import { useEffect, useState } from 'react'

export type ArmsLib = typeof import('./drawing')

let lib: ArmsLib | undefined
let wait: Promise<ArmsLib> | undefined

/** Fetches the drawing code once. Await it before drawing arms outside a component (the one web page does). */
export function loadArms(): Promise<ArmsLib> {
  wait ??= import('./drawing').then(
    (m) => (lib = m),
    (e) => {
      // Offline at the wrong moment: the next shield shown asks again.
      wait = undefined
      throw e
    },
  )
  return wait
}

/** The drawing code if it is here already. */
export const armsLib = (): ArmsLib | undefined => lib

/** The drawing code, once it has come: nothing until then. */
export function useArmsLib(): ArmsLib | undefined {
  const [now, setNow] = useState(lib)
  useEffect(() => {
    if (now) return
    let on = true
    loadArms().then(
      (m) => on && setNow(m),
      () => {},
    )
    return () => {
      on = false
    }
  }, [now])
  return now
}
