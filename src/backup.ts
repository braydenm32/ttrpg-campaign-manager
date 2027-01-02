import { underlayOf } from './mapDrawing'
import { picturesOver } from './pictureLayerList'
import { isLiftPicture, isLiftPin } from './liftPins'
import { strFromU8, strToU8, Zip, ZipDeflate, ZipPassThrough } from 'fflate'
import { BACKUP_ZIP, openZip, ZipError, type Zip as OpenZip } from './zipSafe'
import { loadInBackground } from './worldLoading'
import { showBoardsOf } from './showBoards'
import { packFilesFor, restorePacks, type PacksInBackup } from './packs/backup'
import { cleanEntity, cleanMap, cleanWorld } from './incoming'
import { db, newId, PARTY, repId, type Asset, type Board, type Campaign, type Entity, type KeepsakeWords, type Pin, type Reputation, type Session, type Sound, type World, type WorldMap } from './db'
import { inApp, saveFile } from './saveFile'
import { ownView, withoutOwn } from './mapSight'
import { carriedTo } from './mapLight'
import { warnUntilClosed } from './undo'
import { errorText } from './errorWords'
import { eachText, holdPictures } from './heldPictures'

/**
 * The newest backup format this app knows. Raise it (and write it below) the day a backup changes in a
 * way an older app would read wrongly: an app that doesn't know the number refuses the file and says to
 * update first (DATASAFE-11), since the stores update people's apps at different times.
 */
export const BACKUP_VERSION = 2

/** Stops at a file made by a newer app than this one, before anything is written. */
export function refuseNewer(b: { version?: unknown }) {
  if (typeof b.version === 'number' && b.version > BACKUP_VERSION)
    throw new Error(`This file was made by a newer version of the Warded Atlas. Update first, then try again: ${inApp() ? 'get the newest version of this app' : 'reload this page'}. Nothing was changed.`)
}

/**
 * A whole world in one file, for backups and moving between devices. Version 2 is a .zip holding
 * world.json plus every uploaded file as it is (fast, and fine for hours of recordings). Version 1,
 * still read, was a single .json with files written out as text (base64), which large worlds outgrew.
 */
export interface WorldBackup {
  format: 'campaign-codex-world'
  version: 1 | typeof BACKUP_VERSION
  exportedAt: string
  world: World
  campaigns: Campaign[]
  entities: Entity[]
  maps: WorldMap[]
  pins: Pin[]
  sessions: Session[]
  /** v1: the file as base64 in data. v2: the file is in the zip at files/<id>. */
  assets: (Omit<Asset, 'blob'> & { data?: string })[]
  /** Added later; older backups don't have them. */
  boards?: Board[]
  sounds?: Sound[]
  /** The party's and characters' reputation (added later still). */
  reputation?: Reputation[]
  /** Set when the session recordings' audio was left out on purpose. The sessions, bookmarks and transcripts are all still here. */
  recordingsLeftOut?: { count: number; bytes: number }
  /** The GM's own map-pack pieces the maps are drawn with (their pictures are in the zip at packs/<key>). */
  packs?: PacksInBackup
}

/** When this device last downloaded a backup of a world, and when a reminder was put off until (device-only). */
export const backupStore = {
  read: (worldId: string, what: 'last' | 'snooze' | 'audioSnooze') => {
    try {
      return Number(localStorage.getItem(`codex.backup.${what}.${worldId}`)) || 0
    } catch {
      return 0
    }
  },
  write: (worldId: string, what: 'last' | 'snooze' | 'audioSnooze', at: number) => {
    try {
      localStorage.setItem(`codex.backup.${what}.${worldId}`, String(at))
    } catch {
      // Storage blocked: the reminder just comes back next time.
    }
  },
  /** The recordings (their file ids) that a backup downloaded from this device has had the audio of. */
  readAudio: (worldId: string): string[] => {
    try {
      const ids = JSON.parse(localStorage.getItem(`codex.backup.audio.${worldId}`) || '[]')
      return Array.isArray(ids) ? ids : []
    } catch {
      return []
    }
  },
  writeAudio: (worldId: string, ids: string[]) => {
    try {
      localStorage.setItem(`codex.backup.audio.${worldId}`, JSON.stringify([...new Set([...backupStore.readAudio(worldId), ...ids])]))
    } catch {
      // Storage blocked: the reminder just keeps asking.
    }
  },
}

/** A session without sync's own mark on it, which a device on an older version of the app may have kept. */
function withoutMark(s: Session): Session {
  const { sends: _sends, ...rest } = s as Session & { sends?: unknown }
  return rest
}

/**
 * Downloads a backup of a world. The zip is built a piece at a time, so a world with hours of
 * recordings doesn't have to fit in memory two or three times over (which could crash a phone or
 * tablet). `onProgress` hears how many files are in so far. Recording audio is the bulk of a big
 * world, so it is only included when `recordings` is true (transcripts and bookmarks always are).
 */
export async function exportWorld(worldId: string, onProgress?: (done: number, total: number) => void, { recordings = false }: { recordings?: boolean } = {}) {
  const world = await db.worlds.get(worldId)
  if (!world) throw new Error('This world isn’t on this device any more.')
  const campaigns = await db.campaigns.where({ worldId }).toArray()
  const maps = await db.maps.where({ worldId }).toArray()
  const { cloud: _cloud, shared: _shared, ...plainWorld } = world
  // (An older version of the app kept a session with a mark that belongs in the cloud alone: src/cloud/ownSends.ts.)
  const sessions = (await db.sessions.where({ worldId }).toArray()).map(withoutMark)
  const recorded = await recordingAssetIds(worldId, sessions)
  // (the pictures players lift a layer to are painted again from the layers, wherever the backup goes: src/pictureLifts.ts)
  const all = (await db.assets.where({ worldId }).toArray()).filter((a) => !isLiftPicture(a))
  const left = recordings ? [] : all.filter((a) => recorded.has(a.id))
  const assets = recordings ? all : all.filter((a) => !recorded.has(a.id))
  const packs = await packFilesFor(maps)
  const backup: WorldBackup = {
    format: 'campaign-codex-world',
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    world: plainWorld,
    campaigns,
    entities: await db.entities.where({ worldId }).toArray(),
    maps,
    pins: (await db.pins.where({ worldId }).toArray()).filter((p) => !isLiftPin(p)),
    sessions,
    boards: await db.boards.where({ worldId }).toArray(),
    sounds: await db.sounds.where({ worldId }).toArray(),
    reputation: await db.reputation.where({ worldId }).toArray(),
    assets: assets.map(({ blob: _blob, ...a }) => a),
    ...(left.length ? { recordingsLeftOut: { count: left.length, bytes: left.reduce((n, a) => n + a.size, 0) } } : {}),
    ...(packs.pieces.length ? { packs: packs.meta } : {}),
  }

  // The zip comes out in pieces; every so often they're joined into one Blob, which the browser can
  // keep on disk rather than in memory.
  let parts: BlobPart[] = []
  let held = 0
  let fail: (err: Error) => void = () => {}
  let finish: () => void = () => {}
  const finished = new Promise<void>((resolve, reject) => {
    finish = resolve
    fail = reject
  })
  const zip = new Zip((err, chunk, final) => {
    if (err) return fail(err)
    parts.push(chunk as Uint8Array<ArrayBuffer>)
    held += chunk.length
    if (held > 64 * 1024 * 1024) {
      parts = [new Blob(parts)]
      held = 0
    }
    if (final) finish()
  })
  const json = new ZipDeflate('world.json', { level: 6 })
  zip.add(json)
  json.push(strToU8(JSON.stringify(backup)), true)
  // Pictures and audio are already compressed, so they're stored as they are, read a slice at a time.
  const SLICE = 8 * 1024 * 1024
  for (const [i, a] of assets.entries()) {
    onProgress?.(i, assets.length)
    const entry = new ZipPassThrough(`files/${a.id}`)
    zip.add(entry)
    if (!a.blob.size) entry.push(new Uint8Array(), true)
    for (let at = 0; at < a.blob.size; at += SLICE)
      entry.push(new Uint8Array(await a.blob.slice(at, at + SLICE).arrayBuffer()), at + SLICE >= a.blob.size)
  }
  for (const f of packs.files) {
    const entry = new ZipPassThrough(`packs/${f.key}`)
    zip.add(entry)
    entry.push(new Uint8Array(await f.blob.arrayBuffer()), true)
  }
  zip.end()
  await finished
  onProgress?.(assets.length, assets.length)
  const file = new Blob(parts, { type: 'application/zip' })
  // Any letters (Zoë, Ægir, 龍) stay in the name; only characters file systems refuse are swapped.
  const name = `${world.name.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^[._]+|_+$/g, '') || 'world'}-${backup.exportedAt.slice(0, 10)}.warded-atlas.zip`
  // In the desktop or phone app the GM picks where it goes, and can close that without saving.
  if (!(await saveFile(file, name))) return false
  backupStore.write(worldId, 'last', Date.now())
  if (recordings) backupStore.writeAudio(worldId, [...recorded])
  return true
}

/** The ids of the files that are session recordings (audio), which are by far the biggest. */
async function recordingAssetIds(worldId: string, sessions?: Session[]) {
  return new Set((sessions ?? (await db.sessions.where({ worldId }).toArray())).flatMap((s) => s.recordings.map((r) => r.assetId)))
}

/** How much space this world's session recordings take (for the backup's "include recordings" choice). */
export async function recordingsSize(worldId: string) {
  const ids = [...(await recordingAssetIds(worldId))]
  return (await db.assets.bulkGet(ids)).reduce((n, a) => n + (a?.size ?? 0), 0)
}

/**
 * The session recordings whose audio exists only on this device: here, in no backup downloaded from
 * this device, and not in the cloud (new recordings never sync; a few made before that rule did).
 */
export async function recordingsOnlyHere(worldId: string) {
  const done = new Set(backupStore.readAudio(worldId))
  const ids = [...(await recordingAssetIds(worldId))].filter((id) => !done.has(id))
  const [assets, metas] = await Promise.all([db.assets.bulkGet(ids), db.syncMeta.bulkGet(ids.map((id) => `assets:${id}`))])
  const here = assets.filter((a, i) => a && a.size > 0 && !(metas[i] && !metas[i]!.deleted && !metas[i]!.failed))
  return { count: here.length, bytes: here.reduce((n, a) => n + (a?.size ?? 0), 0) }
}

/** A name for an imported world that no world on this device has: “Name”, else “Name (2)”, “Name (3)”… */
async function freeName(name: string) {
  const taken = new Set((await db.worlds.toArray()).map((w) => w.name.trim().toLowerCase()))
  if (!taken.has(name.trim().toLowerCase())) return name
  const base = name.replace(/\s*\(\d+\)$/, '')
  for (let n = 2; ; n++) if (!taken.has(`${base} (${n})`.toLowerCase())) return `${base} (${n})`
}

/**
 * Imports a backup as a new copy of the world (fresh ids), so importing twice never overwrites
 * anything. If a world here already has its name, the copy is named “Name (2)” so the two can be
 * told apart on the shelf; `copyOf` is then the name it came with.
 */
/**
 * What a backup is of, for the question before it comes in (src/restoreOver.tsx): the id and name its
 * world had, and when the backup was made. `decide` answers { over } (take the place of the world here
 * with that id: the copy takes its name and the world as it was is renamed, never deleted), 'both' (a
 * new world beside it, as always) or null (stop, nothing written).
 */
export interface BackupOf {
  worldId: string
  name: string
  exportedAt: string
}
export type RestoreAs = { over: string } | 'both'

const KEPT = /\s*\(before restoring\)(\s*\(\d+\))?$/i
/** The name a world kept “(before restoring)” had: what a backup put back over that very copy is called again (FIRSTRUN-3). */
export const nameBeforeRestoring = (name: string) => name.replace(KEPT, '').trim() || name
/** The name the world as it was takes when a backup is put back over it: “Name (before restoring)”, made free. One already called that keeps its name. */
const beforeRestoring = async (name: string) => (KEPT.test(name) ? name : freeName(`${name.replace(/\s*\(\d+\)$/, '')} (before restoring)`))

export async function importWorld(
  file: File,
  decide?: (of: BackupOf) => Promise<RestoreAs | null>,
  /** A kit file (src/kit/kitFile.ts): made into exactly what a kit keeps before anything is written, always as a new world. */
  opts: { kit?: boolean } = {},
): Promise<{ id: string; name: string; copyOf?: string; over?: { id: string; name: string; keptAs: string }; of?: string; exportedAt?: string } | null> {
  let bytes: Uint8Array<ArrayBuffer>
  try {
    bytes = new Uint8Array(await file.arrayBuffer())
  } catch (err) {
    // The whole file is read into memory first, which a very big backup (hours of recordings) can be too much for.
    console.warn('Reading the backup failed', err)
    throw new Error(tooBigToOpen(file))
  }
  // A zip starts with "PK".
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b
  // The zip's list of files is read once (and checked, so a damaged or hostile file can't freeze the
  // tab); files come out one at a time, so a big backup isn't unpacked into memory all at once.
  let zip: OpenZip | undefined
  const entry = (name: string) => (zip ??= openZip(bytes, BACKUP_ZIP)).file(name)
  let b: WorldBackup
  try {
    b = JSON.parse(isZip ? strFromU8(entry('world.json') ?? new Uint8Array()) : strFromU8(bytes)) as WorldBackup
  } catch (err) {
    if (err instanceof ZipError) console.warn('Opening the backup:', err.reason)
    else if (err instanceof RangeError || /memory|allocation/i.test(String((err as Error)?.message))) throw new Error(tooBigToOpen(file))
    throw new Error(
      isZip && !opts.kit
        ? 'This backup file is damaged or incomplete (it may not have finished downloading), or too big to open. Try another copy.'
        : opts.kit
          ? 'This file is not a starter world file.'
          : 'This file is not a Warded Atlas world backup.',
    )
  }
  if (b.format !== 'campaign-codex-world') throw new Error(opts.kit ? 'This file is not a starter world file.' : 'This file is not a Warded Atlas world backup.')
  refuseNewer(b)
  if (opts.kit) {
    const { cleanKitBackup } = await import('./kit/kitFile')
    b = cleanKitBackup(b)
    decide = undefined
  }
  // Asked before anything is written: over the world it came from, beside it, or not at all.
  const how = decide ? await decide({ worldId: b.world?.id, name: b.world?.name ?? '', exportedAt: b.exportedAt }) : 'both'
  if (!how) return null
  // Read only for a restore, so the first page (which imports backup.ts for its reminders) doesn't carry them.
  const [{ moveHappened }, { kitNamesTo }] = await Promise.all([import('./happened/sums'), import('./kit/kitNames')])
  const before = how !== 'both' ? await db.worlds.get(how.over) : undefined
  if (how !== 'both' && (!before || before.shared || before.cloud?.enabled)) throw new Error('That world can’t be put back over: it is shared or synced now. Import it as a second world instead.')
  // A backup can come from anyone: its world and its maps' drawings are made safe to open first.
  b.world = cleanWorld(b.world)
  b.maps = b.maps.map(cleanMap)
  b.entities = (Array.isArray(b.entities) ? b.entities : []).filter((e) => !!e && typeof e === 'object').map(cleanEntity)
  // Players' pictures with a layer lifted off go by the map's old id: none comes in, and they are painted anew (src/pictureLifts.ts).
  b.pins = b.pins.filter((p) => !isLiftPin(p))
  b.assets = b.assets.filter((a) => !isLiftPicture(a))
  // A world that was never on this device may be someone else's: its pictures from other websites wait as links (LEAKS-10).
  if (opts.kit || !(typeof b.world.id === 'string' && (await db.worlds.get(b.world.id)))) b = eachText(b, holdPictures)
  // Files written into the backup itself (older backups) are ready now; files in the zip are
  // unpacked after the world opens (see below), as they're the slow part.
  const blobs = new Map<string, Blob>()
  for (const a of b.assets) if (a.data !== undefined) blobs.set(a.id, base64ToBlob(a.data, a.mime))
  const ids = new Map<string, string>()
  const id = (old: string) => {
    if (!ids.has(old)) ids.set(old, newId())
    return ids.get(old)!
  }
  const opt = (old?: string) => (old ? id(old) : undefined)
  // Something the GM keeps by page or pin id: under the new ids (anything else in a backup's place for it: nothing).
  const byNewIds = <V,>(r: Record<string, V> | undefined) => (r && typeof r === 'object' && !Array.isArray(r) ? Object.fromEntries(Object.entries(r).map(([k, v]) => [id(k), v])) : undefined)
  // A keepsake's epilogues are kept by the character's page: they follow it, or the keepsake comes back empty.
  const keepsakeTo = <K extends KeepsakeWords>(k: K): K => ({ ...k, epilogues: byNewIds(k?.epilogues) ?? {} })
  const keepsakesTo = (r: Record<string, KeepsakeWords> | undefined) => {
    const moved = byNewIds(r)
    return moved && Object.fromEntries(Object.entries(moved).map(([k, v]) => [k, v && typeof v === 'object' ? keepsakeTo(v) : v]))
  }
  // Pictures in text point at files by id, and the files get new ids. Line endings come in as plain
  // \n, so a stray \r can't end a secret passage for the server and not for the app.
  const pics = <T extends string | undefined>(t: T): T =>
    t ? (t.replace(/\r\n?/g, '\n').replace(/asset:([0-9a-fA-F-]{36})/g, (m, old: string) => (ids.has(old) ? `asset:${ids.get(old)}` : m)) as T) : t
  // Every file gets its new id now, so pictures in text find theirs even before the file is unpacked.
  for (const a of b.assets) id(a.id)
  const worldId = id(b.world.id)
  const now = Date.now()
  // Put back over a world here: the world as it was gives up its name first (renamed, never deleted).
  const keptAs = before ? await beforeRestoring(before.name) : ''
  const name = !before ? await freeName(b.world.name) : keptAs === before.name ? await freeName(nameBeforeRestoring(before.name)) : before.name

  await db.transaction('rw', [db.worlds, db.campaigns, db.entities, db.maps, db.pins, db.sessions, db.assets, db.boards, db.sounds, db.reputation], async () => {
    const showing = b.world.showing
    // In the same write as the copy, so a failed import leaves the world as it was under its own name.
    if (before) await db.worlds.update(before.id, { name: keptAs })
    await db.worlds.add({
      ...b.world,
      id: worldId,
      name,
      // An exported example world comes back as a world of the GM's own, not another example.
      example: undefined,
      exampleOf: undefined,
      updatedAt: now,
      cloud: undefined,
      shared: undefined,
      coverId: opt(b.world.coverId),
      showing: showing ? { ...showing, assetId: opt(showing.assetId), entityId: opt(showing.entityId), mapId: opt(showing.mapId) } : undefined,
      handouts: b.world.handouts?.map((h) => ({ ...h, assetId: opt(h.assetId), entityId: opt(h.entityId), mapId: opt(h.mapId) })),
      sceneArt: b.world.sceneArt?.assetId ? { ...b.world.sceneArt, assetId: id(b.world.sceneArt.assetId) } : null,
      // The GM screen's pinned pages.
      gmScreen: b.world.gmScreen && {
        ...b.world.gmScreen,
        pages: b.world.gmScreen.pages.map(id),
        // The board for showing several at once: its pictures and pages have new ids too.
        showBoards: showBoardsOf(b.world).map((s) => ({ ...s, shown: undefined, changed: undefined, items: s.items.map((i) => ({ ...i, assetId: opt(i.assetId), entityId: opt(i.entityId) })) })),
        board: undefined,
        // Scene art waiting behind the curtain is a file too.
        held: b.world.gmScreen.held && {
          ...b.world.gmScreen.held,
          ...(b.world.gmScreen.held.sceneArt ? { sceneArt: { ...b.world.gmScreen.held.sceneArt, assetId: id(b.world.gmScreen.held.sceneArt.assetId) } } : {}),
        },
        // A one-shot's "Past runs" page has a new id too (the starting point stays on the old device).
        oneShot: b.world.gmScreen.oneShot && { ...b.world.gmScreen.oneShot, logId: opt(b.world.gmScreen.oneShot.logId) },
        // Clocks that fill by themselves and pages that reveal on a world day point at pages too.
        clockFills: b.world.gmScreen.clockFills && Object.fromEntries(Object.entries(b.world.gmScreen.clockFills).map(([k, f]) => [k, { ...f, pageId: id(f.pageId) }])),
        revealOn: b.world.gmScreen.revealOn && Object.fromEntries(Object.entries(b.world.gmScreen.revealOn).map(([k, d]) => [id(k), d])),
        // Used lines are by table (a page), and notes imported from Obsidian by page.
        usedLines: b.world.gmScreen.usedLines && Object.fromEntries(Object.entries(b.world.gmScreen.usedLines).map(([k, lines]) => [id(k), lines])),
        fromNotes: b.world.gmScreen.fromNotes && Object.fromEntries(Object.entries(b.world.gmScreen.fromNotes).map(([k, n]) => [id(k), n])),
        // Each map's layers and earlier pictures are kept by the map's id (and the pictures are files; one players have is also a pin with the same id, src/mapPictures.ts), a chapter's notes by the chapter's.
        mapLayers: b.world.gmScreen.mapLayers && Object.fromEntries(Object.entries(b.world.gmScreen.mapLayers).map(([k, list]) => [id(k), list])),
        mapAges: b.world.gmScreen.mapAges && Object.fromEntries(Object.entries(b.world.gmScreen.mapAges).map(([k, list]) => [id(k), (list ?? []).map((a) => ({ ...a, id: id(a.id), imageId: id(a.imageId), ...(a.from ? { from: id(a.from) } : {}) }))])),
        // The pictures laid over each map: by its map, and each is a file.
        pictureLayers: b.world.gmScreen.pictureLayers && Object.fromEntries(Object.keys(b.world.gmScreen.pictureLayers).map((k) => [id(k), picturesOver(b.world, k).map((l) => ({ ...l, id: id(l.id), imageId: id(l.imageId) }))])),
        // (how often who sees them changed is for this world's own devices: a restored one starts again)
        pictureTurns: undefined,
        // Each hex map's hexcrawl: by its map, with its encounter table (the hexes are named by their numbers, which stay).
        hexcrawl: b.world.gmScreen.hexcrawl && Object.fromEntries(Object.entries(b.world.gmScreen.hexcrawl).map(([k, c]) => [id(k), { ...c, tableId: opt(c?.tableId) }])),
        storyNotes: b.world.gmScreen.storyNotes && Object.fromEntries(Object.entries(b.world.gmScreen.storyNotes).map(([k, n]) => [id(k), { ...n, session: opt(n?.session) }])),
        // The GM's own wants and hooks by the character's page, and "Sees in the dark" by the token's pin.
        hooks: byNewIds(b.world.gmScreen.hooks),
        // What a new session brought from the last one, by the session (the plan's own ids stay).
        brought: byNewIds(b.world.gmScreen.brought),
        // Who and when the date planner offered last, by the campaign.
        planners: byNewIds(b.world.gmScreen.planners),
        // The GM's written summary of each campaign, by the campaign.
        campaignSummaries: byNewIds(b.world.gmScreen.campaignSummaries),
        // The GM's draft of each campaign's keepsake, by the campaign, and each epilogue in it by the character's page (DATASAFE-4).
        keepsakes: keepsakesTo(b.world.gmScreen.keepsakes),
        // What happened to a page (“Still says…”), by the page, with the event, the holder and the pages its lines are on.
        happened: moveHappened(b.world.gmScreen.happened, id),
        tokenDark: byNewIds(b.world.gmScreen.tokenDark),
        // A kit's card (src/kit/): its names by their pages' new ids, read as plain words.
        kit: kitNamesTo(b.world.gmScreen.kit, id),
        // Who each token is lent to are the old world's players, as with who a page or pin was shown to:
        // a copy starts with no loans.
        tokenLoans: undefined,
      },
    })
    await db.assets.bulkAdd(b.assets.flatMap(({ data: _data, ...a }) => (blobs.has(a.id) ? [{ ...a, id: id(a.id), worldId, blob: blobs.get(a.id)! }] : [])))
    // A keepsake given to players holds an epilogue for each character, by the character's page.
    await db.campaigns.bulkAdd(b.campaigns.map((c) => ({ ...c, id: id(c.id), worldId, ...(c.keepsake && typeof c.keepsake === 'object' ? { keepsake: keepsakeTo(c.keepsake) } : {}) })))
    await db.entities.bulkAdd(
      // Who each page was shown to belongs to the old world's players: a copy starts with nobody,
      // so someone who plays in both doesn't see pages the GM never chose to show them here.
      b.entities.map(({ revealedTo: _r, secretForYou: _s, ...e }) => ({
        ...e,
        id: id(e.id),
        worldId,
        body: pics(e.body),
        gmNotes: pics(e.gmNotes),
        playerBody: pics(e.playerBody),
        parentId: opt(e.parentId),
        imageId: opt(e.imageId),
        raisedIn: opt(e.raisedIn),
        campaignId: opt(e.campaignId),
        tiedOffIn: opt(e.tiedOffIn),
        heldBy: e.heldBy === 'party' ? 'party' : opt(e.heldBy),
        relations: e.relations?.map((r) => ({ ...r, to: id(r.to) })),
        // A detail that links to a page follows the page's new id.
        fields: e.fields.map((f) => (typeof f.to === 'string' ? { ...f, to: id(f.to) } : f)),
        // A quest reward's item page.
        rewards: e.rewards?.map((r) => ({ ...r, itemId: opt(r.itemId) })),
      })),
    )
    await db.maps.bulkAdd(
      b.maps.map((m) => ({
        ...m,
        id: id(m.id),
        worldId,
        imageId: id(m.imageId),
        playerImageId: opt(m.playerImageId),
        locationId: opt(m.locationId),
        fog: m.fog && {
          ...withoutOwn(m.fog),
          imageId: opt(m.fog.imageId),
          renderedFrom: undefined,
          // the foes out of sight by Party's view's rule, under their tokens' new ids (else each would read as hidden by the GM's own hand)
          unseen: Array.isArray(m.fog.unseen) ? m.fog.unseen.filter((x): x is string => typeof x === 'string').map(id) : undefined,
          // Each their own, only on a map in it (anything of it left elsewhere counts for nothing), and what
          // each character's token has seen of its own goes with the token's new id
          ...(ownView(m) ? { each: true as const } : {}),
          ...(ownView(m) && m.fog.own?.eyes && typeof m.fog.own.eyes === 'object' && !Array.isArray(m.fog.own.eyes) ? { own: { ...m.fog.own, eyes: Object.fromEntries(Object.entries(m.fog.own.eyes).map(([k, v]) => [id(k), v])) } } : {}),
          // what each token carries goes with the token's new id (only what carriedOf reads: kinds of light)
          ...(m.fog.light ? { light: carriedTo(m.fog.light, id) } : {}),
        },
        // the uploaded picture a map is drawn on is a file of the backup too
        ...(m.drawing ? { drawing: m.drawing.underlay ? { ...m.drawing, underlay: { imageId: id(m.drawing.underlay.imageId) } } : m.drawing } : {}),
      })),
    )
    await db.pins.bulkAdd(
      // Who a pin was shown to belongs to the old world's players, as with pages: a copy starts with nobody.
      b.pins.map(({ revealedTo: _r, secretForYou: _s, ...p }) => ({ ...p, id: id(p.id), worldId, mapId: id(p.mapId), entityId: opt(p.entityId), childMapId: opt(p.childMapId), note: pics(p.note) })),
    )
    await db.sessions.bulkAdd(
      b.sessions.map(withoutMark).map((s) => ({
        ...s,
        id: id(s.id),
        worldId,
        campaignId: id(s.campaignId),
        notes: pics(s.notes),
        happened: pics(s.happened),
        recap: pics(s.recap),
        entityIds: s.entityIds.map(id),
        // Who was there (Wrap up, the spotlight, "Played by", players' My story).
        present: s.present?.map(id),
        playStart: s.playStart && { ...s.playStart, notes: pics(s.playStart.notes), entityIds: s.playStart.entityIds.map(id) },
        recordings: s.recordings.map((r) => ({ ...r, assetId: id(r.assetId) })),
        ledger: s.ledger?.map((l) => ({ ...l, entityId: opt(l.entityId) })),
        // The Lectern points at pages: the scene, who's present and who's in the fight.
        lectern: s.lectern && {
          ...s.lectern,
          sceneId: opt(s.lectern.sceneId),
          presentIds: s.lectern.presentIds.map(id),
          combat: { ...s.lectern.combat, combatants: s.lectern.combat.combatants.map((c) => ({ ...c, entityId: opt(c.entityId), spot: c.spot && { ...c.spot, mapId: id(c.spot.mapId) } })) },
          // The roll called for (which characters, and who has answered) and the journey's encounter table.
          rollCall: s.lectern.rollCall && {
            ...s.lectern.rollCall,
            to: s.lectern.rollCall.to.map(id),
            answers: s.lectern.rollCall.answers.map((a) => ({ ...a, entityId: opt(a.entityId) })),
          },
          journey: s.lectern.journey && { ...s.lectern.journey, encounterTableId: opt(s.lectern.journey.encounterTableId), toId: opt(s.lectern.journey.toId), mapId: opt(s.lectern.journey.mapId) },
          // Who's speaking, and what players call the people they haven't met.
          speaking: typeof s.lectern.speaking?.entityId === 'string' ? { ...s.lectern.speaking, entityId: id(s.lectern.speaking.entityId) } : undefined,
          calledAs: s.lectern.calledAs && typeof s.lectern.calledAs === 'object' ? Object.fromEntries(Object.entries(s.lectern.calledAs).flatMap(([k, v]) => (typeof v === 'string' ? [[id(k), v]] : []))) : undefined,
        },
        // Prepared scenes point at pages, map pins, sounds and pictures; their encounters keep their ids (they live in the session).
        prep: s.prep && {
          ...s.prep,
          scenes: s.prep.scenes.map((sc) => ({
            ...sc,
            placeId: opt(sc.placeId),
            pinId: opt(sc.pinId),
            presentIds: sc.presentIds?.map(id),
            soundIds: sc.soundIds?.map(id),
            revealIds: sc.revealIds?.map(id),
            art: opt(sc.art),
            moodId: opt(sc.moodId),
            show: !sc.show ? undefined : sc.show.kind === 'page' ? { ...sc.show, entityId: id(sc.show.entityId) } : { ...sc.show, assetId: id(sc.show.assetId) },
          })),
          encounters: s.prep.encounters.map((enc) => ({ ...enc, foes: enc.foes.map((f) => ({ ...f, entityId: opt(f.entityId) })) })),
          // A trip planned on a map: the map and the places it stops at.
          trip: s.prep.trip && { ...s.prep.trip, mapId: id(s.prep.trip.mapId), toId: opt(s.prep.trip.toId), stops: s.prep.trip.stops.map((st) => ({ ...st, entityId: opt(st.entityId) })) },
        },
      })),
    )
    await db.boards.bulkAdd(
      (b.boards ?? []).map((x) => {
        // Card ids are only used inside the board, so they keep theirs.
        return { ...x, id: id(x.id), worldId, cards: x.cards.map((c) => ({ ...c, entityId: opt(c.entityId) })) }
      }),
    )
    await db.sounds.bulkAdd((b.sounds ?? []).map((x) => ({ ...x, id: id(x.id), worldId, assetId: opt(x.assetId) })))
    // A reputation's id comes from whose it is, so it follows the world's and the character's new ids.
    await db.reputation.bulkPut(
      (b.reputation ?? []).map((r) => {
        const of = r.of === PARTY ? PARTY : id(r.of)
        return {
          ...r,
          id: repId(worldId, of),
          worldId,
          of,
          notes: r.notes.map((n) => ({ ...n, entityId: opt(n.entityId) })),
          history: r.history.map((h) => ({ ...h, sessionId: opt(h.sessionId) })),
        }
      }),
    )
  })
  if (b.packs && isZip) await restorePacks(b.packs, (k) => entry(`packs/${k}`)).catch((e) => console.warn('Map pack pieces from the backup', e))
  unpackFiles(worldId, b.assets.filter((a) => !blobs.has(a.id)), id, isZip ? entry : () => undefined, b).catch((e: Error) =>
    warnUntilClosed(`The world was imported, but unpacking its files stopped. ${errorText('Import the backup again to get them all.', e)}`),
  )
  return { id: worldId, name, copyOf: !before && name !== b.world.name ? b.world.name : undefined, over: before && { id: before.id, name: before.name, keptAs }, of: b.world.id, exportedAt: b.exportedAt }
}

/**
 * Unpacks a backup's files into the world it was imported as, the pictures that show first (the
 * cover, page pictures, maps) before the rest and recordings last. The world is open meanwhile.
 */
async function unpackFiles(
  worldId: string,
  files: WorldBackup['assets'],
  id: (old: string) => string,
  entry: (name: string) => Uint8Array<ArrayBuffer> | undefined,
  b: WorldBackup,
) {
  const shown = new Set([b.world.coverId, ...b.entities.map((e) => e.imageId), ...b.maps.flatMap((m) => [m.imageId, m.playerImageId, underlayOf(m)])])
  const rank = (a: WorldBackup['assets'][number]) => (shown.has(a.id) ? 0 : a.mime.startsWith('audio/') || a.mime.startsWith('video/') ? 2 : 1)
  const ordered = [...files].sort((x, y) => rank(x) - rank(y))
  const missing: string[] = []
  await loadInBackground(worldId, 'unpacking', ordered, async ({ data: _data, ...a }) => {
    let data: Uint8Array<ArrayBuffer> | undefined
    try {
      data = entry(`files/${a.id}`)
    } catch (err) {
      console.warn(`Unpacking ${a.name}:`, err instanceof ZipError ? err.reason : err)
      data = undefined
    }
    if (!data && a.size) missing.push(a.name)
    if (!(await db.worlds.get(worldId))) return false
    await db.assets.add({ ...a, id: id(a.id), worldId, blob: new Blob([data ?? new Uint8Array()], { type: a.mime }) })
  })
  if (missing.length)
    warnUntilClosed(
      `The world was imported, but ${missing.length === 1 ? 'one file was' : `${missing.length} files were`} missing from the backup and came in empty: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? '…' : ''}. The backup may be damaged; if you have another copy, try that one too.`,
    )
}

/** What to say when a backup is too big for this browser to open. */
function tooBigToOpen(file: File) {
  const size = file.size >= 1e9 ? `${(file.size / 1e9).toFixed(1)} GB` : `${Math.round(file.size / 1e6)} MB`
  return `This backup (${size}) is too big for this browser to open: it ran out of memory. Try importing it on a computer, in Firefox or Chrome, which cope best with big files. Next time, a backup without “Include session recordings” ticked is much smaller (the recordings’ transcripts and marked moments are still in it).`
}

function base64ToBlob(data: string, mime: string) {
  const bin = atob(data)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type: mime })
}
