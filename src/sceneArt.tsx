import { useLiveQuery } from 'dexie-react-hooks'
import { Image as ImageIcon } from '@phosphor-icons/react'
import { db, type SceneArt, type World } from './db'
import { useAssetUrl, useBlobUrl } from './hooks'
import { schedule } from './cloud/sync'
import { unshowableImages } from './showing'
import { Help } from './help'
import { Ico } from './icons'
import { toast } from './undo'
import './speaking.css'

/**
 * Scene art: a picture behind everything on the table screen (the TV, or a player's own table
 * screen) and behind the live card in players' Common Room, to set the mood of a place. It stays up
 * until the GM takes it down or puts up another, and a planned scene can bring its own (PrepScene.art).
 *
 * World.sceneArt holds only the picture's id. The server sends that one picture to joined players
 * while it's up (public.player_view, 20261212000000_scene_art.sql), never to a share link, and the
 * public copy of the world never has it. A map picture players mustn't see (the clean picture of a
 * fogged map, the GM's copy of a map with secrets on it) is never put up: its players' copy goes up
 * instead, or nothing. With the curtain down it waits behind it (gmScreen.held), as what's shown does.
 */

/** Changes what waits behind the curtain (gmScreen, which players never get). */
async function holdArt(worldId: string, art: SceneArt | null | undefined) {
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      const held = { handouts: [], reveal: [], ...w.gmScreen?.held }
      if (art === undefined) delete held.sceneArt
      else held.sceneArt = art
      w.gmScreen = { pages: [], rolls: [], ...w.gmScreen, held }
    })
}

/**
 * Puts a picture up as scene art (or takes it down, with null). Gives back a function that puts back
 * what was there before (for Undo), unless something else went up since; false if the picture can't be
 * shown to players at all.
 */
export async function putUpSceneArt(worldId: string, assetId: string | null): Promise<false | (() => Promise<void>)> {
  let id = assetId
  if (id) {
    const instead = await unshowableImages(worldId)
    if (instead.has(id)) {
      const safe = instead.get(id)
      if (!safe) {
        alert('This is the full picture of a fogged map, so players can’t see it. Open the map once so the app can make the fogged copy, then use that.')
        return false
      }
      id = safe
    }
  }
  const art: SceneArt | null = id ? { assetId: id, at: Date.now() } : null
  const before = await db.worlds.get(worldId)
  if (!before) return false
  if (before.screen?.curtain) {
    const was = before.gmScreen?.held?.sceneArt
    await holdArt(worldId, art)
    return async () => {
      const now = (await db.worlds.get(worldId))?.gmScreen?.held?.sceneArt
      if ((now?.at ?? null) === (art?.at ?? null)) await holdArt(worldId, was)
    }
  }
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => void (w.sceneArt = art))
  schedule(200)
  return async () => {
    await db.worlds
      .where('id')
      .equals(worldId)
      .modify((w) => {
        if ((w.sceneArt?.at ?? null) !== (art?.at ?? null)) return
        w.sceneArt = before.sceneArt ?? null
      })
    schedule(200)
  }
}

/** Puts scene art up (or takes it down) with a note and Undo. */
export async function sceneArtWithUndo(worldId: string, assetId: string | null) {
  const curtain = !!(await db.worlds.get(worldId))?.screen?.curtain
  const undo = await putUpSceneArt(worldId, assetId)
  if (!undo) return
  toast(
    assetId
      ? curtain
        ? 'The scene art is ready behind the curtain. It goes up when you open it.'
        : 'The scene art is behind the table screen and players’ live card.'
      : 'The scene art is down.',
    undo,
  )
}

/** The scene art up now on this device's copy of the world (or waiting behind the curtain, for the GM). */
export const sceneArtOf = (world: Pick<World, 'sceneArt' | 'screen'>) => (world.screen?.curtain ? undefined : (world.sceneArt ?? undefined))

/**
 * The picture behind a table screen or the live card, dimmed so what's on top stays easy to read.
 * On the GM's own device it's checked again against the maps, so a map that gained fog or secrets
 * since its picture went up never shows them.
 */
export function SceneBackdrop({ world, className = '' }: { world: World; className?: string }) {
  const art = sceneArtOf(world)
  const blocked = useLiveQuery(async () => (art && !world.shared ? (await unshowableImages(world.id)).has(art.assetId) : false), [art?.assetId, world.id, !!world.shared])
  const url = useAssetUrl(art && blocked === false ? art.assetId : undefined)
  // (The picture's address can lag a moment behind the art being taken down.)
  if (!url || !art || blocked !== false) return null
  return <div key={art.at} className={`scene-backdrop ${className}`} style={{ backgroundImage: `url("${url}")` }} aria-hidden="true" />
}

/** For the GM: what's up as scene art (or waiting behind the curtain), with a way to take it down. */
export function SceneArtNow({ world }: { world: World }) {
  const held = world.gmScreen?.held?.sceneArt
  const art = world.screen?.curtain && held !== undefined ? held : world.sceneArt
  const asset = useLiveQuery(() => (art ? db.assets.get(art.assetId) : undefined), [art?.assetId])
  const url = useBlobUrl(asset)
  if (!art) return null
  return (
    <div className="scene-art-now row" role="status">
      <span className="scene-art-thumb" aria-hidden="true">{url ? <img src={url} alt="" /> : <Ico as={ImageIcon} />}</span>
      <span className="grow small">
        <span className="muted">{world.screen?.curtain && held !== undefined ? 'Scene art behind the curtain' : 'Scene art'}</span> <Help topic="sceneArt" />
        <br />
        <strong>{asset?.name.replace(/\.[^.]+$/, '') ?? 'A picture'}</strong>
      </span>
      <button type="button" className="ghost small" onClick={() => void sceneArtWithUndo(world.id, null)}>
        Take it down
      </button>
    </div>
  )
}
