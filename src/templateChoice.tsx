import { useState } from 'react'
import { blankEntity, fromTemplate, type Entity, type EntityType } from './db'
import { useTemplates } from './hooks'

/**
 * For a box that makes a page by its name alone (“+ New place inside”, a map's “+ New place”): which of
 * the world's templates it starts from (JOURNEYS-36). Nothing to choose, and nothing shown, in a world
 * with no template of that kind. `blank(name)` makes the page, not saved yet.
 */
export function useTemplateChoice(worldId: string, type: EntityType) {
  const templates = useTemplates(worldId).filter((t) => t.type === type)
  const [id, setId] = useState('')
  const chosen = templates.find((t) => t.id === id)
  const choice = templates.length ? (
    <select className="template-choice" value={chosen?.id ?? ''} onChange={(e) => setId(e.target.value)} aria-label="Start from">
      <option value="">Start from a blank page</option>
      {templates.map((t) => (
        <option key={t.id} value={t.id}>
          Start from {t.name}
        </option>
      ))}
    </select>
  ) : null
  const blank = (name: string): Entity => (chosen ? fromTemplate(chosen, name) : blankEntity(worldId, type, name))
  return { choice, blank }
}
