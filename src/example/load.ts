import { lineLook } from '../mapLineKinds'
import { readWhen } from '../mapTime'
import { blankEntity, blankLectern, blankPrep, db, newId, type Asset, type CalDate, type CustomType, type Entity, type Pin, type Session, type SheetField, type World, type WorldCalendar, type WorldMap } from '../db'
import type { ExampleContent, ExKind, ExMap, ExPage } from './types'
import worldFile from '../../worlds/vael-ardith/world.md?raw'
import meridewFile from '../../worlds/meridew/world.md?raw'
import { formatDate } from '../calendar'
import { loadInBackground } from '../worldLoading'
import { myRole } from '../cloud/players'
import { playerSheetsOf } from '../sheetSetup'
import { coinsIn } from '../purse'

const versionIn = (file: string) => Number(file.match(/^version:\s*(\d+)/m)?.[1] ?? 1)

/**
 * The example worlds written as Markdown in worlds/: Vael Ardith, the full example with a campaign
 * ready to run, and Meridew, a small setting with no campaign (so it opens as a worldbuilding
 * world). `version` is the "version" in its world.md: raising it offers a fresh copy to anyone
 * holding an older one (Home and World settings say an update is ready). Read here on its own, so
 * Home doesn't have to download a whole world to know. `content` fetches its pages and maps.
 */
export const EXAMPLES = {
  'vael-ardith': { name: 'Vael Ardith', version: versionIn(worldFile), content: async (): Promise<ExampleContent> => (await import('./content')).EXAMPLE },
  meridew: { name: 'Meridew', version: versionIn(meridewFile), content: async (): Promise<ExampleContent> => (await import('./meridew/content')).MERIDEW },
}
export type ExampleKey = keyof typeof EXAMPLES


/** Which example a world is a copy of, if any. Copies made before there were two say nothing, and are Vael Ardith. */
export const exampleOf = (w: Pick<World, 'example' | 'exampleOf'> | null | undefined): ExampleKey | undefined =>
  !w?.example ? undefined : w.exampleOf && w.exampleOf in EXAMPLES ? (w.exampleOf as ExampleKey) : 'vael-ardith'

/** Whether a newer version of the example this world is a copy of has come out since. */
export const exampleUpdated = (w: Pick<World, 'example' | 'exampleOf'>) => {
  const key = exampleOf(w)
  return !!key && (w.example ?? 0) < EXAMPLES[key].version
}

/**
 * Loads an example world as a new world on this device and returns its id. `onStep` hears how far
 * it has got, in words for the button that started it (the pictures and maps come afterwards, with
 * their own note in the top bar).
 */
export async function loadExampleWorld(onStep?: (words: string) => void, key: ExampleKey = 'vael-ardith'): Promise<string> {
  // The content and its drawings are big, so they only download when someone opens the example.
  onStep?.('Fetching its pages…')
  const [content, { drawArt }] = await Promise.all([EXAMPLES[key].content(), import('./art')])
  onStep?.('Saving them on this device…')
  return addExample(key, content, drawArt)
}

type DrawArt = (key: string, page?: ExPage) => Promise<Blob | undefined>

/**
 * What's still to draw for a new example world: its pictures and maps (with the ids its pages
 * already point at), and the page ids its map pins need. Kept on this device, so closing the tab
 * halfway doesn't lose it: the drawing carries on the next time the world is opened.
 */
interface Plan {
  art: { id: string; key: string; page?: string }[]
  maps: { id: string; key: string }[]
  pages: Record<string, string>
  now: number
}

const planKey = (worldId: string) => `example.toDraw.${worldId}`

function readPlan(worldId: string): Plan | undefined {
  try {
    const raw = localStorage.getItem(planKey(worldId))
    return raw ? (JSON.parse(raw) as Plan) : undefined
  } catch {
    return undefined
  }
}

function savePlan(worldId: string, plan: Plan | undefined) {
  try {
    if (plan) localStorage.setItem(planKey(worldId), JSON.stringify(plan))
    else localStorage.removeItem(planKey(worldId))
  } catch {
    // Storage full or blocked: drawing still finishes while the tab stays open.
  }
}

/** Picks up an example world's unfinished drawing (after a reload, say). Does nothing for other worlds. */
export async function finishExampleWorld(worldId: string) {
  if (drawing.has(worldId) || !readPlan(worldId)) return
  const key = exampleOf(await db.worlds.get(worldId))
  if (!key) return
  const [content, { drawArt }] = await Promise.all([EXAMPLES[key].content(), import('./art')])
  await drawRest(worldId, content, drawArt)
}

/**
 * Loads the example world this is a copy of fresh, and deletes this copy. The new copy is made first, so if anything
 * goes wrong (offline, say) the old one is still there. A synced copy's cloud copy goes too (when
 * this is its owner), or it would keep coming back under "In your cloud".
 */
export async function resetExampleWorld(worldId: string): Promise<string> {
  const { deleteWorld } = await import('../db')
  const old = await db.worlds.get(worldId)
  const fresh = await loadExampleWorld(undefined, exampleOf(old))
  if (old?.cloud?.enabled) {
    const { deleteCloudCopy } = await import('../cloud/sync')
    try {
      if ((await myRole(worldId)) === 'owner') await deleteCloudCopy(worldId)
    } catch {
      // Offline or signed out: the cloud copy stays, and can be deleted from Home later.
    }
  }
  await deleteWorld(worldId)
  return fresh
}

/**
 * A starter kit (src/kit/) as a new world of the GM's own: made as an example is, but never marked as
 * one (no reset, no tour, no update offered), with the names its card offers to change kept in the
 * owner's own settings (`gmScreen.kit`) by the new pages' ids. Its pictures are drawn before it opens
 * (a kit has a handful and no maps), since an ordinary world doesn't pick up an unfinished drawing.
 */
export async function loadKitWorld(content: ExampleContent, onStep?: (words: string) => void): Promise<string> {
  const { drawArt } = await import('./art')
  onStep?.('Saving it on this device…')
  const worldId = await addExample(undefined, content, drawArt)
  onStep?.('Drawing its pictures…')
  await drawn.get(worldId)
  return worldId
}

/** The world's own kinds its files ask for (`type: beast`, `type: family`), with their ids, sheets and templates. */
async function ownKinds(worldId: string, content: ExampleContent) {
  const out = { types: [] as CustomType[], ids: {} as Partial<Record<ExKind, string>>, sheets: {} as Record<string, SheetField[]>, templates: [] as Entity[] }
  const add = (word: 'beast' | 'family', kind: Omit<CustomType, 'id'>, sheet: SheetField[], template: (worldId: string, kindId: string) => Entity) => {
    const type = { id: newId(), ...kind }
    out.types.push(type)
    out.ids[word] = type.id
    out.sheets[`custom:${type.id}`] = content.world.sheets?.[word] ?? sheet
    out.templates.push(template(worldId, type.id))
  }
  const has = (word: ExKind) => content.pages.some((p) => p.kind === word)
  if (has('beast')) {
    const { BEAST, BEAST_SHEET, beastTemplate } = await import('../beasts')
    add('beast', BEAST, BEAST_SHEET, beastTemplate)
  }
  if (has('family')) {
    const { FAMILY, FAMILY_SHEET, familyTemplate } = await import('../families')
    add('family', FAMILY, FAMILY_SHEET, familyTemplate)
  }
  return out
}

async function addExample(key: ExampleKey | undefined, content: ExampleContent, drawArt: DrawArt): Promise<string> {
  const worldId = newId()
  const now = Date.now()
  const ids = new Map<string, string>()
  const id = (key: string) => {
    if (!ids.has(key)) ids.set(key, newId())
    return ids.get(key)!
  }
  const known = new Set(content.pages.map((p) => p.key))
  const ref = (key?: string) => {
    if (!key) return undefined
    if (!known.has(key)) throw new Error(`Example world: no page with key "${key}"`)
    return id(key)
  }

  // Pictures and maps take far longer than the pages, so the world opens first and they're drawn
  // afterwards (see drawRest). Each drawing becomes one file, shared by every page that uses it;
  // its id is picked now so the pages can point at it already.
  const plan: Plan = { art: [], maps: [], pages: {}, now }
  const artIds = new Map<string, string>()
  const art = (key?: string, page?: ExPage) => {
    if (!key) return undefined
    if (!artIds.has(key)) {
      artIds.set(key, newId())
      plan.art.push({ id: artIds.get(key)!, key, page: page?.key })
    }
    return artIds.get(key)
  }

  // Content counts months from 1, the app from 0.
  const date = (d?: CalDate) => d && { ...d, month: d.month - 1 }

  const ageIds = new Map(content.world.ages.map((a) => [a.key, newId()]))
  // A beast or a family is one of the world's own kinds, made as its one button makes it (src/readyKind.ts):
  // the kind, its sheet (the world file's own, if it writes one) and its template.
  const kinds = await ownKinds(worldId, content)
  const lines = (known: string[] | undefined, own: string[] | undefined) => [...(known ?? []).map((text) => ({ id: newId(), text, known: true })), ...(own ?? []).map((text) => ({ id: newId(), text }))]
  const entities: Entity[] = []
  for (const [i, p] of content.pages.entries()) {
    const e = blankEntity(worldId, p.type, p.name)
    const age = p.age && p.age !== 'campaign' ? ageIds.get(p.age) : undefined
    if (p.age && p.age !== 'campaign' && !age) throw new Error(`Example world: "${p.name}" is in an unknown age "${p.age}"`)
    entities.push({
      ...e,
      id: id(p.key),
      ...(p.kind ? { customType: kinds.ids[p.kind] ?? p.kind } : {}),
      ...(p.kind === 'chapter' ? { storyOrder: p.order ?? i } : {}),
      summary: p.summary ?? '',
      body: p.body ?? '',
      gmNotes: p.gmNotes ?? '',
      visibility: p.players ? 'players' : 'gm',
      parentId: ref(p.parent),
      tags: p.tags ?? [],
      gmTags: p.gmTags,
      // A link's page key becomes its id, and a date's month counts from 0 (and is written out as the app writes it).
      fields: (p.fields ?? []).map((f) => {
        const when = date(f.when)
        return { ...f, ...(f.to ? { to: ref(f.to)! } : {}), ...(when ? { when, value: formatDate(content.world.calendar, when, false) } : {}) }
      }),
      aliases: p.aliases,
      imageId: art(p.image, p),
      arms: p.arms,
      status: p.status,
      statusKnown: p.statusKnown,
      relations: p.relations?.map((r) => ({ id: newId(), to: ref(r.to)!, kind: r.kind, note: r.note, known: r.known })),
      clocks: p.clocks?.map((c) => ({ ...c, id: newId() })),
      ...(p.type === 'event'
        ? { eventEra: p.age === 'campaign' ? ('campaign' as const) : ('pre' as const), eventAge: age, eventWhen: date(p.when), eventEnd: date(p.until), eventDate: p.date, eventOrder: p.order ?? i }
        : {}),
      questStatus: p.questStatus ?? e.questStatus,
      threadUrgency: p.threadUrgency ?? e.threadUrgency,
      ...(p.steps || p.gmSteps ? { objectives: lines(p.steps, p.gmSteps).map((x) => ({ ...x, done: false })) } : {}),
      ...(p.rewards || p.gmRewards ? { rewards: lines(p.rewards, p.gmRewards).map((x) => ({ ...x, ...(coinsIn(x.text).length ? { coins: coinsIn(x.text) } : {}) })) } : {}),
      entries: p.entries ?? e.entries,
      heldBy: p.heldBy === 'party' ? 'party' : ref(p.heldBy),
      quantity: p.quantity,
      shopOpen: p.shopOpen,
      // Wants and hooks players know are on the character; the GM's own are kept with the world's owner (below).
      hooks: p.hooks?.map((text) => ({ id: newId(), text, at: now })),
      template: p.template,
      createdAt: now + i,
      updatedAt: now,
    })
  }
  entities.push(...kinds.templates)

  // A setting with no campaign has no sessions either (the checker says so), and opens as a worldbuilding world.
  const campaignId = newId()
  const sessionIds = new Map(content.sessions.map((s) => [s.number, newId()]))
  // Quests point at the session that raised them and the one they ended in.
  for (const [i, p] of content.pages.entries()) {
    if (p.raisedIn) entities[i].raisedIn = sessionIds.get(p.raisedIn)
    if (p.tiedOffIn) entities[i].tiedOffIn = sessionIds.get(p.tiedOffIn)
  }
  const sessions: Session[] = content.sessions.map((s) => {
    const encounters = (s.prep?.encounters ?? []).map((enc) => ({
      id: newId(),
      name: enc.name,
      notes: enc.notes,
      foes: enc.foes.map((f) => ({ id: newId(), name: f.name, count: f.count, hp: f.hp, ac: f.ac, side: f.side, entityId: ref(f.page) })),
    }))
    return {
      id: sessionIds.get(s.number)!,
      worldId,
      campaignId,
      number: s.number,
      title: s.title,
      date: '',
      notes: s.notes,
      happened: s.happened ?? '',
      recap: s.recap ?? '',
      visibility: s.players ? 'players' : 'gm',
      entityIds: (s.pages ?? []).map((k) => ref(k)!),
      recordings: [],
      worldDate: date(s.worldDate),
      prep: s.prep && {
        ...blankPrep(),
        strongStart: s.prep.strongStart,
        // Each scene's card: its place, read-aloud text, who's there, its fight and what it shows or reveals.
        scenes: s.prep.scenes.map((sc) => ({
          id: newId(),
          text: sc.text,
          done: false,
          placeId: ref(sc.where),
          readAloud: sc.readAloud,
          presentIds: sc.who?.map((k) => ref(k)!),
          encounterId: sc.fight ? encounters[s.prep!.encounters.findIndex((e) => e.name === sc.fight)]?.id : undefined,
          show: sc.show ? { kind: 'page' as const, entityId: ref(sc.show)! } : undefined,
          revealIds: sc.reveal?.map((k) => ref(k)!),
        })),
        clues: s.prep.clues.map((text) => ({ id: newId(), text, done: false })),
        encounters,
      },
      lectern: s.lectern && { ...blankLectern(), sceneId: ref(s.lectern.scene), sceneText: s.lectern.sceneText, presentIds: (s.lectern.present ?? []).map((k) => ref(k)!) },
      createdAt: now + s.number,
    }
  })

  const w = content.world
  // The owner's own things, which players are never sent: the sheets, and the GM's own wants and hooks for each character.
  const gmHooks = Object.fromEntries(content.pages.flatMap((p) => (p.gmHooks?.length ? [[id(p.key), p.gmHooks.map((text) => ({ id: newId(), text, at: now }))]] : [])))
  // The session a chapter draws on: the writer's own note, never on the chapter.
  const storyNotes = Object.fromEntries(content.pages.flatMap((p) => (p.session !== undefined ? [[id(p.key), { session: sessionIds.get(p.session)! }]] : [])))
  // The world file names a kind's sheet by its word; the app keeps it by the kind's id.
  const sheets = w.sheets || kinds.types.length ? { ...Object.fromEntries(Object.entries(w.sheets ?? {}).filter(([k]) => k !== 'beast' && k !== 'family')), ...kinds.sheets } : undefined
  // A kit's card: the names it offers to change, by the pages' new ids (src/kit/KitCard.tsx).
  const kit = w.kit && { names: w.kit.names.map((n) => ({ id: id(n.page), what: n.what, role: n.role, ...(n.surprise ? { surprise: n.surprise } : {}) })) }
  const gmScreen =
    sheets || kit || Object.keys(gmHooks).length || Object.keys(storyNotes).length
      ? { pages: [], rolls: [], ...(sheets ? { sheets } : {}), ...(Object.keys(gmHooks).length ? { hooks: gmHooks } : {}), ...(Object.keys(storyNotes).length ? { storyNotes } : {}), ...(kit ? { kit } : {}) }
      : undefined
  const world: World = {
    id: worldId,
    name: w.name,
    description: w.description,
    system: w.system,
    color: w.color,
    coverId: art(w.cover),
    calendar: w.calendar,
    ages: w.ages.map((a) => ({ id: ageIds.get(a.key)!, name: a.name, span: a.span, summary: a.summary })),
    safety: w.safety,
    partyCoin: w.partyCoin,
    ...(kinds.types.length ? { customTypes: kinds.types } : {}),
    // Sheets live with the owner's own things, which players are never sent; what players get of them (headings, names) is beside the world.
    ...(gmScreen ? { gmScreen } : {}),
    ...(sheets ? { playerSheets: playerSheetsOf({ gmScreen: { pages: [], rolls: [], sheets } }, entities) } : {}),
    // A kit is the GM's own world from the first moment: no example mark.
    ...(key ? { example: EXAMPLES[key].version } : {}),
    ...(!key || key === 'vael-ardith' ? {} : { exampleOf: key }),
    createdAt: now,
    updatedAt: now,
  }
  // The cover comes first, so the world's book on Home gets its picture soonest.
  plan.art.sort((a, b) => Number(b.id === world.coverId) - Number(a.id === world.coverId))
  plan.maps = (content.maps ?? []).map((m) => ({ id: newId(), key: m.key }))
  // Checked now, so a mistake in the content stops the load instead of failing halfway through drawing.
  for (const m of content.maps ?? []) for (const p of [...m.pins, ...(m.tokens ?? [])]) if (p.page) ref(p.page)
  plan.pages = Object.fromEntries(ids)

  await db.transaction('rw', [db.worlds, db.campaigns, db.entities, db.sessions], async () => {
    await db.worlds.add(world)
    await db.entities.bulkAdd(entities)
    if (w.campaign) {
      await db.campaigns.add({ id: campaignId, worldId, name: w.campaign.name, description: w.campaign.description, system: w.system, status: 'active', createdAt: now })
      await db.sessions.bulkAdd(sessions)
    }
  })
  savePlan(worldId, plan)
  // Not awaited: the world opens while this runs.
  void drawRest(worldId, content, drawArt, plan)
  return worldId
}

/**
 * Draws an example world's pictures, then its maps, saving each as soon as it's done, so they pop
 * in while the GM is already looking round. Stops if the world is deleted meanwhile.
 */
async function drawRest(worldId: string, content: ExampleContent, drawArt: DrawArt, plan = readPlan(worldId)) {
  // Claimed before anything is awaited, so opening the world meanwhile doesn't start a second drawing.
  if (!plan || drawing.has(worldId)) return
  drawing.add(worldId)
  const done = drawPlan(worldId, content, drawArt, plan)
  drawn.set(worldId, done)
  try {
    await done
  } finally {
    drawing.delete(worldId)
    drawn.delete(worldId)
  }
}

/** Worlds whose pictures and maps this tab is drawing now, and the drawing itself (a kit waits for it). */
const drawing = new Set<string>()
const drawn = new Map<string, Promise<void>>()

async function drawPlan(worldId: string, content: ExampleContent, drawArt: DrawArt, plan: Plan) {
  const gone = async () => {
    if (await db.worlds.get(worldId)) return false
    savePlan(worldId, undefined)
    return true
  }
  const world = await db.worlds.get(worldId)
  const [classic, tokens] = plan.maps.length ? await Promise.all([import('../mapArt/classic'), import('../mapTokens')]) : []
  await classic?.loadMapFonts()
  const mapIds = new Map(plan.maps.map((m) => [m.key, m.id]))
  const ref = (key?: string) => (key ? plan.pages[key] : undefined)
  const drawOne = async (a: Plan['art'][number]) => {
    if (await db.assets.get(a.id)) return
    const page = a.page ? content.pages.find((p) => p.key === a.page) : undefined
    const blob = await drawArt(a.key, page)
    if (await gone()) return false
    if (blob) {
      // Players see the cover on the world's book, so its picture is theirs too.
      const visibility = a.id === world?.coverId ? ('players' as const) : ('gm' as const)
      // Named after what it's for (a page's name, the cover), never after its internal key ("sil:npc-…").
      const ext = blob.type.split('/')[1]?.replace('jpeg', 'jpg').replace('svg+xml', 'svg') || 'png'
      const forPage = page ?? content.pages.find((p) => p.key === a.key.replace(/^[a-z]+:/, ''))
      const name = forPage ? `${forPage.name}.${ext}` : a.id === world?.coverId ? `${content.world.name} cover.${ext}` : `${a.key.replace(/^[a-z]+:/, '').replace(/-/g, ' ')}.${ext}`
      await db.assets.add({ id: a.id, worldId, name, mime: blob.type, size: blob.size, blob, tags: ['example'], visibility, createdAt: plan.now })
    } else {
      // Nothing to draw for this key: the pages that pointed at it go without a picture.
      await db.entities.where({ worldId }).filter((e) => e.imageId === a.id).modify({ imageId: undefined })
      if (world?.coverId === a.id) await db.worlds.update(worldId, { coverId: undefined })
    }
  }
  const drawOneMap = async (m: Plan['maps'][number]) => {
    const def = content.maps?.find((d) => d.key === m.key)
    if (!def || !classic || (await db.maps.get(m.id))) return
    const made = drawMap(def, m.id, worldId, plan.now, ref, mapIds, (key) => content.pages.find((p) => p.key === key), classic.renderClassic, classic.pieceOutline, content.world.calendar, tokens!.newToken)
    const blob = await classic.classicBlob(made.canvas)
    if (await gone()) return false
    const asset: Asset = { ...made.asset, name: `${def.name}.${blob.type === 'image/webp' ? 'webp' : 'jpg'}`, mime: blob.type, size: blob.size, blob }
    await db.transaction('rw', [db.assets, db.maps, db.pins, db.worlds], async () => {
      await db.assets.add(asset)
      await db.maps.add(made.map)
      await db.pins.bulkAdd(made.pins)
      // The owner's list of its layers (their order, and which start hidden) sits with their own things, never on the map.
      if (def.layers?.length) {
        const layers = def.layers.map((l) => ({ name: l.name, ...(l.hidden ? { off: true } : {}) }))
        await db.worlds.where({ id: worldId }).modify((x) => {
          x.gmScreen = { pages: [], rolls: [], ...(x.gmScreen ?? {}), mapLayers: { ...(x.gmScreen?.mapLayers ?? {}), [m.id]: layers } }
        })
      }
    })
  }
  const steps = [...plan.art.map((a) => () => drawOne(a)), ...plan.maps.map((m) => () => drawOneMap(m))]
  try {
    let stopped = false
    await loadInBackground(worldId, 'drawing', steps, async (step) => {
      const ok = await step()
      if (ok === false) stopped = true
      return ok
    })
    if (!stopped) savePlan(worldId, undefined)
  } catch (e) {
    // Left in the plan, so the next visit tries again.
    console.error('Drawing the example world failed', e)
  }
}

/**
 * Draws one example map (the drawing stays on the map, so it opens in the map builder) and makes
 * its pins. Pin positions are [y, x] with y measured up from the bottom of the picture, as on every map.
 */
function drawMap(
  def: ExMap,
  mapId: string,
  worldId: string,
  now: number,
  ref: (key?: string) => string | undefined,
  mapIds: Map<string, string>,
  page: (key: string) => ExPage | undefined,
  renderClassic: typeof import('../mapArt/classic').renderClassic,
  pieceOutline: typeof import('../mapArt/classic').pieceOutline,
  calendar: WorldCalendar | undefined,
  newToken: typeof import('../mapTokens').newToken,
): { map: WorldMap; asset: Asset; canvas: HTMLCanvasElement; pins: Pin[] } {
  const drawing = def.drawing()
  const canvas = renderClassic(drawing, def.width, def.height)
  const visibility = def.players ? ('players' as const) : ('gm' as const)
  const asset: Asset = { id: newId(), worldId, name: def.name, mime: '', size: 0, blob: new Blob(), tags: ['map', 'drawn', 'example'], visibility, createdAt: now }
  const map: WorldMap = { id: mapId, worldId, name: def.name, imageId: asset.id, width: def.width, height: def.height, visibility, locationId: ref(def.location), drawing, createdAt: now }
  // Party's view, as the switch starts it on a map with no fog: everything covered, and what the party sees
  // uncovered by the GM's device as soon as the map is open there (src/partySight.ts).
  if (def.partyView) map.fog = { on: true, shapes: [], uncover: 'party' }
  const pins: Pin[] = []
  const H = def.height
  for (const p of def.pins) {
    const target = page(p.page)
    if (!target) throw new Error(`Example map "${def.name}": no page with key "${p.page}"`)
    // a pin is only for players when both the map and the page are, and it isn't marked secret
    const shown = def.players && target.players && !p.secret ? ('players' as const) : ('gm' as const)
    const childMapId = p.map ? mapIds.get(p.map) : undefined
    if (p.map && !childMapId) throw new Error(`Example map "${def.name}": no map with key "${p.map}"`)
    // map pixels from the top left, to a pin's [y up, x]
    const flip = (points: [number, number][]) => points.map(([x, y]) => [H - y, x] as [number, number])
    // maps through time: when it is on the map, and its later shapes
    const when = (text: string | undefined) => {
      const w = readWhen(text, calendar)
      if (text !== undefined && !w) throw new Error(`Example map "${def.name}": "${text}" isn't a date`)
      return w
    }
    const [since, until] = [when(p.from), when(p.until)]
    const stages = p.then?.map((x) => ({ at: when(x.from)!, points: flip(x.points) }))
    const base = {
      id: newId(),
      worldId,
      mapId,
      label: p.label ?? target.name,
      entityId: ref(p.page),
      childMapId,
      note: p.note ?? '',
      visibility: shown,
      ...(p.layer ? { category: p.layer } : {}),
      ...(since ? { since } : {}),
      ...(until ? { until } : {}),
      ...(stages?.length ? { stages } : {}),
    }
    if (p.line) {
      pins.push({ ...base, kind: 'line', line: p.line.kind, color: lineLook(p.line.kind).colour, points: flip(p.line.points) })
      continue
    }
    if (p.realm) {
      pins.push({ ...base, kind: 'region', line: 'border', color: p.realm.colour ?? '#e0b354', points: flip(p.realm.points) })
      continue
    }
    const shape = p.piece ? drawing.shapes.find((s) => s.id === p.piece) : undefined
    if (p.piece && shape?.kind !== 'asset') throw new Error(`Example map "${def.name}": no piece "${p.piece}"`)
    if (shape?.kind === 'asset') {
      const outline = pieceOutline({ id: shape.id, asset: shape.asset, at: shape.at, size: shape.size, seed: shape.seed, variant: shape.variant, flip: !!shape.flip, turn: shape.turn })
      pins.push({ ...base, kind: 'region', color: '#e0b354', pieceId: shape.id, points: outline.map(([x, y]) => [Math.round((H - y) * 10) / 10, Math.round(x * 10) / 10]) })
    } else pins.push({ ...base, kind: 'point', color: shown === 'gm' ? '#d9534f' : '#e0b354', position: [H - p.at[1], p.at[0]] })
  }
  // Tokens are put down as the Tokens tool puts them (newToken): named as players may see them (a page
  // they can't see is "Enemy 1"), each on the middle of its square, shown, so the fog and Party's view
  // decide what players get, and a foe no character sees goes out of sight by the rule.
  const place = { map, onMap: [] as Pin[], fighters: [], hideNames: false, startHidden: false, campaigns: [] }
  for (const t of def.tokens ?? []) {
    const p = t.page ? page(t.page) : undefined
    if (t.page && !p) throw new Error(`Example map "${def.name}": no page with key "${t.page}"`)
    const entity = p && ({ id: ref(p.key)!, name: p.name, type: p.type, visibility: p.players ? 'players' : 'gm', template: p.template, fields: p.fields ?? [] } as Entity)
    const pin = newToken(place, [H - t.at[1], t.at[0]], { side: t.side, name: p?.name ?? t.name ?? '', ...(entity ? { page: entity } : {}) }, [...place.onMap, ...pins])
    place.onMap.push(pin)
  }
  pins.push(...place.onMap)
  return { map, asset, canvas, pins }
}
