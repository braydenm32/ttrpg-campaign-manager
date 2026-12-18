import { useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate } from 'react-router-dom'
import { BookmarkSimple, CaretDown, CaretRight, MapTrifold, PenNib, Plus, SlidersHorizontal, Stack } from '@phosphor-icons/react'
import { addBeastKind, BEAST, beastKind } from './beasts'
import { addFamilyKind, FAMILY, familyKind } from './families'
import { toast } from './undo'
import logo from './assets/logo.svg'
import { BUILDING_TYPES, db, PICKER_TYPES, typeLabel, type World } from './db'
import { useMenu } from './components'
import { BUILDING_HELP, Help, HELP } from './help'
import { Ico, TypeIcon } from './icons'
import { useCreatePage } from './NewPage'
import { Link } from 'react-router-dom'
import type { NavFacts } from './nav'
import { pagePath, worldPath } from './paths'

/**
 * The parts of the laptop's sidebar and top corner that came with the open sidebar (December 2026,
 * Brayden's picks 1a and 5a): New at the top of the sidebar, the GM's bookmarks under the areas, and
 * the world's name as a switcher between worlds and campaigns.
 */

/** "+ New" at the top of the sidebar: a page of any kind, or a map, a session or a story. */
export function SidebarNew({ world, facts }: { world: World; facts: NavFacts }) {
  const create = useCreatePage(world)
  const navigate = useNavigate()
  const menu = useMenu()
  const w = worldPath(world.id)
  const go = (to: string) => {
    menu.setOpen(false)
    navigate(to)
  }
  return (
    <span className="menu-wrap sidebar-new" {...menu.wrapProps}>
      <button className="primary" {...menu.buttonProps} title={(facts.building && BUILDING_HELP.sidebarNew) || HELP.sidebarNew}>
        <Ico as={Plus} /> New <Ico as={CaretDown} size=".9em" />
      </button>
      {menu.open && (
        <span className="menu" {...menu.menuProps}>
          {(facts.building ? BUILDING_TYPES : PICKER_TYPES).map((t) => (
            <button key={t} role="menuitem" onClick={() => (menu.setOpen(false), create(t))}>
              <TypeIcon type={t} /> {typeLabel({ type: t }, world).one}
            </button>
          ))}
          {world.customTypes?.map((c) => (
            <button key={c.id} role="menuitem" onClick={() => (menu.setOpen(false), create('custom', c.id))}>
              <TypeIcon type="custom" custom={c} /> {c.one}
            </button>
          ))}
          <hr />
          <button role="menuitem" onClick={() => go(`${w}/maps`)}>
            <Ico as={MapTrifold} /> Map…
          </button>
          {!facts.building && (
            <button role="menuitem" onClick={() => go(facts.campaignId ? `${w}/c/${facts.campaignId}` : `${w}/session`)}>
              <Ico as={Stack} /> Session…
            </button>
          )}
          <button role="menuitem" onClick={() => go(`${w}/stories`)}>
            <Ico as={PenNib} /> Story…
          </button>
          <MoreKinds world={world} close={() => menu.setOpen(false)} go={go} />
        </span>
      )}
    </span>
  )
}

/**
 * The foot of New (the owner's 8a): “More kinds of page…” opens, in the menu itself, the ready-made
 * kinds the world doesn't have yet (Beast, Family: the same one button as World settings › Kinds of
 * page, `addReadyKind`, with Undo) and “Make your own…”, which goes to Kinds of page. Opening it adds
 * nothing: only pressing Beast or Family does. Folded again each time the menu opens. The Desk's
 * “New page” (a phone's New) has the same line.
 */
export function MoreKinds({ world, close, go }: { world: World; close: () => void; go: (to: string) => void }) {
  const [open, setOpen] = useState(false)
  const add = async (ready: typeof BEAST, adding: () => ReturnType<typeof addBeastKind>, what: string) => {
    close()
    const { added, undo } = await adding()
    if (added) toast(`Added ${ready.many}: ${what} It’s in New now.`, undo)
  }
  return (
    <>
      <hr />
      <button role="menuitem" aria-expanded={open} title={HELP.moreKinds} onClick={() => setOpen(!open)}>
        <Ico as={open ? CaretDown : CaretRight} /> More kinds of page…
      </button>
      {open && (
        <span className="menu-more-kinds">
          {!beastKind(world) && (
            <button role="menuitem" onClick={() => void add(BEAST, () => addBeastKind(world), 'a kind of page with its own sheet, a template and four tables to roll on.')}>
              {BEAST.icon} {BEAST.one}
            </button>
          )}
          {!familyKind(world) && (
            <button role="menuitem" onClick={() => void add(FAMILY, () => addFamilyKind(world), 'a kind of page with its own sheet and a template. A family’s page can have a coat of arms.')}>
              {FAMILY.icon} {FAMILY.one}
            </button>
          )}
          <button role="menuitem" onClick={() => go(`${worldPath(world.id)}/settings?tab=sheets&at=kinds`)}>
            <Ico as={SlidersHorizontal} /> Make your own…
          </button>
        </span>
      )}
    </>
  )
}

/** The pages the GM bookmarked (the Lectern's Bookmarks), under the areas so they're a click away while preparing too. */
export function SidebarBookmarks({ world }: { world: World }) {
  const ids = world.gmScreen?.pages ?? []
  const pages = useLiveQuery(async () => (ids.length ? (await db.entities.bulkGet(ids)).filter((e) => !!e) : []), [ids.join(',')]) ?? []
  if (!pages.length) return null
  return (
    <nav className="sidebar-bookmarks" aria-label="Bookmarks">
      <h2>
        <Ico as={BookmarkSimple} /> Bookmarks <Help topic="sidebarBookmarks" keep />
      </h2>
      {pages.map((e) => (
        <Link key={e!.id} to={pagePath(world.id, e!.id)}>
          <TypeIcon type={e!.type} /> <span>{e!.name}</span>
        </Link>
      ))}
    </nav>
  )
}

/** Whether a page is bookmarked, and a way to add or take it off (from the page's More menu). */
export function useBookmark(world: World | null | undefined, pageId: string) {
  const on = !!world?.gmScreen?.pages?.includes(pageId)
  const toggle = () =>
    world &&
    db.worlds
      .where('id')
      .equals(world.id)
      .modify((w) => {
        const g = { pages: [], rolls: [], ...w.gmScreen }
        g.pages = g.pages.includes(pageId) ? g.pages.filter((x) => x !== pageId) : [...g.pages, pageId]
        w.gmScreen = g
        w.updatedAt = Date.now()
      })
  return { on, toggle }
}

/** Bookmark a page (it shows in the laptop's sidebar and the Lectern's Bookmarks), or take it off. */
export function BookmarkButton({ world, pageId }: { world: World; pageId: string }) {
  const { on, toggle } = useBookmark(world, pageId)
  return (
    <button type="button" className="ghost" aria-pressed={on} title={HELP.sidebarBookmarks} onClick={() => void toggle()}>
      <Ico as={BookmarkSimple} weight={on ? 'fill' : 'regular'} /> {on ? 'Bookmarked' : 'Bookmark'}
    </button>
  )
}

/**
 * The world's name in the top corner. On a laptop it opens a short list: your other worlds, this
 * world's campaigns, and all your worlds; on a phone it goes to your worlds as before.
 */
export function WorldSwitcher({ world, facts, sub, deep }: { world: World; facts: NavFacts; sub: ReactNode; deep?: boolean }) {
  const navigate = useNavigate()
  const menu = useMenu()
  const worlds = useLiveQuery(() => db.worlds.orderBy('updatedAt').reverse().toArray(), []) ?? []
  const others = worlds.filter((x) => x.id !== world.id && !x.shared?.token).slice(0, 8)
  const go = (to: string) => {
    menu.setOpen(false)
    navigate(to)
  }
  return (
    <span className="menu-wrap world-switch" {...menu.wrapProps}>
      <button
        className={`world-tile ${deep ? 'deep' : ''}`}
        {...menu.buttonProps}
        onClick={() => {
          if (window.matchMedia('(max-width: 800px)').matches) navigate('/')
          else menu.setOpen(!menu.open)
        }}
        title={HELP.worldSwitch}
      >
        <img src={logo} alt="" />
        <span>
          <b>{world.name}</b>
          {sub}
        </span>
        <Ico as={CaretDown} size=".85em" className="icon not-phone world-caret" />
      </button>
      {menu.open && (
        <span className="menu world-menu" {...menu.menuProps}>
          {facts.viewer === 'gm' && (facts.campaigns?.length ?? 0) > 0 && (
            <>
              <span className="menu-head">Campaigns in {world.name}</span>
              {facts.campaigns!.map((c) => (
                <button key={c.id} role="menuitem" className={c.id === facts.campaignId ? 'on' : ''} onClick={() => go(`${worldPath(world.id)}/c/${c.id}`)}>
                  {c.name}
                </button>
              ))}
            </>
          )}
          {others.length > 0 && <span className="menu-head">Your other worlds</span>}
          {others.map((x) => (
            <button key={x.id} role="menuitem" onClick={() => go(worldPath(x.id))}>
              {x.name}
            </button>
          ))}
          <hr />
          <button role="menuitem" onClick={() => go('/')}>
            All your worlds…
          </button>
        </span>
      )}
    </span>
  )
}
