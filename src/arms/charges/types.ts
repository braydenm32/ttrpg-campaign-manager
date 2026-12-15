/**
 * A charge: a thing drawn on a shield. All of the art is the app's own, drawn for it.
 *
 * Art sits in a box 100 by 100 with the charge's middle at 50,50, filling the box about as far as a
 * disc of radius 46 would. `d` is the charge's whole shape as one SVG path, filled with its tincture
 * (overlapping parts are fine: the fill rule is nonzero, so a true hole is a part drawn the other
 * way round). `lines` is the pen work on top (an eye, feathers, the mortar of a wall): drawn as thin
 * ink lines, never filled, and left off when the charge is drawn very small.
 */
export interface Art {
  d: string
  lines?: string
}

export const CHARGE_GROUPS = ['shapes', 'sky', 'beasts', 'birds', 'monsters', 'water', 'small', 'plants', 'arms', 'buildings', 'things', 'people'] as const
export type ChargeGroup = (typeof CHARGE_GROUPS)[number]
export const CHARGE_GROUP_NAMES: Record<ChargeGroup, string> = {
  shapes: 'Shapes',
  sky: 'Sky and land',
  beasts: 'Beasts',
  birds: 'Birds',
  monsters: 'Monsters',
  water: 'Water',
  small: 'Small creatures',
  plants: 'Plants',
  arms: 'Weapons and armour',
  buildings: 'Buildings and ships',
  things: 'Things',
  people: 'People',
}

export interface Posture {
  /** Kept on the arms, so never change one once it has shipped. */
  id: string
  /** The herald's word, written after the charge's name: “rampant”, “displayed”. */
  word: string
  /** The plain words the maker shows: “Rearing up”. */
  plain: string
  art: Art
}

export interface Charge {
  /** Kept on the arms, so never change one once it has shipped: lower-case letters, digits and hyphens. */
  id: string
  /** The herald's word for one and for several: “mullet”, “mullets”. */
  word: string
  plural: string
  /** The plain name the maker shows: “Star”. */
  plain: string
  group: ChargeGroup
  /** Charges too alike to share a shield (a sword and a dagger, a wolf and a hound) share a family. */
  family?: string
  /** Long and thin (a sword, a key): can lie across or slanting, and two can be crossed. */
  long?: boolean
  /** For a long thing that is thin (a sword, not an axe): how wide its drawing is at most, of the 100 of its length. One standing alone is drawn as tall as the shield lets it. */
  slim?: number
  /** More than one of it in plain words, where adding an s isn’t it: “grapes”, “ears of wheat”. */
  plains?: string
  /** Looks one way, so it can be turned to face the other. */
  faces?: boolean
  /** The one drawing, for a charge that has only one way of standing. */
  art?: Art
  /** Or its ways of standing, the usual one first. */
  postures?: Posture[]
  /** Words the maker's search also finds it by. */
  also?: string
}
