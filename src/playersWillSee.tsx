import { useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Eye } from '@phosphor-icons/react'
import { db, isStoryPage, saveEntity, typeLabel, type Campaign, type Entity, type World, type WorldMap } from './db'
import { reachesPlayer } from './campaignRule'
import { dropRevealDays } from './revealDates'
import { Help } from './help'
import { Ico } from './icons'
import { pagesReveal, useReview, type Review } from './reveal'
import { toast } from './undo'

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/**
 * What players would get of a world now, in numbers (the owner's answer 12b, JOURNEYS-15). A revealed page
 * of a campaign the GM keeps hidden isn't one of them: it reaches only a player whose character is in that
 * campaign (src/campaignRule.ts), so it is counted apart (`waiting`), as LIVE-10 found.
 */
export function playersGetNow(pages: Entity[], maps: WorldMap[], campaigns: Campaign[], sessions: { visibility?: string; campaignId: string }[]) {
  const shownCampaigns = new Set(campaigns.filter((c) => c.visibility !== 'gm').map((c) => c.id))
  const hidden = new Set(campaigns.filter((c) => c.visibility === 'gm').map((c) => c.id))
  const shown = pages.filter((e) => e.visibility === 'players')
  const reach = shown.filter((e) => reachesPlayer(e, hidden)).length
  return {
    pages: reach,
    waiting: shown.length - reach,
    maps: maps.filter((m) => m.visibility === 'players').length,
    sessions: sessions.filter((s) => s.visibility === 'players' && shownCampaigns.has(s.campaignId)).length,
    campaigns: shownCampaigns.size,
  }
}

/**
 * "What players will see": one place that says, in plain words, what players would get now, and
 * reveals a starter set in one pass through the same review a page gets: the GM ticks pages of every
 * kind, maps and campaigns together, reads what goes out, and one Undo puts it all back.
 */
export function PlayersWillSee({ world }: { world: World }) {
  const data = useLiveQuery(async () => {
    const [entities, maps, campaigns, sessions] = await Promise.all([
      db.entities.where({ worldId: world.id }).toArray(),
      db.maps.where({ worldId: world.id }).toArray(),
      db.campaigns.where({ worldId: world.id }).toArray(),
      db.sessions.where({ worldId: world.id }).toArray(),
    ])
    return { pages: entities.filter((e) => !e.template && !isStoryPage(e)), maps, campaigns, sessions }
  }, [world.id])
  const { ask, dialog } = useReview()
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<Set<string>>()
  if (!data) return null
  const now = playersGetNow(data.pages, data.maps, data.campaigns, data.sessions)
  const hiddenPages = data.pages.filter((e) => e.visibility !== 'players')
  const hiddenMaps = data.maps.filter((m) => m.visibility !== 'players')
  const hiddenCampaigns = data.campaigns.filter((c) => c.visibility === 'gm')
  // Ticked to start with: the party and the campaign, the things a first night needs. A campaign only
  // when it would be the one players see: a second visible campaign splits the world by campaign
  // (src/campaignRule.ts), which is the GM's to choose, never a default.
  const firstCampaign = hiddenCampaigns.length === 1 && data.campaigns.length === 1 ? hiddenCampaigns : []
  const ticks = picked ?? new Set([...hiddenPages.filter((e) => e.type === 'pc').map((e) => e.id), ...firstCampaign.map((c) => c.id)])
  const flip = (ids: string[], on: boolean) => {
    const next = new Set(ticks)
    for (const id of ids) {
      if (on) next.add(id)
      else next.delete(id)
    }
    setPicked(next)
  }
  const groups = new Map<string, Entity[]>()
  for (const e of hiddenPages) {
    const kind = typeLabel(e, world).many
    groups.set(kind, [...(groups.get(kind) ?? []), e])
  }
  const pickPages = hiddenPages.filter((e) => ticks.has(e.id))
  const pickMaps = hiddenMaps.filter((m) => ticks.has(m.id))
  const pickCampaigns = hiddenCampaigns.filter((c) => ticks.has(c.id))
  const total = pickPages.length + pickMaps.length + pickCampaigns.length

  const reveal = async () => {
    if (!(await revealPicked(ask, { pages: pickPages, maps: pickMaps, campaigns: pickCampaigns, all: data.pages }))) return
    setPicked(undefined)
    setOpen(false)
  }

  const box = (id: string, name: ReactNode) => <TickBox key={id} id={id} name={name} ticks={ticks} flip={flip} />
  const hiddenAny = hiddenPages.length + hiddenMaps.length + hiddenCampaigns.length > 0
  return (
    <div className="players-will-see" id="settings-players-see">
      <strong>
        What players will see <Help topic="whatPlayersGet" />
      </strong>
      <p className="small">
        Right now players get {count(now.pages, 'page')}, {count(now.maps, 'map')} and {count(now.sessions, 'session')}
        {data.campaigns.length > 0 && <> of {now.campaigns === data.campaigns.length ? (data.campaigns.length === 1 ? 'the campaign' : 'every campaign') : `${now.campaigns} of ${count(data.campaigns.length, 'campaign')}`}</>}. Everything else is GM only{hiddenAny ? `: ${[hiddenPages.length && count(hiddenPages.length, 'page'), hiddenMaps.length && count(hiddenMaps.length, 'map'), hiddenCampaigns.length && count(hiddenCampaigns.length, 'campaign')].filter(Boolean).join(', ')}` : ''}.
      </p>
      {hiddenCampaigns.length > 0 && <p className="notice small">{hiddenCampaigns.map((c) => `“${c.name}”`).join(', ')} {hiddenCampaigns.length === 1 ? 'is' : 'are'} GM only, so players get none of {hiddenCampaigns.length === 1 ? 'its' : 'their'} sessions yet.{now.waiting > 0 && ` ${count(now.waiting, 'revealed page')} of ${hiddenCampaigns.length === 1 ? 'it' : 'them'} ${now.waiting === 1 ? 'reaches' : 'reach'} only a player whose character is in ${hiddenCampaigns.length === 1 ? 'it' : 'one of them'}, and anyone with the public wiki link.`}</p>}
      {hiddenAny && (
        <button type="button" className="small" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Ico as={Eye} /> {open ? 'Close' : 'Reveal a starter set…'}
        </button>
      )}
      {open && (
        <div className="players-will-see-pick">
          <p className="muted small">Tick what players should have before the first game: the party, the town they start in, a few people. You see exactly what goes out before anything is revealed.</p>
          {hiddenCampaigns.length > 0 && (
            <fieldset>
              <legend>Campaigns</legend>
              {hiddenCampaigns.map((c) => box(c.id, c.name))}
            </fieldset>
          )}
          {[...groups].map(([kind, list]) => (
            <TickGroup key={kind} title={kind} items={list} ticks={ticks} flip={flip} />
          ))}
          {hiddenMaps.length > 0 && (
            <fieldset>
              <legend>Maps</legend>
              {hiddenMaps.map((m) => box(m.id, m.name))}
            </fieldset>
          )}
          <button type="button" className="primary small" disabled={!total} onClick={() => void reveal()}>
            <Ico as={Eye} /> {total ? `Review and reveal ${count(total, 'thing')}…` : 'Tick something to reveal'}
          </button>
        </div>
      )}
      {dialog}
    </div>
  )
}

/**
 * The review and the writes of “What players will see”, for any list of things picked: what players
 * get of each (with the secret-name check), then only what is still hidden is revealed, with one Undo
 * that hides again only that. Your first game's step 5 (src/firstGame/) reveals through it too.
 * Gives back false when the GM cancelled. `after` hears the reveal and its Undo.
 */
export async function revealPicked(
  ask: (r: Review) => Promise<string | null>,
  { pages: pickPages, maps: pickMaps = [], campaigns: pickCampaigns = [], all }: { pages: Entity[]; maps?: WorldMap[]; campaigns?: Campaign[]; all: Entity[] },
  after?: { done?: () => void; undone?: () => void },
) {
  const total = pickPages.length + pickMaps.length + pickCampaigns.length
  const r = await pagesReveal(pickPages, all, { named: true })
  const see: ReactNode[] = [
    ...pickCampaigns.map((c) => <><strong>{c.name}</strong> (campaign): its name, and the sessions you’ve revealed</>),
    ...r.see,
    ...pickMaps.map((m) => <><strong>{m.name}</strong> (map): its picture as players may see it{m.fog?.on ? ', under the fog' : ''}, and its revealed pins</>),
  ]
  // A second campaign shown splits the world by campaign (src/campaignReveal.tsx): said here, in the one question.
  const shownNow = pickCampaigns.length ? (await db.campaigns.where({ worldId: pickCampaigns[0].worldId }).toArray()).filter((c) => c.visibility !== 'gm' && !pickCampaigns.some((p) => p.id === c.id)).length : 0
  const split = pickCampaigns.length && shownNow + pickCampaigns.length > 1 ? 'Players will then have more than one campaign: each gets only the pages and sessions of the one their own character plays in.' : ''
  const ok = await ask({ title: `Reveal ${count(total, 'thing')} to players?`, see, kept: r.kept, warn: [split, r.warn].filter(Boolean).join('\n\n') || undefined, confirm: 'Reveal to players' })
  if (ok !== 'ok') return false
  const before: Entity[] = []
  // (revealed, a date they were waiting for has done its job, the day in the world too: src/revealDates.ts)
  const daysBack = pickPages.length ? await dropRevealDays(pickPages[0].worldId, pickPages.map((e) => e.id)) : undefined
  for (const e of pickPages) {
    const fresh = await db.entities.get(e.id)
    if (!fresh || fresh.visibility === 'players') continue
    before.push(fresh)
    await saveEntity({ ...fresh, visibility: 'players', revealAt: undefined, updatedAt: Date.now() })
  }
  // Only what is still hidden now is revealed, and only that is hidden again by Undo: one revealed
  // somewhere else since this list was drawn stays as it is.
  const mapsDone: string[] = []
  const campaignsDone: string[] = []
  await db.transaction('rw', db.maps, db.campaigns, async () => {
    for (const m of pickMaps) {
      const fresh = await db.maps.get(m.id)
      if (!fresh || fresh.visibility === 'players') continue
      await db.maps.update(m.id, { visibility: 'players' })
      mapsDone.push(m.id)
    }
    for (const c of pickCampaigns) {
      const fresh = await db.campaigns.get(c.id)
      if (!fresh || fresh.visibility !== 'gm') continue
      await db.campaigns.update(c.id, { visibility: 'players' })
      campaignsDone.push(c.id)
    }
  })
  after?.done?.()
  toast(`Revealed ${count(total, 'thing')} to players.`, async () => {
    for (const b of before) await db.entities.update(b.id, { visibility: b.visibility, revealAt: b.revealAt, updatedAt: Date.now() })
    await daysBack?.()
    await db.transaction('rw', db.maps, db.campaigns, async () => {
      for (const id of mapsDone) await db.maps.update(id, { visibility: 'gm' })
      for (const id of campaignsDone) await db.campaigns.update(id, { visibility: 'gm' })
    })
    after?.undone?.()
  })
  return true
}

/** One tick in a picker of things to show (What players will see, Ready to publish?). */
export function TickBox({ id, name, ticks, flip }: { id: string; name: ReactNode; ticks: Set<string>; flip: (ids: string[], on: boolean) => void }) {
  return (
    <label className="inline-check small">
      <input type="checkbox" checked={ticks.has(id)} onChange={(e) => flip([id], e.target.checked)} /> {name}
    </label>
  )
}

/** A folding group of ticks with its own count and “Tick all” (a kind of page, the pins of one map). */
export function TickGroup({ title, items, ticks, flip }: { title: ReactNode; items: { id: string; name: ReactNode }[]; ticks: Set<string>; flip: (ids: string[], on: boolean) => void }) {
  const all = items.every((e) => ticks.has(e.id))
  return (
    <details open={items.some((e) => ticks.has(e.id)) || items.length <= 6}>
      <summary>
        {title} ({items.filter((e) => ticks.has(e.id)).length} of {items.length} ticked){' '}
        <button type="button" className="link small" onClick={(ev) => (ev.preventDefault(), flip(items.map((e) => e.id), !all))}>
          {all ? 'Untick all' : 'Tick all'}
        </button>
      </summary>
      {items.map((e) => (
        <TickBox key={e.id} id={e.id} name={e.name} ticks={ticks} flip={flip} />
      ))}
    </details>
  )
}
