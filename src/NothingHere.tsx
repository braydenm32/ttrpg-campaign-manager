import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { AccountModal, useAuthSession } from './cloud/auth'
import { loadMemberWorld } from './cloud/players'
import { Compass, MagnifyingGlass } from '@phosphor-icons/react'
import { useWorld } from './hooks'
import { Ico } from './icons'
import { worldPath } from './paths'
import { noteNotFound, useFrameContext } from './Sidebar'
import { QuickSearch } from './search'
import { useViewMode } from './viewMode'
import { useBuilding, useNoCampaign } from './building'
import { Empty } from './components'

/** What wasn't found, for the card's heading: an address that goes nowhere, or a thing that isn't there. */
export type Missing = 'address' | 'page' | 'map' | 'session' | 'campaign' | 'story' | 'world'

const HEADS: Record<Missing, string> = {
  address: 'Not found',
  page: 'This page isn’t here',
  map: 'This map isn’t here',
  session: 'This session isn’t here',
  campaign: 'This campaign isn’t here',
  story: 'This story isn’t here',
  world: 'This world isn’t here',
}

/**
 * The one card for whatever can't be found (FRAME-6): an address inside a world that goes nowhere (a
 * mistyped word, an old bookmark), or a page, map, session, campaign or story that isn't there (deleted,
 * or not shared with this player). It says what wasn't found, with a way home (the Desk for the GM, the
 * Common Room for players, the front page for a public wiki) and search; the GM is told where deleted
 * things wait. A world that isn't on this device goes to the front page instead. The browser tab says
 * “Not found” while it is up.
 */
export function NothingHere({ what = 'address' }: { what?: Missing }) {
  const { worldId, world } = useWorld()
  const { isGM } = useViewMode()
  const viewer = useFrameContext()?.facts.viewer ?? (world?.shared?.token ? 'wiki' : isGM ? 'gm' : 'player')
  const home = viewer === 'gm' ? 'the Desk' : viewer === 'wiki' ? 'the front page' : 'the Common Room'
  // A world with no game has no GM to share anything (JOURNEYS-32).
  const noGame = useNoCampaign()
  const [searching, setSearching] = useState(false)
  useEffect(() => noteNotFound(), [])
  if (what === 'world') return <WorldNotHere />
  const thing = what === 'address' ? undefined : what
  return (
    <div className="page nothing-here more-screen">
      <div className="calm-note card" role="status">
        <Ico as={Compass} size="2em" />
        <h1>{HEADS[what]}</h1>
        <p>
          {thing
            ? viewer === 'gm'
              ? `It may have been deleted. Deleted things wait in Recently deleted, in World settings › Data and backups, where you can bring the ${thing} back.`
              : noGame
                ? 'It may have been removed, or it hasn’t been made public.'
                : 'It may have been removed, or your GM hasn’t shared it with you yet.'
            : 'There’s nothing at this address. It may have been renamed or removed, or the link was mistyped.'}
          {!thing && viewer !== 'gm' ? ` Some pages only appear once ${noGame ? 'they are made public' : 'your GM reveals them'}.` : ''}
        </p>
        <div className="row wrap">
          <Link className="button primary" to={worldPath(worldId)}>
            Back to {home}
          </Link>
          {thing && viewer === 'gm' && (
            <Link className="button" to={`${worldPath(worldId)}/settings?tab=data&at=deleted`}>
              Recently deleted
            </Link>
          )}
          <button type="button" onClick={() => setSearching(true)}>
            <Ico as={MagnifyingGlass} /> Search
          </button>
        </div>
      </div>
      {searching && <QuickSearch worldId={worldId} world={world} onClose={() => setSearching(false)} />}
    </div>
  )
}

/**
 * What stands in place of a GM's tool outside the GM's own view (`what`: “The Lectern is”, “Files are”).
 * The world's owner previewing as a player is told the way back; a player or a wiki reader has no GM
 * view to switch to (PLAYERS-17, LIVE-10), so they are only told it isn't theirs.
 */
export function NotForPlayers({ what }: { what: string }) {
  const { world } = useWorld()
  const building = useBuilding(world)
  const noGame = useNoCampaign()
  const many = what.endsWith(' are')
  if (world?.shared) return <Empty>{`${what} ${many ? 'tools' : 'a tool'} for ${noGame ? 'whoever keeps this world' : 'the GM'}, so there’s nothing here for you.`}</Empty>
  if (building) return <Empty>{`${what} yours alone, never your readers’. Go back to your view to use ${many ? 'them' : 'it'}.`}</Empty>
  return <Empty>{`${what} a GM tool. Switch back to the GM view to use ${many ? 'them' : 'it'}.`}</Empty>
}

/** A world's id on the server, as the links for players carry it (src/groupPost.tsx, src/players/copyLink.tsx). */
const CLOUD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * A world that isn't on this device. A link from the GM ("Send to your players", "Copy link for
 * players") names the world by its id on the server: a player who has joined it, on a phone that
 * hasn't got it yet (a new phone, a cleared browser), brings their copy down once signed in, and lands
 * where the link points. Anyone else is told what to ask the GM for.
 */
function WorldNotHere() {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const { user, loading } = useAuthSession()
  const [account, setAccount] = useState(false)
  const param = decodeURIComponent(pathname.match(/^\/w\/([^/]+)/)?.[1] ?? '')
  const cloudId = CLOUD_ID.test(param) ? param : ''
  const uid = user?.id
  // Which (world, account) was tried, and how it went: no setState inside the effect before an await.
  const [tried, setTried] = useState<{ key: string; failed: boolean }>()
  const key = `${cloudId}/${uid ?? ''}`
  useEffect(() => {
    if (!cloudId || !uid) return
    let live = true
    loadMemberWorld(cloudId).then(
      (id) => live && navigate(`/w/${id}${pathname.slice(`/w/${param}`.length)}${search}`, { replace: true }),
      () => live && setTried({ key, failed: true }),
    )
    return () => {
      live = false
    }
  }, [cloudId, uid, key, navigate, param, pathname, search])
  const looking = !!cloudId && !!uid && tried?.key !== key
  return (
    <div className="page nothing-here more-screen">
      <div className="calm-note card" role="status">
        <Ico as={Compass} size="2em" />
        <h1>{looking ? 'Opening the world…' : HEADS.world}</h1>
        {looking ? (
          <p>Looking for it among the worlds you play in.</p>
        ) : cloudId && !loading && !uid ? (
          <p>This world isn’t on this device yet. If you play in it, sign in and it opens here. New to the table? Ask your GM for the invite link first.</p>
        ) : cloudId ? (
          <p>You haven’t joined this world on this account. Ask your GM for the invite link, or sign in with the account you joined with.</p>
        ) : (
          <p>This world isn’t on this device. It may have been deleted, or it lives on another device or account.</p>
        )}
        <div className="row wrap">
          {cloudId && !loading && !uid && (
            <button className="primary" onClick={() => setAccount(true)}>
              Sign in
            </button>
          )}
          <Link className={`button${cloudId && !uid ? '' : ' primary'}`} to="/">
            Go to your worlds
          </Link>
        </div>
      </div>
      {account && <AccountModal onClose={() => setAccount(false)} />}
    </div>
  )
}
