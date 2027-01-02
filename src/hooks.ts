import { liveQuery, type Subscription } from 'dexie'
import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { useParams } from 'react-router-dom'
import { db, isStoryPage, type Asset, type Campaign, type Entity, type Session, type WorldMap } from './db'
import { copyTail, idHere, resolveWorld, usePathsVersion } from './paths'
import { useViewMode } from './viewMode'
import { revealDue } from './revealDue'
import { askIfPicturesKept } from './pictures'
import { outOfRoom } from './undo'
import { byName } from './text'
import { previewedCampaigns, reachesPlayer } from './campaignRule'

/** Object URL for a stored asset, revoked automatically. */
export function useAssetUrl(assetId: string | undefined) {
  return usePicture(assetId).url
}

/** The same, with the file's row (`file`), and whether it is `missing`: looked for, and not on this device or not to be read. */
export function usePicture(assetId: string | undefined) {
  const asset = useLiveQuery(async () => {
    if (!assetId) return undefined
    try {
      return (await db.assets.get(assetId)) ?? null
    } catch {
      void askIfPicturesKept()
      return null
    }
  }, [assetId])
  return { url: useBlobUrl(asset ?? undefined), file: asset ?? undefined, missing: asset === null }
}

export function useBlobUrl(asset: Asset | undefined) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!asset) return setUrl(undefined)
    const u = URL.createObjectURL(asset.blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [asset])
  return url
}

export function useWorld() {
  const { worldId: param = '' } = useParams()
  usePathsVersion()
  const worldId = resolveWorld(param)
  // null once we know the world isn't on this device (undefined means still loading).
  const world = useLiveQuery(async () => (await db.worlds.get(worldId)) ?? null, [worldId])
  return { worldId, world }
}

/** What useVisibleEntities gives while the pages are still being read: empty, but not "there are none". */
const READING: Entity[] = []

/** Whether a list from useVisibleEntities is still being read, so a screen shows "Loading" and not "No pages yet". */
export const stillReading = (pages: Entity[]) => pages === READING

/**
 * A map, campaign, session or page of the open world, from the id in the address: looked up as it
 * is, and if this world has none by that id, as this copy of the world keeps it (see idHere in
 * paths.ts). So a link the GM copies from their address bar opens for a player, and a player's
 * link opens for the GM (also when the GM's world and a player's copy are on one device).
 * Whether the viewer may see it is still up to the screen. Null when it isn't there; undefined
 * while still looking.
 */
export function useFromAddress<K extends keyof FromAddress>(table: K, id: string) {
  const { worldId, world } = useWorld()
  // Until the world has loaded there's no telling which copy this is.
  const tail = world === undefined ? undefined : copyTail(world?.shared)
  return useLiveQuery(async () => {
    const get = (x: string) => db[table].get(x) as Promise<FromAddress[K] | undefined>
    const found = await get(id)
    if (found?.worldId === worldId) return found
    if (tail === undefined) return undefined
    const here = idHere(id, tail)
    // One from another world on this device is handed back as it is: the screen says it isn't here.
    return (here !== id ? await get(here) : undefined) ?? found ?? null
  }, [table, id, worldId, tail])
}
/** The things whose id is in their address. */
interface FromAddress {
  maps: WorldMap
  campaigns: Campaign
  sessions: Session
  entities: Entity
}

interface SharedQuery {
  value: unknown
  listeners: Set<() => void>
  sub?: Subscription
  stop?: ReturnType<typeof setTimeout>
}
const sharedQueries = new Map<string, SharedQuery>()

/**
 * Like useLiveQuery, but every part of the screen asking the same question (`key`) shares one live
 * query. The page list is wanted by the sidebar, the playing bar, search and the screen itself: with
 * one query, a saved page makes the app read the world's pages once, not once for each of them. The
 * query stops a moment after the last part using it goes (so a screen change doesn't start it again).
 */
function useSharedLiveQuery<T>(key: string, query: () => Promise<T>): T | undefined {
  let entry = sharedQueries.get(key)
  if (!entry) {
    entry = { value: undefined, listeners: new Set() }
    sharedQueries.set(key, entry)
  }
  const e = entry
  const subscribe = useCallback(
    (listener: () => void) => {
      clearTimeout(e.stop)
      e.listeners.add(listener)
      e.sub ??= liveQuery(query).subscribe({
        next: (v) => {
          e.value = v
          e.listeners.forEach((l) => l())
        },
        error: () => {},
      })
      return () => {
        e.listeners.delete(listener)
        if (e.listeners.size) return
        e.stop = setTimeout(() => {
          if (e.listeners.size) return
          e.sub?.unsubscribe()
          if (sharedQueries.get(key) === e) sharedQueries.delete(key)
        }, 2000)
      }
    },
    // The key says everything the query depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [e],
  )
  return useSyncExternalStore(subscribe, () => e.value as T | undefined)
}

/** All entities in the world the current viewer is allowed to see (templates aren't real pages, so they're left out). */
export function useVisibleEntities(worldId: string) {
  const { isGM, previewAs } = useViewMode()
  const as = previewAs?.userId
  const playing = isGM ? undefined : previewAs?.characterIds
  return (
    useSharedLiveQuery(
      `pages/${worldId}/${isGM ? 'gm' : 'player'}/${as ?? ''}/${playing?.join(',') ?? ''}`,
      async () => {
        // As one player: a campaign's pages only if one of their characters plays in it (like the server).
        const camps = await previewedCampaigns(worldId, playing)
        const list = await db.entities
          .where({ worldId })
          // Stories and their chapters are pages too, but they live on the Stories screen (useStoryPages).
          .filter((e) => !e.template && !isStoryPage(e) && (isGM || e.visibility === 'players' || (!!as && !!e.revealedTo?.includes(as)) || revealDue(e)))
          .filter((e) => !camps || reachesPlayer(e, camps.withheld, !!as && !!e.revealedTo?.includes(as)))
          .toArray().then(byName)
        if (isGM) return list
        // Like the server’s copy: a page it sits in or under, or a carrier, that the player can’t see isn’t named (for every kind of page).
        const seen = new Set(list.map((e) => e.id))
        return list.map(asPlayerSees).map((e) => ({
          ...e,
          // A detail that links to a page the player can't see isn't sent at all (src/details.ts).
          fields: e.fields.filter((f) => !f.to || seen.has(f.to)),
          parentId: e.parentId && seen.has(e.parentId) ? e.parentId : undefined,
          heldBy: e.heldBy && (e.heldBy === 'party' || seen.has(e.heldBy)) ? e.heldBy : undefined,
        }))
      },
    ) ?? READING
  )
}

/**
 * The world's stories and their chapters, as the viewer may see them (src/story.ts). For anyone but
 * the GM that is the ones made Public, a chapter only with its story, and (previewing as a player)
 * each as that player's copy has it. Undefined while still reading.
 */
export function useStoryPages(worldId: string) {
  const { isGM, previewAs } = useViewMode()
  const as = previewAs?.userId
  return useSharedLiveQuery(`stories/${worldId}/${isGM ? 'gm' : 'player'}/${as ?? ''}`, async () => {
    const list = await db.entities
      .where('[worldId+type]')
      .equals([worldId, 'custom'])
      .filter((e) => isStoryPage(e) && !e.template && (isGM || e.visibility === 'players' || (!!as && !!e.revealedTo?.includes(as)) || revealDue(e)))
      .toArray()
    if (isGM) return list
    const seen = new Set(list.map((e) => e.id))
    return list.map(asPlayerSees).map((e) => ({ ...e, parentId: e.parentId && seen.has(e.parentId) ? e.parentId : undefined }))
  })
}

/**
 * A page as a player's copy has it, for the GM's player preview: GM notes gone, a page revealed to
 * one player flagged as theirs, and a status, links and clocks the players don't know left out. The server does the
 * same in public.player_view; player copies already arrive this way.
 */
export function asPlayerSees(e: Entity): Entity {
  return {
    ...e,
    gmNotes: '',
    secretForYou: e.secretForYou || e.visibility !== 'players',
    visibility: 'players',
    status: e.statusKnown ? e.status : undefined,
    // Links and clocks players haven't been told about (links to pages they can't see drop out where they're shown).
    relations: e.relations?.filter((r) => r.known),
    clocks: e.clocks?.filter((c) => c.known),
    objectives: e.objectives?.filter((o) => o.known),
    rewards: e.rewards?.filter((r) => r.known),
    // Links to pages the player can't see also drop out, where the pages they can see are known (playersDetails).
    fields: e.fields.filter((f) => !f.gm),
    aliases: undefined,
    gmTags: undefined,
  }
}

/**
 * Pages that start a tree of places: no parent, a parent that isn't there, or (for old bad data where
 * places sit inside each other in a loop) the first of the loop, so nothing drops out of the lists.
 */
export function treeRoots(entities: Entity[]): Set<string> {
  const byId = new Map(entities.map((e) => [e.id, e]))
  const roots = new Set<string>()
  for (const e of entities) {
    if (!e.parentId || !byId.has(e.parentId)) {
      roots.add(e.id)
      continue
    }
    // Walk up: if we come back round to this page it's in a loop, and the lowest id of the loop is its root.
    let low = e.id
    let p: Entity | undefined = byId.get(e.parentId)
    for (let n = 0; p && p.id !== e.id && n < entities.length; n++) {
      if (p.id < low) low = p.id
      p = p.parentId ? byId.get(p.parentId) : undefined
    }
    if (p && p.id === e.id && low === e.id) roots.add(e.id)
  }
  return roots
}

/** The world's page templates (GM only). */
export function useTemplates(worldId: string) {
  // Read once for every screen that asks (the sidebar holds it), not again on each page opened (SPEED-7).
  return useSharedLiveQuery(`templates/${worldId}`, () => db.entities.where({ worldId }).filter((e) => !!e.template).toArray().then(byName)) ?? READING
}

/** Files bigger than this can't go to the cloud (the free plan's limit per file), so they stay on this device only. The Files page checks first. */
export const BIG_FILE = 50 * 1024 * 1024

/** Says plainly that the device is full, for whoever shows the error (outOfRoom still knows it for one). */
export const noRoomFor = (what: string) =>
  Object.assign(new Error(`Not enough room on this device for ${what}. Free some space (old recordings, big files, or Recently deleted in World settings › Data and backups), then try again.`), {
    name: 'QuotaExceededError',
  })

export async function saveFileAsAsset(worldId: string, file: File | Blob, name: string, tags: string[] = []) {
  const id = crypto.randomUUID()
  try {
    await db.assets.add({
      id,
      worldId,
      name,
      mime: file.type || 'application/octet-stream',
      size: file.size,
      blob: file,
      tags,
      visibility: 'gm',
      createdAt: Date.now(),
    })
  } catch (err) {
    throw outOfRoom(err) ? noRoomFor(`“${name}”`) : err
  }
  return id
}

export function imageSize(file: Blob): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight })
      URL.revokeObjectURL(url)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Couldn’t read that picture. Use a JPEG, PNG or WebP.'))
    }
    img.src = url
  })
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(1)} MB`
  // "10 GB", not "10240.0 MB" (a browser's room is often a round number of them).
  return `${Number((n / 1024 ** 3).toFixed(1))} GB`
}
