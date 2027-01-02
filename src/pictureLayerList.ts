import type { GmScreen, PictureLayer, World, WorldMap } from './db'
import { underlayOf } from './mapDrawing'

/**
 * The pictures laid over an uploaded map, as a list: nothing here draws or saves (src/pictureLayers.ts does).
 * The list is gmScreen.pictureLayers, the top picture first.
 */

/** The most pictures one map takes: each is a file of the world, and all of them are drawn at once. */
export const MOST_LAYERS = 20

/** The most layers of one map players can lift: each is one more whole picture of the map in the cloud space. */
export const MOST_LIFTS = 3

const text = (v: unknown): v is string => typeof v === 'string' && !!v

/** How solid a layer is drawn, kept to what can be drawn and seen. */
export const solidOf = (l: Pick<PictureLayer, 'opacity'>) => (typeof l.opacity === 'number' && l.opacity >= 0 ? Math.min(1, Math.max(0.1, l.opacity)) : 1)

/**
 * The list as it can be used, whatever is in it (it can come from a backup). Only a plain yes counts as shown to
 * players, or as one they can lift: that only on a layer shown to them, and only for the first MOST_LIFTS.
 */
export function cleanPictures(list: unknown): PictureLayer[] {
  const seen = new Set<string>()
  let lifts = 0
  return (Array.isArray(list) ? list : []).flatMap((l: Partial<PictureLayer> | null) => {
    if (!l || !text(l.id) || !text(l.imageId) || seen.has(l.id)) return []
    seen.add(l.id)
    const solid = solidOf(l)
    return [
      {
        id: l.id,
        name: (typeof l.name === 'string' && l.name.trim().slice(0, 60)) || 'Picture',
        imageId: l.imageId,
        ...(l.players === true ? { players: true as const } : {}),
        ...(l.players === true && l.lift === true && lifts++ < MOST_LIFTS ? { lift: true as const } : {}),
        ...(l.off === true ? { off: true as const } : {}),
        ...(solid < 1 ? { opacity: solid } : {}),
      },
    ]
  })
}

/** A map's picture layers, the top one first. None on a player's or a reader's copy: their world has no gmScreen. */
export const picturesOver = (world: Pick<World, 'gmScreen'> | null | undefined, mapId: string) => cleanPictures(world?.gmScreen?.pictureLayers?.[mapId])

/** The ones painted into what players get, the top one first. */
export const shownPictures = (list: readonly PictureLayer[]) => list.filter((l) => l.players)

/** The ones players can lift off their own map, the top one first: that is the order they come off in. */
export const liftablePictures = (list: readonly PictureLayer[]) => list.filter((l) => l.players && l.lift)

/** Each picture players can have of a map with layers they can lift: how many are off, the name of the last one, and the layers still on it. */
export const liftSteps = (list: readonly PictureLayer[]) =>
  liftablePictures(list).map((l, i, all) => ({ n: i + 1, name: l.name, on: shownPictures(list).filter((x) => !all.slice(0, i + 1).includes(x)) }))

/** What `GmScreen.pictureTurns` counts a layer's “Players can lift this” under, beside who sees it (its own id). */
export const liftTurn = (id: string) => `lift:${id}`

/** `GmScreen.pictureTurns` after a change of one map's list: one more for each layer shown, hidden, or deleted while it was shown, and the same for whether players can lift it. */
export function turnsAfter(turns: GmScreen['pictureTurns'], was: readonly PictureLayer[], next: readonly PictureLayer[]): GmScreen['pictureTurns'] {
  const out = { ...turns }
  for (const id of new Set([...was, ...next].map((l) => l.id))) {
    const [before, after] = [was, next].map((list) => list.find((l) => l.id === id))
    for (const [key, had, now] of [[id, !!before?.players, !!after?.players], [liftTurn(id), !!before?.lift, !!after?.lift]] as const)
      if (now !== had) out[key] = { n: (out[key]?.n ?? 0) + 1, players: now }
  }
  return Object.keys(out).length ? out : turns
}

/** What a picture layer goes by in the address's `hide=`, beside the named layers: its id, never its name. */
export const pictureKey = (l: Pick<PictureLayer, 'id'>) => `picture:${l.id}`

/** The ones on the GM's own map now: by what is hidden (`hide=`), or when nothing says, all but those that start hidden. */
export const visiblePictures = (list: readonly PictureLayer[], hidden?: ReadonlySet<string>) => list.filter((l) => (hidden ? !hidden.has(pictureKey(l)) : !l.off))

/** An uploaded picture, drawn on or not: the maps that are offered picture layers (a map drawn here has the builder's own). */
export const takesPictures = (map: Pick<WorldMap, 'drawing'>) => !map.drawing || !!underlayOf(map)

const named = (list: readonly PictureLayer[]) => list.map((l) => `“${l.name}”`).join(', ')
/** “Snow”, “Roof” and “Floor”. */
export const namesOf = (list: readonly { name: string }[]) => list.map((l) => `“${l.name}”`).join(', ').replace(/, (“[^“]*)$/, ' and $1')

/** For taking the fog off a map: what players can lift from then on. Nothing where they can lift none. */
export const liftWords = (list: readonly PictureLayer[], building: boolean) => (liftablePictures(list).length ? `${building ? 'Readers' : 'Players'} can then also lift ${namesOf(liftablePictures(list))} off it. ` : '')

/** For a review: the picture players get of a map with layers on it, and what of them stays. Undefined for a map with none. */
export function pictureWords(map: Pick<WorldMap, 'fog'>, list: readonly PictureLayer[], secrets: boolean, hidden: string): { see: string; kept: string[] } | undefined {
  if (!list.length) return undefined
  const shown = shownPictures(list)
  const mine = list.filter((l) => !l.players)
  const lifted = map.fog?.on ? [] : liftablePictures(list)
  const without = secrets ? `, without the pieces you marked ${hidden}` : ''
  return {
    see: `The picture${shown.length ? `, with ${shown.length === 1 ? 'your layer' : 'your layers'} ${named(shown)} on it` : ''}${without}${map.fog?.on ? ', under the fog: only what you’ve uncovered' : ''}${lifted.length ? `. They can lift ${namesOf(lifted)} off it, and read ${lifted.length === 1 ? 'that name' : 'those names'}` : ''}`,
    kept: mine.length ? [`${mine.length === 1 ? 'The picture layer' : 'The picture layers'} ${named(mine)}`] : [],
  }
}
