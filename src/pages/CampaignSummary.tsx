import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Copy, Eye, Flag, Lock, Notebook, Printer } from '@phosphor-icons/react'
import { db, type Campaign, type World } from '../db'
import { Empty, Skeleton } from '../components'
import { Help } from '../help'
import { Ico } from '../icons'
import { useFromAddress, useVisibleEntities, useWorld } from '../hooks'
import { canPrint } from '../appKind'
import { PrintElsewhere } from '../printButton'
import { worldPath } from '../paths'
import { asPlayersRead } from '../sessions'
import { canSeeSession, nextSessions, useWorldSessions } from '../threads'
import { usePlayingNow } from '../stage'
import { ForcePlayerView, useViewMode } from '../viewMode'
import { copyNow } from '../ai/OpenInChat'
import { toast } from '../undo'
import { partLabel, SUMMARY_PARTS, summaryFacts, summaryText, useSummaryParts, writtenOf, type SummaryPart } from '../campaignSummary'
import { SummaryBody } from '../campaignSummaryView'
import '../campaignSummary.css'

/**
 * History › Summary: a whole campaign in one place (src/campaignSummary.ts). The GM picks the
 * campaign, which version (Everything, or the Players' version: what players can see) and which
 * parts to include; Print and Copy take exactly what is on the screen. Players open their version
 * from the campaign's page.
 */
export default function CampaignSummary() {
  const { worldId, world } = useWorld()
  const { isGM } = useViewMode()
  const [params, setParams] = useSearchParams()
  const playing = usePlayingNow(worldId)
  const all = useLiveQuery(() => db.campaigns.where({ worldId }).toArray(), [worldId])
  const sessions = useWorldSessions(worldId)
  const asked = params.get('c') ?? ''
  const fromAddress = useFromAddress('campaigns', asked)
  const playingSessions = useLiveQuery(async () => (playing.length ? await db.sessions.bulkGet(playing) : []), [playing.join()])
  if (!world || all === undefined || (asked && fromAddress === undefined)) return <Skeleton />
  const campaigns = all.filter((c) => isGM || c.visibility !== 'gm').sort((a, b) => b.createdAt - a.createdAt)
  // The one in the address, else the one being played now, else the newest one still running.
  const inHand = nextSessions(campaigns, sessions, playing)[0]?.campaign.id
  const playedNow = playingSessions?.find((s) => s && campaigns.some((c) => c.id === s.campaignId))?.campaignId
  const campaign =
    (fromAddress && fromAddress.worldId === worldId && campaigns.find((c) => c.id === fromAddress.id)) ||
    campaigns.find((c) => c.id === playedNow) ||
    // The one the top bar and the Desk are on (CAMPAIGN-23).
    campaigns.find((c) => c.id === inHand) ||
    campaigns.find((c) => c.status === 'active') ||
    campaigns[0]
  const players = !isGM || params.get('v') === 'players'
  const set = (k: string, v: string) =>
    setParams(
      (p) => {
        if (v) p.set(k, v)
        else p.delete(k)
        return p
      },
      { replace: true },
    )

  return (
    <div className="page campaign-summary">
      <header className="page-header">
        <div>
          <h1>
            <Ico as={Notebook} /> {campaigns.length === 1 && campaign ? `Summary of ${campaign.name}` : 'Campaign summary'} <Help topic="campaignSummary" />
          </h1>
          <p className="muted">{isGM ? 'The whole campaign in one place: what happened, who mattered and what’s still open.' : 'The whole campaign so far, as your GM has shared it.'}</p>
        </div>
      </header>
      {!campaign ? (
        <Empty>
          {isGM ? 'No campaign yet. Start one on the Desk, and its summary builds up here as you play.' : 'No campaign to read yet.'}
        </Empty>
      ) : (
        <>
          <div className="summary-controls row wrap">
            {campaigns.length > 1 && (
              <label className="row">
                <span className="small">Campaign</span>
                <select aria-label="Campaign" value={campaign.id} onChange={(e) => set('c', e.target.value)}>
                  {campaigns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {isGM && (
              <div className="segmented" role="group" aria-label="Which version">
                <button type="button" className={!players ? 'on' : ''} aria-pressed={!players} onClick={() => set('v', '')}>
                  <Ico as={Lock} /> Everything
                </button>
                <button type="button" className={players ? 'on' : ''} aria-pressed={players} onClick={() => set('v', 'players')}>
                  <Ico as={Eye} /> Players’ version
                </button>
              </div>
            )}
            <Link className="button ghost small" to={`${worldPath(worldId)}/c/${campaign.id}`}>
              <Ico as={Flag} /> The campaign’s page
            </Link>
          </div>
          {players && isGM ? (
            <ForcePlayerView>
              <Summary key={campaign.id + 'p'} world={world} campaign={campaign} owner />
            </ForcePlayerView>
          ) : (
            <Summary key={campaign.id} world={world} campaign={campaign} owner={isGM} />
          )}
        </>
      )}
    </div>
  )
}

/** One version of one campaign's summary, with the ticks, Print and Copy. Reads as the view it is in. */
function Summary({ world, campaign, owner }: { world: World; campaign: Campaign; owner: boolean }) {
  const { isGM } = useViewMode()
  const { has, toggle } = useSummaryParts()
  const entities = useVisibleEntities(world.id)
  const sessions = useLiveQuery(() => db.sessions.where({ campaignId: campaign.id }).toArray(), [campaign.id])
  const visible = useMemo(() => (sessions ?? []).filter((s) => canSeeSession(s, campaign, isGM)).map((s) => (isGM ? s : asPlayersRead(s, !!world.shared))), [sessions, campaign, isGM, world.shared])
  const facts = useMemo(() => summaryFacts({ campaign, sessions: visible, entities, calendar: world.calendar, gm: isGM }), [campaign, visible, entities, world.calendar, isGM])
  const [copied, setCopied] = useState(false)
  if (sessions === undefined) return <Skeleton />
  const written = isGM ? writtenOf(world, campaign.id)?.text : campaign.storySoFar
  const print = `${worldPath(world.id)}/print/c/${campaign.id}${isGM ? '' : '?copy=players'}`
  const copy = async () => {
    const ok = await copyNow(summaryText({ name: campaign.name, facts, has: (p: SummaryPart) => has(p), written, calendar: world.calendar, gm: isGM }))
    if (ok) {
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } else toast(canPrint() ? 'Couldn’t copy here. Print it and save it as a PDF instead.' : 'Couldn’t copy here.')
  }
  return (
    <>
      <fieldset className="summary-ticks">
        <legend className="small">What to include</legend>
        {SUMMARY_PARTS.map((p) => (
          <label key={p.id} className="tick">
            <input type="checkbox" checked={has(p.id)} onChange={(e) => toggle(p.id, e.target.checked)} />
            {partLabel(p, isGM)}
          </label>
        ))}
      </fieldset>
      <div className="row wrap summary-take">
        {canPrint() ? (
          <Link className="button" to={print}>
            <Ico as={Printer} /> Print or save as PDF
          </Link>
        ) : (
          <PrintElsewhere short />
        )}
        <button type="button" onClick={() => void copy()}>
          <Ico as={Copy} /> {copied ? 'Copied' : 'Copy as text'}
        </button>
        {owner && <span className="muted small">{isGM ? 'Everything: your notes and secrets are in it.' : 'Only what players can see: this is what they read.'}</span>}
      </div>
      {SUMMARY_PARTS.every((p) => !has(p.id)) ? (
        <Empty>Tick at least one part above to see it here.</Empty>
      ) : (
        <SummaryBody world={world} campaign={campaign} sessions={visible} entities={entities} facts={facts} has={has} gm={isGM} owner={owner} />
      )}
    </>
  )
}
