import { blankEntity, db, newId, type CustomType, type Entity, type SheetField, type World } from './db'
import type { Found } from './lookup/fetch'
import { saveSheet } from './sheetSetup'
import { BEAST_TABLES, starterTableEntity } from './starterTables'

/**
 * The Beast kind of page: a ready-made kind for creatures told the way the old bestiaries told them
 * (what it does, what it stands for, what it is good for, how it is beaten). One button adds it to a
 * world as one of the world's own kinds (`World.customTypes`), with a sheet (`gmScreen.sheets`), a
 * template page whose headings ask the bestiary's questions, and four tables to roll a trait on.
 * Nothing here is new to the server or to players: it is all made of things a GM could make by hand.
 *
 * Look it up's "Beast lore" (public/rules/bestiary.json, built from reference/bestiary/) fills the
 * same sheet and headings when one of its beasts is kept as a page.
 */
export const BEAST: Omit<CustomType, 'id'> = { one: 'Beast', many: 'Beasts', icon: '🐾' }

/** The sheet's details, the same names Beast lore gives its beasts. */
export const BEAST_SHEET: SheetField[] = [
  { name: 'Kind', kind: 'pick', options: ['Beast', 'Bird', 'Serpent', 'Fish', 'Insect', 'Plant'] },
  { name: 'Found in', kind: 'text' },
  { name: 'Stands for', kind: 'text' },
  { name: 'Weakness', kind: 'text' },
  { name: 'Good for', kind: 'text' },
]

/** The questions a bestiary answers about every creature, as the template's headings. */
export const BEAST_HEADINGS = ['Looks and habits', 'Friends, foes and fears', 'What it means', 'What people here believe', 'How to catch or beat it', 'Who says so']
/** Kept in the private notes, so what is written under it never reaches players. */
export const BEAST_SECRET = 'The truth of it'

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** The world's Beast kind, if it has one (its own, or one the GM made and called Beast or Beasts). */
export const beastKind = (world: Pick<World, 'customTypes'> | null | undefined) =>
  world?.customTypes?.find((c) => same(c.one, BEAST.one) || same(c.many, BEAST.many))

const headed = (headings: string[]) => headings.map((h) => `### ${h}\n`).join('\n')

/** The template a new Beast page starts from. */
export function beastTemplate(worldId: string, kindId: string): Entity {
  return {
    ...blankEntity(worldId, 'custom', 'Beast'),
    customType: kindId,
    summary: 'What it is, in one line',
    body: headed(BEAST_HEADINGS),
    gmNotes: headed([BEAST_SECRET]),
    fields: BEAST_SHEET.map((x) => ({ key: x.name, value: '' })),
    template: true,
  }
}

/**
 * Adds the Beast kind to a world: the kind, its sheet, its template and the four trait tables the
 * world doesn't have yet (by name), in one step. Gives back the kind, whether it was added now (a
 * world that has one already is left as it is), and a way to take it all away again, which leaves
 * the kind and its sheet alone if a Beast page has been made meanwhile.
 */
export async function addBeastKind(world: Pick<World, 'id'>): Promise<{ kind: CustomType; added: boolean; undo: () => Promise<void> }> {
  const kind: CustomType = { id: newId(), ...BEAST }
  const key = `custom:${kind.id}`
  // One step: the world as it is now (another tab may have added the kind a moment ago), the kind, its pages and its sheet.
  const done = await db.transaction('rw', [db.worlds, db.entities], async () => {
    const now = await db.worlds.get(world.id)
    const had = beastKind(now)
    if (!now || had) return { had }
    const tables = await db.entities
      .where({ worldId: world.id })
      .filter((e) => e.type === 'table')
      .toArray()
    const have = new Set(tables.map((t) => t.name.trim().toLowerCase()))
    const made = [beastTemplate(world.id, kind.id), ...BEAST_TABLES.filter((t) => !have.has(t.name.toLowerCase())).map((t) => starterTableEntity(world.id, t))]
    await db.worlds
      .where('id')
      .equals(world.id)
      .modify((w) => {
        w.customTypes = [...(w.customTypes ?? []), kind]
        w.updatedAt = Date.now()
      })
    await db.entities.bulkAdd(made)
    await saveSheet(world.id, key, BEAST_SHEET)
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

/**
 * A beast from Beast lore as a page's text: what the lore says (without its opening line, which is
 * the page's summary), then the two headings that are the
 * GM's to fill (what people in this world believe, and, in the private notes, the truth of it).
 */
export function beastPage(found: Pick<Found, 'body' | 'credit' | 'summary'>): { body: string; gmNotes: string } {
  // The lore opens with the line that is the page's summary: on the page it is said once, at the top.
  const [first, ...rest] = found.body.split('\n\n')
  const lore = found.summary && first.trim() === found.summary.trim() && rest.length ? rest.join('\n\n') : found.body
  return { body: `${lore}\n\n### What people here believe\n\n\n---\n\n${found.credit}`, gmNotes: `### ${BEAST_SECRET}\n` }
}
