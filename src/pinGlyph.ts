import { ENTITY_LABELS, type Entity } from './db'

/**
 * The picture on a page's pin. A page's kind gives it, and a building a generator made has its own
 * (WORLDBUILDING-16): a village's temple and houses were all castles, and its shop a mug of beer. It goes by
 * the building's own tag alone, on a place: that a generator made it is the GM's to know (`gmTags`), and
 * players' copies don't have it.
 */
const BUILDINGS: Record<string, string> = { tavern: '🍺', shop: '🏪', temple: '🏛️', house: '🏠' }

export const pinGlyph = (e: Pick<Entity, 'type' | 'tags'>) => {
  const building = e.type === 'location' || e.type === 'shop' ? e.tags?.find((t) => Object.hasOwn(BUILDINGS, t)) : undefined
  return building ? BUILDINGS[building] : (ENTITY_LABELS[e.type]?.icon ?? '📄')
}
