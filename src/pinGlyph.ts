import { ENTITY_LABELS, type Entity } from './db'

/**
 * The picture on a page's pin. A page's kind gives it, and a building a generator made has its own
 * (WORLDBUILDING-16): a village's temple and houses were all castles, and its shop a mug of beer.
 */
const BUILDINGS: Record<string, string> = { tavern: '🍺', shop: '🏪', temple: '🏛️', house: '🏠' }

export const pinGlyph = (e: Pick<Entity, 'type' | 'tags'>) => {
  const building = e.tags?.includes('generated') ? e.tags.find((t) => BUILDINGS[t]) : undefined
  return building ? BUILDINGS[building] : (ENTITY_LABELS[e.type]?.icon ?? '📄')
}
