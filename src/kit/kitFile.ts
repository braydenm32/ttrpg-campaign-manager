/**
 * Kit files (the owner's 25c): a world saved for a new world to start from, and read back as one.
 *
 * A kit file is a backup in the backup's own format (src/backup.ts, version 1: one .json with its
 * pictures inside) with a small kit part beside it (`kit`: its title and its line) and the names its
 * card asks for in the world's own settings (`gmScreen.kit`, by page id, which the import moves to the
 * new ids). The same `cleanKitBackup` makes one and reads one, so whatever a file holds, a world started
 * from it holds no more than a kit should: it can come from anyone, so every row is built again from a
 * list of fields, and anything else is dropped.
 *
 * What a kit keeps: the world's name, words, game, colour, cover, calendar, ages, kinds of page and
 * sheets (never the table's safety tools: those are real people's lines and veils, so a new world starts
 * with the app's own); its first campaign (visible, as a world's first campaign is: the owner's 12b) and any
 * other (GM only); every page but player characters and stories, GM only, with its words, details,
 * relationships, tags, other names, picture, tables, clocks and arms, a quest back at its start; the
 * sessions not yet played, as plans (renumbered from #1, no play date, nothing done, no fight begun);
 * the maps, GM only, with their drawings, squares, hexes and walls, and their pins GM only (no tokens,
 * no party marker, no earlier picture of a map shown to players, no pin that points at a player character); the pictures those use. What it leaves out: player characters, players, claims, who
 * anything was revealed to, players' writing, wants and hooks, recordings, transcripts, recaps, what
 * happened, played sessions, the fog as played, stories, handouts, the soundboard, reputation, boards,
 * map packs, and every setting of the GM's own but the sheets, map layers and the kit's names.
 */
import type { Campaign, Entity, Pin, Session, World, WorldMap } from '../db'
import type { WorldBackup } from '../backup'
import { readKitNames } from './kitNames'

/** The kit part of a kit file. */
export interface KitPart {
  title: string
  line: string
}
export type KitBackup = WorldBackup & { kit: KitPart }

type Loose = Record<string, unknown>
const isObj = (v: unknown): v is Loose => !!v && typeof v === 'object' && !Array.isArray(v)
const list = (v: unknown): Loose[] => (Array.isArray(v) ? v.filter(isObj) : [])
const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
const optStr = (v: unknown) => (typeof v === 'string' ? v : undefined)
const num = (v: unknown, or = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : or)
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
/** Only the keys named, and only those that are there. */
const pick = (o: Loose, keys: string[]) => Object.fromEntries(keys.flatMap((k) => (o[k] === undefined ? [] : [[k, o[k]]])))

const WORLD_KEPT = ['id', 'name', 'description', 'system', 'customTypes', 'coverId', 'color', 'look', 'calendar', 'climate', 'ages', 'armsLook', 'hideAi']
const ENTITY_KEPT = [
  'id', 'type', 'customType', 'template', 'name', 'summary', 'body', 'gmNotes', 'tags', 'parentId', 'fields', 'aliases', 'gmTags', 'imageId',
  'eventDate', 'eventEra', 'eventAge', 'eventOrder', 'eventWhen', 'eventEnd', 'questStatus', 'objectives', 'rewards', 'threadUrgency', 'raisedIn',
  'entries', 'tableDie', 'tableOnce', 'playersRoll', 'heldBy', 'quantity', 'relations', 'clocks', 'status', 'statusKnown', 'campaignId', 'arms', 'playersCrew', 'createdAt',
]
const MAP_KEPT = ['id', 'name', 'imageId', 'width', 'height', 'locationId', 'drawing', 'scale', 'numbers', 'grid', 'hexes', 'createdAt']
const PIN_KEPT = ['id', 'mapId', 'label', 'kind', 'position', 'points', 'line', 'width', 'straight', 'color', 'entityId', 'childMapId', 'note', 'pieceId', 'category', 'number', 'since', 'until', 'sinceGm', 'untilGm', 'stages']
const SCENE_KEPT = ['id', 'text', 'placeId', 'readAloud', 'presentIds', 'encounterId', 'pinId', 'revealIds', 'layoutId', 'art']

/** Stories and chapters are writing about what happened: a kit leaves them out. */
const isStory = (e: Loose) => e.type === 'custom' && (e.customType === 'story' || e.customType === 'chapter')

/**
 * A backup or a kit file made into exactly what a kit keeps (above). `kit` is the kit part to give it
 * (making one); reading one, it must already have one, or this says it is a backup and stops.
 */
export function cleanKitBackup(raw: unknown, made?: KitPart): KitBackup {
  const b = isObj(raw) ? raw : {}
  const part = made ?? (isObj(b.kit) ? { title: str(b.kit.title).slice(0, 120), line: str(b.kit.line).slice(0, 200) } : undefined)
  if (!part) throw new Error('This file is a backup, not a starter world. Import it with “Import backup…” under Your worlds, or pick a starter world file.')
  const w = isObj(b.world) ? b.world : {}
  const now = Date.now()

  // Pages: every one but the players' characters and stories, GM only.
  const kept = list(b.entities).filter((e) => typeof e.id === 'string' && e.type !== 'pc' && !isStory(e) && !(e.type === 'event' && e.eventEra === 'campaign'))
  const pageIds = new Set(kept.map((e) => e.id as string))
  // A pin that points at a player character goes as its page does (its label is the character's name).
  const pcIds = new Set(list(b.entities).filter((e) => e.type === 'pc' && typeof e.id === 'string').map((e) => e.id as string))
  const keptPage = (id: unknown) => (typeof id === 'string' && pageIds.has(id) ? id : undefined)

  // Campaigns: the first stays visible (12b), any other is GM only.
  const campaigns = list(b.campaigns)
    .filter((c) => typeof c.id === 'string')
    .sort((x, y) => num(x.createdAt) - num(y.createdAt))
    .map((c, i) => ({ id: c.id as string, worldId: '', name: str(c.name), description: str(c.description), system: str(c.system), status: 'active' as const, ...(i ? { visibility: 'gm' as const } : {}), createdAt: num(c.createdAt, now) }) satisfies Campaign)
  const campaignIds = new Set(campaigns.map((c) => c.id))

  // Sessions: only the ones not yet played, as plans, numbered again from #1 in each campaign.
  const unplayed = list(b.sessions)
    .filter((s) => typeof s.id === 'string' && campaignIds.has(s.campaignId as string) && !s.playedAt && !s.startedAt && !str(s.happened).trim())
    .sort((x, y) => num(x.number) - num(y.number))
  const numbers = new Map<string, number>()
  const sessionIds = new Set(unplayed.map((s) => s.id as string))

  // Maps and pins, GM only; no tokens and no party marker (they are table play), nor an earlier picture of the map (src/mapPictures.ts: a nameless pin without its list).
  const maps = list(b.maps)
    .filter((m) => typeof m.id === 'string' && typeof m.imageId === 'string')
    .map((m) => {
      const fog = isObj(m.fog) ? m.fog : undefined
      const walls = fog && (Array.isArray(fog.walls) || Array.isArray(fog.portals)) ? { on: false, shapes: [], ...pick(fog, ['walls', 'portals']) } : undefined
      return { ...pick(m, MAP_KEPT), worldId: '', name: str(m.name), visibility: 'gm' as const, locationId: keptPage(m.locationId), ...(walls ? { fog: walls } : {}) } as unknown as WorldMap
    })
  const mapIds = new Set(maps.map((m) => m.id))
  const pins = list(b.pins)
    .filter((p) => typeof p.id === 'string' && mapIds.has(p.mapId as string) && !p.token && !p.party && !p.picture && !(typeof p.entityId === 'string' && pcIds.has(p.entityId)))
    .map((p) => ({ ...pick(p, PIN_KEPT), worldId: '', label: str(p.label), note: str(p.note), color: str(p.color) || '#e0b354', visibility: 'gm' as const, entityId: keptPage(p.entityId), childMapId: typeof p.childMapId === 'string' && mapIds.has(p.childMapId) ? p.childMapId : undefined }) as unknown as Pin)
  const pinIds = new Set(pins.map((p) => p.id))

  const entities = kept.map((e) => {
    const quest = e.type === 'quest'
    const stage = str(e.questStatus)
    return {
      ...pick(e, ENTITY_KEPT),
      worldId: '',
      name: str(e.name),
      summary: str(e.summary),
      body: str(e.body),
      gmNotes: str(e.gmNotes),
      tags: strs(e.tags),
      visibility: 'gm' as const,
      parentId: keptPage(e.parentId),
      campaignId: typeof e.campaignId === 'string' && campaignIds.has(e.campaignId) ? e.campaignId : undefined,
      heldBy: keptPage(e.heldBy),
      raisedIn: typeof e.raisedIn === 'string' && sessionIds.has(e.raisedIn) ? e.raisedIn : undefined,
      // A detail that points at a page left behind (a player character) goes with it.
      fields: list(e.fields).filter((f) => f.to === undefined || keptPage(f.to)),
      relations: list(e.relations).filter((r) => keptPage(r.to)),
      rewards: e.rewards === undefined ? undefined : list(e.rewards).map((r) => ({ ...r, itemId: keptPage(r.itemId) })),
      // A quest starts where a new party finds it.
      ...(quest ? { questStatus: stage === 'active' ? 'active' : 'open', objectives: e.objectives === undefined ? undefined : list(e.objectives).map((o) => ({ ...o, done: false })) } : {}),
      createdAt: num(e.createdAt, now),
      updatedAt: now,
    } as unknown as Entity
  })

  const sessions = unplayed.map((s) => {
    const prep = isObj(s.prep) ? s.prep : undefined
    const n = (numbers.get(s.campaignId as string) ?? 0) + 1
    numbers.set(s.campaignId as string, n)
    const lectern = isObj(s.lectern) ? s.lectern : {}
    const encounters = prep ? list(prep.encounters).map((enc) => ({ id: str(enc.id), name: str(enc.name), notes: str(enc.notes), foes: list(enc.foes).filter((f) => f.side !== 'pc').map((f) => ({ ...pick(f, ['id', 'name', 'count', 'hp', 'hpDice', 'ac', 'side']), entityId: keptPage(f.entityId) })) })) : []
    return {
      id: s.id as string,
      worldId: '',
      campaignId: s.campaignId as string,
      number: n,
      title: str(s.title),
      date: '',
      notes: str(s.notes),
      recap: '',
      visibility: 'gm' as const,
      entityIds: strs(s.entityIds).filter((id) => pageIds.has(id)),
      recordings: [],
      ...(isObj(s.worldDate) ? { worldDate: s.worldDate } : {}),
      lectern: { sceneText: str(lectern.sceneText), sceneId: keptPage(lectern.sceneId), presentIds: strs(lectern.presentIds).filter((id) => pageIds.has(id)), combat: { round: 0, combatants: [] }, rolls: [] },
      prep: prep && {
        strongStart: str(prep.strongStart),
        heading: optStr(prep.heading),
        ideas: optStr(prep.ideas),
        scenes: list(prep.scenes).map((sc) => ({
          ...pick(sc, SCENE_KEPT),
          id: str(sc.id),
          text: str(sc.text),
          done: false,
          placeId: keptPage(sc.placeId),
          presentIds: sc.presentIds === undefined ? undefined : strs(sc.presentIds).filter((id) => pageIds.has(id)),
          revealIds: sc.revealIds === undefined ? undefined : strs(sc.revealIds).filter((id) => pageIds.has(id)),
          pinId: typeof sc.pinId === 'string' && pinIds.has(sc.pinId) ? sc.pinId : undefined,
          show: isObj(sc.show) && sc.show.kind === 'page' && keptPage(sc.show.entityId) ? { kind: 'page', entityId: sc.show.entityId } : undefined,
        })),
        clues: list(prep.clues).map((c) => ({ id: str(c.id), text: str(c.text), done: false })),
        encounters,
      },
      createdAt: num(s.createdAt, now),
    } as unknown as Session
  })

  // The pictures used by what is kept: the cover, pages' and scenes' pictures, maps and their drawings' underlays, and pictures in text.
  const inText = (t: unknown) => [...str(t).matchAll(/asset:([0-9a-fA-F-]{36})/g)].map((m) => m[1])
  const used = new Set<string>(
    [
      w.coverId,
      ...entities.flatMap((e) => [e.imageId, ...inText(e.body), ...inText(e.gmNotes), ...inText(e.summary)]),
      ...maps.flatMap((m) => [m.imageId, (m.drawing as { underlay?: { imageId?: string } } | undefined)?.underlay?.imageId]),
      ...pins.flatMap((p) => inText(p.note)),
      ...sessions.flatMap((s) => [...inText(s.notes), ...(s.prep?.scenes ?? []).map((sc) => sc.art)]),
    ].filter((x): x is string => typeof x === 'string'),
  )
  const assets = list(b.assets)
    .filter((a) => typeof a.id === 'string' && used.has(a.id))
    .map((a) => ({ id: a.id as string, worldId: '', name: str(a.name), mime: str(a.mime), size: num(a.size), tags: strs(a.tags), visibility: a.id === w.coverId ? ('players' as const) : ('gm' as const), createdAt: num(a.createdAt, now), ...(typeof a.data === 'string' ? { data: a.data } : {}) }))
  const assetIds = new Set(assets.map((a) => a.id))
  for (const e of entities) if (e.imageId && !assetIds.has(e.imageId)) delete e.imageId
  for (const s of sessions) for (const sc of s.prep?.scenes ?? []) if (sc.art && !assetIds.has(sc.art)) delete sc.art

  // The world: its own words and settings, and of the GM's own only the sheets, map layers and the kit's names.
  const gm = isObj(w.gmScreen) ? w.gmScreen : {}
  const layers = isObj(gm.mapLayers) ? Object.fromEntries(Object.entries(gm.mapLayers).filter(([id]) => mapIds.has(id))) : undefined
  const names = readKitNames(gm.kit)
  const kitNames = names && { names: names.names.filter((n) => pageIds.has(n.id)) }
  const world = {
    ...pick(w, WORLD_KEPT),
    id: typeof w.id === 'string' ? w.id : 'kit',
    // The name and the line typed when it was saved are the new world's (FIRSTRUN-5).
    name: part.title || str(w.name) || 'A starter world',
    description: part.line || str(w.description),
    system: str(w.system),
    coverId: typeof w.coverId === 'string' && assetIds.has(w.coverId) ? w.coverId : undefined,
    createdAt: now,
    updatedAt: now,
    gmScreen: {
      pages: [],
      rolls: [],
      ...(isObj(gm.sheets) ? { sheets: gm.sheets } : {}),
      ...(layers && Object.keys(layers).length ? { mapLayers: layers } : {}),
      ...(kitNames?.names.length ? { kit: kitNames } : {}),
    },
  } as unknown as World

  return {
    format: 'campaign-codex-world',
    version: 1,
    exportedAt: new Date().toISOString(),
    world,
    campaigns,
    entities,
    maps,
    pins,
    sessions,
    assets,
    kit: part,
  }
}

/** The pictures' bytes, written into the file as text (the backup format's version 1). */
async function asText(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let out = ''
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(out)
}

/**
 * Makes a kit file from a world and saves it (through saveFile, so the apps ask where): `names` are the
 * pages a new GM is asked to name, each with what it is and one line on its role. Gives back false when
 * the save box was closed.
 */
export async function saveKitFile(worldId: string, part: KitPart, names: { id: string; what: string; role: string }[]) {
  const { db } = await import('../db')
  const { saveFile } = await import('../saveFile')
  const world = await db.worlds.get(worldId)
  if (!world) throw new Error('This world is gone.')
  const all = await db.assets.where({ worldId }).toArray()
  const raw = {
    world: { ...world, gmScreen: { ...world.gmScreen, kit: { names } } },
    campaigns: await db.campaigns.where({ worldId }).toArray(),
    entities: await db.entities.where({ worldId }).toArray(),
    maps: await db.maps.where({ worldId }).toArray(),
    pins: await db.pins.where({ worldId }).toArray(),
    sessions: await db.sessions.where({ worldId }).toArray(),
    assets: all.map(({ blob: _b, ...a }) => a),
  }
  const kit = cleanKitBackup(raw, part)
  const blobs = new Map(all.map((a) => [a.id, a.blob]))
  for (const a of kit.assets) {
    const blob = blobs.get(a.id)
    a.data = blob ? await asText(blob) : ''
    a.size = blob?.size ?? 0
  }
  const file = new Blob([JSON.stringify(kit)], { type: 'application/json' })
  const name = `${(part.title || world.name).replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^[._]+|_+$/g, '') || 'kit'}.warded-kit.json`
  return saveFile(file, name)
}
