import { db, newId, type CustomType, type Entity, type SheetField, type World } from './db'
import { saveSheet } from './sheetSetup'

/**
 * A ready-made kind of page (Beast, Family): one button adds it to a world as one of the world's
 * own kinds (`World.customTypes`), with a sheet (`gmScreen.sheets`), a template page and whatever
 * other pages come with it, in one step. Nothing here is new to the server or to players: it is all
 * made of things a GM could make by hand.
 */
export interface ReadyKind {
  kind: Omit<CustomType, 'id'>
  sheet: SheetField[]
  /** The world's kind of this sort, if it has one already (its own, or one the GM made by the same name). */
  find: (world: Pick<World, 'customTypes'> | null | undefined) => CustomType | undefined
  /** The template a new page of the kind starts from. */
  template: (worldId: string, kindId: string) => Entity
  /** The other pages it brings (tables to roll on), given the pages the world has: only what is missing. */
  more?: (worldId: string, pages: Entity[]) => Entity[]
}

/**
 * Adds the kind to a world. Gives back the kind, whether it was added now (a world that has one
 * already is left as it is), and a way to take it all away again, which leaves the kind and its
 * sheet alone if a page of the kind has been made meanwhile.
 */
export async function addReadyKind(world: Pick<World, 'id'>, ready: ReadyKind): Promise<{ kind: CustomType; added: boolean; undo: () => Promise<void> }> {
  const kind: CustomType = { id: newId(), ...ready.kind }
  const key = `custom:${kind.id}`
  // One step: the world as it is now (another tab may have added the kind a moment ago), the kind, its pages and its sheet.
  const done = await db.transaction('rw', [db.worlds, db.entities], async () => {
    const now = await db.worlds.get(world.id)
    const had = ready.find(now)
    if (!now || had) return { had }
    const pages = ready.more ? await db.entities.where({ worldId: world.id }).toArray() : []
    const made = [ready.template(world.id, kind.id), ...(ready.more?.(world.id, pages) ?? [])]
    await db.worlds
      .where('id')
      .equals(world.id)
      .modify((w) => {
        w.customTypes = [...(w.customTypes ?? []), kind]
        w.updatedAt = Date.now()
      })
    await db.entities.bulkAdd(made)
    await saveSheet(world.id, key, ready.sheet)
    return { made }
  })
  if (!done.made) return { kind: done.had ?? kind, added: false, undo: async () => {} }
  const pages = done.made
  const undo = () =>
    db.transaction('rw', [db.worlds, db.entities], async () => {
      await db.entities.bulkDelete(pages.map((e) => e.id))
      const left = await db.entities
        .where({ worldId: world.id })
        .filter((e) => e.type === 'custom' && e.customType === kind.id)
        .count()
      if (left) return
      await saveSheet(world.id, key, null)
      await db.worlds
        .where('id')
        .equals(world.id)
        .modify((w) => {
          w.customTypes = (w.customTypes ?? []).filter((c) => c.id !== kind.id)
          w.updatedAt = Date.now()
        })
    })
  return { kind, added: true, undo }
}

export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
export const headed = (headings: string[]) => headings.map((h) => `### ${h}\n`).join('\n')
