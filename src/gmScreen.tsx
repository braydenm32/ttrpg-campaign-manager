import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Archive, BookmarkSimple, PushPin, X } from '@phosphor-icons/react'
import { db, newId, type Entity, type GmScreen, type World } from './db'
import { AskWorld } from './ai/Archivist'
import type { MyRolls } from './diceRoller'
import { aiHidden } from './ai/hidden'
import { Help } from './help'
import { Ico, TypeIcon } from './icons'
import { LecternPanel } from './lecternPanel'
import { Markdown } from './Markdown'
import { PagePicker } from './PagePicker'
import { pagePath } from './paths'
import { TableRoller } from './tableRoller'
import { removeWithUndo } from './undo'

/**
 * Bookmarks (it was "the GM screen"): a panel at the Lectern with what the GM wants in reach every
 * session. Pages pinned for reference (house rules, a monster, a table) and a question for the
 * Archivist without leaving the table. Saved rolls live with the dice now, as "My rolls" (still kept
 * in `gmScreen.rolls`). It belongs to the world and is GM-only (never sent to players).
 */

const blank = (): GmScreen => ({ pages: [], rolls: [] })

function editScreen(worldId: string, fn: (g: GmScreen) => void) {
  return db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      const g = { ...blank(), ...w.gmScreen }
      fn(g)
      w.gmScreen = g
      w.updatedAt = Date.now()
    })
}

/** The GM's saved rolls ("My rolls" on the Lectern's dice), kept with the world so every GM device has them. */
export function useWorldRolls(world: World): MyRolls {
  return {
    list: world.gmScreen?.rolls ?? [],
    save: (name, expr) => editScreen(world.id, (g) => void g.rolls.push({ id: newId(), name, expr })),
    forget: (r) => editScreen(world.id, (g) => void (g.rolls = g.rolls.filter((x) => x.id !== r.id))),
    restore: (r) => editScreen(world.id, (g) => void (g.rolls.some((x) => x.id === r.id) || (g.rolls = [...g.rolls, r]))),
  }
}

type Tab = 'pinned' | 'ask'

export function BookmarksPanel({ world, entities }: { world: World; entities: Entity[] }) {
  const screen = { ...blank(), ...world.gmScreen }
  const [tab, setTab] = useState<Tab>('pinned')
  const sessions = useLiveQuery(() => db.sessions.where({ worldId: world.id }).toArray(), [world.id]) ?? []
  const ai = !aiHidden(world)
  return (
    <LecternPanel id="gmscreen" name="Bookmarks" keywords="gm screen pinned pages reference rules archivist ask question bookmarks" title={<><Ico as={BookmarkSimple} /> Bookmarks <Help topic="gmScreen" /></>}>
      {ai && (
        <div className="segmented small">
          <button className={tab === 'pinned' ? 'on' : ''} aria-pressed={tab === 'pinned'} onClick={() => setTab('pinned')}>
            <Ico as={PushPin} /> Pinned
          </button>
          <button className={tab === 'ask' ? 'on' : ''} aria-pressed={tab === 'ask'} onClick={() => setTab('ask')}>
            <Ico as={Archive} /> Ask
          </button>
        </div>
      )}
      {(tab === 'pinned' || !ai) && <Pinned world={world} entities={entities} ids={screen.pages} />}
      {tab === 'ask' && ai && <AskWorld world={world} entities={entities} sessions={sessions} />}
    </LecternPanel>
  )
}

function Pinned({ world, entities, ids }: { world: World; entities: Entity[]; ids: string[] }) {
  const pages = ids.map((id) => entities.find((e) => e.id === id)).filter((e): e is Entity => !!e)
  return (
    <div className="gm-screen-pinned">
      {pages.length === 0 && <p className="muted small">Pin pages you look up every session: house rules, a monster, the villain, a random table.</p>}
      {pages.map((e) => (
        <details key={e.id} className="gm-screen-page">
          <summary>
            <TypeIcon type={e.type} /> {e.name}
            <button
              className="ghost small"
              title="Unpin"
              aria-label={`Unpin ${e.name}`}
              onClick={(ev) => {
                ev.preventDefault()
                void removeWithUndo(
                  `${e.name} unpinned.`,
                  () => editScreen(world.id, (g) => void (g.pages = g.pages.filter((x) => x !== e.id))),
                  () => editScreen(world.id, (g) => void (g.pages.includes(e.id) || (g.pages = [...g.pages, e.id]))),
                )
              }}
            >
              <Ico as={X} />
            </button>
          </summary>
          {e.summary && <p className="muted small">{e.summary}</p>}
          {e.type === 'table' ? (
            <TableRoller tables={entities.filter((t) => t.type === 'table')} fixed={e} worldId={world.id} entities={entities} showSecrets />
          ) : (
            <>
              {e.fields.length > 0 && (
                <div className="small">
                  {e.fields.map((f, i) => (
                    <span key={i} className="field-chip">
                      <b>{f.key}</b> {f.value}
                    </span>
                  ))}
                </div>
              )}
              <Markdown text={e.body} entities={entities} worldId={world.id} showSecrets />
              {e.gmNotes && (
                <div className="secret small">
                  <Markdown text={e.gmNotes} entities={entities} worldId={world.id} showSecrets />
                </div>
              )}
            </>
          )}
          <Link className="small" to={pagePath(world.id, e.id)}>
            Open page
          </Link>
        </details>
      ))}
      <PagePicker
        entities={entities.filter((e) => !e.template && !ids.includes(e.id))}
        placeholder="+ Pin a page… (type a name)"
        onPick={(id) => id && void editScreen(world.id, (g) => void (g.pages = [...g.pages.filter((x) => x !== id), id]))}
      />
    </div>
  )
}
