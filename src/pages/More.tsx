import { DotsThreeOutline, Toolbox as ToolboxIcon } from '@phosphor-icons/react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useBin } from '../bin'
import { db, type World } from '../db'
import { Help, HelpTipsToggle, TipsSwitch } from '../help'
import { formatBytes, useTemplates, useWorld } from '../hooks'
import { Ico } from '../icons'
import { moreFor, PLAN_FIRST, type NavTab } from '../nav'
import { onPhone } from '../onPhone'
import { hrefFor, worldPath } from '../paths'
import { SettingsLink, ShellFoot, SyncBadge, useFrameContext, ViewingAs } from '../Sidebar'
import { matches } from '../finder'
import { useKeepScroll } from '../jump'
import { isNew, StarButton, toolMatches, useToolStars } from '../toolbox'
import { screenCards, toolEntries, type ScreenCard, type ToolEntry } from '../toolScreens'
import { markToolboxSeen } from '../toolboxSeen'
import '../more.css'

/**
 * The More page. For the GM it is the Toolbox (December 2026): every tool in the app, those with a
 * screen of their own (the More groups) and those inside another screen (TOOLS in src/nav.ts, each
 * with where it is), on one card per screen (3c), a box that narrows them, and stars that keep a
 * tool in the sidebar (src/toolbox.tsx). A reader of a public link gets what isn't on a tab of its own; a
 * player has no such page. It only lists what the viewer can open (moreFor). On a phone it also carries what the sidebar's foot has on a
 * computer: World settings, sync and the GM / Player switch (at the top for the GM, 4a; at the foot
 * otherwise); the phone's bar still calls it More.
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
  if (gm && !world.shared) return <Toolbox world={world} counts={counts} />
  const groups = moreFor(frame.facts)
  // A player's things are all where they look for them (18h), so there is no empty page to open (the owner's
  // question 29): an old address to it goes to the world's first screen. A reader has one only while it holds something.
  if (!gm && !groups.length) return frame.ready ? <Navigate to={worldPath(world.id)} replace /> : null
  return (
    <div className="page more-page more-screen">
      <header className="page-header">
        <div>
          <h1>
            <Ico as={DotsThreeOutline} /> More <Help topic="more" />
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

/**
 * The GM's Toolbox: every tool, a box to narrow them, and a star on each. Since the owner's 3c and
 * 4a (18 December 2026): the starred few, then one card per screen with the tools inside it as small
 * links (“Every screen”), then the screens with nothing inside them as plain tiles (“On their own”).
 * A phone has World settings, Viewing as and Tips in one row at the top.
 */
function Toolbox({ world, counts }: { world: World; counts: Record<string, string | undefined> }) {
  const frame = useFrameContext()!
  const [query, setQuery] = useState('')
  const { stars, toggle } = useToolStars(world)
  // Back from a tool lands where the Toolbox was left, as the lists do (FRAME-13).
  useKeepScroll(frame.ready)
  const all = toolEntries(frame.facts)
  const q = query.trim()
  const fits = (e: ToolEntry) => !q || toolMatches(e, q)
  const starred = q ? [] : stars.map((k) => all.find((e) => e.key === k)).filter((e): e is ToolEntry => !!e?.to && !e.planFirst)
  const { cards, alone } = screenCards(frame.facts, all)
  // While typing: a card shows if it or a tool on it fits, with only the tools that fit.
  const shownCards = cards
    .map((c) => ({ ...c, tools: c.tools.filter(fits) }))
    .filter((c) => c.tools.length || !q || (c.entry ? fits(c.entry) : matches(q, c.label, c.blurb ?? '')))
  const shownAlone = alone.filter(fits)
  const phone = onPhone()
  const star = (e: ToolEntry) => <StarButton label={e.item.label} on={stars.includes(e.key)} onClick={() => void toggle(e.key)} />
  const tile = (e: ToolEntry) => (
    <li key={e.key} className={`tool-li ${e.to ? '' : 'more-wide'}`}>
      <MoreItem item={e.item} to={e.to} count={counts[e.item.id] && !e.where ? counts[e.item.id] : undefined} where={e.where} wherePhone={e.wherePhone} planFirst={e.planFirst} fresh={isNew(e.key)} />
      {e.to && !e.planFirst && star(e)}
    </li>
  )
  // A tool inside a screen: a small link with its own star; where exactly it is shows when pointed at.
  // On the Worldbuilding kit a screen of its own is a link too (24a), with its count and its line when pointed at.
  const link = (e: ToolEntry, away = false) => (
    <li key={e.key} className="toolbox-link">
      <ToolLink item={e.item} to={e.to!} data-id={e.item.id} title={e.where ? `In ${(phone && e.wherePhone) || e.where}` : e.item.blurb}>
        {(away && e.starLabel) || e.item.label}
        {isNew(e.key) && <span className="tool-new">New</span>}
        {e.planFirst && <span className="sr-only"> ({PLAN_FIRST})</span>}
      </ToolLink>
      {/* A screen the Worldbuilding kit holds keeps its count (the GM's own tables on Generators). */}
      {!e.where && counts[e.item.id] && <span className="more-count">{counts[e.item.id]}</span>}
      {!e.planFirst && star(e)}
    </li>
  )
  const card = (c: ScreenCard) => {
    const count = c.entry && counts[c.entry.item.id]
    return (
      <li key={c.id} className="toolbox-card" data-screen={c.id}>
        <div className="toolbox-card-head">
          <Ico as={c.icon} size="1.3em" />
          <b>
            {c.label}
            {c.entry && isNew(c.entry.key) && <span className="tool-new">New</span>}
          </b>
          {count && <span className="more-count">{count}</span>}
          {c.to && (
            <ToolLink item={{ external: c.external }} to={c.to} className="button small toolbox-open" data-id={c.entry?.item.id} aria-label={c.open === 'Open' ? `Open ${c.label}` : undefined}>
              {c.open}
            </ToolLink>
          )}
          {c.entry?.to && star(c.entry)}
          {c.blurb && <small className="muted">{c.blurb}</small>}
        </div>
        {/* Before the first session: these tools go where one is planned, and the card says so once. */}
        {c.tools.some((e) => e.planFirst) && <p className="tool-plan-first small">{PLAN_FIRST}: these open where one is planned.</p>}
        {c.tools.length > 0 && <ul className="toolbox-links">{c.tools.map((e) => link(e))}</ul>}
      </li>
    )
  }
  return (
    <div className="page more-page more-screen toolbox-page">
      <header className="page-header">
        <div>
          <h1>
            <span className="not-phone">
              <Ico as={ToolboxIcon} /> Toolbox
            </span>
            <span className="phone-only">
              <Ico as={DotsThreeOutline} /> More
            </span>{' '}
            <Help topic="more" />
          </h1>
          <p className="lead">
            Every tool in the app, and where it lives.<span className="not-phone"> Star the ones you use most: they stay in the sidebar.</span>
          </p>
        </div>
      </header>
      {/* A phone has no sidebar: what its foot holds on a computer comes first here (4a). */}
      <div className="phone-only toolbox-top">
        <div className="toolbox-top-row">
          <SettingsLink world={world} className="button toolbox-top-settings" />
          <ViewingAs world={world} />
          <TipsSwitch />
        </div>
        {world.cloud?.enabled && <SyncBadge world={world} building={!!frame.facts.building} />}
      </div>
      <input type="search" className="toolbox-find" placeholder="Find a tool…" aria-label="Find a tool" value={query} onChange={(ev) => setQuery(ev.target.value)} />
      {starred.length > 0 && (
        <section className="more-group toolbox-starred">
          <h2>Starred</h2>
          {/* One row of small links, as the cards' tools are, each with its own star (FRAME-15). */}
          <ul className="toolbox-links">{starred.map((e) => link(e, true))}</ul>
        </section>
      )}
      {shownCards.length > 0 && (
        <section className="more-group toolbox-screens">
          <h2>Every screen</h2>
          <p className="muted small">Open a screen, or go straight to a tool inside it.</p>
          <ul className="toolbox-cards">{shownCards.map(card)}</ul>
        </section>
      )}
      {shownAlone.length > 0 && (
        <section className="more-group toolbox-alone">
          <h2>On their own</h2>
          <p className="muted small">Screens with nothing more inside.</p>
          <ul className="more-list">{shownAlone.map(tile)}</ul>
        </section>
      )}
      {!shownCards.length && !shownAlone.length && <p className="muted">No tool matches “{query}”. Search ({phone ? 'the magnifier at the top' : 'Ctrl+K'}) looks through pages and settings too.</p>}
    </div>
  )
}

/** A link in the Toolbox: inside the app, or a new tab for a screen of its own (the table and master screens). */
function ToolLink({ item, to, children, ...rest }: { item: Pick<NavTab, 'external'>; to: string; children: React.ReactNode; className?: string; title?: string; 'data-id'?: string; 'aria-label'?: string }) {
  if (item.external)
    return (
      <a href={hrefFor(to)} target="_blank" rel="noopener" {...rest}>
        {children}
      </a>
    )
  return (
    <Link to={to} {...rest}>
      {children}
    </Link>
  )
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
