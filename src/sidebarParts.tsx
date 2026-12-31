import { useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate } from 'react-router-dom'
import { BookmarkSimple, CaretDown, CaretRight, MapTrifold, PawPrint, PenNib, Plus, ShieldChevron, SlidersHorizontal, Stack, X } from '@phosphor-icons/react'
import { addBeastKind, BEAST, beastKind } from './beasts'
import { addFamilyKind, FAMILY, familyKind } from './families'
import { saveFailed, toast } from './undo'
import { createNextSession } from './sessions'
import { Logo } from './logo'
import { blankEntity, BUILDING_TYPES, db, fromTemplate, PICKER_TYPES, typeLabel, type Entity, type World } from './db'
import { useMenu } from './components'
import { Help, useTips } from './help'
import { Ico, TypeIcon } from './icons'
import { useCreatePage } from './NewPage'
import { useTemplates } from './hooks'
import { Link } from 'react-router-dom'
import type { NavFacts } from './nav'
import { pagePath, storyPath, worldPath } from './paths'
import { dropHeldPage, openNewPage } from './pendingPages'
import { keepPlaceInList } from './sidebarRail'

/**
 * The parts of the laptop's sidebar and top corner that came with the open sidebar (December 2026,
 * Brayden's picks 1a and 5a): New at the top of the sidebar, the GM's bookmarks under the areas, and
 * the world's name as a switcher between worlds and campaigns.
 */

/** "+ New" at the top of the sidebar: a page of any kind, or a map, a session or a story. */
export function SidebarNew({ world, facts }: { world: World; facts: NavFacts }) {
  const { HELP, BUILDING_HELP } = useTips()
  const create = useCreatePage(world)
  const navigate = useNavigate()
  const menu = useMenu()
  const templates = useTemplates(world.id)
  const w = worldPath(world.id)
  const go = (to: string) => {
    menu.setOpen(false)
    navigate(to)
  }
  const act = async (what: string, make: () => Promise<string>) => {
    menu.setOpen(false)
    try {
      navigate(await make())
    } catch (err) {
      saveFailed(what, err)
    }
  }
  return (
    <span className="menu-wrap sidebar-new" {...menu.wrapProps}>
      <button className="primary" {...menu.buttonProps} title={(facts.building && BUILDING_HELP.sidebarNew) || HELP.sidebarNew}>
        <Ico as={Plus} /> <span className="side-label">New</span> <Ico as={CaretDown} size=".9em" />
      </button>
      {menu.open && (
        <span className="menu" {...menu.menuProps}>
          {(facts.building ? BUILDING_TYPES : PICKER_TYPES).map((t) => (
            <KindLine key={t} templates={templates.filter((x) => x.type === t)} close={() => menu.setOpen(false)} create={(from) => create(t, undefined, from)}>
              <TypeIcon type={t} /> {typeLabel({ type: t }, world).one}
            </KindLine>
          ))}
          {world.customTypes?.map((c) => (
            <KindLine key={c.id} templates={templates.filter((x) => x.type === 'custom' && x.customType === c.id)} close={() => menu.setOpen(false)} create={(from) => create('custom', c.id, from)}>
              <TypeIcon type="custom" custom={c} /> {c.one}
            </KindLine>
          ))}
          <hr />
          {/* Each takes the step its own list's New takes (FRAME-10): Maps with “Draw a new map” open,
              the campaign's next session made and opened at Prepare, a story started in the writer. */}
          <button role="menuitem" onClick={() => go(`${w}/maps?new=draw`)}>
            <Ico as={MapTrifold} /> Map…
          </button>
          {!facts.building && (
            <button role="menuitem" onClick={() => (facts.campaignId ? void act('the new session', async () => `${w}/s/${(await createNextSession(world.id, facts.campaignId!)).id}?tab=prep`) : go(`${w}/session`))}>
              <Ico as={Stack} /> Session…
            </button>
          )}
          <button
            role="menuitem"
            onClick={() =>
              void act('the new story', async () => {
                const { createStory } = await import('./storyActions')
                const { story, first } = await createStory(world.id)
                return `${storyPath(world.id, story.id, first.id)}&new=1`
              })
            }
          >
            <Ico as={PenNib} /> Story…
          </button>
          <MoreKinds world={world} close={() => menu.setOpen(false)} go={go} />
        </span>
      )}
    </span>
  )
}

/**
 * One kind of page in New. With templates of its kind it opens, in the menu itself, the same choice
 * as the list's own “+ New … ▾”: Blank page or From template (WORLDBUILDING-5: New never used a
 * kind's template). With none it makes the page at once. The Desk's “New page” has the same lines.
 */
export function KindLine({ templates, close, create, children }: { templates: Entity[]; close: () => void; create: (from?: Entity) => void; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const make = (from?: Entity) => {
    close()
    create(from)
  }
  if (!templates.length)
    return (
      <button role="menuitem" onClick={() => make()}>
        {children}
      </button>
    )
  return (
    <>
      <button role="menuitem" aria-expanded={open} onClick={() => setOpen(!open)}>
        {children} <Ico as={open ? CaretDown : CaretRight} size=".8em" />
      </button>
      {open && (
        <span className="menu-more-kinds" ref={(el) => el?.scrollIntoView({ block: 'nearest' })}>
          <button role="menuitem" onClick={() => make()}>
            Blank page
          </button>
          {templates.map((t) => (
            <button key={t.id} role="menuitem" onClick={() => make(t)}>
              From template: {t.name}
            </button>
          ))}
        </span>
      )}
    </>
  )
}

/**
 * The foot of New (the owner's 8a): “More kinds of page…” opens, in the menu itself, the ready-made
 * kinds the world doesn't have yet (Beast, Family: the same one button as World settings › Kinds of
 * page, `addReadyKind`, with Undo) and “Make your own…”, which goes to Kinds of page. Opening it adds
 * nothing: only pressing Beast or Family does, and that opens a new page of it too (WORLDBUILDING-20). Folded again each time the menu opens. The Desk's
 * “New page” (a phone's New) has the same line.
 */
export function MoreKinds({ world, close, go }: { world: World; close: () => void; go: (to: string) => void }) {
  const { HELP } = useTips()
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  /** One step (WORLDBUILDING-20): the kind goes in and a new page of it opens to write in, from the template that came with it. */
  const add = async (ready: typeof BEAST, adding: () => ReturnType<typeof addBeastKind>, what: string) => {
    close()
    const { kind, added, undo } = await adding()
    const template = await db.entities.where({ worldId: world.id }).filter((e) => !!e.template && e.customType === kind.id).first()
    const page = template ? fromTemplate(template, `New ${kind.one}`) : { ...blankEntity(world.id, 'custom', `New ${kind.one}`), customType: kind.id }
    const from = `${window.location.pathname}${window.location.search}${window.location.hash}`
    openNewPage(navigate, page)
    if (added)
      toast(`Added ${ready.many}: ${what} This is your first one, and it’s in New from now on.`, async () => {
        await undo()
        // The page that was open to write in goes with its kind, unless it has been saved.
        if (window.location.href.includes(page.id) && !(await db.entities.get(page.id))) {
          dropHeldPage(page.id)
          navigate(from.replace(/^.*#(?=\/)/, ''), { replace: true })
        }
      })
  }
  return (
    <>
      <hr />
      <button role="menuitem" aria-expanded={open} title={HELP.moreKinds} onClick={() => setOpen(!open)}>
        <Ico as={open ? CaretDown : CaretRight} /> More kinds of page…
      </button>
      {open && (
        // Brought into view in the menu as it opens (FRAME-9: on a short window it opened below the menu's foot).
        <span className="menu-more-kinds" ref={(el) => el?.scrollIntoView({ block: 'nearest' })}>
          {!beastKind(world) && (
            <button role="menuitem" onClick={() => void add(BEAST, () => addBeastKind(world), 'a kind of page with its own sheet, a template and four tables to roll on.')}>
              <Ico as={PawPrint} /> {BEAST.one}
            </button>
          )}
          {!familyKind(world) && (
            <button role="menuitem" onClick={() => void add(FAMILY, () => addFamilyKind(world), 'a kind of page with its own sheet and a template. A family’s page can have a coat of arms.')}>
              <Ico as={ShieldChevron} /> {FAMILY.one}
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
  const setPages = (next: (now: string[]) => string[]) =>
    db.worlds
      .where('id')
      .equals(world.id)
      .modify((w) => {
        const g = { pages: [], rolls: [], ...w.gmScreen }
        g.pages = next(g.pages)
        w.gmScreen = g
        w.updatedAt = Date.now()
      })
  const unmark = async (id: string, name: string) => {
    let at = -1
    await setPages((now) => ((at = now.indexOf(id)), now.filter((x) => x !== id)))
    toast(`Took “${name}” off Bookmarks.`, () => setPages((now) => (now.includes(id) ? now : [...now.slice(0, Math.max(0, at)), id, ...now.slice(Math.max(0, at))])))
  }
  if (!pages.length) return null
  return (
    <nav className="sidebar-bookmarks" aria-label="Bookmarks">
      <h2>
        <Ico as={BookmarkSimple} /> Bookmarks <Help topic="sidebarBookmarks" keep />
      </h2>
      {pages.map((e) => (
        <div key={e!.id} className="sidebar-line">
          <Link to={pagePath(world.id, e!.id)}>
            <TypeIcon type={e!.type} /> <span>{e!.name}</span>
          </Link>
          {/* Taken off where it is seen (FRAME-14), with Undo putting it back in its place. */}
          <button type="button" className="ghost sidebar-line-off" aria-label={`Remove the bookmark to ${e!.name}`} title="Take it off Bookmarks" onClick={(ev) => (keepPlaceInList(ev), void unmark(e!.id, e!.name))}>
            <Ico as={X} size=".85em" />
          </button>
        </div>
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
  const { HELP } = useTips()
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
  const { HELP } = useTips()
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
        <Logo on="bar" />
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
