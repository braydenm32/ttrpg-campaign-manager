import { useLiveQuery } from 'dexie-react-hooks'
import { PlayersWillSee } from '../playersWillSee'
import { useBuilding } from '../building'
import { Help } from '../help'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { cloudErrorMessage } from '../cloud/client'
import {
  approveClaim,
  createGmInviteLink,
  createInviteLink,
  getGmInvite,
  getInviteToken,
  gmInviteUrl,
  inviteUrl,
  listPlayers,
  nameNow,
  releaseCharacter,
  removePlayer,
  renamePlayer,
  revokeGmInviteLink,
  revokeInviteLink,
  type Blocked,
  type Claim,
  type Member,
} from '../cloud/players'
import { db, type World } from '../db'
import { Ico } from '../icons'
import { BookOpen, MaskHappy } from '@phosphor-icons/react'
import { pagePath } from '../paths'
import { RenameButton } from './Rename'
import { BlockedList, blockedNow, RemovePlayer } from './RemovePlayer'
import { ClaimNameClash } from './NewCharacters'
import { sure } from '../review'

/** World settings: invite players with a link, and see who has joined and which character each plays. */
export function PlayersSettings({ world }: { world: World }) {
  const [token, setToken] = useState<string | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  // Everyone who joined (co-GMs too): a new name can't be one of theirs.
  const [everyone, setEveryone] = useState<Member[]>([])
  const [claims, setClaims] = useState<Claim[]>([])
  // Undefined: the server can't block an account yet.
  const [blocked, setBlocked] = useState<Blocked[] | undefined>([])
  const [note, setNote] = useState('')
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pcs = useLiveQuery(() => db.entities.where({ worldId: world.id }).filter((e) => e.type === 'pc' && !e.template).toArray(), [world.id]) ?? []
  const hiddenPcs = pcs.filter((e) => e.visibility !== 'players')
  const building = useBuilding(world)

  const load = useCallback(async () => {
    try {
      const [t, p, b] = await Promise.all([getInviteToken(world.id), listPlayers(world.id), blockedNow(world.id)])
      setToken(t)
      setBlocked(b)
      setMembers(p.members.filter((m) => m.role === 'player'))
      setEveryone(p.members)
      setClaims(p.claims)
    } catch (e) {
      setError(cloudErrorMessage(e, { reader: 'gm', doing: 'refreshing' }))
    }
  }, [world.id])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await fn()
      await load()
    } catch (e) {
      setError(cloudErrorMessage(e, { reader: 'gm' }))
    } finally {
      setBusy(false)
    }
  }
  const pcName = (id: string) => pcs.find((e) => e.id === id)?.name ?? 'a character that has since been deleted'

  return (
    <>
      <h3 className="share-heading" id="settings-invites">
        <Ico as={MaskHappy} /> Players <Help topic="players" />
      </h3>
      <p className="muted">
        {building
          ? 'For people who will play in this world one day, or who you want to have an account in it. Send them an invite link: they sign in, join, and see everything Public (never anything Private), kept up to date as you sync. Each can claim a player character once there is one.'
          : 'Send your players an invite link. They sign in, join, and see everything you’ve revealed (never anything GM only), kept up to date as you sync. Each player can claim their player character and keep their own notes on it.'}
      </p>
      {token ? (
        <>
          <div className="row">
            <input readOnly value={inviteUrl(token)} onFocus={(e) => e.target.select()} />
            <button
              className="primary"
              onClick={async () => {
                await navigator.clipboard.writeText(inviteUrl(token))
                setCopied(true)
                setTimeout(() => setCopied(false), 2000)
              }}
            >
              {copied ? 'Copied!' : 'Copy invite'}
            </button>
          </div>
          <div className="row wrap">
            <button
              disabled={busy}
              onClick={async () =>
                (await sure({ title: 'Make a new invite link?', note: 'The old one stops working for good, but players who already joined stay in.', confirm: 'Make a new link', danger: true })) &&
                run(() => createInviteLink(world.id))
              }
            >
              New link
            </button>
            <button
              className="danger"
              disabled={busy}
              onClick={async () =>
                (await sure({
                  title: 'Turn off invites?',
                  note: 'Nobody new can join with the invite link you sent. Players who already joined stay in. This can’t be undone: creating an invite again makes a new link to send out.',
                  confirm: 'Turn off invites',
                  danger: true,
                })) && run(() => revokeInviteLink(world.id))
              }
            >
              Turn off invites
            </button>
          </div>
        </>
      ) : (
        <button className="primary" disabled={busy} onClick={() => run(() => createInviteLink(world.id))}>
          Create invite link
        </button>
      )}

      {hiddenPcs.length > 0 && (
        <p className="notice small">
          Players can only claim characters they can see. Still {building ? 'Private' : 'GM only'}:{' '}
          {hiddenPcs.map((e, i) => (
            <span key={e.id}>
              {i > 0 && ', '}
              <Link to={`${pagePath(world.id, e.id)}?edit=1`}>{e.name}</Link>
            </span>
          ))}
          .
        </p>
      )}

      {!building && <PlayersWillSee world={world} />}

      {members.length > 0 && (
        <ul className="player-list">
          {members.map((m) => {
            const mine = claims.filter((c) => c.userId === m.userId)
            const others = everyone.filter((x) => x.userId !== m.userId).map((x) => x.typed)
            const wrong = nameNow(m.typed, others)
            return (
              <li key={m.userId}>
                <div>
                  <strong className="member-name">{m.name}</strong>{' '}
                  {wrong === 'link' && <span className="notice small">This looks like their invite link, not a name. Rename them.</span>}
                  {wrong === 'hidden' && <span className="notice small">This name has hidden characters in it (they can make it look like someone else’s). Rename them.</span>}
                  {wrong === 'taken' && <span className="notice small">Someone else in this world has this name too. Rename one of them so the table can tell them apart.</span>}{' '}
                  <span className="muted small">
                    {mine.length
                      ? mine.map((c, i) => (
                          <span key={c.entityId}>
                            {i > 0 && ', '}
                            {c.approved ? 'plays' : 'asked to play'}{' '}
                            <Link to={`${pagePath(world.id, c.entityId)}`}>{pcName(c.entityId)}</Link>{' '}
                            {!c.approved && (
                              <button className="link" disabled={busy} onClick={() => run(() => approveClaim(world.id, c.entityId))}>
                                (approve)
                              </button>
                            )}{' '}
                            {!c.approved && <ClaimNameClash worldId={world.id} entityId={c.entityId} player={m.name} inline />}{' '}
                            <button
                              className="link"
                              title="Free this character for someone else"
                              onClick={async () =>
                                (await sure(
                                  c.approved
                                    ? { title: `Release ${pcName(c.entityId)} from ${m.name}?`, note: `${m.name} no longer plays ${pcName(c.entityId)}, and the character is free for someone else.`, confirm: 'Release', danger: true }
                                    : { title: `Turn down ${m.name}’s request?`, note: `${m.name} asked to play ${pcName(c.entityId)}. The character stays free for someone else.`, confirm: 'Turn it down', danger: true },
                                )) && run(() => releaseCharacter(world.id, c.entityId, false))
                              }
                            >
                              {c.approved ? '(release)' : '(decline)'}
                            </button>
                          </span>
                        ))
                      : 'hasn’t picked a character yet'}
                  </span>
                </div>
                <div className="row member-actions">
                  <RenameButton current={m.typed} taken={others} onSave={async (name) => (await renamePlayer(world.id, m.userId, name), await load())} />
                  <RemovePlayer world={world} member={m} canBlock={!!blocked} hasLink={!!token} busy={busy} run={run} onRemoved={setNote} />
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {note && (
        <p className="notice small" role="status">
          {note}
        </p>
      )}
      <BlockedList world={world} blocked={blocked ?? []} busy={busy} run={run} />
      {error && <p className="error" role="alert">{error}</p>}
    </>
  )
}

/** "Wednesday 6 January at 14:05": a week is short enough that the time counts. */
const linkDay = (at: number) =>
  `${new Date(at).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })} at ${new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`

/** World settings: invite a co-GM, who gets the whole world (secrets included) on their own account. */
export function CoGmSettings({ world }: { world: World }) {
  const building = useBuilding(world)
  const [token, setToken] = useState<string | null>(null)
  /** The last moment the link works, where the server keeps one, and whether that is past. */
  const [until, setUntil] = useState<number>()
  const [ranOut, setRanOut] = useState(false)
  const [gms, setGms] = useState<Member[]>([])
  const [everyone, setEveryone] = useState<Member[]>([])
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const [t, p] = await Promise.all([getGmInvite(world.id), listPlayers(world.id)])
      setToken(t?.token ?? null)
      setUntil(t?.until)
      setRanOut(t?.until !== undefined && t.until <= Date.now())
      setGms(p.members.filter((m) => m.role === 'gm'))
      setEveryone(p.members)
    } catch (e) {
      setError(cloudErrorMessage(e, { reader: 'gm', doing: 'refreshing' }))
    }
  }, [world.id])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await fn()
      await load()
    } catch (e) {
      setError(cloudErrorMessage(e, { reader: 'gm' }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <h3 className="share-heading" id="settings-co-gm">
        <Ico as={BookOpen} /> Co-GMs <Help topic="coGM" />
      </h3>
      <p className="muted">
        A co-GM sees and edits everything, secrets included. Only send this link to someone you’d trust with your {building ? 'Private' : 'GM'} notes. Each co-GM link works once: when someone joins with it, it’s turned off, so make a new one for the next co-GM.
      </p>
      {token && ranOut ? (
        <>
          <p className="notice small">The co-GM link you made ran out on {linkDay(until!)}, unused. It doesn’t let anyone in any more.</p>
          <button disabled={busy} onClick={() => run(() => createGmInviteLink(world.id))}>
            Make a new co-GM link
          </button>
        </>
      ) : token ? (
        <>
          <div className="row">
            <input readOnly value={gmInviteUrl(token)} onFocus={(e) => e.target.select()} />
            <button
              className="primary"
              onClick={async () => {
                await navigator.clipboard.writeText(gmInviteUrl(token))
                setCopied(true)
                setTimeout(() => setCopied(false), 2000)
              }}
            >
              {copied ? 'Copied!' : 'Copy co-GM link'}
            </button>
          </div>
          {until !== undefined && (
            <p className="muted small">
              It works until {linkDay(until)}, then it stops by itself. If they haven’t joined by then, make a new one.
            </p>
          )}
          <div className="row wrap">
            <button
              className="danger"
              disabled={busy}
              onClick={async () =>
                (await sure({
                  title: 'Turn off the co-GM link?',
                  note: 'Nobody new can join as a co-GM with it. Co-GMs who already joined stay (remove them below). This can’t be undone: creating a co-GM link again makes a new one.',
                  confirm: 'Turn off co-GM link',
                  danger: true,
                })) && run(() => revokeGmInviteLink(world.id))
              }
            >
              Turn off co-GM link
            </button>
          </div>
        </>
      ) : (
        <button disabled={busy} onClick={() => run(() => createGmInviteLink(world.id))}>
          Create co-GM link
        </button>
      )}
      {gms.length > 0 && (
        <ul className="player-list">
          {gms.map((m) => (
            <li key={m.userId}>
              <strong className="member-name">{m.name}</strong>
              <div className="row member-actions">
                <RenameButton current={m.typed} taken={everyone.filter((x) => x.userId !== m.userId).map((x) => x.typed)} onSave={async (name) => (await renamePlayer(world.id, m.userId, name), await load())} />
                <button
                  className="ghost small"
                  disabled={busy}
                  onClick={async () =>
                    (await sure({
                      title: `Remove ${m.name} as co-GM?`,
                      note: 'They lose access straight away, though the copy already on their device stays there.',
                      confirm: `Remove ${m.name}`,
                      danger: true,
                    })) && run(() => removePlayer(world.id, m.userId))
                  }
                >
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </>
  )
}
