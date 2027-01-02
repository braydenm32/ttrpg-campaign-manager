import { Link } from 'react-router-dom'
import { Users } from '@phosphor-icons/react'
import { APART, BELONGS, HOLDS } from './arms/bearer'
import { playersDetails } from './details'
import type { Entity, World } from './db'
import { isHouse } from './families'
import { familyTie } from './familyWords'
import { Help } from './help'
import { Ico, TypeIcon } from './icons'
import { pagePath } from './paths'

/** One of a family, and how the page knows it. */
export interface Member {
  page: Entity
  how: string
}

const isPerson = (e: Pick<Entity, 'type' | 'template'>) => (e.type === 'npc' || e.type === 'pc') && !e.template

/**
 * The members of a Family page (the owner's 15d, WORLDBUILDING-5), worked out each time from the pages
 * the reader has, never stored, as `armsBearers` works out whose arms a person shows: a person with a
 * link detail to the family (unless its name says they stand apart), a relationship of belonging
 * written on either page, or filed inside it; then, again and again, the children, descendants and brothers and
 * sisters of a member (by the family words, `familyTie`), unless they stand apart from it. With
 * `forPlayers` (the GM's view as a player) a detail or relationship kept from players counts for nothing.
 */
export function familyMembers(family: Entity, pages: Entity[], forPlayers: boolean): Member[] {
  const has = new Set(pages.map((e) => e.id))
  const byId = new Map(pages.map((e) => [e.id, e]))
  const found = new Map<string, Member>()
  const apart = new Set<string>()
  const known = (r: { known?: boolean }) => r.known || !forPlayers
  for (const e of pages) {
    if (!isPerson(e) || e.id === family.id) continue
    const fields = forPlayers ? playersDetails(e.fields ?? [], (id) => has.has(id)) : (e.fields ?? [])
    const field = fields.find((f) => f.to === family.id)
    if (field && APART.test(field.key)) apart.add(e.id)
    const rel = (e.relations ?? []).find((r) => r.to === family.id && known(r))
    if (rel && APART.test(rel.kind)) apart.add(e.id)
    if (apart.has(e.id)) continue
    if (field) found.set(e.id, { page: e, how: field.key })
    else if (rel && BELONGS.test(rel.kind)) found.set(e.id, { page: e, how: rel.kind })
    else if (e.parentId === family.id) found.set(e.id, { page: e, how: 'filed inside' })
  }
  for (const r of family.relations ?? []) {
    const p = byId.get(r.to)
    if (!p || !isPerson(p) || found.has(p.id) || !known(r)) continue
    if (APART.test(r.kind)) apart.add(p.id)
    else if (HOLDS.test(r.kind)) found.set(p.id, { page: p, how: r.kind })
  }
  // Children, later descendants and siblings of members, written on either page.
  const kinOf = new Map<string, { id: string; tie: 'child' | 'sibling' | 'descendant' }[]>()
  const addKin = (of: string, id: string, tie: 'child' | 'sibling' | 'descendant') => kinOf.set(of, [...(kinOf.get(of) ?? []), { id, tie }])
  for (const e of pages)
    for (const r of e.relations ?? []) {
      if (!known(r) || !byId.has(r.to)) continue
      const tie = familyTie(r.kind)
      if (tie === 'parent') addKin(e.id, r.to, 'child')
      else if (tie === 'child') addKin(r.to, e.id, 'child')
      else if (tie === 'ancestor') addKin(e.id, r.to, 'descendant')
      else if (tie === 'descendant') addKin(r.to, e.id, 'descendant')
      else if (tie === 'sibling') {
        addKin(e.id, r.to, 'sibling')
        addKin(r.to, e.id, 'sibling')
      }
    }
  const queue = [...found.keys()]
  while (queue.length) {
    const id = queue.shift()!
    const of = byId.get(id)!
    for (const k of kinOf.get(id) ?? []) {
      const p = byId.get(k.id)
      if (!p || !isPerson(p) || found.has(p.id) || apart.has(p.id) || p.id === family.id) continue
      found.set(p.id, { page: p, how: `${k.tie} of ${of.name}` })
      queue.push(p.id)
    }
  }
  return [...found.values()].sort((a, b) => a.page.name.localeCompare(b.page.name))
}

/** A Family page's Members box: who belongs, each with how the page knows it. Shows nothing when there is nobody. */
export function FamilyMembers({ family, pages, world, isGM, worldId }: { family: Entity; pages: Entity[]; world: World | null | undefined; isGM: boolean; worldId: string }) {
  if (family.type !== 'custom' || !isHouse(family, world)) return null
  const members = familyMembers(family, pages, !isGM)
  if (!members.length) return null
  return (
    <section className="family-members">
      <h2>
        <Ico as={Users} /> Members <span className="count">{members.length}</span> <Help topic="familyMembers" />
      </h2>
      <ul className="entity-list">
        {members.map((m) => (
          <li key={m.page.id}>
            <Link to={pagePath(worldId, m.page.id)}>
              <TypeIcon type={m.page.type} /> {m.page.name}
            </Link>{' '}
            <span className="muted small">· {m.how}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
