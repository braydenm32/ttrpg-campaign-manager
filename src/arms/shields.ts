/** The shield shapes, each 100 wide with its top at 0: an outline as points and the point everything is centred on. */
import { arc, bezier, type Poly, type Pt } from './geometry'
import type { ShieldId } from './model'

export interface Shield {
  /** How tall it is. */
  h: number
  /** The middle of the field: where a cross's arms meet. */
  c: Pt
  /** Clockwise from the top left. */
  outline: Poly
}

const mirrored = (right: Pt[]): Pt[] =>
  right
    .slice(0, -1)
    .reverse()
    .map(([x, y]): Pt => [100 - x, y])

function heater(): Shield {
  const right: Pt[] = [[100, 0], [100, 38], ...bezier([100, 38], [100, 78], [74, 104], [50, 118])]
  return { h: 118, c: [50, 47], outline: [[0, 0], ...right, ...mirrored(right).slice(0, -1)] }
}

function spanish(): Shield {
  return { h: 112, c: [50, 50], outline: [[0, 0], [100, 0], ...arc([50, 62], 50, 50, 0, 180, 28)] }
}

function kite(): Shield {
  const top = arc([50, 36], 50, 36, 180, 360, 24)
  const right = bezier([100, 36], [100, 84], [72, 120], [50, 142], 16)
  return { h: 142, c: [50, 56], outline: [...top, ...right, ...mirrored([[100, 36], ...right]).slice(0, -1)] }
}

function targe(): Shield {
  return { h: 100, c: [50, 50], outline: arc([50, 50], 50, 50, -90, 270, 48).slice(0, -1) }
}

function notched(): Shield {
  const right: Pt[] = [[50, 0], ...bezier([50, 0], [64, 11], [86, 12], [100, 2], 10), ...bezier([100, 2], [94, 22], [100, 40], [100, 58], 8), ...bezier([100, 58], [100, 92], [70, 106], [50, 120])]
  return { h: 120, c: [50, 52], outline: [...right, ...mirrored(right).slice(0, -1)] }
}

export const SHIELD: Record<ShieldId, Shield> = {
  heater: heater(),
  spanish: spanish(),
  kite: kite(),
  targe: targe(),
  lozenge: { h: 120, c: [50, 60], outline: [[50, 0], [100, 60], [50, 120], [0, 60]] },
  banner: { h: 116, c: [50, 54], outline: [[0, 0], [100, 0], [100, 116], [0, 116]] },
  notched: notched(),
}
