import { useNavigate } from 'react-router-dom'
import { blankEntity, fromTemplate, newId, newWord, typeLabel, type Entity, type EntityType, type World } from './db'
import { useMenu } from './components'
import { Ico } from './icons'
import { useBuilding, useWords } from './building'
import { eventToday } from './timelineScale'
import { useTips } from './help'
import { Copy, Plus } from '@phosphor-icons/react'
import { useTemplates } from './hooks'
import { openNewPage } from './pendingPages'

/** Opens the editor on a new page (blank, or from a template). It's only added to the world once saved. */
export function useCreatePage(world: World | null | undefined) {
  const navigate = useNavigate()
  const building = useBuilding(world)
  return async (type: EntityType, customType?: string, template?: Entity, name?: string) => {
    if (!world) return
    const label = typeLabel({ type, customType }, world)
    const e = template ? fromTemplate(template, `New ${label.one}`) : { ...blankEntity(world.id, type, name ?? `New ${label.one}`), ...(customType ? { customType } : {}) }
    // A new event starts on the world's today, in the part of the timeline today is in.
    if (type === 'event' && !template) Object.assign(e, eventToday(world, building))
    // A player character's page is its player's own, so in a game world it starts visible to players
    // (the owner's answer 12b); its GM notes and secret passages stay hidden as on every page.
    if (type === 'pc' && !building) e.visibility = 'players'
    openNewPage(navigate, e)
  }
}

/**
 * "+ New …" for one page type. When the world has templates of that type, a menu offers them
 * alongside a blank page.
 */
export function NewPageButton({ world, type, customType, className = 'primary' }: { world: World; type: EntityType; customType?: string; className?: string }) {
  const create = useCreatePage(world)
  const templates = useTemplates(world.id).filter((t) => t.type === type && (type !== 'custom' || t.customType === customType))
  const menu = useMenu()
  const word = newWord(typeLabel({ type, customType }, world).one, type)
  if (!templates.length)
    return (
      <button className={className} onClick={() => create(type, customType)}>
        + New {word}
      </button>
    )
  return (
    <span className="menu-wrap" {...menu.wrapProps}>
      <button className={className} {...menu.buttonProps}>
        + New {word} ▾
      </button>
      {menu.open && (
        <span className="menu" {...menu.menuProps}>
          <button role="menuitem" onClick={() => create(type, customType)}>Blank page</button>
          {templates.map((t) => (
            <button key={t.id} role="menuitem" onClick={() => create(type, customType, t)}>
              From template: {t.name}
            </button>
          ))}
        </span>
      )}
    </span>
  )
}

/**
 * “New place” as ordinary lines of a page's More menu (FRAME-18: it was the list's “+ New place ▾”
 * button squeezed in): one for a blank page and one for each template of the kind.
 */
export function NewPageLines({ world, type, customType }: { world: World; type: EntityType; customType?: string }) {
  const create = useCreatePage(world)
  const templates = useTemplates(world.id).filter((t) => t.type === type && (type !== 'custom' || t.customType === customType))
  const word = newWord(typeLabel({ type, customType }, world).one, type)
  return (
    <>
      <button type="button" className="ghost" onClick={() => create(type, customType)}>
        <Ico as={Plus} /> New {word}
      </button>
      {templates.map((t) => (
        <button key={t.id} type="button" className="ghost" onClick={() => create(type, customType, t)}>
          <Ico as={Plus} /> New {word} from {t.name}
        </button>
      ))}
    </>
  )
}

/**
 * A copy of a page to start the next one from (three similar guards, a second tavern). Everything
 * the GM wrote comes along; what belongs to the original alone doesn't: who it was revealed to, a
 * player's own text, nicknames (two pages can't answer to one name), inspiration and a reveal date.
 * The copy starts GM only and waits in the editor like any new page, so Cancel leaves nothing behind.
 */
export function duplicateOf(e: Entity): Entity {
  const c = structuredClone(e)
  const now = Date.now()
  const fresh = <T extends { id: string }>(list?: T[]) => list?.map((x) => ({ ...x, id: newId() }))
  const copy: Entity = {
    ...c,
    id: newId(),
    name: `${e.name} (copy)`,
    visibility: 'gm',
    createdAt: now,
    updatedAt: now,
    clocks: fresh(c.clocks)?.map((k) => ({ ...k, filled: 0 })),
    objectives: fresh(c.objectives),
    rewards: fresh(c.rewards),
    relations: fresh(c.relations),
  }
  const drop = ['revealedTo', 'secretForYou', 'playerBody', 'aliases', 'inspiration', 'revealAt']
  for (const k of drop) delete (copy as unknown as Record<string, unknown>)[k]
  for (const k of ['clocks', 'objectives', 'rewards', 'relations'] as const) if (copy[k] === undefined) delete copy[k]
  return copy
}

/** "Duplicate" on a page's menu: opens the editor on a copy, not saved until Save. */
export function DuplicateButton({ entity, className = 'ghost' }: { entity: Entity; className?: string }) {
  const { HELP, BUILDING_HELP } = useTips()
  const navigate = useNavigate()
  const { building } = useWords()
  return (
    <button className={className} title={(building && BUILDING_HELP.duplicate) || HELP.duplicate} onClick={() => openNewPage(navigate, duplicateOf(entity))}>
      <Ico as={Copy} /> Duplicate
    </button>
  )
}
