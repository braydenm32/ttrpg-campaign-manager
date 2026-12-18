import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useBin } from '../bin'
import { db, type World } from '../db'
import { Help, HelpTipsToggle } from '../help'
import { formatBytes, useTemplates, useWorld } from '../hooks'
import { Ico } from '../icons'
import { blurbFor, MORE_GROUPS, moreFor, PLAN_FIRST, type NavFacts, type NavTab } from '../nav'
import { hrefFor } from '../paths'
import { ShellFoot, useFrameContext } from '../Sidebar'
import { isNew, StarButton, toolEntries, toolMatches, useToolStars, type ToolEntry } from '../toolbox'
import { markToolboxSeen } from '../toolboxSeen'
import '../more.css'

/**
 * The More page. For the GM it is the Toolbox (December 2026): every tool in the app, those with a
 * screen of their own (the More groups) and those inside another screen (TOOLS in src/nav.ts, each
 * with where it is), a box that narrows the list, and stars that keep a tool in the sidebar
 * (src/toolbox.tsx). Players get what isn't on a tab of their own. It only lists what the viewer
 * can open (moreFor). On a phone it also carries what the sidebar's foot has on a computer: World
 * settings, sync and the GM / Player switch; the phone's bar still calls it More.
 */
export default function More() {
  const { worldId, world } = useWorld()
  const frame = useFrameContext()
  const gm = frame?.facts.viewer === 'gm'
  const counts = useCounts(worldId, gm)
  // Getting started's last step ticks once a GM has opened this page in the world, however they got
  // here: the owner's Toolbox and a co-GM's plain More alike.
  useEffect(() => {
    if (gm && worldId) markToolboxSeen(worldId)
  }, [gm, worldId])
  if (!world || !frame) return null
  if (frame.facts.handouts) counts.handouts = `${frame.facts.handouts}`
  const foot = (
    <>
      {/* Phones have no Tips switch in the top bar: this is where a player who hid the tips gets them back. */}
      <div className="phone-only more-tips">
        <HelpTipsToggle />
      </div>
      <ShellFoot world={world} className="phone-only more-foot" />
    </>
  )
  if (gm && !world.shared) return <Toolbox world={world} counts={counts} foot={foot} />
  const groups = moreFor(frame.facts)
  return (
    <div className="page more-page more-screen">
      <header className="page-header">
        <div>
          <h1>
            More <Help topic="more" />
          </h1>
          <p className="lead">{gm ? 'Tools and settings you need now and then.' : 'Everything else you can open.'}</p>
        </div>
      </header>
      {groups.map((g) => (
        <section key={g.id} className="more-group">
          <h2>{g.label}</h2>
          <p className="muted small">{g.blurb}</p>
          <ul className="more-list">
            {g.items.map((t) => (
              <li key={t.id} className={t.to(frame.facts) ? undefined : 'more-wide'}>
                <MoreItem item={t} to={t.to(frame.facts)} count={counts[t.id]} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {foot}
    </div>
  )
}

/** The GM's Toolbox: every tool, a box to narrow them, and a star on each. */
function Toolbox({ world, counts, foot }: { world: World; counts: Record<string, string | undefined>; foot: React.ReactNode }) {
  const frame = useFrameContext()!
  const [query, setQuery] = useState('')
  const { stars, toggle } = useToolStars(world)
  const all = toolEntries(frame.facts)
  const shown = query.trim() ? all.filter((e) => toolMatches(e, query)) : all
  const starred = query.trim() ? [] : stars.map((k) => all.find((e) => e.key === k)).filter((e): e is ToolEntry => !!e?.to && !e.planFirst)
  const groups: { label: string; blurb?: string; items: ToolEntry[] }[] = []
  for (const e of shown) {
    const g = groups.find((x) => x.label === e.group) ?? (groups.push({ label: e.group, blurb: blurbOf(e, frame.facts), items: [] }), groups[groups.length - 1])
    g.items.push(e)
  }
  const inside = groups.findIndex((g) => g.items[0]?.where)
  const card = (e: ToolEntry) => (
    <li key={e.key} className={`tool-li ${e.to ? '' : 'more-wide'}`}>
      <MoreItem item={e.item} to={e.to} count={counts[e.item.id] && !e.where ? counts[e.item.id] : undefined} where={e.where} wherePhone={e.wherePhone} planFirst={e.planFirst} fresh={isNew(e.key)} />
      {e.to && !e.planFirst && <StarButton label={e.item.label} on={stars.includes(e.key)} onClick={() => void toggle(e.key)} />}
    </li>
  )
  return (
    <div className="page more-page more-screen toolbox-page">
      <header className="page-header">
        <div>
          <h1>
            <span className="not-phone">Toolbox</span>
            <span className="phone-only">More</span> <Help topic="more" />
          </h1>
          <p className="lead">
            Every tool in the app, and where it lives.<span className="not-phone"> Star the ones you use most: they stay in the sidebar.</span>
          </p>
        </div>
      </header>
      <input type="search" className="toolbox-find" placeholder="Find a tool…" aria-label="Find a tool" value={query} onChange={(ev) => setQuery(ev.target.value)} />
      {starred.length > 0 && (
        <section className="more-group toolbox-starred">
          <h2>Starred</h2>
          <ul className="more-list">{starred.map(card)}</ul>
        </section>
      )}
      {groups.map((g, i) => (
        <section key={g.label} className="more-group">
          {i === inside && <p className="toolbox-inside muted small">Inside other screens: each button takes you to the screen that holds it.</p>}
          <h2>{g.label}</h2>
          {g.blurb && <p className="muted small">{g.blurb}</p>}
          <ul className="more-list">{g.items.map(card)}</ul>
        </section>
      ))}
      {!shown.length && <p className="muted">No tool matches “{query}”. Search (Ctrl+K) looks through pages and settings too.</p>}
      {foot}
    </div>
  )
}

/** A More group's own line, for the groups that come from MORE_GROUPS. */
function blurbOf(e: ToolEntry, f: NavFacts) {
  if (e.where) return undefined
  const g = MORE_GROUPS.find((x) => x.label === e.group)
  return g && blurbFor(g, f)
}

/** The GM's counts beside More items: boards, files and their size, sounds, tables, templates and the bin. */
function useCounts(worldId: string, gm: boolean): Record<string, string | undefined> {
  const facts = useLiveQuery(async () => {
    if (!gm) return
    const [boards, assets, sounds, tables] = await Promise.all([
      db.boards.where({ worldId }).count(),
      db.assets.where({ worldId }).toArray(),
      db.sounds.where({ worldId }).count(),
      db.entities
        .where({ worldId })
        .filter((e) => e.type === 'table' && !e.template)
        .count(),
    ])
    return { boards, files: assets.length, bytes: assets.reduce((n, a) => n + (a.size ?? 0), 0), sounds, tables }
  }, [worldId, gm])
  const templates = useTemplates(worldId).length
  const bin = useBin(worldId).length
  if (!gm || !facts) return {}
  const n = (x: number) => (x ? `${x}` : undefined)
  return {
    sounds: n(facts.sounds),
    generators: n(facts.tables),
    boards: n(facts.boards),
    assets: facts.files ? `${facts.files} · ${formatBytes(facts.bytes)}` : undefined,
    templates: n(templates),
    deleted: n(bin),
  }
}

function MoreItem({ item, to, count, where, wherePhone, planFirst, fresh }: { item: NavTab; to?: string; count?: string; where?: string; wherePhone?: string; planFirst?: boolean; fresh?: boolean }) {
  // Print has no address of its own: it's a button on every page and session, so this is a note, not a button.
  if (!to)
    return (
      <p className="more-note">
        <Ico as={item.icon} /> <span>{item.blurb}</span>
      </p>
    )
  const body = (
    <>
      <Ico as={item.icon} size="1.3em" />
      <span className="more-text">
        <b>
          {item.label}
          {fresh && <span className="tool-new">New</span>}
        </b>
        {/* A tool that needs a session, before the world has one: the tile goes to where one is planned, and says so. */}
        {planFirst && <small className="tool-plan-first">{PLAN_FIRST}</small>}
        {where ? (
          <small className="muted">
            In{' '}
            {wherePhone ? (
              // A map's tools: a laptop's buttons, a phone's “All tools”.
              <>
                <span className="not-phone">{where}</span>
                <span className="phone-only">{wherePhone}</span>
              </>
            ) : (
              where
            )}
          </small>
        ) : (
          item.blurb && <small className="muted">{item.blurb}</small>
        )}
      </span>
      {count && <span className="more-count">{count}</span>}
    </>
  )
  if (item.external)
    return (
      <a className="more-item" data-id={item.id} href={hrefFor(to)} target="_blank" rel="noopener">
        {body}
      </a>
    )
  return (
    <Link className="more-item" data-id={item.id} to={to}>
      {body}
    </Link>
  )
}
