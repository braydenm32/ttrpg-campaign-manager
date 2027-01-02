import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowSquareOut, Article, MagnifyingGlass } from '@phosphor-icons/react'
import { onPhone } from '../onPhone'
import { newTab } from '../appKind'
import { blankEntity, db, GAME_SYSTEMS, kindLabel, PICKER_TYPES, saveEntity, type Entity, type EntityType } from '../db'
import { Empty, Skeleton } from '../components'
import { Help } from '../help'
import { useVisibleEntities, useWorld } from '../hooks'
import { Ico } from '../icons'
import { useKept } from '../ai/kept'
import { Markdown } from '../Markdown'
import { pagePath } from '../paths'
import { toast } from '../undo'
import { useViewMode } from '../viewMode'
import { browseBundled, LookupError, pageBody, read, search, type Found, type Hit } from '../lookup/fetch'
import { addBeastKind, BEAST, beastKind, beastPage } from '../beasts'
import { BeastKindButton } from '../beastKind'
import { LOOKUP_SYSTEMS, referenceSources, sourcesFor } from '../lookup/sources'
import { kindsFor, useBuilding, useWords } from '../building'
import { ObjectFinder } from '../realObjectPicker'
import { keepAsPage } from '../realObjectsSave'
import { useGameSystem, useMyCampaignId } from '../gameSystem'
import { OTHER_GAME } from '../gamePicker'
import { gameOf } from '../sheetSetup'
import '../more.css'

/** What to look for in the rules that come with the app, by source. */
const BUILT_IN_HINT: Record<string, string> = {
  pf2e: 'A creature, spell, feat or condition: “goblin warrior”, “frightened”',
  sf2e: 'A creature, spell, feat or condition: “akata”, “frightened”',
  pf1e: 'A creature, spell, feat or condition: “owlbear”, “shaken”',
  sf1e: 'A creature, spell, weapon or condition: “akata”, “off-target”',
  blades: 'An action, ability or rule: “skirmish”, “trauma”, “devil’s bargain”',
}

/**
 * Look it up: search the open rules (the D&D SRDs, and the games' rules that come with the app) and the
 * fan wikis for the world's game, read what comes back, and (the GM) keep it as a page with a line
 * saying where it came from. Players can search and read too, but nothing they find is saved. Games
 * whose rules aren't free to copy get links that open the right site instead.
 *
 * Beside the game's rules there is a second section, Worldbuilding references: Wikipedia, read the
 * same way, and sites about the real past (bestiaries, dress, heraldry, objects, cookery) that open
 * in a new tab with the search made. It is the same for every game, and a world with no game opens on it.
 * Two of them are asked from here: “Real objects” (museums whose pictures are free to copy; the GM
 * keeps one as a page) and the Fashion History Timeline (titles, a line and a small picture, each only
 * a link there: nothing of it is kept).
 */
export default function Lookup() {
  const { worldId, world } = useWorld()
  const { isGM } = useViewMode()
  const navigate = useNavigate()
  const words_ = useWords()
  const entities = useVisibleEntities(worldId)
  const kept = `lookup:${worldId}`
  // The game being played (the campaign in hand's, else the world's: see src/gameSystem.ts). A game
  // picked here is kept for this tab only while that stays the same: a new campaign in hand starts on its own game.
  // A player gets the game of the campaign their own character plays in.
  const playing = useGameSystem(world, useMyCampaignId(world, entities))
  // A game that isn’t in the list (one of the GM’s own naming) starts on the D&D ones.
  const hasOwn = LOOKUP_SYSTEMS.includes(playing)
  const startSystem = hasOwn ? playing : 'D&D 5e (2024)'
  // A game of your own naming with no rules here says so, rather than opening on D&D’s without a word (WORLDBUILDING-22).
  const noRules = !!playing && !hasOwn && playing !== GAME_SYSTEMS[0] && gameOf(playing) !== 'dnd'
  const [system, setSystem] = useKept(`${kept}:system:${playing}`, '')
  const game = system || startSystem
  // A worldbuilding world has no game to look rules up for, so it opens on the references.
  const building = useBuilding()
  const [section, setSection] = useKept(`${kept}:section`, '')
  // The Toolbox and search open the references by name (?in=refs); picking a section here lets go of that.
  const [params, setParams] = useSearchParams()
  const refs = params.get('in') === 'refs' || (section || (building ? 'refs' : 'game')) === 'refs'
  const sources = refs ? referenceSources() : sourcesFor(game)
  const askable = sources.filter((s) => s.kind !== 'web')
  // Every source with a plain search link of its own (the Timeline is asked live too, and keeps its link for where that can't be done).
  const links = sources.filter((s) => s.search)
  const [sourceId, setSourceId] = useKept(`${kept}:source`, '')
  // The Toolbox opens one of them by name (?from=beasts); picking another here lets go of that.
  const source = askable.find((s) => s.id === (params.get('from') ?? sourceId)) ?? askable[0]
  const pickSource = (id: string) => {
    setSourceId(id)
    if (params.has('from')) setParams(params.get('in') ? { in: params.get('in')! } : {}, { replace: true })
    fresh()
  }
  const [words, setWords] = useKept(`${kept}:words`, '')
  const [hits, setHits] = useState<Hit[]>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<Hit>()
  /** Which search is the latest, so a slow answer to an older one never replaces it. */
  const asked = useRef(0)

  /** A different game or source starts a fresh list. */
  const fresh = () => {
    asked.current++
    setHits(undefined)
    setBusy(false)
    setOpen(undefined)
    setError('')
  }
  /** The other half of Look it up. */
  const pick = (which: 'game' | 'refs') => {
    setSection(which)
    if (params.has('in')) setParams({}, { replace: true })
    fresh()
  }

  if (!world) return <Skeleton />
  // Once there is something to read, the reference sites shrink to one line so the results sit under the search box.
  const finding = source?.kind === 'objects'
  // The words the links carry: none while the finder's own box is the one on screen.
  const typed = finding ? '' : words.trim()
  const answering = busy || !!hits || !!open || finding

  const go = async () => {
    const w = words.trim()
    if (!w || !source) return
    const mine = ++asked.current
    setBusy(true)
    setError('')
    setOpen(undefined)
    setHits(undefined)
    try {
      // The quick kinds of thing show while the slow ones are still coming.
      const all = await search(source, w, (some) => mine === asked.current && setHits(some))
      if (mine === asked.current) setHits(all)
    } catch (e) {
      if (mine !== asked.current) return
      setHits(undefined)
      setError(unreachable(source.name, e))
    } finally {
      if (mine === asked.current) setBusy(false)
    }
  }

  /** What the box takes, with examples. A phone's box has room for the first half alone. */
  const hint = !source
    ? 'What are you looking for?'
    : source.id === 'wikipedia'
      ? 'A craft, a people, a weapon, a custom: “falconry”, “longship”'
      : source.kind === 'peek'
        ? 'A garment, a decade, a cloth: “doublet”, “1480s”, “velvet”'
        : source.id === 'beasts'
          ? 'A beast, or what you need one for: “pelican”, “mirror”, “envy”'
          : source.kind === 'open5e'
            ? 'A spell, monster, item or rule: “fireball”, “goblin”'
            : source.kind === 'bundled'
              ? (BUILT_IN_HINT[source.id] ?? 'An adversary, card, weapon or rule: “acid burrower”, “stress”')
              : 'A place, person, god or anything else'

  return (
    <div className="page more-screen lookup">
      <header className="page-header">
        <div>
          <h1>
            <Ico as={Article} /> Look it up <Help topic="lookup" />
          </h1>
          <p className="lead">
            {refs
              ? isGM
                ? 'Search the real world for things your world can borrow, and keep what you find as a page.'
                : 'Search the real world for the things this world borrows from.'
              : isGM
                ? `Search the rules and the wikis for ${building ? 'a' : 'your'} game, and keep what you find as a page.`
                : 'Search the rules and the wikis for your game.'}
          </p>
        </div>
      </header>

      <div className="form lookup-search">
        <div className="row wrap lookup-section">
          <span className="label">
            Search in <Help topic="lookupReferences" />
          </span>
          <div className="segmented" role="group" aria-label="What to search">
            <button className={refs ? '' : 'on'} aria-pressed={!refs} onClick={() => pick('game')}>
              {building ? 'Rules for a game' : 'Rules for your game'}
            </button>
            <button className={refs ? 'on' : ''} aria-pressed={refs} onClick={() => pick('refs')}>
              Worldbuilding references
            </button>
          </div>
        </div>
        {!refs && noRules && (
          <p className="muted small lookup-no-rules" role="note">
            {playing === OTHER_GAME ? 'We have no rules for a game that isn’t on the list.' : `We have no rules for ${playing}.`} Pick a game to look in.
          </p>
        )}
        {/* The references have one place to search and no game to pick, so this row is only for more. */}
        {(!refs || askable.length > 1) && (
          <div className="row wrap bottom">
            {!refs && (
              <label>
                Game
                <select value={game} onChange={(e) => (setSystem(e.target.value), setSourceId(''), fresh())}>
                  {LOOKUP_SYSTEMS.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
            )}
            {!refs && game !== startSystem && (
              <button className="small ghost" onClick={() => (setSystem(''), setSourceId(''), fresh())} title={hasOwn ? 'Go back to the game you’re playing' : `There are no open rules for ${playing || 'your game'} to search, so Look it up starts here`}>
                Back to {startSystem}
              </button>
            )}
            {askable.length > 1 && (
              <div className="segmented" role="group" aria-label="Where to look">
                {askable.map((s) => (
                  <button key={s.id} className={s.id === source?.id ? 'on' : ''} aria-pressed={s.id === source?.id} onClick={() => pickSource(s.id)} title={s.blurb}>
                    {s.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {source && (
          <p className="muted small">
            {source.blurb} {source.id === 'beasts' && <Help topic="beastLore" />}
            {source.kind === 'objects' && <Help topic="realObject" />}
            {source.kind === 'peek' && <Help topic="fashionSearch" />}
          </p>
        )}
        {finding && (
          <ObjectFinder
            key={worldId}
            use={
              isGM
                ? {
                    label: 'Keep as a page',
                    doing: 'Fetching…',
                    run: async (o, signal) => {
                      const page = await keepAsPage(worldId, o, signal)
                      toast(`Made ${page.name} (${words_.hidden} until you reveal it).`)
                      if (!signal.aborted) navigate(pagePath(worldId, page.id))
                    },
                  }
                : undefined
            }
          />
        )}
        {!finding && (
          <form
            className="row"
            role="search"
            onSubmit={(e) => {
              e.preventDefault()
              go()
            }}
          >
            <input
              type="search"
              value={words}
              onChange={(e) => setWords(e.target.value)}
              placeholder={onPhone() ? hint.split(':')[0] : hint}
              aria-label="Look up"
            />
            <button className="primary" disabled={!source || !words.trim() || busy}>
              <Ico as={MagnifyingGlass} /> Search
            </button>
          </form>
        )}
        {/* Straight under the box: after the list of sites it was a screen further down on a phone, and Search seemed to do nothing (WORLDBUILDING-23). */}
        {error && (
          <p className="error" role="alert">
            {error}{' '}
            {source?.kind === 'peek' && source.search && words.trim() && (
              <a href={source.search(words.trim())} target="_blank" rel="noreferrer">
                Search {source.name} on its own site <Ico as={ArrowSquareOut} />
              </a>
            )}
          </p>
        )}
        {source?.id === 'beasts' && (
          <Browse source={source} onPick={(some) => (asked.current++, setBusy(false), setError(''), setOpen(undefined), setHits(some))}>
            {isGM && <BeastKindButton world={world} />}
          </Browse>
        )}
        {refs && !answering && (
          <>
            <p className="small muted lookup-refs-lead">These open in {newTab()}{words.trim() ? `, already searching for “${words.trim()}”` : '. Type what you’re after above and each link searches for it'}:</p>
            <ul className="lookup-refs" aria-label="Reference sites">
              {links.map((s) => (
                <li key={s.id}>
                  <a href={typed ? s.search!(typed) : s.site} target="_blank" rel="noreferrer">
                    {s.name} <Ico as={ArrowSquareOut} />
                  </a>
                  <span className="muted small">{s.blurb}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {(!refs || answering) && links.length > 0 && (
          <p className="small lookup-links">
            {source ? 'Also look on: ' : `We don’t keep this game’s rules in the app, so ${links.length === 1 ? 'this opens' : 'these open'} in ${newTab()}${typed ? '' : ' (type a word above to look it up there)'}: `}
            {links.map((s, i) => (
              <span key={s.id}>
                {i > 0 && ' · '}
                <a href={typed ? s.search!(typed) : s.site} target="_blank" rel="noreferrer" title={s.blurb}>
                  {s.name} <Ico as={ArrowSquareOut} />
                </a>
              </span>
            ))}
          </p>
        )}
      </div>

      {busy && !open && <p className="muted">{hits?.length ? 'Still looking…' : `Searching ${source?.name}…`}</p>}
      {hits && (hits.length > 0 || !busy) && !open && (
        <section>
          {hits.some((h) => h.url) ? (
            <>
              <ul className="lookup-peeks" aria-label="Results">
                {hits.filter((h) => h.url).map((h, i) => (
                  <li key={`${h.url}:${i}`}>
                    <a href={h.url} target="_blank" rel="noreferrer">
                      {h.thumb && <img src={h.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => (e.currentTarget.hidden = true)} />}
                      <span>
                        <strong>
                          {h.title} <Ico as={ArrowSquareOut} />
                        </strong>
                        <span className="muted small">
                          {h.kind}
                          {h.snippet && ` · ${h.snippet}`}
                        </span>
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
              <p className="muted small">
                Each opens on the {hits[0].source.name} in {newTab()}.{isGM && ' Its words and pictures aren’t free to copy, so nothing here can be kept as a page: write what you learn in your own words.'}
              </p>
            </>
          ) : hits.length ? (
            <ul className="recent-list lookup-hits" aria-label="Results">
              {hits.map((h, i) => (
                <li key={`${h.title}:${i}`}>
                  <button className="link" onClick={() => setOpen(h)}>
                    {h.title}
                  </button>
                  <span className="muted small">{aboutHit(h)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>
              Nothing on {source?.name} matches “{words.trim()}”. Try fewer words, or another spelling.
            </Empty>
          )}
        </section>
      )}
      {open && (
        <Result key={`${open.source.id}:${open.title}`} hit={open} worldId={worldId} entities={entities} isGM={isGM} onBack={() => setOpen(undefined)} />
      )}
    </div>
  )
}

/** A built-in list small enough to read through (Beast lore): one button for each kind in it. */
function Browse({ source, onPick, children }: { source: Hit['source']; onPick: (hits: Hit[]) => void; children?: ReactNode }) {
  const [kinds, setKinds] = useState<{ kind: string; hits: Hit[] }[]>()
  useEffect(() => {
    let live = true
    browseBundled(source).then(
      (k) => live && setKinds(k),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [source])
  if (!kinds?.length) return null
  return (
    <p className="row wrap small lookup-browse">
      <span className="muted">Or read through them:</span>
      {kinds.map((k) => (
        <button key={k.kind} type="button" className="ghost small" onClick={() => onPick(k.hits)}>
          {BROWSE_NAMES[k.kind] ?? k.kind} <span className="count">{k.hits.length}</span>
        </button>
      ))}
      <span className="grow" />
      {children}
    </p>
  )
}
const BROWSE_NAMES: Record<string, string> = { Beast: 'Beasts', Bird: 'Birds', Serpent: 'Serpents', Fish: 'Sea creatures', Insect: 'Insects', Plant: 'Plants' }

function unreachable(name: string, e: unknown) {
  if (e instanceof LookupError && e.message === 'missing') return `${name} doesn’t have that any more. Try searching again.`
  return `Couldn’t reach ${name}. Check you’re online and try again; if it keeps happening the site may be down for a while.`
}

/** "Keep it as" a Beast in a world that has no such kind yet: the kind is added with the page. */
const NEW_BEAST = 'beast:new'
/** The rules' own words for a creature, whichever game they are from. */
const CREATURE = /creature|monster|adversary|beast|animal/i

/** A result in a line. Many begin with their own kind (“Creature -1 · Small, Goblin”), so it isn't said twice (WORLDBUILDING-18). */
const aboutHit = (h: Hit) => (h.snippet.toLowerCase().startsWith(h.kind.toLowerCase()) ? h.snippet : [h.kind, h.snippet].filter(Boolean).join(' · '))

/** One result, read in full: a preview, and where it goes. */
function Result({ hit, worldId, entities, isGM, onBack }: { hit: Hit; worldId: string; entities: Entity[]; isGM: boolean; onBack: () => void }) {
  const navigate = useNavigate()
  const { world } = useWorld()
  // A world with no game: Private, Person, and no quests to keep a find as (the owner's 6a).
  const words = useWords()
  const [whole, setWhole] = useState(false)
  const [got, setGot] = useState<{
    whole: boolean
    found?: Found
    error?: string
  }>()
  const current = got?.whole === whole ? got : undefined
  const found = current?.found
  const [error, setError] = useState('')
  const [type, setType] = useState<string>()
  const [into, setInto] = useState<string>()
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let live = true
    read(hit, whole).then(
      (f) => live && setGot({ whole, found: f }),
      (e) => live && setGot({ whole, error: unreachable(hit.source.name, e) }),
    )
    return () => {
      live = false
    }
  }, [hit, whole])

  const same = found ? entities.find((e) => !e.template && e.name.trim().toLowerCase() === found.title.trim().toLowerCase()) : undefined
  const target = into ?? same?.id ?? ''
  // A beast from Beast lore is kept as a Beast, the ready-made kind of page, which the world gets with it if it has none.
  const beast = hit.source.id === 'beasts'
  const beasts = beastKind(world)
  // Any creature from a game's rules is a Beast first where the world has that kind (WORLDBUILDING-19), and can bring the kind where it hasn't.
  const creature = beast || (found?.type === 'npc' && CREATURE.test(hit.kind))
  // (The kind may arrive while this is open, from the button above: then “adds Beasts” means that kind.)
  const pickedType = type === NEW_BEAST && beasts ? `custom:${beasts.id}` : (type ?? (creature && beasts ? `custom:${beasts.id}` : beast ? NEW_BEAST : (found?.type ?? 'lore')))

  const save = async () => {
    if (!found) return
    setSaving(true)
    try {
      const existing = target ? await db.entities.get(target) : undefined
      if (existing) {
        // Added below what's already written; nothing of the GM's own is changed.
        const have = new Set(existing.fields.map((f) => f.key.toLowerCase()))
        await saveEntity({
          ...existing,
          body: `${existing.body.trim()}\n\n## From the ${hit.source.name}\n\n${pageBody(found)}`.trim(),
          summary: existing.summary || found.summary,
          fields: [...existing.fields, ...found.fields.filter((f) => !have.has(f.key.toLowerCase()))],
          updatedAt: Date.now(),
        })
        toast(`Added to ${existing.name}.`)
        navigate(pagePath(worldId, existing.id))
      } else {
        const added = pickedType === NEW_BEAST && world ? await addBeastKind(world) : undefined
        const kind = added ? `custom:${added.kind.id}` : pickedType
        const [t, custom] = kind.startsWith('custom:') ? (['custom', kind.slice(7)] as const) : ([kind as EntityType, undefined] as const)
        const page = blankEntity(worldId, t, found.title)
        if (custom) page.customType = custom
        page.summary = found.summary
        page.body = pageBody(found)
        if (beast) Object.assign(page, beastPage(found))
        page.fields = found.fields
        await db.entities.add(page)
        toast(added?.added ? `Made ${found.title}, and added ${BEAST.many} as a kind of page.` : `Made ${found.title} (${words.building ? 'Private until you make it Public' : 'GM only until you reveal it'}).`)
        navigate(pagePath(worldId, page.id))
      }
    } catch (e) {
      setError((e as Error).message)
      setSaving(false)
    }
  }

  return (
    <section className="lookup-result">
      <div className="row wrap">
        <button type="button" onClick={onBack}>
          ← Back to the results
        </button>
        <span className="grow" />
        {found && hit.bundled?.u && (
          <a className="button" href={found.url} target="_blank" rel="noreferrer">
            Read more at The Medieval Bestiary <Ico as={ArrowSquareOut} />
          </a>
        )}
        {found && hit.source.kind !== 'bundled' && (
          <a className="button" href={found.url} target="_blank" rel="noreferrer">
            Open on {hit.source.kind === 'open5e' ? 'Open5e' : hit.source.id === 'wikipedia' ? 'Wikipedia' : 'the wiki'} <Ico as={ArrowSquareOut} />
          </a>
        )}
      </div>
      <h2>{found?.title ?? hit.title}</h2>
      {current?.error && <p className="error" role="alert">{current.error}</p>}
      {!current && <p className="muted">Reading it…</p>}
      {found && (
        <>
          {found.fields.length > 0 && (
            <dl className="sheet-fields">
              {found.fields.map((f) => (
                <div key={f.key}>
                  <dt>{f.key}</dt>
                  <dd>{f.value}</dd>
                </div>
              ))}
            </dl>
          )}
          <div className="lookup-preview">
            <Markdown text={pageBody(found)} entities={entities} worldId={worldId} showSecrets={isGM} />
          </div>
          {hit.source.kind === 'wiki' && (
            <label className="small">
              <input type="checkbox" checked={whole} onChange={(e) => setWhole(e.target.checked)} /> The whole article (not just the opening)
            </label>
          )}
          {isGM && (
            <div className="form lookup-keep">
              <label>
                Keep it as
                <select value={target} onChange={(e) => setInto(e.target.value)}>
                  <option value="">{words.building ? 'A new page (🔒 Private until you make it Public)' : 'A new page (🔒 GM only until you reveal it)'}</option>
                  {same && <option value={same.id}>Added to your page {same.name}</option>}
                </select>
              </label>
              {!target && (
                <label>
                  Kind
                  <select value={pickedType} onChange={(e) => setType(e.target.value)}>
                    {kindsFor(PICKER_TYPES.filter((t) => t !== 'pc' && t !== 'table'), words.building, pickedType).map((t) => (
                      <option key={t} value={t}>
                        {kindLabel(t, worldId).one}
                      </option>
                    ))}
                    {(world?.customTypes ?? []).map((c) => (
                      <option key={c.id} value={`custom:${c.id}`}>
                        {c.icon} {c.one}
                      </option>
                    ))}
                    {creature && !beasts && (
                      <option value={NEW_BEAST}>
                        {BEAST.one} (adds {BEAST.many} as a kind of page)
                      </option>
                    )}
                  </select>
                </label>
              )}
              <p className="muted small">
                {beast
                  ? 'These words are the app’s own, so they are yours to change. The line at the bottom says where to read more.'
                  : 'The line saying where it came from stays at the bottom: the licence asks for it if you share the page.'}
              </p>
              {error && <p className="error small" role="alert">{error}</p>}
              <div className="row end">
                <button className="primary" disabled={saving} onClick={save}>
                  {target ? 'Add it to the page' : 'Make the page'}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  )
}
