import { blankEntity, blankPrep, db, GAME_SYSTEMS, newId, saveEntity, type Campaign, type Entity, type EncounterFoe, type PrepScene } from '../db'
import { createNextSession } from '../sessions'

/**
 * What Your first game makes, made as the app makes it by hand, so nothing tells the two apart: the
 * campaign as New campaign makes it, pages through the usual save, the first session through
 * createNextSession with its plan written into Prepare. Each gives back what its Undo needs.
 */

/**
 * The campaign, as New campaign makes it (src/pages/Dashboard.tsx, `NewCampaign`): visible to players
 * when it would be the one campaign they see (the owner's 12b), GM only when they already see another
 * (two visible campaigns split the world, src/campaignRule.ts); the world's first campaign sets the
 * world's game too. Undo takes it away and puts the world's game back.
 */
export async function makeCampaign(worldId: string, name: string, system: string) {
  const id = newId()
  const othersSee = (await db.campaigns.where({ worldId }).toArray()).some((c) => c.visibility !== 'gm')
  const game = system || GAME_SYSTEMS[0]
  const campaign: Campaign = { id, worldId, name, system: game, description: '', status: 'planning', visibility: othersSee ? 'gm' : 'players', createdAt: Date.now() }
  await db.campaigns.add(campaign)
  const world = await db.worlds.get(worldId)
  const first = (await db.campaigns.where({ worldId }).count()) === 1
  if (first) await db.worlds.update(worldId, { system: game, updatedAt: Date.now() })
  const undo = async () => {
    await db.campaigns.delete(id)
    if (first && world) await db.worlds.update(worldId, { system: world.system, updatedAt: Date.now() })
  }
  return { campaign, undo }
}

/** A row of the town step, ready to be a page. */
export interface PageRow {
  name: string
  type: 'location' | 'shop' | 'npc'
  line: string
  tags: string[]
  /** Tags only the GM sees (“generated”, for a row Surprise me filled). */
  gmTags?: string[]
  /** The page's text (a generator's, with its secrets in a GM-only passage). */
  body?: string
  fields?: { key: string; value: string }[]
  parentId?: string
}

/** Pages from rows, GM only as every new page is, each saved through the usual save. `id`: one picked beforehand, so people can be put in a place made in the same go. */
export async function makePages(worldId: string, rows: (PageRow & { id?: string })[]) {
  const pages: Entity[] = rows.map((r) => ({
    ...blankEntity(worldId, r.type, r.name),
    ...(r.id ? { id: r.id } : {}),
    summary: r.line,
    body: r.body ?? '',
    tags: r.tags,
    ...(r.gmTags ? { gmTags: r.gmTags } : {}),
    fields: r.fields ?? [],
    ...(r.parentId ? { parentId: r.parentId } : {}),
  }))
  for (const e of pages) await saveEntity(e)
  return pages
}

export interface SessionPlan {
  title: string
  start: string
  scenes: { text: string; placeId?: string; presentIds: string[]; fight: boolean }[]
  clues: string[]
  fight?: { name: string; foes: EncounterFoe[] }
}

/**
 * Session #1 of the campaign through createNextSession, its plan written into Prepare: the opening,
 * the scenes (each with its place and the people there), clues, and the fight in its fights list,
 * which the Lectern runs as any planned fight. All GM only, as every session's plan is.
 */
export async function makeSession(worldId: string, campaignId: string, plan: SessionPlan) {
  const s = await createNextSession(worldId, campaignId)
  const encId = newId()
  const fight = plan.fight && plan.fight.foes.length ? { id: encId, name: plan.fight.name || 'A fight', notes: '', foes: plan.fight.foes } : undefined
  if (plan.title.trim() && plan.title.trim() !== s.title) await db.sessions.update(s.id, { title: plan.title.trim() })
  // The plan written as editPrep (src/prep.tsx) writes one; not imported from there, since importing the Lectern's
  // prep sheet into this piece (loaded only while the walk shows) makes the builder split the first page's styles.
  await db.sessions.where('id').equals(s.id).modify((row) => {
    row.prep = { ...blankPrep(), ...row.prep }
    const p = row.prep
    const blank = blankPrep()
    p.strongStart = plan.start.trim() || blank.strongStart
    p.scenes = plan.scenes.map(
      (r): PrepScene => ({
        id: newId(),
        text: r.text.trim(),
        done: false,
        ...(r.placeId ? { placeId: r.placeId } : {}),
        ...(r.presentIds.length ? { presentIds: r.presentIds } : {}),
        ...(fight && r.fight ? { encounterId: fight.id } : {}),
      }),
    )
    p.clues = plan.clues.map((text) => ({ id: newId(), text, done: false }))
    p.encounters = fight ? [fight] : []
  })
  return { session: { ...s, title: plan.title.trim() || s.title }, undo: () => db.sessions.delete(s.id) }
}
