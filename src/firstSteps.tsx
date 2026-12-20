import { useState } from 'react'
import { Link, useNavigate, type NavigateFunction } from 'react-router-dom'
import { db, type Entity, type World } from './db'
import { Help } from './help'
import { noRoomFor } from './hooks'
import { pagePath, setPages, worldPath } from './paths'
import { outOfRoom, toast } from './undo'
import { EXAMPLES, exampleOf, loadExampleWorld, type ExampleKey } from './example/load'

/**
 * The first ten minutes: the way into the example worlds' hand-written guides (each has a "Start
 * Here" page: Vael Ardith's is the best tour of the app there is, Meridew's is the tour of the
 * worldbuilding tools), from a new world's Getting started and from an example's own Desk.
 */

/** An example world's guide that starts its tour (the page's name; on screen it's "the Start here tour"). */
export const GUIDE_START = 'Start Here'

/**
 * Says why an example world couldn't be opened, in the note at the bottom: offline (its pages are
 * only downloaded when it's first opened), no room left on the device, or whatever else went wrong.
 * `what` is "the example" or "the small sample".
 */
export function tellExampleFailed(err: unknown, what = 'the example') {
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false
  const fetching = err instanceof Error && /fetch|dynamically imported|importing a module|load failed|network/i.test(err.message)
  toast(
    outOfRoom(err)
      ? noRoomFor(what === 'the example' ? 'the example world' : what).message
      : offline
        ? `You’re offline, so ${what} can’t be fetched. Try again when you’re back online.`
        : fetching
          ? `${what === 'the example' ? 'The example' : 'The small sample'} couldn’t be fetched. Check your connection, then try again.`
          : `Couldn’t open ${what}: ${(err as Error)?.message ?? 'something went wrong'}`,
  )
}

/** A load of an example already on its way, so a second press (or a second button) waits for it instead of making a second copy. */
const loading: Partial<Record<ExampleKey, Promise<string>>> = {}

/**
 * Opens an example world at its Start Here guide (Vael Ardith unless `key` says Meridew), loading
 * it first if it isn't on this device (a copy already here is opened, never loaded twice). `onStep`
 * hears how far the load has got.
 */
export async function openExampleGuide(navigate: NavigateFunction, onStep?: (words: string) => void, asBuilder = false, key: ExampleKey = 'vael-ardith') {
  const existing = (await db.worlds.toArray()).find((w) => exampleOf(w) === key && !w.shared)
  let worldId = existing?.id
  if (!worldId) {
    loading[key] ??= loadExampleWorld(onStep, key).finally(() => delete loading[key])
    worldId = await loading[key]
  }
  // The world's page names first, so the address reads /p/start-here rather than a long id.
  const pages = await db.entities.where({ worldId }).toArray()
  setPages(worldId, pages)
  // For a worldbuilder: the same world with its campaign tucked away ("Show game tools" on its Desk brings it back), opened at the Desk.
  if (asBuilder) {
    await db.worlds.update(worldId, { hideGame: true })
    navigate(worldPath(worldId))
    return
  }
  const guide = pages.find((e) => e.name === GUIDE_START && !e.template)
  navigate(guide ? pagePath(worldId, guide.id) : worldPath(worldId))
}

/** Getting started's last step: a button that opens (or loads) the example at its guide (Meridew in a worldbuilding world). */
export function SeeTheExampleButton({ example = 'vael-ardith' }: { example?: ExampleKey }) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  return (
    <button
      className="small"
      disabled={busy}
      onClick={async () => {
        setBusy(true)
        try {
          await openExampleGuide(navigate, undefined, false, example)
        } catch (err) {
          tellExampleFailed(err)
          setBusy(false)
        }
      }}
    >
      {busy ? 'Opening…' : `Open ${EXAMPLES[example].name}`}
    </button>
  )
}

/** On an example world's Desk: one line pointing at its Start Here guide. */
export function ExampleStartHere({ world, entities }: { world: World; entities: Entity[] }) {
  const key = exampleOf(world)
  if (!key) return null
  const guide = entities.find((e) => e.name === GUIDE_START && !e.template)
  if (!guide) return null
  return (
    <p className="example-start-here">
      <strong>New here?</strong> <Link to={pagePath(world.id, guide.id)}>Start here</Link>:{' '}
      {key === 'meridew'
        ? `a short tour of ${EXAMPLES[key].name} and of the worldbuilding tools: the timeline, details and tables, and maps through time.`
        : 'a short tour of Vael Ardith and of the app, and how to run it tonight.'}{' '}
      <Help topic={key === 'meridew' ? 'settingStartHere' : 'exampleStartHere'} />
    </p>
  )
}
