import { blankEntity, type CustomType, type Entity, type SheetField, type World } from './db'
import type { Found } from './lookup/fetch'
import { addReadyKind, headed, sameName } from './readyKind'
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

/** The world's Beast kind, if it has one (its own, or one the GM made and called Beast or Beasts). */
export const beastKind = (world: Pick<World, 'customTypes'> | null | undefined) =>
  world?.customTypes?.find((c) => sameName(c.one, BEAST.one) || sameName(c.many, BEAST.many))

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
 * world doesn't have yet (by name), in one step (`addReadyKind`), with a way to take it all away again.
 */
export const addBeastKind = (world: Pick<World, 'id'>) =>
  addReadyKind(world, {
    kind: BEAST,
    sheet: BEAST_SHEET,
    find: beastKind,
    template: beastTemplate,
    more: (worldId, pages) => {
      const have = new Set(pages.filter((e) => e.type === 'table').map((t) => t.name.trim().toLowerCase()))
      return BEAST_TABLES.filter((t) => !have.has(t.name.toLowerCase())).map((t) => starterTableEntity(worldId, t))
    },
  })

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
