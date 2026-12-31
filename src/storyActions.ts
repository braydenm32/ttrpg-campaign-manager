import { db, deleteEntity, restoreDeletedPage, type Entity, type PageVersion, type StoryComment, type StoryNote } from './db'
import { chaptersOf, inBook, isPart, moveChapter, placeChapter, newChapter, newPart, newStory, withComment, withStoryNote } from './story'
import { toast } from './undo'

/**
 * What the Stories screens do to the world's data (the sums are in src/story.ts). A story and its
 * chapters are pages, so each of these is a page saved, changed or deleted like any other: they
 * sync, and a deleted one waits in Recently deleted.
 */

/** Who wrote the story, for its title page: a detail on the story's page, so it travels with it. */
export const authorOf = (story: Pick<Entity, 'fields'>) => story.fields.find((f) => f.key.trim().toLowerCase() === 'author')?.value.trim() ?? ''
export const withAuthor = (story: Pick<Entity, 'fields'>, author: string) => {
  const rest = story.fields.filter((f) => f.key.trim().toLowerCase() !== 'author')
  return author.trim() ? [...rest, { key: 'Author', value: author.trim() }] : rest
}

/** Makes a story with an empty first chapter, and hands both back. */
export async function createStory(worldId: string, name = 'Untitled story') {
  const story = newStory(worldId, name)
  const first = newChapter(story, [])
  await db.entities.bulkAdd([story, first])
  return { story, first }
}

/** Adds an empty chapter at the end of the book. */
export async function addChapter(story: Entity, pages: Entity[]) {
  const chapter = newChapter(story, chaptersOf(story.id, pages))
  await db.entities.add(chapter)
  return chapter
}

export const patchPage = (id: string, patch: Partial<Entity>) => db.entities.update(id, { ...patch, updatedAt: Date.now() })

/** Adds a part at the end of the book: the chapters added after it are in it, and any chapter can be moved past it. */
export async function addPart(story: Entity, pages: Entity[]) {
  const part = newPart(story, chaptersOf(story.id, pages))
  await db.entities.add(part)
  return part
}

/** Writes new places in the book, worked out from the chapters as they are saved. Gives back the places they had. */
async function reorder(story: Entity, work: (book: Entity[]) => Record<string, number>) {
  return db.transaction('rw', db.entities, async () => {
    const book = inBook(chaptersOf(story.id, await db.entities.where({ worldId: story.worldId }).filter((e) => e.parentId === story.id).toArray()))
    const patch = work(book)
    for (const [id, storyOrder] of Object.entries(patch)) await patchPage(id, { storyOrder })
    return Object.fromEntries(Object.keys(patch).map((id) => [id, book.find((c) => c.id === id)!.storyOrder]))
  })
}

/** Moves a chapter one place up or down the book. */
export const shiftChapter = (story: Entity, id: string, by: -1 | 1) => reorder(story, (book) => moveChapter(book, id, by))

/** Puts a chapter where it was dropped: right before another one, or last. With an Undo. */
export async function dropChapter(story: Entity, id: string, before: string | undefined, title: string) {
  const was = await reorder(story, (book) => placeChapter(book, id, before))
  if (!Object.keys(was).length) return
  toast(`“${title}” moved.`, () =>
    db.transaction('rw', db.entities, async () => {
      for (const [cid, storyOrder] of Object.entries(was)) await patchPage(cid, { storyOrder })
    }),
  )
}

/** Puts a chapter into the book (at the end) or sets it beside it. */
export async function setAside(story: Entity, pages: Entity[], chapter: Entity, aside: boolean) {
  // A part is only a heading in the book: beside it, it would head nothing.
  if (aside && isPart(chapter)) return
  const last = Math.max(0, ...inBook(chaptersOf(story.id, pages)).map((c) => c.storyOrder ?? 0))
  await patchPage(chapter.id, aside ? { storyAside: true } : { storyAside: undefined, storyOrder: last + 1 })
}

/** Changes the writer's notes on a chapter (the session it draws on, the moments used). Read fresh, so two quick presses both count. */
export async function noteChapter(worldId: string, chapterId: string, change: (now: StoryNote) => Partial<StoryNote> | null) {
  await db.transaction('rw', db.worlds, async () => {
    const world = await db.worlds.get(worldId)
    if (!world) return
    await db.worlds.update(worldId, { gmScreen: withStoryNote(world, chapterId, change(world.gmScreen?.storyNotes?.[chapterId] ?? {})), updatedAt: Date.now() })
  })
}

/** Adds, changes (a patch) or deletes (null) a comment in a chapter's margin. One that isn't there yet is added whole. */
export const changeComment = (worldId: string, chapterId: string, id: string, patch: Partial<StoryComment> | null) =>
  noteChapter(worldId, chapterId, (now) => ({ comments: withComment(now.comments ?? [], id, patch) }))

/** Deletes a chapter, with Undo. It waits in Recently deleted like any page. */
export async function deleteChapter(chapter: Entity, title: string) {
  const v = await deleteEntity(chapter.id)
  toast(`“${title}” deleted. It’s in Recently deleted (World settings › Data and backups).`, v ? () => restoreDeletedPage(v) : undefined)
}

/** Deletes a story and its chapters, with one Undo for all of them. */
export async function deleteStory(story: Entity, pages: Entity[]) {
  const kept: PageVersion[] = []
  for (const c of chaptersOf(story.id, pages)) {
    const v = await deleteEntity(c.id)
    if (v) kept.push(v)
  }
  const v = await deleteEntity(story.id)
  toast(`“${story.name || 'Untitled story'}” and its chapters deleted. They’re in Recently deleted (World settings › Data and backups).`, async () => {
    // The story first, so its chapters find it again.
    if (v) await restoreDeletedPage(v)
    for (const c of kept) await restoreDeletedPage(c)
  })
}

/**
 * Recently deleted: a story comes back with the chapters that were deleted with it, and a chapter
 * brings its story back when that is gone too (a chapter with no story has nowhere to show).
 * `deleted` is the list on screen: the newest deletion of each page that hasn't come back.
 */
export async function restoreStoryPage(v: PageVersion, deleted: PageVersion[]) {
  const e = v.entity
  if (e.customType === 'story') {
    await restoreDeletedPage(v)
    for (const c of deleted) if (c.entity.parentId === e.id && c.entity.customType === 'chapter') await restoreDeletedPage(c)
    return
  }
  const story = e.parentId && !(await db.entities.get(e.parentId)) ? deleted.find((s) => s.entityId === e.parentId) : undefined
  if (story) await restoreDeletedPage(story)
  await restoreDeletedPage(v)
}
