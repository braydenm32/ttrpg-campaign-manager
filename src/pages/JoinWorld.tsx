import logo from '../assets/logo.svg'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { AccountModal, useAuthSession } from '../cloud/auth'
import { invitePreview, joinWorld, loadMemberWorld, nameProblem, pendingInvite } from '../cloud/players'
import { useInviteCheck } from '../cloud/inviteCheck'
import { downloadCloudWorld } from '../cloud/sync'
import { cloudErrorMessage } from '../cloud/client'
import { Help } from '../help'
import { db } from '../db'
import { Ico } from '../icons'
import { BookOpen, MaskHappy } from '@phosphor-icons/react'
import { worldPath } from '../paths'

/** Opening a player invite link: sign in, say what to call you, and join the GM's world. */
export default function JoinWorld() {
  const { token = '' } = useParams()
  const [params] = useSearchParams()
  const asGM = params.get('as') === 'gm'
  const { user, loading } = useAuthSession()
  const navigate = useNavigate()
  const [account, setAccount] = useState(false)
  // Starts with the first name on their Google account, if any (never their full name: everyone in the world sees it); null until they type.
  const [typed, setTyped] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Which world and who sent it, once signed in (18g); nothing while the server can't say (the screen as before).
  const [about, setAbout] = useState<{ token: string; world: string; from?: string }>()
  const uid = user?.id
  useEffect(() => {
    if (!uid) return
    let live = true
    void invitePreview(token).then((p) => live && p && setAbout({ token, ...p }))
    return () => {
      live = false
    }
  }, [token, uid])
  // Signed out: whether the link works at all and the world's name, where the server can say (S13). A dead
  // link says so here, before anyone makes an account for it.
  const check = useInviteCheck(token, !loading && !user)
  const dead = check === 'dead'
  const named = uid ? (about?.token === token ? about : undefined) : check && check !== 'dead' && check.world ? { token, world: check.world, from: undefined } : undefined

  // Keep the invite only while signed out, for coming back after signing in or confirming an email.
  // Once someone signed in has seen it, it's forgotten, so leaving without joining doesn't bring
  // them back here every time they open their worlds.
  useEffect(() => {
    if (!loading) pendingInvite.set(user || dead ? null : token)
  }, [token, user, loading, dead])

  // Everyone in the world sees this name, so it's never the player's email or full name, and it has to
  // be filled in: an empty box, the invite link pasted into it (an easy slip), hidden characters or
  // (for a player) a name that reads as the GM's can't join.
  const name = typed ?? String(user?.user_metadata?.full_name ?? '').trim().split(/\s+/)[0]
  const tableName = name.trim()
  const problem = nameProblem(name, 'your', { player: !asGM })
  const [tried, setTried] = useState(false)

  const join = async () => {
    setTried(true)
    if (problem) return
    setBusy(true)
    setError('')
    try {
      const { cloudId, isGM, name: worldName } = await joinWorld(token, tableName)
      pendingInvite.set(null)
      if (isGM) {
        // A co-GM (or the GM opening their own link): bring down the full world, secrets and all, rather than a player copy.
        if (!(await db.worlds.get(cloudId))) await downloadCloudWorld({ id: cloudId, name: worldName, share_token: null, updated_at: '' })
        navigate(`${worldPath(cloudId)}`, { replace: true })
        return
      }
      navigate(`${worldPath(await loadMemberWorld(cloudId))}?joined=1`, { replace: true })
    } catch (e) {
      // A link that's been turned off would otherwise send the player back here every time they open the app.
      pendingInvite.set(null)
      setError(cloudErrorMessage(e, { doing: 'opening' }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="home join-page more-screen" role="main">
      <h1 className="brand-title"><img className="brand-mark" src={logo} alt="" />The Warded Atlas</h1>
      <div className="card join-card">
        {dead ? <DeadLink asGM={asGM} /> : asGM ? (
          <>
            <h2>
              <Ico as={BookOpen} /> {named ? `You’re invited to co-GM ${named.world}` : 'You’re invited to co-GM a world'} <Help topic="coGM" />
            </h2>
            {named?.from && <p className="join-from">{named.from} sent you this link.</p>}
            <p className="muted">
              You’ll get the whole world on your device, secrets included, and anything you change syncs back to the other GM.
            </p>
          </>
        ) : (
          <>
            <h2>
              <Ico as={MaskHappy} /> {named ? `You’re invited to ${named.world}` : 'You’re invited to a world'} <Help topic="joining" />
            </h2>
            <p className="muted">
              {named?.from ? `${named.from}, your GM, has invited you to play.` : 'Your GM has invited you to play.'} You’ll see everything they’ve revealed, kept up to date as they add to it, and you can
              claim your character.
            </p>
          </>
        )}
        {dead ? null : loading ? (
          <p className="muted" role="status">
            Checking whether you’re signed in…
          </p>
        ) : !user ? (
          <>
            <p>First, sign in or create a free account so {asGM ? 'the world’s owner' : 'your GM'} knows it’s you.</p>
            <div className="join-actions">
              <button className="primary" onClick={() => setAccount(true)}>
                Sign in or create an account
              </button>
            </div>
          </>
        ) : (
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault()
              join()
            }}
          >
            <label>
              What should the table call you?
              <input
                autoFocus
                required
                value={name}
                onChange={(e) => setTyped(e.target.value)}
                placeholder="e.g. Sam"
                maxLength={60}
                aria-invalid={!!problem && (tried || !!name.trim())}
              />
            </label>
            {problem && (tried || name.trim()) && (
              <p className="error small" role="alert">
                {problem}
              </p>
            )}
            <p className="muted small">
              {tableName && !problem ? `Others in the world will see you as “${tableName}”. ` : ''}Your first name or a nickname is fine; you don’t have to use your real name. You can change it later.
            </p>
            <p className="muted small">Signed in as {user.email || user.user_metadata?.full_name}.</p>
            <div className="join-actions">
              <button className="primary" disabled={busy}>
                {busy ? 'Joining…' : asGM ? 'Join as co-GM' : 'Join the world'}
              </button>
            </div>
          </form>
        )}
        {!error && !dead && (
          <p className="muted small join-not-now">
            <Link to="/" onClick={() => pendingInvite.set(null)}>
              Not now, go to your worlds
            </Link>
          </p>
        )}
        {error && (
          <div className="join-error" role="alert">
            <p className="error" role="alert">{error}</p>
            <div className="join-actions">
              <Link className="button" to="/" onClick={() => pendingInvite.set(null)}>
                Go to your worlds
              </Link>
            </div>
          </div>
        )}
      </div>
      {account && <AccountModal onClose={() => setAccount(false)} />}
    </div>
  )
}

/** A link the server says doesn't work: said at once, before anyone makes an account for it (S13). */
function DeadLink({ asGM }: { asGM: boolean }) {
  const who = asGM ? 'the world’s owner' : 'your GM'
  return (
    <>
      <h2>
        <Ico as={asGM ? BookOpen : MaskHappy} /> This invite link doesn’t work any more
      </h2>
      <p>
        It has been used, turned off or replaced{asGM ? ', or it ran out' : ''}. Ask {who} for a new one.
      </p>
      <p className="muted small">If you joined with it before, you don’t need it: sign in from your worlds and the world is there.</p>
      <div className="join-actions">
        <Link className="button primary" to="/">
          Go to your worlds
        </Link>
      </div>
    </>
  )
}
