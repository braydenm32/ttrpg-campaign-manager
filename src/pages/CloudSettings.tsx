import { useEffect, useState, useSyncExternalStore } from 'react'
import { Help } from '../help'
import '../more.css'
import { AccountModal, useAuthSession } from '../cloud/auth'
import { createShareLink, getShareToken, revokeShareLink, shareUrl } from '../cloud/share'
import { disableCloud, enableCloud, syncNow, syncStore, wouldOverwriteCloud } from '../cloud/sync'
import type { World } from '../db'
import { myRole } from '../cloud/players'
import { cloudErrorMessage } from '../cloud/client'
import { CoGmSettings, PlayersSettings } from '../players/PlayersSettings'
import { Ico } from '../icons'
import { BookOpen, Cloud, Scroll } from '@phosphor-icons/react'
import { DeleteCloudCopyButton } from '../worldDelete'
import { sure } from '../review'
import { useBuilding } from '../building'
import { HiddenCampaignShown } from '../campaignReveal'
import { StartHere } from '../startHere'
import { ReadyToPublish } from '../readyToPublish'

/** World settings section: turn on sync, and manage the player share link. */
export default function CloudSettings({ world }: { world: World }) {
  // A worldbuilding world has readers of its wiki, not players (WORDS-2); only the words change.
  const building = useBuilding(world)
  const { user } = useAuthSession()
  const sync = useSyncExternalStore(syncStore.subscribe, syncStore.get)
  const [account, setAccount] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [token, setToken] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [role, setRole] = useState<Awaited<ReturnType<typeof myRole>>>('owner')
  const enabled = !!world.cloud?.enabled
  const coGM = role === 'gm'

  useEffect(() => {
    if (user && enabled) getShareToken(world.id).then(setToken, () => setToken(null))
    if (user && enabled) myRole(world.id).then(setRole, () => setRole('owner'))
  }, [user, enabled, world.id])

  /** Turns sync on, first asking when it would send this copy over a cloud copy this device has never synced with. */
  const turnOn = () =>
    run(async () => {
      if (
        (await wouldOverwriteCloud(world.id)) &&
        !(await sure({
          title: 'Send this copy over the cloud’s?',
          note: 'This world already has a copy in the cloud, and this device has no record of syncing with it. Turning sync on sends this device’s copy of every page, session and map over the cloud’s. Changes made on your other devices since would be replaced, and things deleted there would come back. To use the cloud’s copy instead, cancel, delete this world from this device, and download it again from Your worlds (“In your cloud”).',
          confirm: 'Turn sync on anyway',
          danger: true,
        }))
      )
        return
      await enableCloud(world.id)
    })
  /** Puts a world whose cloud copy is gone back in the cloud, once the person has read what that means. */
  const uploadAgain = async () => {
    const known = world.cloud?.mine === true
    if (
      !(await sure({
        title: 'Upload this world to the cloud again?',
        note: `${
          known
            ? ''
            : 'Only do this if the world is yours. If you were its co-GM, its owner took the cloud copy away: uploading it again would make it yours and stop the owner syncing it, so choose “Keep it on this device only” instead. '
        }This makes a new cloud copy from this device’s copy, owned by the account signed in now. Nobody who joined the old one is brought back: ${building ? 'a co-GM needs a new link, and a wiki link has to be made again' : 'players and co-GMs need new invite links'}.`,
        confirm: 'Upload it again',
        danger: !known,
      }))
    )
      return
    await turnOn()
  }
  // Sync for this world was turned on here by another account: it only syncs while that one is signed in.
  const otherAccount = enabled && !!user && !!world.cloud?.by && world.cloud.by !== user.id

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(cloudErrorMessage(e, { reader: 'gm' }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section id="settings-sync">
      <h2>
        <Ico as={Cloud} /> {building ? 'Cloud sync and sharing' : 'Cloud sync, sharing and players'} <Help topic="cloudSync" />
      </h2>
      {!user ? (
        <>
          {enabled ? (
            <p className="notice small">
              Sync is on for this world, but you’re signed out on this device, so it isn’t syncing: what you change stays on this device only. Sign in
              again and your changes go up by themselves.
            </p>
          ) : (
            <p className="muted">Everything here works once you sign in and turn on sync for this world. Until then the world lives only on this device.</p>
          )}
          <ol className="how-sharing">
            <li>
              <strong>Sign in</strong> (free). Turn on sync, and the world is backed up and kept in step on every device you sign in on.
            </li>
            {building ? (
              <>
                <li>
                  <strong>Share a read-only wiki link</strong> with anyone, no account needed. It shows only what’s Public: Private pages, Private notes and private passages never reach your readers.
                </li>
                <li>
                  <strong>Start a campaign</strong> and you can invite players too, each claiming their character, and a co-GM.
                </li>
              </>
            ) : (
              <>
                <li>
                  <strong>Invite your players.</strong> You get an invite link to send them. Each player signs in, joins, and claims their character.
                  They see only what you reveal: GM-only pages, GM notes and GM-only passages never reach your players.
                </li>
                <li>
                  <strong>Or share a read-only wiki link</strong> with anyone, no account needed. It shows only what’s revealed to the whole table.
                </li>
                <li>
                  <strong>A co-GM</strong> gets their own link and sees everything, secrets included.
                </li>
              </>
            )}
          </ol>
          <button className="primary" onClick={() => setAccount(true)}>
            Sign in or create an account
          </button>
          <p className="muted small">Playing in someone else’s world? You don’t need this: open the invite link your GM sent you.</p>
        </>
      ) : !enabled ? (
        <>
          <p className="muted">
            Turn on sync to keep this world backed up and in step on every device you sign in on. Changes reach your other devices the next
            time they sync: within a few minutes by themselves, or at once with “Sync now” there.
          </p>
          <button className="primary" disabled={busy} onClick={turnOn}>
            {busy ? 'Uploading…' : 'Turn on sync for this world'}
          </button>
        </>
      ) : otherAccount ? (
        <>
          <p className="notice small">
            Sync for this world was turned on here by a different account from the one signed in now, so it isn’t syncing. Sign in with that account
            to keep it in step, or stop syncing it on this device.
          </p>
          <button disabled={busy} onClick={() => run(() => disableCloud(world.id))}>
            Stop syncing on this device
          </button>
        </>
      ) : world.cloud?.gone ? (
        <>
          <p className="notice small">
            {world.cloud.mine === false
              ? 'This world’s cloud copy is gone: its owner deleted it, or you’re no longer one of its GMs. Your copy on this device is safe, but it isn’t syncing. Only the world’s owner can put it in the cloud again.'
              : 'This world’s cloud copy is gone: it was deleted on another device, or you’re no longer one of its GMs. Your copy on this device is safe, but it isn’t syncing.'}
          </p>
          <div className="row wrap">
            {/* What was last synced is kept, so turning sync on again later merges instead of sending old copies over newer ones. */}
            <button disabled={busy} onClick={() => run(() => disableCloud(world.id))}>
              Keep it on this device only
            </button>
            {/* Never offered to a co-GM, and always asked first (LIVE-3): the new cloud copy belongs to whoever uploads it, and the owner was locked out of their own world. */}
            {world.cloud.mine !== false && (
              <button className="primary" disabled={busy} onClick={uploadAgain}>
                {busy ? 'Uploading…' : 'Upload it to the cloud again'}
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <p>
            Sync is on.{' '}
            <span className="muted">
              {sync.waiting
                ? 'Waiting for another Warded Atlas tab on this device to finish syncing. This one goes ahead by itself in a minute or two if that tab has stopped.'
                : sync.status === 'syncing'
                ? 'Syncing now…'
                : sync.status === 'offline'
                  ? "You’re offline. Changes will upload when you’re back online."
                  : sync.lastSync
                    ? `Last synced ${new Date(sync.lastSync).toLocaleTimeString()}.`
                    : sync.status === 'error'
                      ? ''
                      : 'Not synced yet since the app was opened.'}
            </span>
          </p>
          {sync.status !== 'offline' && (
            <p className="muted small">
              {sync.listening?.includes(world.id)
                ? 'What you change on another device shows here within a few seconds.'
                : 'What you change on another device shows here within about five minutes, or at once with “Sync now”.'}
            </p>
          )}
          {sync.message && <p className="notice small">{sync.message}</p>}
          {coGM && (
            <p className="notice small">
              <Ico as={BookOpen} /> You’re a co-GM of this world. Everything you change syncs to the other GM. Share links, players and
              the cloud copy are managed by the world’s owner. <Help topic="coGM" />
            </p>
          )}
          <div className="row wrap">
            <button onClick={() => syncNow()}>Sync now</button>
            <button
              onClick={async () =>
                (await sure({
                  title: 'Stop syncing this world on this device?',
                  note: `Changes you make here stop reaching the cloud, your other devices and your ${building ? 'readers' : 'players'}, and changes made elsewhere stop arriving here. The cloud copy, the links and ${building ? 'everyone who joined' : 'your players'} stay as they are. You can turn sync back on later.`,
                  confirm: 'Stop syncing',
                })) && run(() => disableCloud(world.id))
              }
            >
              Stop syncing on this device
            </button>
            {!coGM && (
            <DeleteCloudCopyButton world={world} run={run} />
            )}
          </div>
          {!coGM && (
          <>

          <h3 className="share-heading" id="settings-wiki-link">
            <Ico as={Scroll} /> Public wiki link <Help topic="shareLink" />
          </h3>
          <p className="muted">
            {building
              ? 'A read-only wiki of your world for anyone with the link, no account needed. It shows only what is Public. Private pages, pins, maps and stories, private passages and Private notes are removed on the server before anything is sent. It updates as you sync.'
              : 'A read-only wiki of your world for anyone with the link, no account needed: friends outside the group, or a player before they sign up. It shows only what you’ve revealed to the whole table. GM-only pages, pins, maps, sessions, GM-only passages, GM notes and anything revealed to just one player are removed on the server before anything is sent. It updates as you sync. To bring players into the game, use the invite link below instead.'}
          </p>
          <HiddenCampaignShown worldId={world.id} where="the link" />
          <StartHere world={world} />
          {token ? (
            <>
              <div className="row">
                <input readOnly value={shareUrl(token)} onFocus={(e) => e.target.select()} />
                <button
                  className="primary"
                  onClick={async () => {
                    await navigator.clipboard.writeText(shareUrl(token))
                    setCopied(true)
                    setTimeout(() => setCopied(false), 2000)
                  }}
                >
                  {copied ? 'Copied!' : 'Copy link'}
                </button>
              </div>
              <div className="row wrap">
                <button disabled={busy} onClick={async () =>
                    (await sure({ title: 'Make a new wiki link?', note: 'The old one stops working for good, so anyone you sent it to needs the new one.', confirm: 'Make a new link', danger: true })) &&
                    run(async () => setToken(await createShareLink(world.id)))
                  }>
                  New link
                </button>
                <button
                  className="danger"
                  disabled={busy}
                  onClick={async () =>
                    (await sure({
                      title: 'Turn off the public wiki link?',
                      note: 'Anyone opening it, bookmarks included, gets “link not working” from now on, and a browser that kept a copy of the wiki lets go of it the next time it looks. This can’t be undone: if you create a wiki link again it’s a new address, so you’ll have to send it out again.',
                      confirm: 'Turn off link',
                      danger: true,
                    })) && run(async () => (await revokeShareLink(world.id), setToken(null)))
                  }
                >
                  Turn off link
                </button>
              </div>
            </>
          ) : (
            <button className="primary" disabled={busy} onClick={() => run(async () => setToken(await createShareLink(world.id)))}>
              Create wiki link
            </button>
          )}
          {building && <ReadyToPublish world={world} />}

          <PlayersSettings world={world} />
          <CoGmSettings world={world} />
          </>
          )}
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {account && <AccountModal onClose={() => setAccount(false)} />}
    </section>
  )
}
