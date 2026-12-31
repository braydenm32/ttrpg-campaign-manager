import { Logo } from '../logo'
import { startWalk } from '../firstGame/walk'
import { useLiveQuery } from 'dexie-react-hooks'
import { lazy, Suspense, useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { importWorld } from '../backup'
import { Modal, useMenu } from '../components'
import '../desk.css'
import { Help, loadHelpText, useTips } from '../help'
import { coverColor, db, GAME_SYSTEMS, newId, worldColor, type World } from '../db'
import { useAssetUrl } from '../hooks'
import { exampleOf, exampleUpdated } from '../example/load'
import { StartFromKit } from '../kit/StartKit'
import { openExampleGuide, tellExampleFailed } from '../firstSteps'
import { AccountModal, useAuthSession } from '../cloud/auth'
import { listMyMemberships, loadMemberWorld, memberWorldId, pendingInvite } from '../cloud/players'
import { downloadCloudWorld, listCloudWorlds, type CloudWorld } from '../cloud/sync'
import { worldPath } from '../paths'
import { ReportButton, SUPPORT } from '../report'
import { lastWorld } from '../install'
import { toast, ToastHost } from '../undo'
import { TextArea } from '../stretch'
import { Ico } from '../icons'
import { Cloud, DotsThreeOutline, DownloadSimple, PencilSimple, Trash } from '@phosphor-icons/react'
import type { BookAct } from '../bookOptions'
import { errorText } from '../errorWords'
import { inApp } from '../saveFile'
import { BrowserWorldsNote } from '../browserWorlds'
import { askHowToRestore, dayOf, noteRestored, rememberRestore } from '../restoreOver'
import { bookDates, isIPhone, useLastChanged } from '../keepSafe'

const BookOptions = lazy(() => import('../bookOptions'))

/** The front page. `lost`: it is shown for an address nothing answers to, and says so (FIRSTRUN-14). */
export default function Home({ lost = false }: { lost?: boolean }) {
  const { HELP } = useTips()
  const loaded = useLiveQuery(() => db.worlds.orderBy('updatedAt').reverse().toArray())
  const worlds = loaded ?? []
  const [creating, setCreating] = useState(false)
  const [account, setAccount] = useState(false)
  const { user } = useAuthSession()
  const [cloudWorlds, setCloudWorlds] = useState<CloudWorld[]>([])
  const [memberships, setMemberships] = useState<{ cloudId: string; name: string }[]>([])
  const [downloading, setDownloading] = useState('')
  // What went wrong with the last import or download, said on the page, beside the button that did it.
  const [problem, setProblem] = useState<{ text: string; at: 'import' | 'cloud' | 'joined' }>()
  const navigate = useNavigate()
  // A world just left as a player (src/players/leaveWorld.tsx).
  const left = (useLocation().state as { left?: string } | null)?.left
  const localIds = new Set(worlds.map((w) => w.id))
  // Your own worlds, worlds you play in (or read from a wiki link), and the ready-made ones, each on a shelf of its own.
  const examples = worlds.filter((w) => !w.shared && (w.example || isSample(w)))
  const joined = worlds.filter((w) => w.shared)
  const mine = worlds.filter((w) => !w.shared && !examples.includes(w))
  const notHere = user ? cloudWorlds.filter((c) => !localIds.has(c.id)) : []
  const joinedNotHere = user ? memberships.filter((m) => !localIds.has(memberWorldId(m.cloudId))) : []
  // A first visit: nothing on the shelf at all. A short welcome comes first instead of an empty shelf.
  const empty = !!loaded && worlds.length === 0 && notHere.length === 0 && joinedNotHere.length === 0
  // The big button opens Vael Ardith at its Start here tour; the words say how far the load has got.
  const [opening, setOpening] = useState('')
  const openExample = async (asBuilder = false, setting = false) => {
    setOpening(setting ? 'Opening Meridew…' : 'Opening Vael Ardith…')
    try {
      await openExampleGuide(navigate, (words) => setOpening(words), asBuilder, setting ? 'meridew' : 'vael-ardith')
    } catch (err) {
      tellExampleFailed(err)
      setOpening('')
    }
  }
  // The installed app's shortcuts (vite.config.ts): straight on to the world used last.
  const [params] = useSearchParams()
  const shortcut = params.get('open')
  useEffect(() => {
    if (!loaded || !shortcut) return
    const id = lastWorld()
    const w = id && loaded.find((x) => x.id === id)
    if (w) navigate(`${worldPath(w.id)}${shortcut === 'session' && !w.shared ? '/session' : ''}`, { replace: true })
    else navigate('/', { replace: true })
  }, [loaded, shortcut, navigate])

  useEffect(() => {
    if (!user) return
    // Back from confirming an email address in the middle of accepting an invite: carry on.
    const invite = pendingInvite.get()
    if (invite) {
      navigate(`/join/${invite}`)
      return
    }
    listCloudWorlds().then(setCloudWorlds, () => setCloudWorlds([]))
    listMyMemberships().then(setMemberships, () => setMemberships([]))
  }, [user, navigate])

  return (
    <div className="home" role="main">
      <header className="home-header">
        <button className="account-button" onClick={() => setAccount(true)}>
          <Ico as={Cloud} /> {user ? user.email || user.user_metadata?.full_name || 'Signed in' : 'Sign in to sync'}
        </button>
        <h1 className="brand-title"><Logo className="brand-mark" />The Warded Atlas</h1>
        {lost && (
          <p className="notice" role="status">
            There’s nothing at that address. It may have been mistyped, or the link is an old one. {empty ? 'This is the front page.' : 'Here are your worlds.'}
          </p>
        )}
        <p>
          Your worlds, maps, people and sessions, all in one place. {user ? 'Saved on this device, and in your account for the worlds you sync.' : `${inApp() ? 'Saved in this app on this device only' : `Saved in this browser on this device only${isIPhone() ? ' (Safari can clear it after a week unused)' : ''}`}: download a backup, or sign in and turn on sync, to keep it safe.`} <Help topic="home" />
        </p>
        {left && (
          <p className="notice small" role="status">
            You’ve left “{left}”. It’s off this device.
          </p>
        )}
        {/* A player whose link opened the front page: the box for them is a tap away (FIRSTRUN-13). */}
        {joined.length === 0 && (
          <p className="small invite-jump">
            Playing in someone’s game?{' '}
            <button
              type="button"
              className="link"
              onClick={() => {
                const box = document.getElementById('invite-link')
                box?.scrollIntoView({ block: 'center' })
                box?.focus({ preventScroll: true })
              }}
            >
              Paste your invite link
            </button>
          </p>
        )}
      </header>
      <BrowserWorldsNote />
      {empty && <Welcome opening={opening} onExample={() => openExample()} onStart={() => setCreating(true)} />}
      {/* What waits in the account comes first: on a new device it is what they came for, and a shelf without it looks as if the work were lost (LIVE-9). */}
      {notHere.length > 0 && (
        <section className="waiting-worlds">
          <h2>In your cloud, not on this device</h2>
          {problem?.at === 'cloud' && (
            <p className="error" role="alert">
              {problem.text}
            </p>
          )}
          <div className="card-grid">
            {notHere.map((c) => (
              <div key={c.id} className="card">
                <h3>{c.name || 'Untitled world'}</h3>
                <button
                  className="primary"
                  disabled={!!downloading}
                  onClick={async () => {
                    setDownloading(c.id)
                    setProblem(undefined)
                    try {
                      await downloadCloudWorld(c)
                      navigate(`${worldPath(c.id)}`)
                    } catch (err) {
                      setProblem({ text: `Couldn’t download “${c.name || 'Untitled world'}”. ${errorText('Try again in a minute.', err)}`, at: 'cloud' })
                    } finally {
                      setDownloading('')
                    }
                  }}
                >
                  {downloading === c.id ? 'Downloading…' : (
                    <>
                      <Ico as={DownloadSimple} /> Open on this device
                    </>
                  )}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
      {joinedNotHere.length > 0 && (
        <section className="waiting-worlds">
          <h2>Worlds you play in, not on this device</h2>
          {problem?.at === 'joined' && (
            <p className="error" role="alert">
              {problem.text}
            </p>
          )}
          <div className="card-grid">
            {joinedNotHere.map((m) => (
              <div key={m.cloudId} className="card">
                <h3>{m.name || 'A world'}</h3>
                <button
                  className="primary"
                  disabled={!!downloading}
                  onClick={async () => {
                    setDownloading(m.cloudId)
                    setProblem(undefined)
                    try {
                      navigate(`${worldPath(await loadMemberWorld(m.cloudId))}`)
                    } catch (err) {
                      setProblem({ text: errorText(`Couldn’t open “${m.name || 'that world'}” on this device. Try again in a minute.`, err), at: 'joined' })
                    } finally {
                      setDownloading('')
                    }
                  }}
                >
                  {downloading === m.cloudId ? 'Opening…' : (
                    <>
                      <Ico as={DownloadSimple} /> Open on this device
                    </>
                  )}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
      <div className="shelf-head">
        {/* (no heading over an empty shelf: FIRSTRUN-31) */}
        {!empty && (
          <h2>
            Your worlds <Help topic="yourWorlds" />
          </h2>
        )}
        {!empty && <span className="grow" />}
        {/* On an empty shelf the welcome has the one New world button (FIRSTRUN-9). */}
        {!empty && (
          <button className="primary" onClick={() => setCreating(true)}>
            + New world
          </button>
        )}
        {/* A small world ready for the first night, made your own by one card (the owner's 23b). */}
        {!empty && <StartFromKit />}
        <label className="button">
          Import backup…
          <input
            type="file"
            accept="application/json,.json,application/zip,.zip"
            className="sr-only"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (!f) return
              setProblem(undefined)
              // The same file can be picked again after a Cancel.
              e.target.value = ''
              try {
                // A backup of a world still here asks first: put it back over that world, or keep both (SAFETY-12).
                const made = await importWorld(f, askHowToRestore)
                if (!made) return
                rememberRestore(made)
                if (made.over) noteRestored(made.id, { kind: 'over', old: made.over.id, oldName: made.over.name, keptAs: made.over.keptAs, from: made.exportedAt })
                else if (made.copyOf) noteRestored(made.id, { kind: 'copy', copyOf: made.copyOf, from: made.exportedAt })
                toast(
                  made.over
                    ? `Put back “${made.name}” from the backup${made.exportedAt ? ` of ${dayOf(made.exportedAt)}` : ''}. The world as it was is kept as “${made.over.keptAs}”.`
                    : made.copyOf
                      ? `Imported as a new world, “${made.name}”. Your existing “${made.copyOf}” is unchanged.`
                      : `Imported “${made.name}” as a new world.`,
                )
                navigate(`${worldPath(made.id)}`)
              } catch (err) {
                setProblem({ text: `Couldn’t import that file. ${errorText('Pick the .zip (or .json) you saved with Download backup, then try again.', err)}`, at: 'import' })
              }
            }}
          />
        </label>
      </div>
      {problem?.at === 'import' && (
        <p className="error" role="alert">
          {problem.text}
        </p>
      )}
      {mine.length === 0 ? (
        <>
          {!empty && (notHere.length > 0 || joinedNotHere.length === 0) && (
            <p className="muted shelf-note">
              {notHere.length > 0
                ? `None of your own worlds are on this device yet. ${notHere.length === 1 ? 'The one in your cloud is' : 'The ones in your cloud are'} just above: open ${notHere.length === 1 ? 'it' : 'one'} to carry on.`
                : 'No worlds of your own yet. Make one, or open one of the examples below to look around.'}
            </p>
          )}
          {/* A second device: signing in brings nothing unless sync is on for the world, on the first one (JOURNEYS-28). */}
          {loaded && notHere.length === 0 && (
            <p className="muted small shelf-note">
              Made a world on another device? There, turn on sync for it (World settings › Players and sharing); then {user ? 'it is listed here' : 'sign in here'}.
            </p>
          )}
        </>
      ) : (
        <div className="shelf">
          {mine.map((w) => (
            <WorldBook key={w.id} world={w} onOpen={() => navigate(`${worldPath(w.id)}`)} />
          ))}
        </div>
      )}
      {joined.length > 0 && (
        <>
          <div className="shelf-head">
            <h2>Worlds you play in</h2>
          </div>
          <div className="shelf">
            {joined.map((w) => (
              <WorldBook key={w.id} world={w} onOpen={() => navigate(`${worldPath(w.id)}`)} />
            ))}
          </div>
        </>
      )}
      <div className="shelf-head">
        <h2>Examples to explore</h2>
      </div>
      <div className="shelf examples">
        {/* Each example keeps its place and its line once it is on the device (FIRSTRUN-9). */}
        {!examples.some((w) => exampleOf(w) === 'vael-ardith') && (
          <ExampleBook name="Vael Ardith" blurb={BLURB.vael} help={HELP.exampleWorld} open={(onStep) => openExampleGuide(navigate, onStep)} />
        )}
        {examples.filter((w) => exampleOf(w) === 'vael-ardith').map((w) => (
          <WorldBook key={w.id} world={w} blurb={BLURB.vael} onOpen={() => navigate(`${worldPath(w.id)}`)} />
        ))}
        {examples.filter(isSample).map((w) => (
          <WorldBook key={w.id} world={w} blurb={BLURB.sample} onOpen={() => navigate(`${worldPath(w.id)}`)} />
        ))}
        {!examples.some((w) => exampleOf(w) === 'meridew') && (
          <ExampleBook name="Meridew" blurb={BLURB.meridew} help={HELP.settingWorld} open={(onStep) => openExampleGuide(navigate, onStep, false, 'meridew')} />
        )}
        {examples.filter((w) => !isSample(w) && exampleOf(w) !== 'vael-ardith').map((w) => (
          <WorldBook key={w.id} world={w} blurb={exampleOf(w) === 'meridew' ? BLURB.meridew : undefined} onOpen={() => navigate(`${worldPath(w.id)}`)} />
        ))}
      </div>
      <InviteBox />
      <About />
      <footer className="legal-links muted small">
        <a href={`${import.meta.env.BASE_URL}support.html`} target="_blank" rel="noreferrer">
          Support
        </a>
        <a href={`${import.meta.env.BASE_URL}privacy.html`} target="_blank" rel="noreferrer">
          Privacy
        </a>
        <a href={`${import.meta.env.BASE_URL}terms.html`} target="_blank" rel="noreferrer">
          Terms
        </a>
        <a href={`${import.meta.env.BASE_URL}data-deletion.html`} target="_blank" rel="noreferrer">
          Delete your data
        </a>
      </footer>
      {/* Rename's Undo, a backup saved, a world left: the front page has the notes along the bottom too. */}
      <ToastHost />
      {account && <AccountModal onClose={() => setAccount(false)} />}
      {creating && <NewWorld onClose={() => setCreating(false)} onCreated={(id, importing, game) => {
        // A new game world opens Your first game (src/firstGame/), whose first step makes the campaign.
        if (game && !importing) {
          startWalk(id)
          navigate(worldPath(id))
          return
        }
        navigate(`${worldPath(id)}${importing ? (game ? '?import=1&campaign=1' : '?import=1') : game ? '?campaign=1' : ''}`)
      }} />}
    </div>
  )
}

/**
 * The welcome on an empty shelf: one sentence, a picture of the app at a real table (a player's
 * phone open on the Common Room beside the GM's laptop at the Lectern, both from the Vael Ardith
 * example), and the ways in. The big button opens Vael Ardith at its Start here tour (the words on
 * it say how far the load has got); under it, Meridew (the small setting with no game in it) for
 * someone building a world.
 */
function Welcome({ opening, onExample, onStart }: { opening: string; onExample: () => void; onStart: () => void }) {
  const busy = !!opening
  return (
    <section className="welcome" aria-labelledby="welcome-title">
      <div className="welcome-text">
        <h2 id="welcome-title">Build a world. Run it at your table when you’re ready.</h2>
        <p className="muted">
          Pages, maps and a timeline for the world you’re making, whether or not you ever run a game in it. If you do, your sessions live beside it and your players follow along on their phones, seeing just their part. Free, no account needed.{' '}
          <Help topic="welcome" />
        </p>
        <div className="welcome-actions">
          <button className="primary welcome-example" disabled={busy} aria-busy={!!opening} onClick={onExample}>
            {opening ? (
              <span role="status">{opening}</span>
            ) : (
              <>
                <span>Open the example, Vael Ardith</span>
                <small>A world and campaign to look round, starting at its Start here tour</small>
              </>
            )}
          </button>
          <button disabled={busy} onClick={onStart}>+ New world</button>
          <StartFromKit />
        </div>
        <p className="small muted welcome-sample">Under Examples to explore: Meridew, a small setting with no game in it.</p>
      </div>
      <img
        className="welcome-picture"
        src={`${import.meta.env.BASE_URL}welcome.webp`}
        width={1200}
        height={700}
        alt="The Warded Atlas on game night: the GM’s laptop open at the Lectern with the scene and turn order, and a player’s phone open on the Common Room."
      />
    </section>
  )
}

/** What the app is, under the shelf: the home page doubles as the public page Google's sign-in checks. */
function About() {
  return (
    <section className="about">
      <h2>What the Warded Atlas does</h2>
      <p>
        The Warded Atlas helps game masters of Dungeons &amp; Dragons and other tabletop roleplaying games keep their whole world in one place, and share just the
        right parts with their players. It is free, works in your browser or as an app, and keeps working offline. No account is needed to use it;
        everything is saved on your own device.
      </p>
      <ul>
        <li><strong>Wiki pages</strong> for places, people, factions, items and legends, linked together.</li>
        <li><strong>Worldbuilding without a game:</strong> a world with no campaign shows only what you need to build it; the game tools arrive when you start one.</li>
        <li><strong>Interactive maps</strong> with pins, regions, fog of war and a built-in map builder.</li>
        <li><strong>Starter worlds:</strong> a town, a dungeon or a ship with the first night ready to run, to rename and make your own.</li>
        <li><strong>Sessions</strong> with prep sheets, fights, recordings, transcripts and recaps.</li>
        <li><strong>Secrets stay secret:</strong> anything marked for the GM never reaches players, and you can reveal pages to individual players.</li>
        <li><strong>Players join your world</strong> to see what you’ve revealed, claim their characters and keep notes.</li>
      </ul>
      <p>
        To see it working, open the example world, Vael Ardith: a whole world and campaign ready to run, starting at a short tour of the world and the app.
        Meridew is a small setting with no game in it, for seeing the worldbuilding tools on their own.
      </p>
      <h2>Why sign in? <Help topic="cloudSync" /></h2>
      <p>
        Signing in is optional. An account, using your email{inApp() ? '' : ' or your Google account'}, lets you sync your worlds between your devices and invite players. The
        Warded Atlas only uses your sign-in to know who you are: your name and email address. It never posts anything or reads your contacts. See the{' '}
        <a href={`${import.meta.env.BASE_URL}privacy.html`} target="_blank" rel="noreferrer">privacy policy</a> for details.
      </p>
      <h2>Something not working?</h2>
      <p className="row wrap">
        <ReportButton className="" about={{ kind: 'problem' }}>
          Report a problem
        </ReportButton>
        <span className="write-to">
          or write to <a href={`mailto:${SUPPORT}`}>{SUPPORT}</a>
        </span>
      </p>
    </section>
  )
}

/** For players: paste the invite or wiki link the GM sent, in case it opened in the wrong place. */
function InviteBox() {
  const [link, setLink] = useState('')
  const [error, setError] = useState('')
  const navigate = useNavigate()
  return (
    <form
      className="invite-box row wrap"
      onSubmit={(e) => {
        e.preventDefault()
        const m = link.match(/#?\/?(join|shared)\/([A-Za-z0-9_-]{16,})(\?[^\s]*)?/)
        if (!m) return setError('That doesn’t look like an invite or wiki link. It should have /join/ or /shared/ in it.')
        navigate(`/${m[1]}/${m[2]}${m[3] ?? ''}`)
      }}
    >
      <label>
        <span>
          Got an invite link? <Help topic="joining" />
        </span>
        <input id="invite-link" value={link} onChange={(e) => (setLink(e.target.value), setError(''))} placeholder="Paste the link your GM sent you" />
      </label>
      <button disabled={!link.trim()}>Open</button>
      {error && <p className="error small" role="alert">{error}</p>}
    </form>
  )
}

/**
 * A new world: a name, a few words, and what it's for. "Just building it" opens the worldbuilding Desk (a world
 * with no campaign is a worldbuilding world, see src/building.tsx); "Running a game" goes on to the first
 * campaign. Neither is ticked to begin with (the owner's answer 5a): "Create world" waits until one is
 * picked, so nobody lands in a world without the game tools by not noticing the question. The game system is asked once, on the first campaign, where it
 * matters; the world keeps a quiet default until then. "Start from an export…" makes the world and
 * opens its Getting started with the importer ready (Obsidian, Kanka, World Anvil, Foundry VTT).
 */
function NewWorld({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string, importing?: boolean, game?: boolean) => void }) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  // Undefined until one of the two answers is picked.
  const [game, setGame] = useState<boolean>()
  // A second press (a double-click) while the first is making the world makes no second one (FIRSTRUN-4).
  const making = useRef(false)
  const create = async (importing?: boolean) => {
    if (making.current || !name.trim() || (!importing && game === undefined)) return
    making.current = true
    const id = newId()
    const now = Date.now()
    try {
      await db.worlds.add({ id, name: name.trim(), system: GAME_SYSTEMS[0], description, createdAt: now, updatedAt: now })
    } catch (err) {
      making.current = false
      throw err
    }
    // "Running a game in it" holds for "Start from an export…" too (FIRSTRUN-1): the campaign is asked for first, then the importer.
    onCreated(id, importing, !!game)
  }
  return (
    <Modal title="New world" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          create()
        }}
      >
        <label>
          Name
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. The Shattered Coast" />
        </label>
        <label>
          Description
          <TextArea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <fieldset className="world-for">
          <legend>
            What’s this world for? <Help topic="building" />
          </legend>
          <label className="check world-choice">
            <input type="radio" name="world-for" checked={game === false} onChange={() => setGame(false)} />
            <span>
              Just building it for now
              <br />
              <span className="muted small">Pages, maps and a timeline, with no game tools in the way. You can start a campaign in it any time.</span>
            </span>
          </label>
          <label className="check world-choice">
            <input type="radio" name="world-for" checked={game === true} onChange={() => setGame(true)} />
            <span>
              Running a game in it
              <br />
              <span className="muted small">Sets up your first campaign next: sessions, players, quests and the table tools.</span>
            </span>
          </label>
        </fieldset>
        <div className="new-world-export">
          <p className="muted small">
            Already keep your notes in Obsidian, Kanka, World Anvil or Foundry VTT? Start from an export and bring them in. <Help topic="importPages" />
          </p>
          <button type="button" className="small" disabled={!name.trim()} onClick={() => create(true)}>
            Start from an export…
          </button>
        </div>
        {game === undefined && <p className="muted small world-for-wait">Pick one of the two answers above to create the world.</p>}
        {/* Kept at the box's foot while it scrolls, so Create world is always in view on a phone (FIRSTRUN-2). */}
        <div className="row end new-world-foot">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={!name.trim() || game === undefined}>Create world</button>
        </div>
      </form>
    </Modal>
  )
}

/** A copy of the old sample world, The Shattered Coast (no longer offered; the first copies had no flag, only the name). It keeps its place on the shelf. */
const isSample = (w: World) => !!w.sample || w.name === 'The Shattered Coast (sample)'

/**
 * A ready-made world on the shelf: the full example or the small setting. It is only loaded the first time someone
 * opens it, and then stays on this device like any world (it syncs only if they switch sync on). `open` loads it
 * and goes there, telling `onStep` how far it has got.
 */
function ExampleBook({ name, blurb, help, open }: { name: string; blurb: string; help?: string; open: (onStep: (words: string) => void) => Promise<void> }) {
  const [loading, setLoading] = useState('')
  return (
    <button
      className="book book-example"
      disabled={!!loading}
      title={help}
      onPointerEnter={() => void loadHelpText()}
      onClick={async () => {
        setLoading('Opening…')
        try {
          await open(setLoading)
        } catch (err) {
          tellExampleFailed(err)
          setLoading('')
        }
      }}
    >
      <Logo className="book-sigil" on="book" />
      <b>{name}</b>
      <small role={loading ? 'status' : undefined}>{loading || blurb}</small>
    </button>
  )
}

/** A world on the shelf: a cloth-bound book in the world's colour, with its cover picture if it has one. */
/** What each example is, on its book before and after it is opened. */
const BLURB = {
  vael: 'The full example, with a Start here tour',
  sample: 'The small sample',
  meridew: 'A small setting · no game, just a world',
}

function WorldBook({ world: w, onOpen, blurb }: { world: World; onOpen: () => void; blurb?: string }) {
  const cover = useAssetUrl(w.coverId)
  const changed = useLastChanged(w)
  // A world with no game in it (no campaign yet, or its game tools hidden) names no game system (FIRSTRUN-31).
  const campaigns = useLiveQuery(() => db.campaigns.where({ worldId: w.id }).count(), [w.id])
  const title = useId()
  return (
    <div className="book-place">
      <button className={`book ${cover ? 'has-picture' : ''}`} title={w.name.length > 30 ? w.name : undefined} style={{ '--world': coverColor(worldColor(w)), '--cover': cover ? `url("${cover}")` : undefined } as CSSProperties} onClick={onOpen}>
        <Logo className="book-sigil" on="book" />
        <b id={title}>{w.name}</b>
        <small>
          {w.shared?.memberOf ? 'You’re a player' : w.shared ? 'Shared with you (read only)' : blurb ?? (w.example ? 'Example world' : isSample(w) ? 'Sample world' : campaigns === undefined ? ' ' : campaigns && !w.hideGame ? w.system : 'Worldbuilding')}
          {exampleUpdated(w) && ' · update in World settings'}
          {w.cloud?.enabled && ' · synced'}
        </small>
        {/* Made and last changed, so “Meridew” and “Meridew (2)” can be told apart (SAFETY-12). */}
        <small className="book-dates">{bookDates(w.createdAt, changed)}</small>
      </button>
      {/* (a world someone else runs is theirs to rename; leaving it is in World settings) */}
      {!w.shared && <BookMore world={w} describedBy={title} />}
    </div>
  )
}

/** The small ⋯ at a book's corner: rename, back up or delete the world without opening it. */
function BookMore({ world, describedBy }: { world: World; describedBy: string }) {
  const menu = useMenu()
  const [act, setAct] = useState<BookAct>()
  const pick = (a: BookAct) => {
    menu.setOpen(false)
    setAct(a)
  }
  const done = () => {
    setAct(undefined)
    // Back to the ⋯ it came from, if the book is still there.
    requestAnimationFrame(() => {
      const at = document.activeElement
      if (!at || at === document.body) menu.wrapProps.ref.current?.querySelector('button')?.focus()
    })
  }
  return (
    <span className="menu-wrap book-more" {...menu.wrapProps}>
      <button type="button" className="ghost" aria-label="More" aria-describedby={describedBy} title="Rename, back up or delete" {...menu.buttonProps}>
        <Ico as={DotsThreeOutline} />
      </button>
      {menu.open && (
        <span className="menu" {...menu.menuProps}>
          <button role="menuitem" onClick={() => pick('rename')}>
            <Ico as={PencilSimple} /> Rename…
          </button>
          <button role="menuitem" onClick={() => pick('backup')}>
            <Ico as={DownloadSimple} /> Back up…
          </button>
          <button role="menuitem" className="danger" onClick={() => pick('delete')}>
            <Ico as={Trash} /> Delete…
          </button>
        </span>
      )}
      {act && (
        <Suspense fallback={null}>
          <BookOptions world={world} act={act} onClose={done} />
        </Suspense>
      )}
    </span>
  )
}
