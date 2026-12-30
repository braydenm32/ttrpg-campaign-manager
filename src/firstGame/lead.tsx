import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowRight, Buildings, CalendarBlank, Eye, FilmSlate, Flag, UsersThree } from '@phosphor-icons/react'
import { db, type Campaign, type Entity, type Session, type World } from '../db'
import { Help } from '../help'
import { Ico } from '../icons'
import { progressOf, STEP_IDS, writeWalk, type StepId, type Walk } from './walk'

/**
 * Your first game's steps, what the walk has made so far, and Getting started's lead while the walk
 * waits. Loaded with the walk (src/firstGame/FirstGame.tsx), and by Getting started only while a walk
 * waits on this device, never with the first page.
 */

export const STEPS: Record<StepId, { title: string; icon: typeof Flag; lede: string }> = {
  game: { title: 'Your game', icon: Flag, lede: 'One campaign: one group’s story in this world, its sessions and its party.' },
  party: { title: 'The party', icon: UsersThree, lede: 'Your players’ characters. A name each is enough for tonight; the players can fill in the rest.' },
  town: { title: 'Where it starts', icon: Buildings, lede: 'A town, a few places in it and a few people. A name, what it is and a line each: you can write more on their pages later.' },
  session: { title: 'The first session', icon: FilmSlate, lede: 'How it opens, the scenes you expect and one fight ready to run. All of it is your plan: players never see it.' },
  players: { title: 'What players will see', icon: Eye, lede: 'Pick what else players get before the first game, read exactly what goes out, and reveal it in one go.' },
  play: { title: 'When do you play?', icon: CalendarBlank, lede: 'Pick the day of the first session, if you know it, then plan it at your own pace.' },
}

/** What the walk has made so far, read live. */
export interface Made {
  campaign?: Campaign
  campaigns: Campaign[]
  party: Entity[]
  town?: Entity
  places: Entity[]
  people: Entity[]
  session?: Session
  all: Entity[]
}

export function useMade(world: World, walk: Walk): Made | undefined {
  return useLiveQuery(async () => {
    const [campaigns, all, session] = await Promise.all([db.campaigns.where({ worldId: world.id }).toArray(), db.entities.where({ worldId: world.id }).toArray(), walk.sessionId ? db.sessions.get(walk.sessionId) : undefined])
    const campaign = campaigns.find((c) => c.id === walk.campaignId)
    const byId = new Map(all.map((e) => [e.id, e]))
    const ids = (list?: string[]) => (list ?? []).map((id) => byId.get(id)).filter((e): e is Entity => !!e)
    return {
      campaign,
      campaigns,
      party: campaign ? all.filter((e) => e.type === 'pc' && !e.template && e.campaignId === campaign.id).sort((a, b) => a.name.localeCompare(b.name)) : [],
      town: walk.townId ? byId.get(walk.townId) : undefined,
      places: ids(walk.placeIds),
      people: ids(walk.peopleIds),
      session,
      all: all.filter((e) => !e.template),
    }
  }, [world.id, walk.campaignId, walk.townId, walk.sessionId, (walk.placeIds ?? []).join(), (walk.peopleIds ?? []).join()])
}

export const doneOf = (made: Made, walk: Walk): Record<StepId, boolean> => ({
  game: !!made.campaign,
  party: made.party.length > 0,
  town: !!made.town,
  session: !!made.session,
  players: !!walk.players,
  play: !!made.session?.startedAt || !!made.session?.date,
})

/** Getting started's lead while the walk waits: what is done and next, and the two ways back in. */
export default function FirstGameLead({ world, walk }: { world: World; walk: Walk }) {
  const made = useMade(world, walk)
  if (!made) return null
  const { count, next } = progressOf(doneOf(made, walk))
  const at = next ? STEP_IDS.indexOf(next) : STEP_IDS.length - 1
  return (
    <div className="getting-started-next fg-lead" data-step="first-game" data-done="no">
      <p className="getting-started-next-title">
        <span className="muted small">Next:</span> <Ico as={STEPS[next ?? 'play'].icon} /> <strong>Your first game: {STEPS[next ?? 'play'].title.replace(/([^?])$/, '$1.')}</strong> <Help topic="firstGame" />
      </p>
      <p className="muted">{count} of 5 parts done. Everything you made and typed so far is kept.</p>
      <span className="row">
        <button className="small primary" onClick={() => writeWalk(world.id, { state: 'on', step: at })}>
          Carry on <Ico as={ArrowRight} />
        </button>
        <button className="small" onClick={() => writeWalk(world.id, { state: 'page' })}>
          All on one page
        </button>
        <button className="small ghost" onClick={() => writeWalk(world.id, { state: 'done' })} title="Put it away: the ordinary steps take its place.">
          Put it away
        </button>
      </span>
    </div>
  )
}
