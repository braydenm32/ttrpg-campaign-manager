import { PrintedLines } from './mapLines'
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { blankPrep, db, typeLabel, type Entity, type Session, type PictureLayer, type World } from './db'
import { foeCount } from './encounters'
import { Help } from './help'
import { playersDetails } from './details'
import { asPlayerSees, useAssetUrl, useStoryPages, useVisibleEntities, useWorld } from './hooks'
import { chaptersOf, chapterTitle, fontOf, inBook, isPart, isStory, pageOf, partLabel, placesOf } from './story'
import { authorOf } from './storyActions'
import './story.css'
import { Markdown, stripSecrets } from './Markdown'
import { PrintKeepsake } from './keepsakePrint'
import { PrintSummary } from './summaryPrint'
import { listedEntries } from './tables'
import { linkWordsOnly } from './links'
import { StatusBadge } from './status'
import { ForcePlayerView, useViewMode } from './viewMode'
import { Ico, PageIcon } from './icons'
import { ArrowLeft, Eye, Lock, Printer } from '@phosphor-icons/react'
import { Skeleton } from './components'
import { Highlights } from './highlights'
import { showDay } from './text'
import { useWords } from './building'
import { copyTail, idHere, pagePath, storyPath, worldPath } from './paths'
import { pinRevealed, playersCopyId, renderPlayerFog } from './fog'
import { mapKey } from './mapKey'
import { picturesOver, shownPictures, solidOf, visiblePictures } from './pictureLayerList'
import { neverForPlayers, ownPictures, picturesOn } from './mapPictures'
import { ageAt, dayText, hasTime, nowDay, pinAt, playersPin, readAt, startOf, whenText } from './mapTime'
import { asPlayersRead } from './sessions'
import { PrintedNames } from './printMapNames'
import { nameKey, paintedNames, paintedSpots, writesRealm } from './paintedNames'
import { toClassic } from './mapDrawing'
import { canPrint } from './appKind'
import { PrintElsewhere } from './printButton'

export { PrintButton } from './printButton'

/**
 * A clean, printable copy of one page or session, without the sidebar and buttons. The browser's
 * print window can also save it as a PDF. The GM chooses between their own copy (secrets included)
 * and a player copy, which leaves out everything players can't see.
 */
export default function PrintPage() {
  const { worldId } = useWorld()
  const { kind } = useParams()
  const [params] = useSearchParams()
  const world = useLiveQuery(async () => (await db.worlds.get(worldId)) ?? null, [worldId])
  if (world === undefined)
    return (
      <div className="print-page world-bare">
        <Skeleton />
      </div>
    )
  if (world === null)
    return (
      <div className="print-page world-bare">
        <div className="calm-note card print-missing">
          <p>World not found. It isn’t on this device.</p>
          <Link className="button" to="/">
            Go to your worlds
          </Link>
        </div>
      </div>
    )
  // The keepsake is always as players read it.
  const playerCopy = !!world.shared || params.get('copy') === 'players' || kind === 'k'
  return playerCopy ? (
    <ForcePlayerView>
      <PrintBody world={world} />
    </ForcePlayerView>
  ) : (
    <PrintBody world={world} />
  )
}

function PrintBody({ world }: { world: World }) {
  const { kind, id = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const { isGM } = useViewMode()
  const words = useWords()
  // Opened straight from a link or in a new tab, there's nothing to go back to: Back opens the page or session instead.
  const back = () => {
    const first = ((window.history.state as { idx?: number } | null)?.idx ?? 0) === 0
    if (first)
      navigate(kind === 'e' ? pagePath(world.id, id) : kind === 'b' ? storyPath(world.id, id) : kind === 'm' ? `${worldPath(world.id)}/maps/${id}` : kind === 'k' ? `${worldPath(world.id)}/c/${id}` : kind === 'c' ? `${worldPath(world.id)}/summary?c=${id}` : `${worldPath(world.id)}/s/${id}`)
    else navigate(-1)
  }
  const playerCopy = !!world.shared || params.get('copy') === 'players' || kind === 'k'
  // The tab is named after what is on the sheet (its own heading, so a players' copy never says more than it shows):
  // browsers offer that name for the PDF, and PDF readers show it.
  const sheet = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = sheet.current
    if (!el) return
    const before = document.title
    const name = () => {
      const words = el.querySelector('h1')?.textContent?.replace(/\s+/g, ' ').trim()
      if (words && document.title !== words) document.title = words
    }
    name()
    const watch = new MutationObserver(name)
    watch.observe(el, { childList: true, subtree: true, characterData: true })
    return () => {
      watch.disconnect()
      document.title = before
    }
  }, [kind, id])
  useEffect(() => {
    // A phone's app has no print window: the copy is only for reading there (LAUNCH-7).
    if (!canPrint()) return
    // Give pictures a moment to load before the print window opens.
    const t = setTimeout(() => window.print(), 600)
    return () => clearTimeout(t)
  }, [])
  return (
    <div className="print-page world-bare">
      <div className="print-controls">
        <button className="print-back" onClick={back}>
          <Ico as={ArrowLeft} /> Back
        </button>
        {!world.shared && kind !== 'b' && kind !== 'k' && (
          <div className="segmented" role="group" aria-label="Which copy">
            <button className={!isGM ? 'on' : ''} aria-pressed={!isGM} onClick={() => setParams((p) => (p.set('copy', 'players'), p), { replace: true })}>
              <Ico as={Eye} /> {words.building ? 'Readers’ copy' : 'Players’ copy'}
            </button>
            <button className={isGM ? 'on' : ''} aria-pressed={isGM} onClick={() => setParams((p) => (p.delete('copy'), p), { replace: true })}>
              <Ico as={Lock} /> Your copy
            </button>
          </div>
        )}
        <Help topic="print" keep />
        {canPrint() && (
          <button className="primary print-go" onClick={() => window.print()}>
            <Ico as={Printer} /> Print or save as PDF
          </button>
        )}
        {!canPrint() ? (
          <p className="print-note">
            <PrintElsewhere />
          </p>
        ) : (
          <p className="muted small print-note">
            {kind === 'c' ? (playerCopy ? 'The players’ version: only what players can see. The parts you ticked on the Summary are the ones printed.' : 'Your version, with your notes and secrets. The parts you ticked on the Summary are the ones printed. Choose Players’ copy for theirs.') : kind === 'k' ? 'The keepsake as players read it: only what they can see, without GM-only passages. Choose “Save as PDF” in the print window for a file to keep.' : kind === 'b' ? (playerCopy ? `The book as a reader gets it: only the chapters ${words.building ? 'readers' : 'players'} can read, without private passages or chapters kept beside the story. Choose “Save as PDF” in the print window for a file.` : `Your copy of the book: every chapter, those still ${words.building ? 'private' : 'GM only'} too. Private passages and chapters kept beside the story are left out. Choose “Save as PDF” in the print window for a file.`) : words.building ? (playerCopy ? 'The readers’ copy: private passages, private notes and private pages are left out.' : 'Your copy, with private passages and private notes. Choose Readers’ copy for one to hand out.') : playerCopy ? 'The players’ copy: GM-only passages, GM notes and GM-only pages are left out.' : 'Your copy, with GM-only passages and GM notes. Choose Players’ copy for one to hand out.'}
          </p>
        )}
      </div>
      <div className="print-sheet" role="main" ref={sheet}>
        {kind === 'e' ? <PrintEntity world={world} id={id} /> : kind === 'c' ? <PrintSummary world={world} id={id} /> : kind === 'k' ? <PrintKeepsake world={world} id={id} /> : kind === 'b' ? <PrintStory world={world} id={id} /> : kind === 'm' ? <PrintMap world={world} id={id} /> : <PrintSession world={world} id={id} />}
      </div>
    </div>
  )
}

/**
 * A summary, a detail or a table's line as a players' copy prints it: without GM-only passages, and with a
 * link's own words, never the page behind them (the server does the same: public.player_text, player_links).
 */
const forPlayers = (text = '') => linkWordsOnly(stripSecrets(text)).trim()

/** A story as a book: a title page, then each chapter on a new page. Only what the viewer may read, without private passages. */
function PrintStory({ world, id }: { world: World; id: string }) {
  const pages = useStoryPages(world.id)
  const entities = useVisibleEntities(world.id)
  const found = pages?.find((p) => p.id === id && isStory(p))
  const cover = useAssetUrl(found?.imageId)
  if (pages === undefined) return null
  const story = found
  if (!story) return <Missing world={world}>Story not found. It may have been deleted, or it isn’t shared with you.</Missing>
  const book = inBook(chaptersOf(story.id, pages))
  const places = placesOf(book)
  const author = authorOf(story)
  const font = fontOf(story)
  const size = pageOf(story)
  const inches = (twips: number) => `${(twips / 1440).toFixed(2)}in`
  return (
    <article className="print-book" style={{ '--font-book': font.css, '--book-pt': `${size.pt}pt` } as React.CSSProperties}>
      {/* The story's page size and margins, for the print window (and its "Save as PDF"). */}
      <style>{`@page { size: ${size.css}; margin: ${inches(size.margin)}; }`}</style>
      {cover && (
        <section className="print-book-cover">
          <img src={cover} alt="The cover" />
        </section>
      )}
      <section className="print-book-title">
        <h1>{story.name || 'Untitled story'}</h1>
        {forPlayers(story.summary) && <p className="lead">{forPlayers(story.summary)}</p>}
        {author && <p className="print-book-author">{author}</p>}
        <p className="muted small">{world.name}</p>
      </section>
      {book.map((c) => {
        const at = places.get(c.id)!
        return isPart(c) ? (
          <section key={c.id} className="print-book-part">
            <p className="print-book-part-label">{partLabel(at.part)}</p>
            {c.name.trim() && <h2>{c.name.trim()}</h2>}
            <Markdown text={c.body} entities={entities} worldId={world.id} showSecrets={false} stillLinks allHeadings />
          </section>
        ) : (
          <section key={c.id} className="print-book-chapter">
            <h2>{chapterTitle(c, at.n)}</h2>
            {c.storyBy && <p className="print-book-by">Written by {c.storyBy}</p>}
            <Markdown text={c.body} entities={entities} worldId={world.id} showSecrets={false} stillLinks allHeadings playerWritten={!!c.storyBy} />
          </section>
        )
      })}
      {!book.length && <p className="muted">This story has no chapters yet.</p>}
    </article>
  )
}

function PrintEntity({ world, id }: { world: World; id: string }) {
  const { isGM, canSeeEntity } = useViewMode()
  const stored = useLiveQuery(async () => (await db.entities.get(id)) ?? null, [id])
  const entities = useVisibleEntities(world.id)
  const image = useAssetUrl(stored && (isGM || canSeeEntity(stored)) ? stored.imageId : undefined)
  if (stored === undefined) return null
  if (!stored || stored.worldId !== world.id) return <Missing world={world}>Page not found. It may have been deleted.</Missing>
  if (!isGM && !canSeeEntity(stored)) return <Missing world={world}>This page is GM only, so a players’ copy would be empty. Reveal it first, or print your copy.</Missing>
  const seen = new Set(entities.map((x) => x.id))
  const e: Entity = isGM ? stored : { ...asPlayerSees(stored), summary: forPlayers(stored.summary), fields: playersDetails(stored.fields, (x) => seen.has(x)).map((f) => ({ ...f, key: forPlayers(f.key), value: forPlayers(f.value) })) }
  return (
    <article>
      <div className="muted">
        <PageIcon page={e} world={world} /> {typeLabel(e, world).one} · {world.name}
      </div>
      <h1>{e.name}</h1>
      <StatusBadge entity={e} />
      {e.summary && <p className="lead">{e.summary}</p>}
      {image && <img className="print-image" src={image} alt={e.name} />}
      <Markdown text={e.body} entities={entities} worldId={world.id} showSecrets={isGM} stillLinks />
      {e.type === 'table' && (
        <ol className="table-entries">
          {listedEntries(e, isGM, entities).map((x, i) => (
            <li key={i}>{isGM ? x : forPlayers(x)}</li>
          ))}
        </ol>
      )}
      {e.fields.some((f) => f.value.trim()) && (
        <dl className="fields">
          {e.fields.filter((f) => f.value.trim()).map((f, i) => (
            <div key={i}>
              <dt>{f.key}</dt>
              <dd>{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {isGM && e.gmNotes && (
        <Section title="GM notes">
          <Markdown text={e.gmNotes} entities={entities} worldId={world.id} showSecrets stillLinks />
        </Section>
      )}
    </article>
  )
}

function PrintSession({ world, id }: { world: World; id: string }) {
  const { isGM, canSee } = useViewMode()
  const s = useLiveQuery(async () => (await db.sessions.get(id)) ?? null, [id])
  const entities = useVisibleEntities(world.id)
  if (s === undefined) return null
  if (!s || s.worldId !== world.id) return <Missing world={world}>Session not found. It may have been deleted.</Missing>
  if (!canSee(s.visibility)) return <Missing world={world}>This session is GM only, so a players’ copy would be empty. Reveal it first, or print your copy.</Missing>
  // The players' copy lists what came up in play, as the session they read in the app does.
  const listed = isGM ? s.entityIds : asPlayersRead(s, !!world.shared).entityIds
  const featured = entities.filter((e) => listed.includes(e.id)).map((e) => (isGM ? e : { ...e, summary: forPlayers(e.summary) }))
  return (
    <article>
      <div className="muted">{world.name}</div>
      <h1>
        Session {s.number}: {s.title}
      </h1>
      {s.date && <div className="muted print-date">{showDay(s.date)}</div>}
      {isGM ? <PrintPrep session={s} entities={entities} worldId={world.id} /> : null}
      {isGM && s.notes.trim() && (
        <Section title="Plan">
          <Markdown text={s.notes} entities={entities} worldId={world.id} showSecrets stillLinks />
        </Section>
      )}
      {isGM && s.happened?.trim() && (
        <Section title="What happened">
          <Markdown text={s.happened} entities={entities} worldId={world.id} showSecrets stillLinks />
        </Section>
      )}
      {!isGM && (s.recap ? <Markdown text={s.recap} entities={entities} worldId={world.id} showSecrets={false} stillLinks /> : <p className="muted">No recap yet.</p>)}
      {/* The same list, drawn the same way, as on the session players read in the app. */}
      {!isGM && <Highlights session={s} entities={entities} worldId={world.id} isGM={false} />}
      {featured.length > 0 && (
        <Section title={isGM ? 'Featured' : 'Who and where'}>
          <ul>
            {featured.map((e) => (
              <li key={e.id}>
                <b>{e.name}</b>
                {e.summary && ` · ${e.summary}`}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </article>
  )
}

function PrintPrep({ session, entities, worldId }: { session: Session; entities: Entity[]; worldId: string }) {
  const p = { ...blankPrep(), ...session.prep }
  if (!p.strongStart && !p.scenes.length && !p.clues.length && !p.encounters.length) return null
  const list = (items: { id: string; text: string; done: boolean }[]) => (
    <ul className="print-checks">
      {items.map((x) => (
        <li key={x.id}>
          {x.done ? '☑' : '☐'} {x.text}
        </li>
      ))}
    </ul>
  )
  return (
    <>
      {p.strongStart && (
        <Section title="Strong start">
          <p className="print-lines">{p.strongStart}</p>
        </Section>
      )}
      {p.scenes.length > 0 && <Section title="Scenes">{list(p.scenes)}</Section>}
      {p.clues.length > 0 && <Section title="Secrets and clues">{list(p.clues)}</Section>}
      {p.encounters.length > 0 && (
        <Section title="Fights">
          {p.encounters.map((enc) => (
            <div key={enc.id} className="print-encounter">
              <h3>
                {enc.name} <span className="muted small">({foeCount(enc)})</span>
              </h3>
              <table className="foe-table">
                <tbody>
                  {enc.foes.map((f) => (
                    <tr key={f.id}>
                      <td>{f.count > 1 ? `${f.count}× ` : ''}{f.name}</td>
                      <td>{f.hp != null && `HP ${f.hp}`}</td>
                      <td>{f.ac && `AC ${f.ac}`}</td>
                      <td>{f.side === 'foe' ? '' : f.side === 'pc' ? 'PC' : 'Ally'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {enc.notes && <Markdown text={enc.notes} entities={entities} worldId={worldId} showSecrets stillLinks />}
            </div>
          ))}
        </Section>
      )}
    </>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="print-section">
      <h2>{title}</h2>
      {children}
    </section>
  )
}

/**
 * A map with its numbered key, for running a dungeon or town from paper. The player copy prints the
 * players' picture (fog and secrets left out) with only the numbers and key entries they can see;
 * of a map players can't see, the players' picture alone.
 */
function PrintMap({ world, id }: { world: World; id: string }) {
  const { isGM } = useViewMode()
  const [params, setParams] = useSearchParams()
  const map = useLiveQuery(async () => (await db.maps.get(id)) ?? null, [id])
  // (tokens are table play, never on a printed map: src/mapTokens.ts)
  const stored = useLiveQuery(() => db.pins.where({ mapId: id }).filter((p) => !p.token).toArray(), [id])
  const pins = useMemo(() => stored?.filter((p) => !p.picture), [stored])
  const entities = useVisibleEntities(world.id)
  const fog = map?.fog?.on ? map.fog : undefined
  // The players' copy of a fogged map is made now if it hasn't been: never the picture without its fog.
  const foggedId = map?.fog?.on ? map.id : undefined
  useEffect(() => {
    if (!isGM && foggedId && !world.shared) void renderPlayerFog(foggedId).catch(() => {})
  }, [isGM, foggedId, world.shared])
  // At an earlier date a map is printed on the picture it had then (src/mapAges.tsx): your own copy on any of
  // them, the players' copy only on one players have (src/mapPictures.ts; under fog they have none).
  const then = map ? readAt(params.get('at')) : undefined
  const never = useLiveQuery(async () => (isGM ? undefined : neverForPlayers(await db.maps.where({ worldId: world.id }).toArray())), [isGM, world.id])
  const theirAges = isGM || !map || map.visibility !== 'players' || fog ? [] : picturesOn((stored ?? []).flatMap((p) => (p.picture ? (playersPin(p, world.calendar) ?? []) : []))).filter((a) => never && !never.has(a.imageId))
  const age = then && map ? ageAt(isGM ? ownPictures(world.gmScreen?.mapAges?.[map.id], stored ?? [], world.calendar) : theirAges, world.calendar, startOf(world.calendar, then)) : undefined
  const imageId = !map ? undefined : isGM ? (age?.imageId ?? map.imageId) : age ? idHere(age.imageId, copyTail(world.shared)) : playersCopyId(map)
  const image = useAssetUrl(imageId)
  // Your own copy has the pictures laid over the map that show on it now (`hide=`, as the map's own address says it); the
  // players' copy has the shown ones painted in already. An earlier picture of the map has none: they are today's.
  const over = isGM && map && !age ? visiblePictures(picturesOver(world, map.id), params.get('hide') === null ? undefined : new Set(params.get('hide')!.split('|'))) : []
  if (map === undefined || !pins) return null
  if (!map || map.worldId !== world.id) return <Missing world={world}>Map not found. It may have been deleted.</Missing>
  // A map players can't see: its picture as players would get it, and none of its pins.
  const pictureOnly = !isGM && map.visibility !== 'players'
  // The map as it stood on the date in the address (the time bar's), else as it is today.
  const at = readAt(params.get('at'))
  const t = at ? startOf(world.calendar, at) : nowDay(world.calendar)
  // The player copy has each pin as players have it: nothing still to come, nothing marked Private.
  const mayShow = isGM
    ? pins
    : pictureOnly
      ? []
      : pins.filter((p) => p.visibility === 'players' && pinRevealed(fog, p)).flatMap((p) => {
          const theirs = playersPin(p, world.calendar)
          return theirs ? [theirs] : []
        })
  const seen = mayShow.flatMap((p) => {
    const q = pinAt(p, world.calendar, t)
    return q && (isGM || q === p || pinRevealed(fog, q)) ? [q] : []
  })
  // Names by the pins and places (as the map shows them with Names on), or numbers with a key: a map with numbers starts on its key (17a)
  const show = params.get('show') === 'names' || (params.get('show') !== 'key' && !map.numbers) ? 'names' : 'key'
  const key = map.numbers && show === 'key' ? mapKey(seen, entities, map.height, isGM) : []
  // what is written is what this copy may have: a page's name only from a page the reader can see (the players' copy is read as a player)
  const pageName = new Map(entities.map((e) => [e.id, e.name]))
  const nameOf = (p: (typeof seen)[number]) => p.label || (p.entityId ? (pageName.get(p.entityId) ?? '') : '')
  // (a picture over the map may cover a name it writes, so then every name is written: src/pictureLayers.ts)
  const covered = isGM ? over.length > 0 : shownPictures(picturesOver(world, map.id)).length > 0
  const drawing = map.drawing && !covered ? toClassic(map.drawing) : undefined
  const painted = paintedNames(drawing, isGM)
  // Its name is as secret as its pins (Show this map (live) asks what to call it, for the same reason).
  const title = pictureOnly ? 'A map' : map.name
  const wide = map.width > map.height
  return (
    <article className="print-map" style={{ '--map-shape': map.width / map.height, '--map-tall': wide ? '155mm' : '215mm' } as React.CSSProperties}>
      <style>{`@page { size: ${wide ? 'landscape' : 'portrait'}; margin: 12mm; }`}</style>
      <div className="muted">
        Map · {world.name}
        {at && (pins.some(hasTime) || age) ? ` · as it stood ${at.day === undefined ? `in ${whenText(world.calendar, at)}` : `on ${dayText(world.calendar, t)}`}` : ''}
      </div>
      <h1>{title}</h1>
      {!pictureOnly && map.numbers && (
        <div className="segmented print-map-show" role="group" aria-label="What to write on the map">
          <button className={show === 'names' ? 'on' : ''} aria-pressed={show === 'names'} onClick={() => setParams((p) => (p.set('show', 'names'), p), { replace: true })}>
            Names
          </button>
          <button className={show === 'key' ? 'on' : ''} aria-pressed={show === 'key'} onClick={() => setParams((p) => (p.set('show', 'key'), p), { replace: true })}>
            Numbers with a key
          </button>
        </div>
      )}
      <div className="print-map-picture">
        {image ? <img src={image} alt={title} /> : <p className="muted small">Preparing the picture…</p>}
        {image && [...over].reverse().map((l) => <PrintedLayer key={l.id} layer={l} />)}
        {image && <PrintedLines pins={seen} width={map.width} height={map.height} />}
        {image && (
          <PrintedNames
            pins={seen}
            nameOf={nameOf}
            skip={(n) => painted.has(nameKey(n))}
            realmSkip={(n) => writesRealm(drawing, n, isGM)}
            others={paintedSpots(drawing, map.height, isGM)}
            pinNames={show === 'names'}
            width={map.width}
            height={map.height}
          />
        )}
        {key.map((k) =>
          k.at ? (
            <span key={k.pin.id} className="print-map-no" style={{ left: `${(k.at[0] / map.width) * 100}%`, top: `${(k.at[1] / map.height) * 100}%` }}>
              {k.n}
            </span>
          ) : null,
        )}
      </div>
      {key.length > 0 ? (
        <>
          <h2>Key</h2>
          <ol className="print-map-key">
            {key.map((k) => (
              <li key={k.pin.id} value={k.n}>
                <b>{k.title}</b>
                {k.line && ` — ${k.line}`}
              </li>
            ))}
          </ol>
        </>
      ) : pictureOnly ? (
        <p className="muted small print-map-note">This map is GM only, so the players’ copy is its picture alone{fog ? ', under the fog' : ''}: no name, no pins and no key. (This note isn’t printed.)</p>
      ) : (
        isGM && !map.numbers && <p className="muted small print-map-note">No numbered key: switch on “Number the pins, with a key” in the map’s settings to add one. (This note isn’t printed.)</p>
      )}
    </article>
  )
}

/** A picture laid over the map, on the owner's own printed copy. */
function PrintedLayer({ layer }: { layer: PictureLayer }) {
  const url = useAssetUrl(layer.imageId)
  return url ? <img className="print-map-over" src={url} alt={`The layer “${layer.name}”`} style={{ opacity: solidOf(layer) }} /> : null
}

/** Nothing to print: says why, with the way back into the world. */
function Missing({ world, children }: { world: World; children: ReactNode }) {
  return (
    <div className="print-missing">
      <p>{children}</p>
      <Link className="button" to={worldPath(world.id)}>
        Back to the world
      </Link>
    </div>
  )
}
