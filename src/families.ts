import { blankEntity, type CustomType, type Entity, type SheetField, type World } from './db'
import { addReadyKind, headed, sameName } from './readyKind'

/**
 * The Family kind of page: a ready-made kind for a noble house, a clan or a dynasty, the people a
 * coat of arms most often belongs to. One button adds it to a world as one of the world's own kinds
 * (`addReadyKind`), with a sheet and a template. Its pages are offered the coat-of-arms maker, as
 * factions, people and places are (`bearsArms`).
 */
export const FAMILY: Omit<CustomType, 'id'> = { one: 'Family', many: 'Families', icon: '🛡️' }

export const FAMILY_SHEET: SheetField[] = [
  { name: 'Seat', kind: 'link', of: 'location' },
  { name: 'Head of the family', kind: 'link', of: 'npc' },
  { name: 'Sworn to', kind: 'link' },
  { name: 'Words', kind: 'text' },
  { name: 'Founded', kind: 'text' },
  { name: 'Standing', kind: 'pick', options: ['Rising', 'Secure', 'Fading', 'Fallen'] },
]

export const FAMILY_HEADINGS = ['Who they are', 'Lands and holdings', 'Members of note', 'Friends and rivals', 'How they rose']
/** Kept in the private notes, so what is written under it never reaches players. */
export const FAMILY_SECRET = 'What they hide'

/** The world's Family kind, if it has one (its own, or one the GM made and called Family or Families). */
export const familyKind = (world: Pick<World, 'customTypes'> | null | undefined) => world?.customTypes?.find((c) => sameName(c.one, FAMILY.one) || sameName(c.many, FAMILY.many))

/** A kind a GM made by hand under one of these names is a family for the coat-of-arms maker too (but the one button still offers Family beside it: “House” may be a building). */
const LIKE = ['Family', 'Families', 'House', 'Houses', 'Noble house', 'Noble houses', 'Clan', 'Clans', 'Dynasty', 'Dynasties']
const likeFamily = (c: CustomType) => LIKE.some((n) => sameName(c.one, n) || sameName(c.many, n))

/** The template a new Family page starts from. */
export function familyTemplate(worldId: string, kindId: string): Entity {
  return {
    ...blankEntity(worldId, 'custom', 'Family'),
    customType: kindId,
    summary: 'Who they are, in one line',
    body: headed(FAMILY_HEADINGS),
    gmNotes: headed([FAMILY_SECRET]),
    fields: FAMILY_SHEET.map((x) => ({ key: x.name, value: '' })),
    template: true,
  }
}

/** Adds the Family kind to a world: the kind, its sheet and its template, with a way to take it all away again. */
export const addFamilyKind = (world: Pick<World, 'id'>) => addReadyKind(world, { kind: FAMILY, sheet: FAMILY_SHEET, find: familyKind, template: familyTemplate })

/** Whether a page is a family or a faction: the pages whose arms their people show when they have none of their own (`armsBearers`). */
export const isHouse = (e: Pick<Entity, 'type' | 'customType'>, world: Pick<World, 'customTypes'> | null | undefined): boolean =>
  e.type === 'faction' || (e.type === 'custom' && !!e.customType && !!world?.customTypes?.some((c) => c.id === e.customType && likeFamily(c)))

/**
 * Whether a page is of a kind the coat-of-arms maker is offered to: a faction, a person, a place or
 * a family. (A page of any other kind that has arms already can still change them or take them off.)
 */
export const bearsArms = (e: Pick<Entity, 'type' | 'customType'>, world: Pick<World, 'customTypes'> | null | undefined): boolean =>
  isHouse(e, world) || e.type === 'npc' || e.type === 'pc' || e.type === 'location'
