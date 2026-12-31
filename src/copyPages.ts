import { freshRows } from './keptFiles'
import { db, isStoryPage, newId, type Asset, type CustomType, type Entity, type World } from './db'

/**
 * Copying pages from one of your worlds into another (src/copyPagesDialog.tsx): a pantheon, a set
 * of random tables, a town with everything in it.
 *
 * What comes along: everything written on the page (its text, GM notes, details, tags, nicknames,
 * a table's lines, a quest's steps, its picture), and whatever ties the copied pages to each other
 * (one inside another, a relationship, a link in a detail, who carries an item). What stays behind
 * is what belongs to the first world alone: who the page was revealed to, a player's own writing,
 * the campaign and sessions it names, its part of that world's timeline, map pins, and any tie to a
 * page that isn't being copied (a link in a detail stays as its plain words).
 *
 * Every copy starts GM only, whatever it was: the other world has other players. A page whose name
 * the other world already has (for the same kind of page) is left out and said so, because two
 * pages can't answer to one name. Nothing in the first world changes.
 */

export interface CopyPlan {
  /** The new pages, ready to save in the other world. */
  pages: Entity[]
  /** Page types the other world doesn't have yet, to add to it. */
  newTypes: CustomType[]
  /** Pictures to copy: the first world's file id, and the id its copy gets. */
  pictures: { from: string; to: string }[]
  /** Pages left out because the other world has one of that name. */
  skipped: Entity[]
}

/**
 * What is written on a page and means the same in any world. Everything else stays behind: who it
 * was revealed to, a player's own writing, the campaign, sessions and timeline it names, an open
 * shop, a story's place. Ties to other pages (inside, carried by, relationships, links in details,
 * an item reward) and files (its picture, pictures in its text) are worked out again below.
 */
const KEPT = ['type', 'name', 'summary', 'tags', 'aliases', 'gmTags', 'eventDate', 'eventEra', 'questStatus', 'threadUrgency', 'entries', 'tableDie', 'tableOnce', 'playersRoll', 'quantity', 'status', 'statusKnown', 'arms', 'playersCrew'] as const
/** A picture in a page's text, as src/backup.ts reads it. */
const PICTURE_IN_TEXT = /asset:([0-9a-fA-F-]{36})/g

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
const kindOf = (e: Pick<Entity, 'type' | 'customType'>, types: CustomType[] | undefined) => (e.type === 'custom' ? `custom:${types?.find((c) => c.id === e.customType)?.one.trim().toLowerCase() ?? ''}` : e.type)

/** Works out the copies without writing anything. `there` is every page the other world has now. */
export function planCopy(pages: Entity[], from: Pick<World, 'customTypes'>, to: Pick<World, 'id' | 'customTypes'>, there: Pick<Entity, 'name' | 'type' | 'customType' | 'template'>[], now = Date.now()): CopyPlan {
  // Stories and their chapters belong to the Stories screen, and templates to their own list.
  const wanted = pages.filter((e) => !isStoryPage(e) && !e.template)
  const taken = new Set(there.filter((e) => !e.template).map((e) => `${kindOf(e, to.customTypes)}\n${e.name.trim().toLowerCase()}`))
  const skipped: Entity[] = []
  const coming: Entity[] = []
  for (const e of wanted) {
    const key = `${kindOf(e, from.customTypes)}\n${e.name.trim().toLowerCase()}`
    if (taken.has(key)) skipped.push(e)
    else {
      taken.add(key)
      coming.push(e)
    }
  }
  const ids = new Map(coming.map((e) => [e.id, newId()]))
  // A page type of the first world: the other world's type of the same name, or a new one there.
  const newTypes: CustomType[] = []
  const types = new Map<string, string>()
  const typeFor = (id: string | undefined) => {
    if (!id) return undefined
    if (types.has(id)) return types.get(id)
    const mine = from.customTypes?.find((c) => c.id === id)
    // A page of a type its world no longer has becomes one of the other world's "Other pages".
    if (!mine) return undefined
    const theirs = [...(to.customTypes ?? []), ...newTypes].find((c) => same(c.one, mine.one))
    const made = theirs ?? { id: newId(), one: mine.one, many: mine.many, icon: mine.icon }
    if (!theirs) newTypes.push(made)
    types.set(id, made.id)
    return made.id
  }
  const pictures = new Map<string, string>()
  const pictureFor = (id: string | undefined) => {
    if (!id) return undefined
    if (!pictures.has(id)) pictures.set(id, newId())
    return pictures.get(id)
  }
  const fresh = <T extends { id: string }>(list?: T[]) => list?.map((x) => ({ ...x, id: newId() }))
  // A picture put in the text is a file of the first world: the copy gets a file of its own.
  const withPictures = (text: string) => text.replace(PICTURE_IN_TEXT, (_m, id: string) => `asset:${pictureFor(id)}`)

  const out = coming.map((e): Entity => {
    const c = structuredClone(e)
    // Only what is on this list comes along, so anything new kept on a page stays behind until it is added here.
    const kept = Object.fromEntries(KEPT.filter((k) => c[k] !== undefined).map((k) => [k, c[k]])) as Pick<Entity, (typeof KEPT)[number]>
    const relations = c.relations?.filter((r) => ids.has(r.to)).map((r) => ({ ...r, id: newId(), to: ids.get(r.to)! }))
    const copy: Entity = {
      ...kept,
      id: ids.get(e.id)!,
      worldId: to.id,
      visibility: 'gm',
      createdAt: now,
      updatedAt: now,
      body: withPictures(c.body ?? ''),
      gmNotes: withPictures(c.gmNotes ?? ''),
      // A link in a detail to a page that comes too still points at it; any other stays as its words.
      // A detail's day on the first world's calendar goes with the calendar; its words stay.
      fields: (c.fields ?? []).map(({ to: link, when: _when, ...f }) => ({ ...f, ...(link && ids.has(link) ? { to: ids.get(link)! } : {}) })),
    }
    const type = e.type === 'custom' ? typeFor(e.customType) : undefined
    if (type) copy.customType = type
    if (e.parentId && ids.has(e.parentId)) copy.parentId = ids.get(e.parentId)
    if (e.heldBy && ids.has(e.heldBy)) copy.heldBy = ids.get(e.heldBy)
    if (e.imageId) copy.imageId = pictureFor(e.imageId)
    if (relations?.length || e.relations) copy.relations = relations ?? []
    if (c.clocks) copy.clocks = fresh(c.clocks)!.map((k) => ({ ...k, filled: 0 }))
    if (c.objectives) copy.objectives = fresh(c.objectives)
    // A reward that is an item points at the item's copy, or is only its words; nothing has been given out yet.
    if (c.rewards) copy.rewards = fresh(c.rewards)!.map(({ itemId, given: _given, ...r }) => ({ ...r, ...(itemId && ids.has(itemId) ? { itemId: ids.get(itemId)! } : {}) }))
    // An event keeps its words, and goes last among the other world's events.
    if (copy.type === 'event') copy.eventOrder = now
    return copy
  })
  return { pages: out, newTypes, pictures: [...pictures].map(([from, to]) => ({ from, to })), skipped }
}

/**
 * Copies pages into another of your own worlds. Returns what was copied and what was left out, and
 * `undo`, which takes the copies out again (and the page types it added, if nothing else uses them).
 */
export async function copyPagesTo(pages: Entity[], fromWorldId: string, toWorldId: string) {
  const [from, to] = await Promise.all([db.worlds.get(fromWorldId), db.worlds.get(toWorldId)])
  if (!from || !to || to.shared || from.id === to.id) throw new Error('Pick another of your own worlds to copy into.')
  const there = await db.entities.where({ worldId: toWorldId }).toArray()
  const plan = planCopy(pages, from, to, there)
  if (!plan.pages.length) return { ...plan, undo: async () => {} }
  const files = (await db.assets.bulkGet(plan.pictures.map((p) => p.from))).map((a, i): Asset | undefined => (a ? { ...a, id: plan.pictures[i].to, worldId: toWorldId, visibility: 'gm', createdAt: Date.now(), updatedAt: Date.now() } : undefined))
  const got = new Set(files.filter(Boolean).map((a) => a!.id))
  // A picture that isn't on this device (not downloaded yet) can't come: the copy goes without it.
  // One in the text keeps pointing at the first world's file, as it did, so it shows once that file is here.
  const first = new Map(plan.pictures.map((p) => [p.to, p.from]))
  const asItWas = (text: string) => text.replace(/asset:([0-9a-fA-F-]{36})/g, (m, id: string) => (first.has(id) && !got.has(id) ? `asset:${first.get(id)}` : m))
  const ready = plan.pages.map((e) => {
    const { imageId, ...rest } = e
    return { ...rest, ...(imageId && got.has(imageId) ? { imageId } : {}), body: asItWas(e.body), gmNotes: asItWas(e.gmNotes) } as Entity
  })
  const copies = await freshRows(files.filter((a): a is Asset => !!a))
  await db.transaction('rw', [db.worlds, db.entities, db.assets], async () => {
    if (plan.newTypes.length)
      await db.worlds
        .where('id')
        .equals(toWorldId)
        .modify((w) => {
          w.customTypes = [...(w.customTypes ?? []), ...plan.newTypes]
          w.updatedAt = Date.now()
        })
    await db.assets.bulkPut(copies)
    await db.entities.bulkPut(ready)
  })
  const undo = async () => {
    await db.transaction('rw', [db.worlds, db.entities, db.assets], async () => {
      await db.entities.bulkDelete(ready.map((e) => e.id))
      await db.assets.bulkDelete([...got])
      const added = new Set(plan.newTypes.map((c) => c.id))
      if (!added.size) return
      const left = await db.entities.where({ worldId: toWorldId }).filter((e) => e.type === 'custom' && !!e.customType && added.has(e.customType)).count()
      if (left) return
      await db.worlds
        .where('id')
        .equals(toWorldId)
        .modify((w) => {
          w.customTypes = (w.customTypes ?? []).filter((c) => !added.has(c.id))
          w.updatedAt = Date.now()
        })
    })
  }
  return { ...plan, pages: ready, undo }
}
