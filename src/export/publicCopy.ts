import { readArms } from '../arms/model'
import { underlayOf } from '../mapDrawing'
import { picturesOver } from '../pictureLayerList'
import { isLiftPin, liftFileIds } from '../liftPins'
import { isStoryPage, type Campaign, type Detail, type Entity, type Pin, type PinStage, type Session, type World, type WorldMap } from '../db'
import { roll } from '../dice'
import { withoutEmptyHeadings } from '../emptyHeadings'
import { pinRevealed } from '../fog'
import { neverForPlayers, picturePin, picturesOn } from '../mapPictures'
import { cleanWhen, playersPin, shapeAt, stagesOf } from '../mapTime'
import { lookOfWorld } from '../looks'
import { widthOf } from '../mapLineKinds'
import { playersLayout, sheetFor, sheetKindOf, usedLayout } from '../sheetSetup'
import { isStory } from '../story'
import { revealDue } from '../revealDue'
import { pagesPlayersRead } from '../sessions'
import { splitSecrets } from '../secretText'

/**
 * The public copy of a world, for the one-file export (src/export/oneFile.ts): what a stranger
 * with the wiki link would be sent, worked out on this device. It follows public.player_view in
 * supabase/migrations with no viewer (nobody signed in), rule for rule, and then goes one step
 * further: every page, map, pin and session is built again from a list of the fields the export
 * shows, so a field added to the app later is left out of a public file until someone adds it here
 * on purpose. Nothing in this file touches the screen or the database: it takes the world's rows
 * and hands back new ones.
 *
 * Whoever changes what players may see (a new GM-only field, a new "players know" tick) changes
 * player_view, and this, and tests/one-file.spec.ts, which fills every private field with a marker
 * and fails if one comes out the other side.
 */

/** The rows of one world, as the database holds them. */
export interface WorldRows {
  world: World
  campaigns: Campaign[]
  entities: Entity[]
  maps: WorldMap[]
  pins: Pin[]
  sessions: Session[]
  /** The world's stories and their chapters (isStoryPage in src/db.ts), which are in no list of pages. */
  stories?: Entity[]
}

/** What a public copy left behind, for the note under the button. */
export interface LeftOut {
  pages: number
  maps: number
  pins: number
  sessions: number
}

/** Text with every secret passage gone (":::gm", ":::for" and ":::foryou" alike): a stranger is nobody's character. */
export const openText = (text: string | undefined) =>
  splitSecrets(text ?? '')
    .filter((seg) => seg.kind === 'text')
    .map((seg) => seg.body)
    .join('\n')

/**
 * "[[Mother Hesha|an old woman]]" reads "an old woman" when Mother Hesha isn't a page the reader
 * gets, so the name behind a label never goes out (public.player_links). `names` are the names of
 * the pages in the copy, lower case.
 */
export const openLinks = (text: string, names: Set<string>) =>
  text.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, (whole, name: string, label: string) => (names.has(name.trim().toLowerCase()) ? whole : label))

/** A "{Name}" in a table's line that is neither dice nor a table in the copy reads "something" (public.player_table_refs). */
function openTableRefs(line: string, tables: Set<string>) {
  return line.replace(/\{([^{}]+)\}/g, (whole, inner: string) => {
    if (tables.has(inner.trim().toLowerCase())) return whole
    try {
      roll(inner)
      return whole
    } catch {
      return 'something'
    }
  })
}

/** Whether a session counts as played (so its real-world date may be told): marked played, has a recap, or its date has passed. */
const played = (s: Pick<Session, 'playedAt' | 'recap' | 'date'>, today: string) =>
  !!s.playedAt || !!(s.recap ?? '').trim() || (/^\d{4}-\d{2}-\d{2}/.test(s.date ?? '') && s.date < today)

/**
 * The public copy. `now` is the moment it is made (pages set to reveal themselves by then count as
 * revealed, as the server counts them). A fogged map goes in only when its fogged picture exists
 * (`fog.imageId`), so make those first (renderPlayerFog).
 */
export function publicCopy(rows: WorldRows, now = Date.now()): { rows: WorldRows; left: LeftOut } {
  const { world } = rows
  // A story or a chapter that turns up among the pages is treated as one: it is never listed as a page.
  const real = rows.entities.filter((e) => !e.template && !isStoryPage(e))
  const tales = [...(rows.stories ?? []), ...rows.entities.filter((e) => isStoryPage(e))].filter((e) => !e.template)
  const shown = real.filter((e) => e.visibility === 'players' || revealDue(e, now))
  const ids = new Set(shown.map((e) => e.id))
  const names = new Set(shown.map((e) => e.name.trim().toLowerCase()))
  const tables = new Set(shown.filter((e) => e.type === 'table').map((e) => e.name.trim().toLowerCase()))
  /** Any text the GM wrote that readers get: secret passages out, names behind labels out. */
  const text = (t: string | undefined) => openLinks(openText(t), names)
  const seen = (id: string | undefined | null): id is string => !!id && ids.has(id)

  const details = (fields: Detail[] | undefined): Detail[] =>
    (Array.isArray(fields) ? fields : [])
      .filter((f) => !f.gm && (!f.to || ids.has(f.to)))
      // One that is all secret passage goes whole, its name too (public.detail_open on the server).
      .filter((f) => !String(f.value ?? '').trim() || openText(String(f.value)).trim())
      // (A secret passage typed into a detail, a summary or the world's description goes too: LEAKS-6. Those boxes
      // offer no passages, but a ":::gm" typed there by habit must not ride out in a public file.)
      .map((f) => ({ key: String(f.key ?? ''), value: openLinks(openText(String(f.value ?? '')), names), ...(f.to ? { to: f.to } : {}), ...(f.when ? { when: f.when } : {}) }))

  const entities: Entity[] = shown.map((e) => ({
    id: e.id,
    worldId: e.worldId,
    type: e.type,
    ...(e.customType ? { customType: e.customType } : {}),
    name: e.name,
    summary: openLinks(openText(e.summary), names),
    // (no heading with nothing under it, once the passages are out: src/emptyHeadings.ts)
    body: withoutEmptyHeadings(text(e.body)),
    gmNotes: '',
    visibility: 'players',
    tags: Array.isArray(e.tags) ? [...e.tags] : [],
    ...(seen(e.parentId) ? { parentId: e.parentId } : {}),
    fields: details(e.fields),
    ...(e.imageId ? { imageId: e.imageId } : {}),
    // “Start reading here” (src/startHere.tsx): it goes with its page, so one readers can't see is never named.
    ...(typeof e.startHere === 'number' ? { startHere: e.startHere } : {}),
    ...(e.eventDate ? { eventDate: e.eventDate } : {}),
    ...(e.eventEra ? { eventEra: e.eventEra } : {}),
    ...(e.eventAge ? { eventAge: e.eventAge } : {}),
    ...(e.eventOrder !== undefined ? { eventOrder: e.eventOrder } : {}),
    ...(e.eventWhen ? { eventWhen: e.eventWhen } : {}),
    ...(e.eventEnd ? { eventEnd: e.eventEnd } : {}),
    ...(e.questStatus ? { questStatus: e.questStatus } : {}),
    ...(e.type === 'quest'
      ? {
          objectives: (e.objectives ?? []).filter((o) => o.known).map((o) => ({ id: o.id, text: text(o.text), done: !!o.done, known: true })),
          rewards: (e.rewards ?? [])
            .filter((r) => r.known)
            .map((r) => ({ id: r.id, text: text(r.text), known: true, ...(r.coins ? { coins: r.coins } : {}), ...(seen(r.itemId) ? { itemId: r.itemId } : {}), ...(r.given ? { given: true } : {}) })),
        }
      : {}),
    ...(e.type === 'table'
      ? {
          // No "#" notes, no secret passages, no names of tables the reader doesn't get, no line left empty by them.
          entries: (e.entries ?? [])
            .filter((line) => !line.trim().startsWith('#'))
            .map((line) => openTableRefs(text(line), tables))
            .filter((line) => line.trim()),
          ...(e.tableDie ? { tableDie: e.tableDie } : {}),
        }
      : {}),
    ...(e.heldBy === 'party' || seen(e.heldBy) ? { heldBy: e.heldBy } : {}),
    ...(e.quantity !== undefined ? { quantity: e.quantity } : {}),
    relations: (e.relations ?? []).filter((r) => r.known && ids.has(r.to)).map((r) => ({ id: r.id, to: r.to, kind: r.kind, known: true, ...(r.note ? { note: text(r.note) } : {}) })),
    clocks: (e.clocks ?? []).filter((c) => c.known).map((c) => ({ id: c.id, name: c.name, segments: c.segments, filled: c.filled, known: true })),
    ...(e.playerBody ? { playerBody: text(e.playerBody) } : {}),
    ...(e.statusKnown && e.status ? { status: e.status, statusKnown: true } : {}),
    // A coat of arms is built again from fixed words, so nothing else kept beside it comes along.
    ...(readArms(e.arms) ? { arms: readArms(e.arms) } : {}),
    createdAt: e.createdAt,
    // When it was made, not when the GM last touched it: an edit to a private passage must not show.
    updatedAt: e.createdAt,
  }))

  // Stories: one the reader may open, and the chapters of it marked for readers, each built again from
  // what a book shows (its name, its line, its text without private passages, its place in the book,
  // who wrote it, whether it is kept beside the story). The writer's notes on a chapter are in the GM
  // screen and never come near this.
  const open = (e: Entity) => e.visibility === 'players' || revealDue(e, now)
  const openStories = new Set(tales.filter((e) => isStory(e) && open(e)).map((e) => e.id))
  const stories: Entity[] = tales
    .filter((e) => (isStory(e) ? openStories.has(e.id) : open(e) && !!e.parentId && openStories.has(e.parentId)))
    .map((e) => ({
      id: e.id,
      worldId: e.worldId,
      type: e.type,
      customType: e.customType,
      name: e.name,
      summary: openLinks(openText(e.summary), names),
      body: text(e.body),
      gmNotes: '',
      visibility: 'players',
      tags: [],
      fields: isStory(e) ? details(e.fields) : [],
      ...(isStory(e) ? {} : { parentId: e.parentId }),
      ...(e.storyOrder !== undefined ? { storyOrder: e.storyOrder } : {}),
      ...(e.storyBy ? { storyBy: e.storyBy } : {}),
      ...(e.storyAside ? { storyAside: true } : {}),
      ...(e.storyPart ? { storyPart: true } : {}),
      // A story's cover goes with the story (a chapter has none of its own).
      ...(isStory(e) && e.imageId ? { imageId: e.imageId } : {}),
      createdAt: e.createdAt,
      updatedAt: e.updatedAt,
    }))

  // A fogged map only once its fogged picture exists; the picture is the fogged one, else a drawn
  // map's copy without its secrets, else the map. The drawing, the fog and the GM's picture stay.
  const shownMaps = rows.maps.filter((m) => m.visibility === 'players' && (!m.fog?.on || !!m.fog.imageId))
  const fogOf = new Map(shownMaps.map((m) => [m.id, m.fog?.on ? m.fog : undefined]))
  const maps: WorldMap[] = shownMaps.map((m) => ({
    id: m.id,
    worldId: m.worldId,
    name: m.name,
    imageId: (m.fog?.on ? m.fog.imageId : m.playerImageId || m.imageId) ?? '',
    width: m.width,
    height: m.height,
    visibility: 'players',
    ...(seen(m.locationId) ? { locationId: m.locationId } : {}),
    ...(m.scale ? { scale: m.scale } : {}),
    ...(m.numbers ? { numbers: true } : {}),
    createdAt: m.createdAt,
  }))

  // Pins with their past, never their future, and nothing marked Private: what players get of a pin
  // (playersPin). A reader of the file can step its maps back through time, as a player can in the
  // app, so a pin keeps the date it appeared, the date it was gone and its spots and shapes up to
  // today. Anything dated after today stays out: a pin that isn't on the map yet, the day one will
  // be gone, a later spot. (With no calendar, or no today set in it, nothing counts as later, as on
  // the players' own time bar.) The fog is the fog of today: a pin that stands under it now, or ever
  // stood under it as far as a reader can tell, is left out whole.
  // A token (src/mapTokens.ts) is table play, not part of the map: never in the file. An earlier picture of
  // the map the GM has shown (src/mapPictures.ts) is made again from its picture and its date, nothing else.
  // One with a layer lifted off (src/liftPins.ts) stays out, with the layer's name: the page has no lifting.
  const never = neverForPlayers(rows.maps)
  const pins: Pin[] = rows.pins.flatMap((p) => {
    if (isLiftPin(p)) return []
    if (p.picture) {
      const [age] = fogOf.has(p.mapId) && pinRevealed(fogOf.get(p.mapId), p) && playersPin(p, world.calendar) ? picturesOn([p]) : []
      const made = age && !never.has(age.imageId) ? picturePin({ id: p.mapId, worldId: p.worldId }, age, world.calendar) : undefined
      return made && playersPin(made, world.calendar) ? [made] : []
    }
    if (p.token || p.visibility !== 'players' || !fogOf.has(p.mapId)) return []
    const fog = fogOf.get(p.mapId)
    if (!pinRevealed(fog, p)) return []
    const mine = playersPin(p, world.calendar)
    if (!mine) return []
    const stages: PinStage[] = []
    for (const { stage } of stagesOf(mine, world.calendar)) {
      const at = shapeAt({ ...p, stages: [stage] }, world.calendar, Infinity)
      // Only the kind of shape the pin has goes out (a spot for a pin, an outline for a region or a line), and the fog is asked about exactly that.
      const shape = { ...(p.position && at.position ? { position: at.position } : {}), ...(p.points && at.points ? { points: at.points } : {}) }
      if (!pinRevealed(fog, shape)) return []
      stages.push({ at: cleanWhen(stage.at)!, ...shape })
    }
    return [
      {
        id: p.id,
        worldId: p.worldId,
        mapId: p.mapId,
        label: p.label ?? '',
        kind: p.kind,
        ...(p.position ? { position: p.position } : {}),
        ...(p.points ? { points: p.points } : {}),
        ...(p.line ? { line: p.line } : {}),
        ...(typeof p.width === 'number' ? { width: widthOf(p) } : {}),
        ...(p.straight === true ? { straight: true } : {}),
        color: p.color,
        visibility: 'players' as const,
        ...(seen(p.entityId) ? { entityId: p.entityId } : {}),
        ...(p.childMapId && fogOf.has(p.childMapId) ? { childMapId: p.childMapId } : {}),
        note: withoutEmptyHeadings(text(p.note)),
        ...(p.category ? { category: p.category } : {}),
        ...(p.number ? { number: p.number } : {}),
        ...(p.party ? { party: true } : {}),
        ...(mine.since ? { since: mine.since } : {}),
        ...(mine.until ? { until: mine.until } : {}),
        ...(stages.length ? { stages } : {}),
      },
    ]
  })

  const campaigns: Campaign[] = rows.campaigns
    .filter((c) => (c.visibility ?? 'players') === 'players')
    .map((c) => ({
      id: c.id,
      worldId: c.worldId,
      name: c.name,
      description: text(c.description),
      system: c.system,
      status: c.status,
      ...(c.storySoFar ? { storySoFar: withoutEmptyHeadings(text(c.storySoFar)) } : {}),
      createdAt: c.createdAt,
    }))
  const campaignIds = new Set(campaigns.map((c) => c.id))
  const day = new Date(now).toISOString().slice(0, 10)
  const pcs = new Set(shown.filter((e) => e.type === 'pc').map((e) => e.id))
  const sessions: Session[] = rows.sessions
    .filter((s) => s.visibility === 'players' && campaignIds.has(s.campaignId))
    .map((s) => ({
      id: s.id,
      worldId: s.worldId,
      campaignId: s.campaignId,
      number: s.number,
      title: s.title,
      // When the group meets next is nobody else's business: the date only once it's been played.
      date: played(s, day) ? s.date : '',
      notes: '',
      recap: withoutEmptyHeadings(text(s.recap)),
      visibility: 'players',
      // What came up in play, not the rest of the plan (SESSION-31; a player's own copy came that way already).
      entityIds: (world.shared ? (s.entityIds ?? []) : pagesPlayersRead({ ...s, entityIds: s.entityIds ?? [] }, day)).filter((id) => ids.has(id)),
      recordings: [],
      highlights: (s.highlights ?? []).map((h) => ({ id: h.id, kind: h.kind, text: text(h.text), ...(h.who ? { who: text(h.who) } : {}) })),
      ...(s.worldDate ? { worldDate: s.worldDate } : {}),
      ...(Array.isArray(s.present) ? { present: s.present.filter((id) => pcs.has(id)) } : {}),
      createdAt: s.createdAt,
    }))

  // The world: its name, what it's about, its look and its calendar. Only the kinds of page and the
  // ages of history that hold something the reader gets (a kind's or an age's name can be a secret).
  const usedKinds = new Set(shown.filter((e) => e.type === 'custom').map((e) => e.customType))
  const usedAges = new Set(shown.filter((e) => e.type === 'event' && e.eventEra !== 'campaign').map((e) => e.eventAge))
  // The sheets' headings, as players get them (playersLayout), and only what the file's own pages
  // use (usedLayout): a heading or a detail's name that no page here shows could be a secret of its own.
  const system = (campaigns.length === 1 ? campaigns[0].system?.trim() : '') || world.system
  const sheets = Object.fromEntries(
    [...new Set(entities.map(sheetKindOf))]
      .map((kind) => [kind, usedLayout(playersLayout(sheetFor(world, kind, system)), entities.filter((e) => sheetKindOf(e) === kind))] as const)
      .filter(([, fields]) => fields.some((x) => x.kind === 'heading')),
  )
  const openWorld: World = {
    id: world.id,
    name: world.name,
    description: openLinks(openText(world.description), names),
    system: world.system,
    createdAt: world.createdAt,
    updatedAt: world.updatedAt,
    ...(world.customTypes ? { customTypes: world.customTypes.filter((c) => usedKinds.has(c.id)) } : {}),
    ...(world.coverId ? { coverId: world.coverId } : {}),
    ...(world.color ? { color: world.color } : {}),
    // (only a look the app knows: whatever else might stand there stays behind)
    ...(lookOfWorld(world) ? { look: lookOfWorld(world) } : {}),
    ...(world.calendar ? { calendar: world.calendar } : {}),
    ...(world.ages ? { ages: world.ages.filter((a) => usedAges.has(a.id)) } : {}),
    ...(world.hideGame ? { hideGame: true } : {}),
    ...(world.armsLook === 'ink' ? { armsLook: 'ink' as const } : {}),
    ...(Object.keys(sheets).length ? { playerSheets: sheets } : {}),
  }

  return {
    rows: { world: openWorld, campaigns, entities, maps, pins, sessions, stories },
    left: {
      // A story and each of its chapters count as pages here, as they do for their writer.
      pages: real.length - entities.length + (tales.length - stories.length),
      maps: rows.maps.length - maps.length,
      pins: rows.pins.filter((p) => fogOf.has(p.mapId) && !p.token && !p.picture).length - pins.filter((p) => !p.picture).length,
      sessions: rows.sessions.length - sessions.length,
    },
  }
}

/** Every id in the world that a public copy must not carry: private pages, maps, pins and sessions, and every picture of a map but the one players get. */
export function privateIds(all: WorldRows, open: WorldRows): Set<string> {
  const kept = new Set<string>([...open.entities, ...(open.stories ?? []), ...open.maps, ...open.pins, ...open.sessions, ...open.campaigns].map((x) => x.id))
  const out = new Set<string>()
  for (const x of [...all.entities, ...(all.stories ?? []), ...all.maps, ...all.pins, ...all.sessions, ...all.campaigns]) if (!kept.has(x.id)) out.add(x.id)
  const pictures = new Set(open.maps.map((m) => m.imageId))
  for (const m of all.maps) for (const id of [m.imageId, m.playerImageId, m.fog?.imageId, underlayOf(m)]) if (id && !pictures.has(id)) out.add(id)
  // The cover of a story left out, unless something the copy keeps shows the same picture.
  const shown = new Set([...open.entities, ...(open.stories ?? [])].map((e) => e.imageId).concat(open.world.coverId))
  for (const e of all.stories ?? []) if (e.imageId && !kept.has(e.id) && !shown.has(e.imageId)) out.add(e.imageId)
  // A map's earlier picture readers don't get, unless something else they get shows the same picture.
  const elsewhere = JSON.stringify([open.world, open.entities, open.stories, open.maps, open.sessions, open.pins])
  for (const list of Object.values(all.world.gmScreen?.mapAges ?? {})) for (const a of list ?? []) if (a?.imageId && !elsewhere.includes(a.imageId)) out.add(a.imageId)
  // (and one shown once and hidden since, which its pin still names: src/mapPictures.ts)
  for (const m of all.maps) for (const id of liftFileIds(m.id)) out.add(id)
  for (const p of all.pins) if (p.picture) for (const m of (p.note ?? '').matchAll(/asset:([0-9a-fA-F-]{36})/g)) if (!elsewhere.includes(m[1])) out.add(m[1])
  // The pictures the GM lays over a map: readers get one picture with the shown ones painted in, never a layer's own file or its id.
  for (const mapId of Object.keys(all.world.gmScreen?.pictureLayers ?? {})) for (const l of picturesOver(all.world, mapId)) for (const id of [l.id, l.imageId]) if (!elsewhere.includes(id)) out.add(id)
  out.delete('')
  return out
}
