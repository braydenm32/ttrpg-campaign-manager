import { withheldCampaigns } from './campaignRule'
import { db, HAS_STATUS, isStoryPage, saveEntity, type Entity, type EntityType } from './db'
import { afterKindChanges, sameKind } from './nesting'

/**
 * Giving many pages another kind at once (the pages ticked in a table: src/pageTablePicks.tsx). Only
 * the kind changes: words, details and their locks, tags, links and who can read each page stay as
 * they are. What only the old kind shows (a quest's steps, who carries an item) is kept with the page
 * and said before anything is done (`setAside`), and is there again if the page is changed back.
 *
 * It never widens who can read a page: a page of a campaign kept from some players would reach all
 * of them as a player character (`reachesPlayer` lets every one of those through), so it is left as
 * it is (`staysAsIs`).
 */

export interface Kind {
  type: EntityType
  customType?: string
}

/** A choice's value: "npc", or "custom:<id>" for one of the world's own kinds. */
export const kindValue = (k: Kind) => (k.type === 'custom' ? `custom:${k.customType ?? ''}` : k.type)
export const kindOfValue = (v: string): Kind => (v.startsWith('custom:') ? { type: 'custom', customType: v.slice(7) } : { type: v as EntityType, customType: undefined })

/** The page with its new kind, and what a new page of that kind starts with where it has nothing of its own. */
export const withKind = (e: Entity, to: Kind): Entity => ({
  ...e,
  type: to.type,
  customType: to.type === 'custom' ? to.customType : undefined,
  ...(to.type === 'quest' && !e.questStatus ? { questStatus: 'open' as const } : {}),
  ...(to.type === 'event' ? { eventEra: e.eventEra ?? 'pre', eventOrder: e.eventOrder ?? e.createdAt } : {}),
  ...(to.type === 'table' && !e.entries ? { entries: [] } : {}),
})

/** What a page has that only some kinds of page show, in words, with the kinds that show it. */
const ONLY: { on: EntityType[]; what: string; has: (e: Entity) => boolean }[] = [
  { on: ['quest'], what: 'its steps', has: (e) => !!e.objectives?.length },
  { on: ['quest'], what: 'its rewards', has: (e) => !!e.rewards?.length },
  { on: ['quest'], what: 'how far along it is', has: (e) => !!e.questStatus && e.questStatus !== 'open' },
  { on: ['table'], what: 'its lines to roll', has: (e) => !!e.entries?.some((x) => x.trim()) },
  { on: ['item'], what: 'who carries it', has: (e) => !!e.heldBy },
  { on: ['item'], what: 'how many there are', has: (e) => (e.quantity ?? 1) !== 1 },
  { on: ['event'], what: 'its date', has: (e) => !!e.eventDate || !!e.eventWhen },
  { on: ['shop'], what: 'that players can buy there', has: (e) => !!e.shopOpen },
  { on: HAS_STATUS, what: 'whether they are alive', has: (e) => !!e.status },
  { on: ['pc'], what: 'what its player wrote', has: (e) => !!e.playerBody?.trim() },
  { on: ['pc'], what: 'its wants and hooks', has: (e) => !!e.hooks?.length },
]

/** What of this page stops showing as the new kind: kept with the page, and back if it changes back. */
export const setAside = (e: Entity, to: Kind) => ONLY.filter((x) => x.on.includes(e.type) && !x.on.includes(to.type) && x.has(e)).map((x) => x.what)

/** Whether the change would let more players read this page: a page they can read, of a campaign some of them don't get, made a player character. */
const staysAsIs = (e: Entity, to: Kind, keptBack: ReadonlySet<string>) => to.type === 'pc' && e.type !== 'pc' && (e.visibility === 'players' || !!e.revealAt) && keptBack.has(e.campaignId ?? '')

/** What changing these pages would do, from the pages as they are saved now. */
export async function planKindChange(worldId: string, ids: string[], to: Kind) {
  const pages = (await db.entities.bulkGet(ids)).filter((e): e is Entity => !!e && !e.template && !isStoryPage(e) && !sameKind(e, to))
  // Every campaign that any player could be without (the sum for a player with no character yet).
  const keptBack = withheldCampaigns(await db.campaigns.where({ worldId }).toArray(), [])
  const left = pages.filter((e) => staysAsIs(e, to, keptBack))
  const change = pages.filter((e) => !left.includes(e))
  const all = await db.entities.where({ worldId }).filter((e) => !e.template).toArray()
  return { change, left, moves: afterKindChanges(change.map((e) => withKind(e, to)), all) }
}

/** Changes them, each from the page as it is saved now and keeping its old version in History. Gives back how many changed, how many moved up a level, and the way back. */
export async function changeKind(worldId: string, ids: string[], to: Kind) {
  return db.transaction('rw', [db.entities, db.history, db.campaigns], async () => {
    const { change, moves } = await planKindChange(worldId, ids, to)
    const at = Date.now()
    const moved = new Map(moves.map((m) => [m.id, m]))
    for (const e of change) {
      const m = moved.get(e.id)
      await saveEntity({ ...withKind(e, to), ...(m ? { parentId: m.to } : {}), updatedAt: at })
    }
    const changed = new Set(change.map((e) => e.id))
    const under = moves.filter((m) => !changed.has(m.id))
    for (const m of under) await db.entities.update(m.id, { parentId: m.to, updatedAt: at })
    return {
      changed: change.length,
      movedUp: moves.length,
      // Only what this changed goes back, and only where it is still as this left it: a page revealed, hidden or written in since keeps that.
      undo: () =>
        db.transaction('rw', db.entities, async () => {
          for (const was of change) {
            const now = await db.entities.get(was.id)
            if (!now || !sameKind(now, to)) continue
            const made = withKind(was, to)
            const back: Partial<Entity> = { type: was.type, customType: was.customType, updatedAt: Date.now() }
            for (const k of ['questStatus', 'eventEra', 'eventOrder', 'entries'] as const)
              if (JSON.stringify(was[k]) !== JSON.stringify(made[k]) && JSON.stringify(now[k]) === JSON.stringify(made[k])) Object.assign(back, { [k]: was[k] })
            await db.entities.update(was.id, back)
          }
          for (const m of moves) {
            const now = await db.entities.get(m.id)
            if (now && now.parentId === m.to) await db.entities.update(m.id, { parentId: m.from, updatedAt: Date.now() })
          }
        }),
    }
  })
}
