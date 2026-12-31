import { ArmsPicture } from '../arms/ArmsPicture'
import { armsBearers } from '../arms/bearer'
import { worldLook } from '../arms/look'
import { CircleHalf, List } from '@phosphor-icons/react'
import { Fragment, type CSSProperties, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Words } from '../building'
import { formatDate } from '../calendar'
import { ENTITY_TYPES, LIFE_STATUS, readerLabel, type Campaign, type CustomType, type Entity, type EntityType, type Pin, type Session, type World, type WorldMap } from '../db'
import { isTicked } from '../details'
import { dressLink, isDressKey } from '../fashion'
import { TypeIcon } from '../icons'
import { linkWordsOnly } from '../links'
import { layerOf, layersOf, NO_LAYER } from '../mapLayerList'
import { haloOf, isRealm, lineDash, lineLook, linePath, lineWeight, realmNameSpot, realmPath, realmWeight, safeColour } from '../mapLineKinds'
import { pinCentre } from '../mapKey'
import { ownPictures } from '../mapPictures'
import { agesOf, cleanWhen, dayText, endOf, nowDay, shapeAt, stagesOf, startOf } from '../mapTime'
import { renderMarkdown } from '../Markdown'
import { above, isPartOf, isPlace } from '../nesting'
import { slugify } from '../paths'
import { notesFromPlay, planNotes } from '../sessions'
import { spanWords, STATUS_WORD, summaryFacts } from '../campaignSummary'
import { cleanSheet, detailsUnderHeadings, sheetFor, sheetKindOf } from '../sheetSetup'
import { chaptersOf, chapterTitle, countWords, inBook, isPart, isStory, onlyChapters, partLabel, placesOf, wordsLabel } from '../story'
import { nameOrder } from '../text'
import { ageOfDate, buildLine, inTimeOrder, ticks, uOf, whenOf, type Era } from '../timelineScale'
import { startPage } from '../startHere'
import type { WorldRows } from './publicCopy'

/**
 * The world as a small wiki in one piece of HTML (src/export/oneFile.ts wraps it into a file):
 * a front page, a list for each kind of page, every page, the timeline (as a line and as a list),
 * the maps with their pins, layers and past, the world's stories, and the campaign's sessions. It draws exactly the rows it is given and nothing else, so what a
 * public file holds is decided in one place, before this (src/export/publicCopy.ts). `whole` is
 * the owner's own copy: the rows are the whole world, and private pages, notes and passages are
 * drawn too, each marked.
 *
 * Pictures are written as src="asset:<id>@<size>" and filled in afterwards; `pictures` lists the ones asked for.
 */

export interface WikiOptions {
  rows: WorldRows
  /** The owner's own copy, secrets and all. */
  whole: boolean
  words: Words
  /** Whether a picture from the world's files may go in (its id). */
  canEmbed: (assetId: string) => boolean
  /** Whether a map's own picture writes this name where these readers can read it. */
  writes?: (mapId: string, name: string) => boolean
  /** When it was made, in words. */
  madeOn: string
}

export interface Wiki {
  /** What goes inside <body>, before the script. */
  body: string
  title: string
  /** The pictures the page asks for, by the key in their src ("<asset id>@<longest side>"). */
  pictures: Map<string, { id: string; max: number }>
  counts: { pages: number; maps: number; sessions: number }
}

interface Kind {
  key: string
  slug: string
  one: string
  many: string
  type: EntityType
  custom?: CustomType
  pages: Entity[]
}

const PORTRAIT = 900
const INLINE = 1600
const MAP = 4096
const COVER = 2000
const THUMB = 480
/** How wide the timeline's line is before any zoom, in rem (the file's own stylesheet says the same). */
const LINE_REM = 60
const pct = (u: number) => `${Math.round(u * 100000) / 1000}%`

/** Names for the addresses inside the file ("#p-cinderford"): oldest first plain, a repeat gets -2, -3… */
function slugs<T extends { id: string; createdAt: number }>(items: T[], name: (x: T) => string) {
  const used = new Set<string>()
  const out = new Map<string, string>()
  for (const x of [...items].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))) {
    const base = slugify(name(x))
    let slug = base
    for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`
    used.add(slug)
    out.set(x.id, slug)
  }
  return out
}

const kindKey = (e: Pick<Entity, 'type' | 'customType'>, world: World) =>
  e.type === 'custom' && world.customTypes?.some((c) => c.id === e.customType) ? `custom:${e.customType}` : e.type

const QUEST: Record<string, string> = { open: 'Hook', active: 'In play', done: 'Done', failed: 'Failed', dropped: 'Dropped' }
const LINE_WORD: Record<string, string> = { road: 'Road', trail: 'Trail', river: 'River', border: 'Border', route: 'Route', wall: 'Wall' }

/**
 * Lets the browser draw and answer taps between two pages, once it has been busy a while (SPEED-6: a
 * big world froze the app until the file was done). A message, not a timer: a tab behind another one
 * is only given a timer's turn once a second.
 */
function breather() {
  let last = performance.now()
  return async () => {
    if (performance.now() - last < 40) return
    await new Promise<void>((go) => {
      const { port1, port2 } = new MessageChannel()
      port1.onmessage = () => {
        port1.close()
        go()
      }
      port2.postMessage(0)
    })
    last = performance.now()
  }
}

export async function buildWiki({ rows, whole, words, canEmbed, writes, madeOn }: WikiOptions): Promise<Wiki> {
  const breathe = breather()
  const { world } = rows
  const pages = [...rows.entities].sort((a, b) => nameOrder.compare(a.name, b.name))
  const byId = new Map(pages.map((e) => [e.id, e]))
  // Whose arms each page shows: its own, or for a person with none their family's or faction's. The rows are already only what this copy's readers get.
  const bearer = armsBearers(pages, world, false)
  const pageSlug = slugs(pages, (e) => e.name)
  const mapSlug = slugs(rows.maps, (m) => m.name)
  const pictures = new Map<string, { id: string; max: number }>()
  /** The address of a picture in the file at a size, when it may go in. */
  const picture = (id: string | undefined, max: number) => {
    if (!id || !canEmbed(id)) return undefined
    pictures.set(`${id}@${max}`, { id, max })
    return `asset:${id}@${max}`
  }

  // ---------- kinds of page ----------
  const kinds: Kind[] = []
  const order = [...ENTITY_TYPES.filter((t) => t !== 'custom'), ...(world.customTypes ?? []).map((c) => `custom:${c.id}`), 'custom']
  const usedSlugs = new Set(['home', 'timeline', 'maps', 'sessions', 'search', 'stories'])
  for (const key of order) {
    const list = pages.filter((e) => kindKey(e, world) === key)
    if (!list.length) continue
    const custom = key.startsWith('custom:') ? world.customTypes?.find((c) => `custom:${c.id}` === key) : undefined
    // The public copy names kinds as its readers do in the app: a quest is a Lead (FIRSTRUN-24).
    const label = readerLabel(list[0], world, whole)
    let slug = slugify(label.many)
    for (let n = 2; usedSlugs.has(slug); n++) slug = `${slugify(label.many)}-${n}`
    usedSlugs.add(slug)
    kinds.push({ key, slug, one: label.one, many: label.many, type: list[0].type, custom, pages: list })
  }
  const kindOf = (e: Entity) => kinds.find((k) => k.key === kindKey(e, world))!

  // ---------- text ----------
  const linksFrom = new Map<string, Set<string>>()
  /** Markdown as the file shows it: links go to pages in the file, rolls are plain words, pictures are filled in later. */
  const prose = (text: string | undefined, from?: string, playerWritten = false): string => {
    if (!text?.trim()) return ''
    const html = renderMarkdown(text, { entities: pages, worldId: world.id, showSecrets: whole, gmView: false, viewer: new Set(), playerWritten, allHeadings: true })
    const t = document.createElement('template')
    t.innerHTML = html
    const root = t.content
    const plain = (el: Element, cls: string, words = el.textContent ?? '') => {
      const span = document.createElement('span')
      span.className = cls
      span.textContent = words
      el.replaceWith(span)
    }
    for (const a of root.querySelectorAll('a.wikilink')) {
      const id = a.getAttribute('data-id') ?? ''
      const slug = pageSlug.get(id)
      if (!slug) {
        plain(a, 'wikilink missing')
        continue
      }
      a.setAttribute('href', `#p-${slug}`)
      a.removeAttribute('data-id')
      a.removeAttribute('data-internal')
      if (from && id !== from) {
        if (!linksFrom.has(id)) linksFrom.set(id, new Set())
        linksFrom.get(id)!.add(from)
      }
    }
    for (const s of root.querySelectorAll('.wikilink.missing')) {
      s.removeAttribute('data-missing')
      s.removeAttribute('title')
    }
    // Nothing rolls in a file: a roll is its words, and a roll on a table is a link to that table.
    for (const w of root.querySelectorAll('.inline-roll-wrap')) {
      const b = w.querySelector('button')
      const table = pageSlug.get(b?.getAttribute('data-table') ?? '')
      if (table) {
        const a = document.createElement('a')
        a.className = 'wikilink'
        a.setAttribute('href', `#p-${table}`)
        a.textContent = (b?.textContent ?? '').replace(/^🎲\s*/, '')
        w.replaceWith(a)
      } else plain(w, 'roll', (b?.textContent ?? '').replace(/^🎲\s*/, ''))
    }
    for (const img of root.querySelectorAll('img')) {
      const id = img.getAttribute('data-asset')
      if (id !== null) {
        const src = picture(id, INLINE)
        if (!src) {
          img.remove()
          continue
        }
        img.removeAttribute('data-asset')
        img.setAttribute('src', src)
      } else if (!/^(https?:|data:image\/)/i.test(img.getAttribute('src') ?? '')) {
        img.remove()
        continue
      } else img.setAttribute('referrerpolicy', 'no-referrer')
      img.setAttribute('loading', 'lazy')
    }
    for (const a of root.querySelectorAll('a[href]:not(.wikilink)')) {
      const href = a.getAttribute('href') ?? ''
      if (/^(https?:|mailto:)/i.test(href)) {
        a.setAttribute('target', '_blank')
        a.setAttribute('rel', 'noopener noreferrer')
      } else if (!href.startsWith('#')) a.replaceWith(...a.childNodes)
    }
    // A secret passage says what it is in words (only the owner's own copy has any).
    for (const box of root.querySelectorAll('.secret')) {
      const label = document.createElement('span')
      label.className = 'secret-label'
      const who = box.getAttribute('data-for')
      label.textContent = who ? `Only for ${who}` : box.classList.contains('for-you') ? 'Just for one player' : words.hidden
      box.removeAttribute('data-for')
      box.prepend(label)
    }
    return t.innerHTML
  }
  const Prose = ({ text, from, playerWritten }: { text: string | undefined; from?: string; playerWritten?: boolean }) => {
    const html = prose(text, from, playerWritten)
    return html ? <div className="prose" dangerouslySetInnerHTML={{ __html: html }} /> : null
  }
  /** One line of plain words (a summary, a detail): a [[link]] reads as its words. */
  const line = (t: string | undefined) => linkWordsOnly(t ?? '')
  const PageLink = ({ id, children }: { id: string | undefined; children?: ReactNode }) => {
    const e = id ? byId.get(id) : undefined
    if (!e) return <>{children}</>
    return <a href={`#p-${pageSlug.get(e.id)}`}>{children ?? e.name}</a>
  }
  // A page's details sit under its sheet's headings: the owner's whole sheet in their own copy, else what players get.
  const sheetSystem = (rows.campaigns.length === 1 ? rows.campaigns[0].system?.trim() : '') || world.system
  const sheetOf = (e: Entity) => (whole ? sheetFor(world, sheetKindOf(e), sheetSystem) : cleanSheet(world.playerSheets?.[sheetKindOf(e)]))
  const Private = ({ show, what }: { show: boolean; what?: string }) => (whole && show ? <span className="private-mark">{what ?? words.hidden}</span> : null)

  // Every page's text is made first, so each page can say which pages mention it.
  const bodies = new Map<string, { body: string; player: string; notes: string }>()
  for (const e of pages) {
    bodies.set(e.id, { body: prose(e.body, e.id), player: prose(e.playerBody, e.id, true), notes: whole ? prose(e.gmNotes, e.id) : '' })
    await breathe()
  }
  const inside = new Map<string, Entity[]>()
  const carried = new Map<string, Entity[]>()
  const related = new Map<string, { from: Entity; kind: string; note?: string; known?: boolean }[]>()
  for (const e of pages) {
    if (e.parentId && byId.has(e.parentId)) inside.set(e.parentId, [...(inside.get(e.parentId) ?? []), e])
    if (e.heldBy && byId.has(e.heldBy)) carried.set(e.heldBy, [...(carried.get(e.heldBy) ?? []), e])
    for (const r of e.relations ?? []) if (byId.has(r.to)) related.set(r.to, [...(related.get(r.to) ?? []), { from: e, kind: r.kind, note: r.note, known: r.known }])
  }
  // Which maps each page is pinned on, found once (SPEED-6: looking through every pin for every page and map was most of the wait).
  const pinnedOn = new Map<string, Set<string>>()
  for (const p of rows.pins) if (p.entityId) pinnedOn.set(p.entityId, (pinnedOn.get(p.entityId) ?? new Set()).add(p.mapId))
  // (an earlier picture of the map travels as a pin, and is never one of its pins: src/mapPictures.ts)
  const pinsOf = (mapId: string) => rows.pins.filter((p) => p.mapId === mapId && !p.picture)
  const sessions = [...rows.sessions].sort((a, b) => a.number - b.number || a.createdAt - b.createdAt)
  const sessionAnchor = (s: Session) => `s-${rows.campaigns.findIndex((c) => c.id === s.campaignId) + 1}-${s.number}`
  const showStory = !world.hideGame && rows.campaigns.length > 0 && (sessions.length > 0 || rows.campaigns.some((c) => c.storySoFar?.trim()))

  // ---------- one page ----------
  const Row = ({ e, deep }: { e: Entity; deep?: ReactNode }) => (
    <li>
      <a href={`#p-${pageSlug.get(e.id)}`}>{e.name}</a>
      <Private show={e.visibility === 'gm'} />
      {e.summary && <span className="sum"> {line(e.summary)}</span>}
      {deep}
    </li>
  )
  const PageView = ({ e }: { e: Entity }) => {
    const kind = kindOf(e)
    const b = bodies.get(e.id)!
    const trail = above(e, byId).reverse()
    const src = picture(e.imageId, PORTRAIT)
    const here = (inside.get(e.id) ?? []).filter((c) => !(c.type === 'event'))
    const events = (inside.get(e.id) ?? []).filter((c) => c.type === 'event')
    const mentions = [...(linksFrom.get(e.id) ?? [])].map((id) => byId.get(id)!).filter(Boolean).sort((a, c) => nameOrder.compare(a.name, c.name))
    const itsMaps = rows.maps.filter((m) => m.locationId === e.id)
    const pinned = rows.maps.filter((m) => m.locationId !== e.id && pinnedOn.get(e.id)?.has(m.id))
    const seenIn = showStory ? sessions.filter((s) => s.entityIds.includes(e.id)) : []
    const life = e.status && e.status !== 'alive' ? LIFE_STATUS[e.status] : undefined
    const holder = e.heldBy === 'party' ? 'the party' : undefined
    const when = e.type === 'event' ? whenOf(world, e) : ''
    const borne = bearer(e)
    return (
      <article className="view page" id={`p-${pageSlug.get(e.id)}`} data-nav={`k-${kind.slug}`} data-title={e.name} data-kind={kind.one}>
        <p className="crumbs">
          <a href={`#k-${kind.slug}`}>{kind.many}</a>
          {trail.map((p) => (
            <span key={p.id}>
              {' › '}
              <PageLink id={p.id} />
            </span>
          ))}
        </p>
        <h1>
          {borne && <ArmsPicture arms={borne.arms} look={worldLook(world)} px={44} className="arms-badge" />} {e.name} <Private show={e.visibility === 'gm'} />
        </h1>
        {borne?.from && (
          <p className="arms-lent">
            The arms of <PageLink id={borne.from.id} />.
          </p>
        )}
        {(life || when || e.questStatus || holder || e.heldBy) && (
          <p className="facts">
            {life && (
              <span className="chip">
                {life.label}
                {whole && !e.statusKnown ? ` (${words.building ? 'private' : 'GM only'})` : ''}
              </span>
            )}
            {when && <span className="chip">{when}</span>}
            {e.type === 'quest' && e.questStatus && <span className="chip">{QUEST[e.questStatus] ?? e.questStatus}</span>}
            {e.heldBy && (
              <span className="chip">
                {e.quantity && e.quantity > 1 ? `${e.quantity} × · ` : ''}Carried by {holder ?? <PageLink id={e.heldBy} />}
              </span>
            )}
          </p>
        )}
        {e.summary && <p className="lead">{line(e.summary)}</p>}
        {src && <img className="portrait" src={src} alt={e.name} loading="lazy" />}
        {b.body && <div className="prose" dangerouslySetInnerHTML={{ __html: b.body }} />}
        {b.player && (
          <section className="player-written">
            <h2>In the player’s words</h2>
            <div className="prose" dangerouslySetInnerHTML={{ __html: b.player }} />
          </section>
        )}
        {e.type === 'table' && (e.entries ?? []).some((x) => x.trim()) && (
          <section>
            <h2>{e.tableDie ? `Roll ${e.tableDie}` : 'The table'}</h2>
            <ol className="table-lines">
              {(e.entries ?? [])
                .filter((x) => x.trim() && (whole || !x.trim().startsWith('#')))
                .map((x, i) => (
                  <li key={i}>{line(x)}</li>
                ))}
            </ol>
          </section>
        )}
        {e.fields.length > 0 && (
          <section>
            <h2>Details</h2>
            <dl className="details">
              {detailsUnderHeadings(e.fields, sheetOf(e)).map((g, n) => (
                <Fragment key={n}>
                  {g.name && (
                    <div className="detail-heading">
                      <dt>
                        {g.name} <Private show={!!g.gm} />
                      </dt>
                      <dd />
                    </div>
                  )}
                  {g.details.map((f, i) => (
                    <div key={i}>
                      <dt>
                        {f.key} <Private show={!!f.gm} />
                      </dt>
                      <dd>
                        {f.to && byId.has(f.to) ? <PageLink id={f.to} /> : isTicked(f.value) && f.value.trim().length <= 6 ? '✓' : line(f.value)}
                        {/* A Dress detail that names a period links to what was worn then, as it does in the app (src/fashion.ts). */}
                        {isDressKey(f.key) && dressLink(f.value) && (
                          <>
                            {' '}
                            <a href={dressLink(f.value)!.url} target="_blank" rel="noreferrer">
                              What was worn ↗
                            </a>
                          </>
                        )}
                      </dd>
                    </div>
                  ))}
                </Fragment>
              ))}
            </dl>
          </section>
        )}
        {e.type === 'quest' && ((e.objectives?.length ?? 0) > 0 || (e.rewards?.length ?? 0) > 0) && (
          <section>
            {(e.objectives?.length ?? 0) > 0 && (
              <>
                <h2>Steps</h2>
                <ul className="ticks">
                  {e.objectives!.map((o) => (
                    <li key={o.id} className={o.done ? 'done' : ''}>
                      {o.done ? '☑' : '☐'} {line(o.text)} <Private show={!o.known} />
                    </li>
                  ))}
                </ul>
              </>
            )}
            {(e.rewards?.length ?? 0) > 0 && (
              <>
                <h2>Rewards</h2>
                <ul>
                  {e.rewards!.map((r) => (
                    <li key={r.id}>
                      {line(r.text)}
                      {r.itemId && byId.has(r.itemId) ? (
                        <>
                          {r.text ? ' · ' : ''}
                          <PageLink id={r.itemId} />
                        </>
                      ) : null}{' '}
                      <Private show={!r.known} />
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}
        {(e.clocks?.length ?? 0) > 0 && (
          <section>
            <h2>Clocks</h2>
            <ul className="clocks">
              {e.clocks!.map((c) => (
                <li key={c.id}>
                  <span className="pips" aria-hidden="true">
                    {'●'.repeat(Math.max(0, Math.min(c.filled, c.segments)))}
                    {'○'.repeat(Math.max(0, c.segments - c.filled))}
                  </span>{' '}
                  {c.name} ({c.filled} of {c.segments}) <Private show={!c.known} />
                </li>
              ))}
            </ul>
          </section>
        )}
        {((e.relations?.length ?? 0) > 0 || (related.get(e.id)?.length ?? 0) > 0) && (
          <section>
            <h2>Connections</h2>
            <ul>
              {(e.relations ?? [])
                .filter((r) => byId.has(r.to))
                .map((r) => (
                  <li key={r.id}>
                    {r.kind} <PageLink id={r.to} />
                    {r.note ? <span className="sum"> {line(r.note)}</span> : null} <Private show={!r.known} />
                  </li>
                ))}
              {(related.get(e.id) ?? []).map((r, i) => (
                <li key={`in-${i}`}>
                  <PageLink id={r.from.id} /> {r.kind} {e.name}
                  {r.note ? <span className="sum"> {line(r.note)}</span> : null} <Private show={!r.known} />
                </li>
              ))}
            </ul>
          </section>
        )}
        {here.length > 0 && (
          <section>
            <h2>{isPlace(e) ? `In ${e.name}` : here.every((c) => isPartOf(e, c)) ? `Part of ${e.name}` : `Under ${e.name}`}</h2>
            <ul className="rows">
              {here.map((c) => (
                <Row key={c.id} e={c} />
              ))}
            </ul>
          </section>
        )}
        {events.length > 0 && (
          <section>
            <h2>What happened here</h2>
            <ul className="rows">
              {events.map((c) => (
                <Row key={c.id} e={c} />
              ))}
            </ul>
          </section>
        )}
        {(carried.get(e.id)?.length ?? 0) > 0 && (
          <section>
            <h2>Carries</h2>
            <ul className="rows">
              {carried.get(e.id)!.map((c) => (
                <Row key={c.id} e={c} />
              ))}
            </ul>
          </section>
        )}
        {(itsMaps.length > 0 || pinned.length > 0) && (
          <section>
            <h2>On the maps</h2>
            <ul>
              {itsMaps.map((m) => (
                <li key={m.id}>
                  <a href={`#m-${mapSlug.get(m.id)}`}>{m.name}</a> <span className="sum">its own map</span>
                </li>
              ))}
              {pinned.map((m) => (
                <li key={m.id}>
                  Marked on <a href={`#m-${mapSlug.get(m.id)}`}>{m.name}</a>
                </li>
              ))}
            </ul>
          </section>
        )}
        {seenIn.length > 0 && (
          <section>
            <h2>In the story</h2>
            <ul>
              {seenIn.map((s) => (
                <li key={s.id}>
                  <a href={`#${sessionAnchor(s)}`}>
                    #{s.number} {s.title}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
        {mentions.length > 0 && (
          <section>
            <h2>Mentioned on</h2>
            <p className="mentions">
              {mentions.map((m, i) => (
                <span key={m.id}>
                  {i ? ' · ' : ''}
                  <PageLink id={m.id} />
                </span>
              ))}
            </p>
          </section>
        )}
        {(e.tags.length > 0 || (whole && (e.gmTags?.length ?? 0) > 0)) && (
          <p className="tags">
            {e.tags.map((t) => (
              <span key={t} className="chip">
                {t}
              </span>
            ))}
            {whole &&
              (e.gmTags ?? []).map((t) => (
                <span key={`gm-${t}`} className="chip private">
                  {t}
                </span>
              ))}
          </p>
        )}
        {whole && (e.aliases?.length ?? 0) > 0 && (
          <p className="sum">
            Also called: {e.aliases!.join(', ')} <Private show />
          </p>
        )}
        {b.notes && (
          <section className="secret">
            <span className="secret-label">{words.notes}</span>
            <div className="prose" dangerouslySetInnerHTML={{ __html: b.notes }} />
          </section>
        )}
      </article>
    )
  }

  // ---------- lists ----------
  const KindView = ({ kind }: { kind: Kind }) => {
    const mine = new Set(kind.pages.map((e) => e.id))
    // Pages of the kind that sit under another page of the kind are listed under it.
    const under = (id: string): Entity[] => (inside.get(id) ?? []).filter((c) => mine.has(c.id))
    const roots = kind.pages.filter((e) => !(e.parentId && mine.has(e.parentId)))
    const walked = new Set<string>()
    const tree = (list: Entity[], depth: number): ReactNode =>
      list.map((e) => {
        if (walked.has(e.id)) return null
        walked.add(e.id)
        const below = depth < 12 ? under(e.id) : []
        return <Row key={e.id} e={e} deep={below.length ? <ul className="rows">{tree(below, depth + 1)}</ul> : undefined} />
      })
    const top = tree(roots, 0)
    // Old data can hold places inside each other in a loop: whatever the walk missed is listed too.
    const rest = kind.pages.filter((e) => !walked.has(e.id))
    return (
      <section className="view" id={`k-${kind.slug}`} data-nav={`k-${kind.slug}`} data-title={kind.many}>
        <h1>{kind.many}</h1>
        <p className="sum">{kind.pages.length === 1 ? '1 page' : `${kind.pages.length} pages`}</p>
        <ul className="rows top">
          {top}
          {tree(rest, 0)}
        </ul>
      </section>
    )
  }

  // ---------- timeline ----------
  // Each part is sorted as the timeline's List and Line are (inTimeOrder, below).
  const events = pages.filter((e) => e.type === 'event')
  const ages = world.ages ?? []
  // As the app's List and Line do: a dated event sits in the age its date falls in (ageOfDate), and one
  // of the campaign moves only into an age that has ended.
  const dateAge = new Map(events.map((e) => [e.id, ageOfDate(e, ages, world.calendar)]))
  const inCampaign = (e: Entity) => e.eventEra === 'campaign' && !dateAge.get(e.id)
  const ageId = (e: Entity) => dateAge.get(e.id)?.id ?? e.eventAge
  const history = events.filter((e) => !inCampaign(e))
  const noAge = history.filter((e) => !ages.some((a) => a.id === ageId(e)))
  const during = events.filter(inCampaign)
  const eras: { key: string; title: string; span?: string; summary?: string; items: Entity[] }[] = [
    ...(ages.length
      ? [
          ...ages.map((a) => ({ key: a.id, title: a.name, span: a.span, summary: a.summary, items: history.filter((e) => ageId(e) === a.id) })),
          ...(noAge.length ? [{ key: 'pre', title: 'Other history', items: noAge }] : []),
        ]
      : history.length
        ? [{ key: 'pre', title: during.length ? 'History' : '', items: history }]
        : []),
    ...(during.length ? [{ key: 'campaign', title: world.hideGame ? 'Lately' : 'During the campaign', items: during }] : []),
  ].filter((era) => era.items.length > 0 || (whole && era.key !== 'pre'))
    .map((era) => ({ ...era, items: inTimeOrder(era.items, world.calendar) }))
  // The Line: the same parts side by side as bands, each event a dot where its date falls and one that
  // lasted a while a bar (the sums are the app's own, src/timelineScale.ts). Names sit in rows so they
  // don't run into each other at the width the line starts at; the file's + button makes it wider.
  const lineEras: Era[] = eras.map((era) => ({ key: era.key, era: era.key === 'campaign' ? 'campaign' : 'pre', age: ages.find((a) => a.id === era.key), title: era.title || 'History', items: era.items }))
  const drawn = buildLine(lineEras, world.calendar)
  const laneEnds: number[] = []
  const onLine = [...drawn.events]
    .sort((a, b) => a.u - b.u)
    .map((x) => {
      const room = Math.min(x.e.name.length * 0.5 + 1.8, 14) / LINE_REM
      // A bar too short to hold its name has it written beside it, as a dot does (FIRSTRUN-10).
      const beside = x.u2 !== undefined && (x.u2 - x.u) * LINE_REM < x.e.name.length * 0.55 + 1.2
      let lane = laneEnds.findIndex((end) => end <= x.u)
      if (lane < 0) lane = laneEnds.length < 28 ? laneEnds.length : laneEnds.indexOf(Math.min(...laneEnds))
      laneEnds[lane] = (beside ? Math.max(x.u2!, x.u + 0.9 / LINE_REM) + room : Math.max(x.u2 ?? x.u, x.u + room)) + 0.004
      return { x, lane, beside }
    })
  const marks = drawn.bands.flatMap((b) => {
    if (b.t0 === undefined || b.t1 === undefined) return []
    const pxPerDay = ((b.u1 - b.u0) * LINE_REM * 16) / Math.max(1, b.t1 - b.t0)
    return ticks(b, world.calendar, pxPerDay, b.t0, b.t1)
      .slice(0, 40)
      .map((k, i) => ({ u: uOf(b, k.t), label: i === 0 ? k.full : k.label }))
  })
  const LANE = 1.9
  const HEAD = 3.4
  const TimelineView = () => (
    <section className="view" id="timeline" data-nav="timeline" data-title="Timeline">
      <h1>Timeline</h1>
      {world.calendar?.today && <p className="sum">Today is {formatDate(world.calendar, world.calendar.today)}.</p>}
      {onLine.length > 0 && (
        <>
          <p className="map-tools tl-tools">
            <button type="button" data-show="line" aria-pressed="true">
              Line
            </button>
            <button type="button" data-show="list" aria-pressed="true">
              List
            </button>
            <button type="button" data-zoom="out" aria-label="Narrower">
              −
            </button>
            <button type="button" data-zoom="in" aria-label="Wider">
              +
            </button>
          </p>
          <div className="tl-frame">
            <div className="tl-canvas zoomable" data-min={LINE_REM} style={{ height: `${HEAD + laneEnds.length * LANE + 2.2}rem` }}>
              {drawn.bands.map((b, i) => (
                <div key={b.key} className={`tl-band${i % 2 ? ' odd' : ''}`} title={[b.title, b.age?.span].filter(Boolean).join(' · ')} style={{ left: pct(b.u0), width: pct((i === drawn.bands.length - 1 ? 1 : b.u1) - b.u0) }}>
                  <b>{b.title}</b>
                  {b.age?.span ? <span className="sum"> {b.age.span}</span> : null}
                </div>
              ))}
              {marks.map((k, i) => (
                <span key={i} className="tl-tick" style={{ left: pct(k.u) }}>
                  {k.label}
                </span>
              ))}
              {drawn.today && (
                <span className="tl-today" style={{ left: pct(drawn.today.u) }}>
                  Today
                </span>
              )}
              {onLine.map(({ x, lane, beside }) => (
                <a
                  key={x.e.id}
                  className={`tl-ev${x.u2 !== undefined ? ' bar' : ''}${beside ? ' name-after' : ''}${x.guess ? ' guess' : ''}${whole && x.e.visibility === 'gm' ? ' private' : ''}`}
                  href={`#p-${pageSlug.get(x.e.id)}`}
                  style={{ left: pct(x.u), top: `${HEAD + lane * LANE}rem`, ...(x.u2 !== undefined ? { width: pct(x.u2 - x.u) } : {}) }}
                  title={[x.e.name, whenOf(world, x.e)].filter(Boolean).join(' · ')}
                >
                  <i />
                  <span>{x.e.name}</span>
                </a>
              ))}
            </div>
          </div>
        </>
      )}
      <div className="tl-list">
      {eras.map((era) => (
        <section key={era.key} className="era">
          {era.title && (
            <h2>
              {era.title}
              {era.span ? <span className="sum"> {era.span}</span> : null}
            </h2>
          )}
          {era.summary && <p className="sum">{line(era.summary)}</p>}
          <ol className="events">
            {era.items.map((e) => (
              <li key={e.id}>
                <span className="when">{whenOf(world, e)}</span>
                <span>
                  <PageLink id={e.id} /> <Private show={e.visibility === 'gm'} />
                  {e.summary && <span className="sum"> {line(e.summary)}</span>}
                </span>
              </li>
            ))}
          </ol>
        </section>
      ))}
      </div>
    </section>
  )

  // ---------- maps ----------
  const pinName = (p: Pin) => p.label || (p.entityId ? byId.get(p.entityId)?.name : '') || ''
  const cal = world.calendar
  // (a "today" that can't be read counts as none set)
  const today = Number.isNaN(nowDay(cal)) ? Infinity : nowDay(cal)
  /** Whether a stretch of days (from `a`, up to but not `b`) holds today. With no today in the world, "now" is after everything. */
  const holdsToday = (a: number, b: number) => today >= a && (b === Infinity || today < b)
  /** The marks the file's script reads to show a thing on the right days and layers: `data-a` its first day, `data-b` the day after its last. */
  const marksOf = (p: Pin, a: number, b: number, startsOff: boolean) => ({
    'data-pin': '',
    'data-layer': layerOf(p),
    ...(Number.isFinite(a) ? { 'data-a': a } : {}),
    ...(Number.isFinite(b) ? { 'data-b': b } : {}),
    hidden: !holdsToday(a, b) || startsOff,
  })
  /** A pin as each stretch of its life: where it stood or how it was shaped, from which day, until which. */
  const livesOf = (p: Pin): { shape: Pin; a: number; b: number }[] => {
    const since = cleanWhen(p.since)
    const until = cleanWhen(p.until)
    const lo = since ? startOf(cal, since) : -Infinity
    const hi = until ? endOf(cal, until) + 1 : Infinity
    if (!(hi > lo)) return []
    const cuts = [lo, ...new Set(stagesOf(p, cal).map((s) => s.t).filter((t) => t > lo && t < hi))]
    return cuts.map((a, i) => ({ shape: shapeAt(p, cal, a), a, b: cuts[i + 1] ?? hi }))
  }
  /** The map's earlier pictures, each with the days it held (the public copy has only the ones the GM has shown, as pins). From today on it is always the map's own. */
  const thensOf = (mapId: string) => {
    const ages = agesOf(ownPictures(whole ? world.gmScreen?.mapAges?.[mapId] : undefined, rows.pins.filter((p) => p.mapId === mapId), cal), cal)
    return ages.map(({ age, last }, i) => ({ imageId: age.imageId, a: i ? ages[i - 1].last + 1 : -Infinity, b: Math.min(last + 1, today) })).filter(({ a, b }) => a < b)
  }
  const MapView = ({ m }: { m: WorldMap }) => {
    const slug = mapSlug.get(m.id)!
    const pins = pinsOf(m.id)
    // Layers: the names on the pins in the file (the owner's copy keeps the owner's order, and which start hidden).
    const layers = layersOf(pins, whole ? (world.gmScreen?.mapLayers?.[m.id] ?? []) : []).filter((l) => l.count > 0)
    // A layer starts hidden only where its button is drawn to bring it back.
    const off = new Set(layers.length > 1 ? layers.filter((l) => l.off).map((l) => l.name) : [])
    const startsOff = (p: Pin) => off.has(layerOf(p))
    const lives = pins.flatMap((p) => livesOf(p).map((life) => ({ p, ...life })))
    // (every spot a pin ever stands on: a realm's name keeps clear of them all, since the file can't move it as the date changes)
    const spots = lives.flatMap(({ shape }) => (shape.position ? [{ at: shape.position, name: pinName(shape) || 'Pin' }] : []))
    // Through time: each day something drawn on this map changes, to step through. The list is made
    // from what is drawn (each pin's stretches), so it never names a change the map doesn't show.
    const said = new Map<number, string[]>()
    for (const p of pins) {
      const name = pinName(p) || 'A pin'
      livesOf(p).forEach(({ a, b }, i, all) => {
        if (Number.isFinite(a)) said.set(a, [...(said.get(a) ?? []), `${name} ${i === 0 ? 'appears' : p.kind === 'point' ? 'moves' : 'changes shape'}`])
        if (i === all.length - 1 && Number.isFinite(b)) said.set(b, [...(said.get(b) ?? []), `${name} is gone`])
      })
    }
    const thens = thensOf(m.id).flatMap((x) => {
      const src = picture(x.imageId, MAP)
      return src ? [{ ...x, src }] : []
    })
    for (const { b } of thens) said.set(b, ['The map’s picture changes', ...(said.get(b) ?? [])])
    const changes = [...said.entries()].sort((x, y) => x[0] - y[0]).map(([t, list]) => ({ t, text: list.length > 3 ? `${list.slice(0, 3).join('; ')} and ${list.length - 3} more` : list.join('; ') }))
    const nowValue = Number.isFinite(today) ? today : 1e15
    const nowWords = Number.isFinite(today) ? `Today, ${dayText(cal, today)}` : 'Now'
    // "Today" is one of the moments; a change that falls on today is that same entry, and nothing else shares its day.
    const onToday = changes.find((ch) => ch.t === nowValue)
    const moments = changes.length
      ? [
          { t: changes[0].t - 1, words: `Before ${dayText(cal, changes[0].t)}`, now: false },
          ...changes.filter((ch) => ch !== onToday).map((ch) => ({ t: ch.t, words: `${dayText(cal, ch.t)}: ${ch.text}`, now: false })),
          { t: nowValue, words: onToday ? `${nowWords}: ${onToday.text}` : nowWords, now: true },
        ]
          .filter((x) => x.now || x.t !== nowValue)
          .sort((x, y) => x.t - y.t)
      : []
    const src = picture(m.imageId, MAP)
    const unit = Math.max(m.width, m.height) / 900
    const d = (pts: [number, number][], closed: boolean) => `${pts.map(([y, x], i) => `${i ? 'L' : 'M'}${Math.round(x * 10) / 10} ${Math.round((m.height - y) * 10) / 10}`).join(' ')}${closed ? ' Z' : ''}`
    const dashes = (dash: string | undefined) => dash?.split(' ').map((n) => Number(n) * unit).join(' ')
    const shapes = lives.filter(({ shape }) => (shape.kind === 'line' || shape.kind === 'region') && (shape.points?.length ?? 0) >= 2)
    const listed = [...pins].sort((a, b) => (a.number ?? 1e9) - (b.number ?? 1e9) || nameOrder.compare(pinName(a), pinName(b)))
    const anchor = (p: Pin) => `pin-${slug}-${listed.indexOf(p) + 1}`
    const target = (p: Pin) => (p.entityId && byId.has(p.entityId) ? `#p-${pageSlug.get(p.entityId)}` : p.childMapId && mapSlug.has(p.childMapId) ? `#m-${mapSlug.get(p.childMapId)}` : `#${anchor(p)}`)
    const place = m.locationId ? byId.get(m.locationId) : undefined
    return (
      <section className="view map-view" id={`m-${slug}`} data-nav="maps" data-title={m.name}>
        <p className="crumbs">
          <a href="#maps">Maps</a>
        </p>
        <h1>
          {m.name} <Private show={m.visibility === 'gm'} />
        </h1>
        {place && (
          <p className="sum">
            A map of <PageLink id={place.id} />
          </p>
        )}
        <p className="map-tools">
          <button type="button" data-zoom="out" aria-label="Smaller">
            −
          </button>
          <button type="button" data-zoom="in" aria-label="Bigger">
            +
          </button>
          <button type="button" data-names aria-pressed="true">
            Names
          </button>
        </p>
        {moments.length > 0 && (
          <p className="map-tools map-time">
            <button type="button" data-step="-1" aria-label="Earlier">
              ◀
            </button>
            <select data-when aria-label="The map on this date" defaultValue={String(nowValue)} autoComplete="off">
              {moments.map((x, i) => (
                <option key={i} value={String(x.t)}>
                  {x.words}
                </option>
              ))}
            </select>
            <button type="button" data-step="1" aria-label="Later">
              ▶
            </button>
          </p>
        )}
        {layers.length > 1 && (
          <p className="map-tools map-layers" aria-label="Layers">
            {layers.map((l) => (
              <button key={l.name} type="button" data-layer={l.name} aria-pressed={l.off ? 'false' : 'true'}>
                {l.name === NO_LAYER ? 'No layer' : l.name}
                {whole && l.secret ? <Private show /> : null}
              </button>
            ))}
          </p>
        )}
        <div className="map-frame">
          <div className="map-canvas zoomable">
            {src ? (
              <img src={src} alt={m.name} loading="lazy" />
            ) : (
              <div className="map-blank" style={{ aspectRatio: `${m.width} / ${m.height}` }}>
                This map’s picture isn’t in this file.
              </div>
            )}
            {thens.map(({ src: then, a, b }) => (
              <img key={b} className="map-then" data-pin="" {...(Number.isFinite(a) ? { 'data-a': a } : {})} data-b={b} hidden src={then} alt={`${m.name}, as it was before ${dayText(cal, b)}`} />
            ))}
            {shapes.length > 0 && (
              <svg className="map-lines" viewBox={`0 0 ${m.width} ${m.height}`} preserveAspectRatio="none" aria-hidden="true">
                {shapes.map(({ p: whose, shape: p, a, b }, i) => {
                  const when = marksOf(whose, a, b, startsOff(whose))
                  if (p.kind === 'region') {
                    const c = safeColour(p.color, '#e0b354')
                    return isRealm(p) ? (
                      <path key={i} {...when} d={d(realmPath(p), true)} fill={c} fillOpacity={0.12} stroke={c} strokeWidth={realmWeight(p) * unit} strokeDasharray={dashes(lineDash(p, '9 6'))} strokeLinejoin="round" />
                    ) : (
                      <path key={i} {...when} d={d(p.points!, true)} fill={c} fillOpacity={0.18} stroke={c} strokeWidth={2 * unit} strokeLinejoin="round" />
                    )
                  }
                  const look = lineLook(p.line)
                  const c = safeColour(p.color, look.colour)
                  const path = d(linePath(p), false)
                  return (
                    <g key={i} {...when} fill="none" strokeLinecap="round" strokeLinejoin="round">
                      <path d={path} stroke={haloOf(c)} strokeOpacity={0.45} strokeWidth={(lineWeight(p) + 3) * unit} />
                      <path d={path} stroke={c} strokeWidth={lineWeight(p) * unit} strokeDasharray={dashes(lineDash(p))} />
                    </g>
                  )
                })}
              </svg>
            )}
            {lives.map(({ p: whose, shape: p, a, b }, i) => {
              if (p.kind === 'line') return null
              const name = pinName(p)
              // (a pin whose name the picture writes keeps its dot and no tag: MAPSBUILD-4. An area's name is its link, so it stays, and so does any on a map with earlier pictures)
              const twice = p.kind === 'point' && !thens.length && !!writes?.(m.id, name)
              // a realm's name is written clear of the pins inside it, as on the map in the app
              const spot = isRealm(p) && p.points ? realmNameSpot(p.points, name || 'Realm', spots, m.width / 1000, p.straight) : undefined
              const at = spot ? ([spot[1], m.height - spot[0]] as [number, number]) : pinCentre(p, m.height)
              if (!at) return null
              const style = { left: `${(at[0] / m.width) * 100}%`, top: `${(at[1] / m.height) * 100}%`, '--c': safeColour(p.color, '#e0b354') } as CSSProperties
              return (
                <a key={i} {...marksOf(whose, a, b, startsOff(whose))} className={`pin ${p.kind === 'region' ? (isRealm(p) ? 'realm' : 'area') : 'spot'}${whole && p.visibility === 'gm' ? ' hidden-pin' : ''}`} href={target(whose)} style={style} title={name || undefined} aria-label={twice ? name : undefined}>
                  {p.kind === 'point' && <span className="dot">{m.numbers && p.number ? p.number : ''}</span>}
                  {name && !twice && <span className="pin-name">{name}</span>}
                </a>
              )
            })}
          </div>
        </div>
        {listed.length > 0 && (
          <>
            <h2>On this map</h2>
            <ol className="pin-list">
              {listed.map((p) => {
                const e = p.entityId ? byId.get(p.entityId) : undefined
                const child = p.childMapId && mapSlug.has(p.childMapId) ? rows.maps.find((x) => x.id === p.childMapId) : undefined
                const word = p.kind === 'line' ? (LINE_WORD[p.line ?? 'road'] ?? 'Line') : isRealm(p) ? 'Realm' : p.kind === 'region' ? 'Area' : ''
                const since = cleanWhen(p.since)
                const until = cleanWhen(p.until)
                return (
                  <li key={p.id} id={anchor(p)} {...marksOf(p, since ? startOf(cal, since) : -Infinity, until ? endOf(cal, until) + 1 : Infinity, startsOff(p))}>
                    <b>
                      {m.numbers && p.number ? `${p.number}. ` : ''}
                      {e ? <PageLink id={e.id}>{pinName(p) || e.name}</PageLink> : pinName(p) || word || 'A pin'}
                    </b>
                    {word && (pinName(p) || e) ? <span className="chip small">{word}</span> : null}
                    {p.category ? <span className="chip small">{p.category}</span> : null} <Private show={p.visibility === 'gm'} />
                    {e?.summary && <span className="sum"> {line(e.summary)}</span>}
                    {child && (
                      <>
                        {' '}
                        <a href={`#m-${mapSlug.get(child.id)}`}>Open its map: {child.name}</a>
                      </>
                    )}
                    <Prose text={p.note} />
                  </li>
                )
              })}
            </ol>
          </>
        )}
      </section>
    )
  }
  const MapsView = () => (
    <section className="view" id="maps" data-nav="maps" data-title="Maps">
      <h1>Maps</h1>
      <ul className="tiles">
        {[...rows.maps]
          .sort((a, b) => nameOrder.compare(a.name, b.name))
          .map((m) => {
            const src = picture(m.imageId, THUMB)
            return (
              <li key={m.id}>
                <a href={`#m-${mapSlug.get(m.id)}`}>
                  {src && <img src={src} alt="" loading="lazy" />}
                  <span>
                    {m.name} <Private show={m.visibility === 'gm'} />
                  </span>
                </a>
              </li>
            )
          })}
      </ul>
    </section>
  )

  // ---------- stories ----------
  // The world's books (src/story.ts): each story is one part of the file, its chapters one after
  // another in the order of the book, then the chapters kept beside it. A chapter is no page: it has
  // no place in the lists, and nothing links to it but its story.
  const tales = rows.stories ?? []
  const books = tales.filter((e) => isStory(e)).sort((a, b) => nameOrder.compare(a.name, b.name))
  const bookSlug = slugs(books, (e) => e.name)
  /** Who wrote it: the story's "Author" detail (authorOf in src/storyActions.ts reads the same one), marked in the owner's copy when it is kept private. */
  const Author = ({ s, by }: { s: Entity; by?: boolean }) => {
    const f = s.fields.find((x) => x.key.trim().toLowerCase() === 'author')
    if (!f?.value.trim()) return null
    return (
      <>
        {by ? ' ' : ''}by {line(f.value.trim())} <Private show={!!f.gm} />
      </>
    )
  }
  /** A story's cover, when it has one the file may hold. */
  const storyCover = (s: Entity) => picture(s.imageId, PORTRAIT)
  const BooksView = () => (
    <section className="view" id="stories" data-nav="stories" data-title="Stories">
      <h1>Stories</h1>
      <ul className="rows top">
        {books.map((s) => {
          const book = inBook(chaptersOf(s.id, tales))
          return (
            <li key={s.id} className={storyCover(s) ? 'with-cover' : undefined}>
              {storyCover(s) && <img className="book-cover" src={storyCover(s)} alt="" loading="lazy" />}
              <a href={`#b-${bookSlug.get(s.id)}`}>{s.name}</a>
              <Private show={s.visibility === 'gm'} />
              <span className="sum">
                <Author s={s} by />
              </span>
              <span className="sum">
                {' '}
                · {onlyChapters(book).length === 1 ? '1 chapter' : `${onlyChapters(book).length} chapters`} · {wordsLabel(book.reduce((n, c) => n + countWords(c.body), 0))}
              </span>
              {s.summary && <span className="sum"> {line(s.summary)}</span>}
            </li>
          )
        })}
      </ul>
    </section>
  )
  const BookView = ({ s }: { s: Entity }) => {
    const slug = bookSlug.get(s.id)!
    const all = chaptersOf(s.id, tales)
    const book = inBook(all)
    const beside = all.filter((c) => c.storyAside)
    // Chapters are numbered straight through the book and parts apart (placesOf), as the app's reader does.
    const places = placesOf(book)
    // Chapters are numbered by their book's place on the shelf, so no chapter's address can be another story's ("b-tale-2").
    const shelf = books.indexOf(s) + 1
    const idOf = (c: Entity) => {
      const at = places.get(c.id)!
      return isPart(c) ? `c-${shelf}-p${at.part}` : `c-${shelf}-${at.n}`
    }
    const Part = ({ c }: { c: Entity }) => (
      <article className="chapter part" id={idOf(c)}>
        <h2>
          <span className="chapter-n">{partLabel(places.get(c.id)!.part)}</span>
          {c.name.trim() || partLabel(places.get(c.id)!.part)} <Private show={c.visibility === 'gm'} />
        </h2>
        {c.body.trim() ? <Prose text={c.body} /> : null}
      </article>
    )
    const Chapter = ({ c, n, id }: { c: Entity; n: number; id: string }) => (
      <article className="chapter" id={id}>
        <h2>
          {n ? <span className="chapter-n">Chapter {n}</span> : null}
          {chapterTitle(c, n || 1)} <Private show={c.visibility === 'gm'} />
        </h2>
        {c.storyBy && <p className="sum">Written by {c.storyBy}</p>}
        {c.body.trim() ? <Prose text={c.body} playerWritten={!!c.storyBy} /> : <p className="sum">Nothing written here yet.</p>}
      </article>
    )
    return (
      <section className="view story-view" id={`b-${slug}`} data-nav="stories" data-title={s.name} data-kind="Story">
        <p className="crumbs">
          <a href="#stories">Stories</a>
        </p>
        <h1>
          {s.name} <Private show={s.visibility === 'gm'} />
        </h1>
        {storyCover(s) && <img className="portrait" src={storyCover(s)} alt="" />}
        <p className="facts">
          <Author s={s} />
        </p>
        {s.summary && <p className="lead">{line(s.summary)}</p>}
        {book.length > 1 && (
          <ol className="contents">
            {book.map((c) =>
              isPart(c) ? (
                <li key={c.id} className="part">
                  <a href={`#${idOf(c)}`}>
                    {partLabel(places.get(c.id)!.part)}
                    {c.name.trim() ? `: ${c.name.trim()}` : ''}
                  </a>{' '}
                  <Private show={c.visibility === 'gm'} />
                </li>
              ) : (
                // Its own number: the list's count would take the parts in too.
                <li key={c.id} value={places.get(c.id)!.n}>
                  <a href={`#${idOf(c)}`}>{chapterTitle(c, places.get(c.id)!.n)}</a>
                  {c.storyBy ? <span className="sum"> · {c.storyBy}</span> : null} <Private show={c.visibility === 'gm'} />
                </li>
              ),
            )}
          </ol>
        )}
        {!all.length && <p className="sum">No chapters yet.</p>}
        {book.map((c) => (isPart(c) ? <Part key={c.id} c={c} /> : <Chapter key={c.id} c={c} n={places.get(c.id)!.n} id={idOf(c)} />))}
        {beside.length > 0 && (
          <section className="beside">
            <h2>Beside the story</h2>
            <p className="sum">Chapters that aren’t part of the book.</p>
            {beside.map((c, i) => (
              <Chapter key={c.id} c={c} n={0} id={`c-${shelf}-b${i + 1}`} />
            ))}
          </section>
        )}
      </section>
    )
  }

  // ---------- a campaign's summary (History › Summary, src/campaignSummary.ts) ----------
  // The rows are already the copy's own (the players' or the owner's whole world), so the sums only
  // see what this copy may hold; the GM's written summary and what waits in a plan are the owner's alone.
  const CampaignSummary = ({ c }: { c: Campaign }) => {
    const facts = summaryFacts({ campaign: c, sessions, entities: pages, calendar: world.calendar, gm: whole })
    const g = facts.glance
    if (!g.sessions && !facts.loose.quests.length) return null
    const written = whole ? world.gmScreen?.campaignSummaries?.[c.id]?.text : undefined
    const { real, world: inWorld } = spanWords(g, world.calendar)
    const l = facts.loose
    return (
      <section className="campaign-summary">
        {written?.trim() && (
          <section className="secret">
            <span className="secret-label">Summary · {words.hidden}</span>
            <Prose text={written} />
          </section>
        )}
        <h3>At a glance</h3>
        <ul>
          <li>
            {g.sessions} {g.sessions === 1 ? 'session' : 'sessions'} played{real ? `, ${real}` : ''}
          </li>
          {inWorld && <li>In the world: {inWorld}</li>}
          {g.party.length > 0 && (
            <li>
              The party:{' '}
              {g.party.map((p, i) => (
                <Fragment key={p.id}>
                  {i ? ', ' : ''}
                  <PageLink id={p.id} />
                  {p.status && p.status !== 'alive' ? ` (${STATUS_WORD[p.status]})` : ''}
                </Fragment>
              ))}
            </li>
          )}
          <li>
            {g.people} {g.people === 1 ? 'person' : 'people'} met, {g.places} {g.places === 1 ? 'place' : 'places'} visited
          </li>
          <li>
            {whole ? 'Quests' : 'Leads'}: {g.questsDone} done, {g.questsOpen} still open{g.questsFailed ? `, ${g.questsFailed} failed` : ''}
          </li>
        </ul>
        {(l.quests.length > 0 || l.clocks.length > 0 || !!l.waiting) && (
          <>
            <h3>{whole ? 'Loose ends' : 'Still open'}</h3>
            <ul>
              {l.quests.map((q) => (
                <li key={q.id}>
                  <PageLink id={q.id} />
                  {q.active ? ' · in play' : ''}
                  {q.progress ? ` · ${q.progress}` : ''}
                </li>
              ))}
              {l.clocks.map((k) => (
                <li key={k.id}>
                  {k.name} (<PageLink id={k.ownerId} />) · {k.filled} of {k.segments}
                </li>
              ))}
            </ul>
            {l.waiting && (
              <section className="secret">
                <span className="secret-label">Still waiting in session #{l.waiting.session}’s plan · {words.hidden}</span>
                <ul>
                  {l.waiting.clues.map((t, i) => (
                    <li key={`c${i}`}>Clue not found yet: {t}</li>
                  ))}
                  {l.waiting.scenes.map((t, i) => (
                    <li key={`s${i}`}>Scene not played yet: {t}</li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
        {facts.cast.most.length > 0 && (
          <>
            <h3>Seen most often</h3>
            <p className="mentions">
              {facts.cast.most.map((m, i) => (
                <span key={m.id}>
                  {i ? ' · ' : ''}
                  <PageLink id={m.id} /> ({m.sessions})
                </span>
              ))}
            </p>
          </>
        )}
      </section>
    )
  }

  // ---------- the story so far ----------
  const StoryView = () => (
    <section className="view" id="sessions" data-nav="sessions" data-title="The story so far">
      <h1>The story so far</h1>
      {rows.campaigns.map((c: Campaign) => {
        const list = sessions.filter((s) => s.campaignId === c.id)
        if (!list.length && !c.storySoFar?.trim()) return null
        return (
          <section key={c.id} className="campaign">
            {rows.campaigns.length > 1 && (
              <h2>
                {c.name} <Private show={c.visibility === 'gm'} />
              </h2>
            )}
            <Prose text={c.storySoFar} />
            <CampaignSummary c={c} />
            {list.map((s) => {
              const plan = whole ? planNotes(s) : ''
              const happened = whole ? notesFromPlay(s) : ''
              return (
                <article key={s.id} className="session" id={sessionAnchor(s)}>
                  <h3>
                    #{s.number} {s.title} <Private show={s.visibility === 'gm'} />
                  </h3>
                  {(s.date || s.worldDate) && <p className="sum">{[s.date, s.worldDate ? formatDate(world.calendar, s.worldDate) : ''].filter(Boolean).join(' · ')}</p>}
                  {s.recap?.trim() ? <Prose text={s.recap} /> : <p className="sum">No recap yet.</p>}
                  {(s.highlights?.length ?? 0) > 0 && (
                    <ul className="highlights">
                      {s.highlights!.map((h) => (
                        <li key={h.id}>
                          {h.kind === 'quote' ? `“${line(h.text)}”` : line(h.text)}
                          {h.who ? <span className="sum"> {h.kind === 'award' ? 'won by' : '·'} {line(h.who)}</span> : null}
                        </li>
                      ))}
                    </ul>
                  )}
                  {s.entityIds.some((id) => byId.has(id)) && (
                    <p className="mentions">
                      Featured:{' '}
                      {s.entityIds
                        .filter((id) => byId.has(id))
                        .map((id, i) => (
                          <span key={id}>
                            {i ? ' · ' : ''}
                            <PageLink id={id} />
                          </span>
                        ))}
                    </p>
                  )}
                  {plan.trim() && (
                    <section className="secret">
                      <span className="secret-label">Plan · {words.hidden}</span>
                      <Prose text={plan} />
                    </section>
                  )}
                  {happened.trim() && (
                    <section className="secret">
                      <span className="secret-label">What happened · {words.hidden}</span>
                      <Prose text={happened} />
                    </section>
                  )}
                </article>
              )
            })}
          </section>
        )
      })}
    </section>
  )

  // ---------- the frame ----------
  const description = prose(world.description)
  // A world with no cover of its own opens on its widest map, the one no page owns (WORLDBUILDING-8), as a way in.
  const mainMap = world.coverId
    ? undefined
    : [...rows.maps].filter((m) => !!m.imageId && !(m.locationId && byId.has(m.locationId))).sort((a, b) => b.width * b.height - a.width * a.height || nameOrder.compare(a.name, b.name))[0]
  const cover = picture(world.coverId, COVER) ?? (mainMap ? picture(mainMap.imageId, COVER) : undefined)
  const readCount = [pages.length && (pages.length === 1 ? '1 page' : `${pages.length} pages`), rows.maps.length && (rows.maps.length === 1 ? '1 map' : `${rows.maps.length} maps`), books.length && (books.length === 1 ? '1 story' : `${books.length} stories`)].filter(Boolean) as string[]
  // The page the owner picked for readers to open first: only ever one of the pages in this file.
  const start = startPage(pages)
  const Home = () => (
    <section className="view" id="home" data-nav="home" data-title="">
      {whole && (
        <p className="whole-note">
          This is the owner’s own copy: it holds everything, {words.building ? 'private' : 'GM-only'} pages, notes and passages included (each is marked). Don’t pass it on. For a copy to share, save the {words.building ? 'public' : 'players’'} one instead.
        </p>
      )}
      {cover &&
        (mainMap ? (
          <a className="cover-link" href={`#m-${mapSlug.get(mainMap.id)}`} title={`Open the map: ${mainMap.name}`}>
            <img className="cover" src={cover} alt={mainMap.name} />
          </a>
        ) : (
          <img className="cover" src={cover} alt="" />
        ))}
      <h1 className="world-name">{world.name}</h1>
      {description ? (
        <div className="prose" dangerouslySetInnerHTML={{ __html: description }} />
      ) : (
        readCount.length > 0 && (
          <p className="lede">
            {readCount.length === 1 ? readCount[0] : `${readCount.slice(0, -1).join(', ')} and ${readCount[readCount.length - 1]}`} to read.
            {start ? '' : mainMap ? <> Start with <a href={`#m-${mapSlug.get(mainMap.id)}`}>the map of {mainMap.name}</a>, or pick a list below.</> : ' Pick a list below, or search.'}
          </p>
        )
      )}
      {start && (
        <a className="start-here" href={`#p-${pageSlug.get(start.id)}`}>
          <small>Start reading here</small>
          <b>{start.name}</b>
          {start.summary && <span className="sum">{line(start.summary)}</span>}
          <Private show={start.visibility === 'gm'} />
        </a>
      )}
      <ul className="tiles kinds">
        {kinds.map((k) => (
          <li key={k.key}>
            <a href={`#k-${k.slug}`}>
              <TypeIcon type={k.type} custom={k.custom} size="1.6em" />
              <span>{k.many}</span>
              <small>{k.pages.length}</small>
            </a>
          </li>
        ))}
        {events.length > 0 && (
          <li>
            <a href="#timeline">
              <span>Timeline</span>
              <small>{events.length}</small>
            </a>
          </li>
        )}
        {rows.maps.length > 0 && (
          <li>
            <a href="#maps">
              <span>Maps</span>
              <small>{rows.maps.length}</small>
            </a>
          </li>
        )}
        {books.length > 0 && (
          <li>
            <a href="#stories">
              <span>Stories</span>
              <small>{books.length}</small>
            </a>
          </li>
        )}
        {showStory && (
          <li>
            <a href="#sessions">
              <span>The story so far</span>
              <small>{sessions.length}</small>
            </a>
          </li>
        )}
      </ul>
      {!pages.length && !rows.maps.length && !books.length && <p className="sum">{words.building ? 'Nothing in this world is public yet.' : 'Nothing in this world has been shown to players yet.'}</p>}
    </section>
  )

  // The pages are written one at a time, so the app stays awake meanwhile, and put in their place in the frame after.
  const written: string[] = []
  for (const e of pages) {
    written.push(renderToStaticMarkup(<PageView e={e} />))
    await breathe()
  }
  // Where they go: a mark nobody could have typed into a page.
  const place = `pages-${crypto.randomUUID()}`
  const frame = renderToStaticMarkup(
    <>
      <header className="bar">
        <button type="button" id="menu" aria-label="Menu" aria-expanded="false">
          <List className="icon" size="1.2em" aria-hidden="true" />
        </button>
        <a className="brand" href="#home">
          {world.name}
        </a>
        {whole && <span className="private-mark">Owner’s copy</span>}
        <input id="q" type="search" placeholder="Search" aria-label="Search this world" autoComplete="off" />
        <button type="button" id="theme" aria-label="Light or dark">
          <CircleHalf className="icon" size="1.2em" aria-hidden="true" />
        </button>
      </header>
      <nav id="nav" aria-label="Contents">
        <a href="#home" data-nav="home">
          Front page
        </a>
        {kinds.map((k) => (
          <a key={k.key} href={`#k-${k.slug}`} data-nav={`k-${k.slug}`}>
            <TypeIcon type={k.type} custom={k.custom} /> {k.many} <small>{k.pages.length}</small>
          </a>
        ))}
        {events.length > 0 && (
          <a href="#timeline" data-nav="timeline">
            Timeline
          </a>
        )}
        {rows.maps.length > 0 && (
          <a href="#maps" data-nav="maps">
            Maps <small>{rows.maps.length}</small>
          </a>
        )}
        {books.length > 0 && (
          <a href="#stories" data-nav="stories">
            Stories <small>{books.length}</small>
          </a>
        )}
        {showStory && (
          <a href="#sessions" data-nav="sessions">
            The story so far
          </a>
        )}
      </nav>
      <main id="main">
        <Home />
        {kinds.map((k) => (
          <KindView key={k.key} kind={k} />
        ))}
        <i id={place} />
        {events.length > 0 && <TimelineView />}
        {rows.maps.length > 0 && <MapsView />}
        {rows.maps.map((m) => (
          <MapView key={m.id} m={m} />
        ))}
        {books.length > 0 && <BooksView />}
        {books.map((s) => (
          <BookView key={s.id} s={s} />
        ))}
        {showStory && <StoryView />}
        <section className="view" id="search" data-nav="" data-title="Search">
          <h1>Search</h1>
          <p className="sum" id="search-note" />
          <ul className="rows top" id="results" />
        </section>
      </main>
      <footer>
        {world.name} · saved {madeOn} with <a href="https://wardedatlas.com" target="_blank" rel="noopener noreferrer">The Warded Atlas</a>
      </footer>
    </>,
  )
  const body = frame.replace(`<i id="${place}"></i>`, () => written.join(''))
  // React adds a "load this picture early" hint for a picture near the top; the file has no use for one.
  return { body: body.replace(/<link rel="preload"[^>]*>/g, ''), title: world.name, pictures, counts: { pages: pages.length + tales.length, maps: rows.maps.length, sessions: showStory ? sessions.length : 0 } }
}
