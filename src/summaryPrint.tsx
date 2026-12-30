import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { db, type World } from './db'
import { useVisibleEntities } from './hooks'
import { worldPath } from './paths'
import { asPlayersRead } from './sessions'
import { canSeeSession } from './threads'
import { useViewMode } from './viewMode'
import { summaryFacts, useSummaryParts } from './campaignSummary'
import { SummaryBody } from './campaignSummaryView'
import './campaignSummary.css'

/**
 * A campaign's summary on paper (/print/c/<campaign>): the version the print window's switch says
 * (Your copy, or Players' copy, which is drawn in the player view) and the parts ticked on the
 * Summary on this device.
 */
export function PrintSummary({ world, id }: { world: World; id: string }) {
  const { isGM } = useViewMode()
  const { has } = useSummaryParts()
  const campaign = useLiveQuery(async () => (await db.campaigns.get(id)) ?? null, [id])
  const sessions = useLiveQuery(() => db.sessions.where({ campaignId: id }).toArray(), [id])
  const entities = useVisibleEntities(world.id)
  const visible = useMemo(() => (sessions ?? []).filter((s) => canSeeSession(s, campaign, isGM)).map((s) => (isGM ? s : asPlayersRead(s, !!world.shared))), [sessions, campaign, isGM, world.shared])
  const facts = useMemo(() => (campaign ? summaryFacts({ campaign, sessions: visible, entities, calendar: world.calendar, gm: isGM }) : undefined), [campaign, visible, entities, world.calendar, isGM])
  if (campaign === undefined || sessions === undefined) return null
  if (!campaign || campaign.worldId !== world.id || (!isGM && campaign.visibility === 'gm')) return <Missing world={world}>Campaign not found. It may have been deleted, or it isn’t shared with you.</Missing>
  return (
    <article className="print-summary">
      <h1>{campaign.name}</h1>
      <p className="muted">{isGM ? 'Campaign summary · the GM’s copy' : 'Campaign summary'}</p>
      <SummaryBody world={world} campaign={campaign} sessions={visible} entities={entities} facts={facts!} has={has} gm={isGM} owner={false} still />
    </article>
  )
}

function Missing({ world, children }: { world: World; children: ReactNode }) {
  return (
    <div className="print-missing">
      <p>{children}</p>
      <Link className="button" to={worldPath(world.id)}>
        Back to the world
      </Link>
    </div>
  )
}
