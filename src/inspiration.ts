import { db } from './db'

/** Gives or takes inspiration (`by`), counted from what is saved, so two quick presses are two. Says how it was and is; undefined when nothing changed. */
export async function changeInspiration(id: string, by: number) {
  let said: { was?: number; now?: number } | undefined
  await db.entities
    .where('id')
    .equals(id)
    .modify((e) => {
      const was = e.inspiration
      const now = Math.max(0, (was ?? 0) + by) || undefined
      if ((was || undefined) === now) return
      e.inspiration = now
      e.updatedAt = Date.now()
      said = { was, now }
    })
  return said
}
