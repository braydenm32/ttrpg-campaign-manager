import type { Asset, PictureLayer } from './db'
import { solidOf } from './pictureLayerList'

/**
 * Whether the painted picture players get of a map (its mark, `Asset.paintedFrom`) is the one the GM's list
 * of layers asks for: the sums alone, so they can be tested without a browser. src/pictureSettle.ts acts on them.
 *
 * A mark is `size;own|layer|layer`: the picture's own size, then what it was painted from, the map's own
 * picture (`id@time:size`) and each shown layer (`id@time:size*solid`), the top one first.
 */

/** The mark of the plain dark picture players get where the real one can't be painted (coverFor in src/pictureLayers.ts). */
export const COVER = 'cover'

/** One file as a mark names it, or 'gone' where it isn't on this device. */
export type Stamp = string
/** The file as it is: it changes whenever its picture is painted again. The server writes it the same way (supabase/migrations/20270102100000_lift_guard.sql). */
export const stamp = (a: Pick<Asset, 'id' | 'updatedAt' | 'createdAt' | 'size'> | undefined): Stamp => (a ? `${a.id}@${a.updatedAt ?? a.createdAt}:${a.size}` : 'gone')
export interface Wanted {
  /** The map's own picture: its id, and its stamp. */
  own: { id: string; stamp: Stamp }
  /** The layers shown to players, the top one first, each with its file's stamp. */
  shown: readonly { layer: PictureLayer; stamp: Stamp }[]
  /** Something drawn on the map is GM only. */
  secrets: boolean
}

/**
 * - `same`: painted from the list as it stands (a file that isn't here is known by its id);
 * - `cover`: the plain dark picture, which holds nothing at all;
 * - `behind`: out of date, but nothing in it is GM only now, and nothing shows that a shown layer covers;
 * - `unsafe`: it may hold something GM only (a layer since hidden or deleted, a piece since marked), or lack
 *   a layer that covers something.
 */
export type Fit = 'same' | 'cover' | 'behind' | 'unsafe'

const entry = (text: string) => {
  const m = /^(.*)@(\d+):(\d+)(?:\*([\d.]+))?$/.exec(text)
  return m ? { id: m[1], time: Number(m[2]), stamp: `${m[1]}@${m[2]}:${m[3]}`, solid: Number(m[4] ?? 1) } : undefined
}

/** When the map's own picture that a players' picture was painted from was made: newer than the one here, that one hasn't arrived. */
export const paintedAt = (mark: string | undefined) => entry(mark?.slice(mark.indexOf(';') + 1).split('|')[0] ?? '')?.time

/** `ignoreOwn`: the map's own picture here is older than the one it was painted from, so it can't be compared. */
export function fitOf(picture: { paintedFrom?: string; size: number } | undefined, want: Wanted, ignoreOwn = false): Fit {
  const shown = want.shown
  // None at all: players get the map's own picture.
  if (!picture) return shown.length ? 'unsafe' : 'same'
  const mark = picture.paintedFrom
  const [size, key] = mark ? [mark.slice(0, mark.indexOf(';')), mark.slice(mark.indexOf(';') + 1)] : ['', '']
  // Never painted with layers, or drawn over since by an older version of the app: it has no layer on it.
  if (!mark || size !== String(picture.size)) return shown.length ? 'unsafe' : mark ? 'behind' : 'same'
  if (key === COVER) return 'cover'
  const [own, ...painted] = key.split('|').map(entry)
  if (!own || painted.some((p) => !p)) return 'unsafe'
  // The same layers in the same order, none paler than it should be: else one is in it that players shouldn't have, or one that covers something isn't.
  if (painted.length !== shown.length || shown.some((s, i) => painted[i]!.id !== s.layer.imageId || painted[i]!.solid < solidOf(s.layer))) return 'unsafe'
  const moved = (now: Stamp, then: string) => now !== 'gone' && now !== then
  if (!ignoreOwn && (own.id !== want.own.id || moved(want.own.stamp, own.stamp))) return want.secrets ? 'unsafe' : 'behind'
  if (shown.some((s, i) => moved(s.stamp, painted[i]!.stamp) || painted[i]!.solid !== solidOf(s.layer))) return 'behind'
  return 'same'
}

/**
 * Whether a picture with a layer lifted off (src/pictureLifts.ts) is the one the list asks for, painted with `on`. Its
 * mark is the same, always given, and after it `|#` and a sum of the drawing where something drawn is GM only
 * (`drawn`). Only a plain yes counts: one that is merely out of date isn't offered either.
 */
export function liftFits(file: { paintedFrom?: string; size: number } | undefined, want: { own: { id: string; stamp: string }; on: readonly PictureLayer[]; stampOf: (fileId: string) => string; drawn: string }, late = false): boolean {
  const [, mark, drawn = ''] = /^(.*?)(?:\|#([0-9a-f]+))?$/.exec(file?.paintedFrom ?? '') ?? []
  if (!file || !mark || drawn !== want.drawn) return false
  return fitOf({ paintedFrom: mark, size: file.size }, { own: want.own, shown: want.on.map((layer) => ({ layer, stamp: want.stampOf(layer.imageId) })), secrets: !!want.drawn }, late) === 'same'
}

/** Whether a fogged picture was painted on this very version of the players' picture (`renderedFrom`, fogKey in src/fog.ts). `newer`: on one this device doesn't have yet. */
export function fogOver(renderedFrom: string | undefined, under: { id: string; time: number; size: number }): 'same' | 'older' | 'newer' {
  const m = /^(.*?):(\d+):(\d+)(?=\D|$)/.exec(renderedFrom ?? '')
  if (!m || m[1] !== under.id) return 'older'
  if (Number(m[2]) === under.time && Number(m[3]) === under.size) return 'same'
  return Number(m[2]) > under.time ? 'newer' : 'older'
}
