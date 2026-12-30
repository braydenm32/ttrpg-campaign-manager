import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Buildings, CheckCircle, DiceFive, Eye, FilmSlate, Flag, NotePencil, Plus, Sword, UsersThree, X } from '@phosphor-icons/react'
import { db, GAME_SYSTEMS, newId, type World } from '../db'
import { Help } from '../help'
import { Ico } from '../icons'
import { TextArea } from '../stretch'
import { saving, toast } from '../undo'
import { gamesInOrder, notListed, suggestedCampaignName } from '../firstRun'
import { makeParty, partyNames } from '../addParty'
import { useReview } from '../reveal'
import { revealPicked, TickBox, TickGroup } from '../playersWillSee'
import { StartPlayingButton } from '../startPlaying'
import { datePlayersSee, setPlayDate } from '../playDate'
import { pagePath, worldPath } from '../paths'
import { onPhone } from '../onPhone'
import { foesOf, foeWords, foeOf, makeWords, progressOf, readWalk, STEP_IDS, writeDraft, writeWalk, type StepId, type Walk } from './walk'
import { capital, personWithLook } from '../saying'
import { doneOf, STEPS, useMade, type Made } from './lead'
import { makeCampaign, makePages, makeSession, type PageRow } from './make'
import type { PlaceKind, TownKind } from './surprise'

/**
 * Your first game (the owner's answers 11a to 15b, December 2026): a new game world asks six short
 * things in a row and ends on When do you play?, with Start prep. Two shapes of the same parts and the same code: the
 * full-screen walk, one step at a time (first), and, once left for now, one page on the Desk with the
 * parts in any order. Getting started (src/gettingStarted.tsx) offers it in a game world with no
 * session yet, and leads with it while it waits.
 *
 * Everything it makes is the app's ordinary things, made as by hand (src/firstGame/make.ts): the
 * campaign and the player characters visible as soon as they're made (12b), the town, its places and
 * people, the session and its plan GM only; step 5 reveals through What players will see's own review.
 * What it remembers is on this device only (src/firstGame/walk.ts).
 */

/** The foot's main button, as each step says it. */
interface Foot {
  label: string
  disabled?: boolean
  /** A second, quieter way on ("Not yet"). */
  skip?: string
}

interface StepProps {
  world: World
  walk: Walk
  made: Made
  formId: string
  /** Moves on once the step's work is saved (the walk), or to the next part (the page). */
  onDone: () => void
  setFoot: (f: Foot) => void
}

/**
 * The walk or the page, whichever the world's walk is in. `desk` is the Desk's own top (its header, and
 * what waits on the GM) that the one page is drawn under, so nothing the Desk must say is hidden by it.
 */
export function FirstGame({ world, walk, desk }: { world: World; walk: Walk; desk?: ReactNode }) {
  const made = useMade(world, walk)
  if (!made) return walk.state === 'page' ? <div className="page fg-page">{desk}</div> : null
  return walk.state === 'page' ? <WalkPage world={world} walk={walk} made={made} desk={desk} /> : <WalkFull world={world} walk={walk} made={made} />
}

/** The full-screen walk: the six steps along the top, one step at a time, Back and the step's button at the foot. */
function WalkFull({ world, walk, made }: { world: World; walk: Walk; made: Made }) {
  const step = walk.step
  const id = STEP_IDS[step]
  const s = STEPS[id]
  const done = doneOf(made, walk)
  const [foot, setFoot] = useState<Foot>({ label: 'Next' })
  const body = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const go = (n: number) => {
    writeWalk(world.id, { step: Math.max(0, Math.min(STEP_IDS.length - 1, n)) })
    body.current?.scrollTo({ top: 0 })
  }
  // A new step: its heading takes the focus, so the keyboard and a screen reader start there.
  useEffect(() => heading.current?.focus({ preventScroll: true }), [step])
  const formId = `first-game-${id}`
  const firstOpen = STEP_IDS.findIndex((x) => !done[x])
  const reach = Math.max(step, firstOpen < 0 ? STEP_IDS.length - 1 : firstOpen)
  return (
    <div className="fg-full" role="dialog" aria-modal="true" aria-label={`Your first game in ${world.name}`}>
      <header className="fg-head">
        <div className="fg-head-name">
          <span className="small">Your first game in</span>
          <strong>{world.name}</strong>
        </div>
        <ol className="fg-dots" aria-label="Steps">
          {STEP_IDS.map((x, i) => (
            <li key={x} data-at={i === step ? '' : undefined} data-done={done[x] ? '' : undefined}>
              <button type="button" className="fg-dot" disabled={i > reach} aria-current={i === step ? 'step' : undefined} onClick={() => go(i)} aria-label={`${i + 1}. ${STEPS[x].title}${done[x] ? ' (done)' : ''}`} title={STEPS[x].title}>
                {done[x] && i !== step ? <Ico as={CheckCircle} weight="fill" /> : <span>{i + 1}</span>}
                <span className="fg-dot-name">{STEPS[x].title}</span>
              </button>
            </li>
          ))}
        </ol>
        <button type="button" className="ghost small fg-leave" onClick={() => writeWalk(world.id, { state: 'page' })} title="Everything made and typed so far is kept. It waits on the Desk as one page.">
          <Ico as={X} /> Leave for now
        </button>
      </header>
      <div className="fg-body" ref={body}>
        <div className="fg-step">
          <p className="fg-count small muted">
            Step {step + 1} of {STEP_IDS.length}
          </p>
          <h1 tabIndex={-1} ref={heading}>
            <Ico as={s.icon} /> {s.title} {id === 'game' && <Help topic="firstGame" />}
          </h1>
          <p className="fg-lede">{s.lede}</p>
          <StepBody id={id} world={world} walk={walk} made={made} formId={formId} setFoot={setFoot} onDone={() => go(step + 1)} />
        </div>
      </div>
      {id !== 'play' && (
        <footer className="fg-foot">
          <button type="button" disabled={step === 0} onClick={() => go(step - 1)} aria-label="Back">
            <Ico as={ArrowLeft} /> <span className="fg-back-word">Back</span>
          </button>
          <span className="grow" />
          {foot.skip && (
            <button type="button" className="ghost" onClick={() => go(step + 1)}>
              {foot.skip}
            </button>
          )}
          <button type="submit" form={formId} className="primary" disabled={foot.disabled}>
            {foot.label} <Ico as={ArrowRight} />
          </button>
        </footer>
      )}
    </div>
  )
}

/** Left for now: every part on one page of the Desk, each kept when its button is pressed, in any order. */
function WalkPage({ world, walk, made, desk }: { world: World; walk: Walk; made: Made; desk?: ReactNode }) {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const done = doneOf(made, walk)
  const [foots, setFoots] = useState<Partial<Record<StepId, Foot>>>({})
  const { count, next } = progressOf(done)
  const leave = () => {
    // With no campaign yet the ordinary way on is the New campaign box, as for any new game world:
    // the address first, and the Desk once it has it, so the Desk opens with the box.
    if (made.campaign || made.campaigns.length) return writeWalk(world.id, { state: 'away' })
    navigate(`${worldPath(world.id)}?campaign=1`)
  }
  // The address asks for the New campaign box (above, or a link): the ordinary Desk, which opens it.
  const asked = params.get('campaign') === '1'
  useEffect(() => {
    if (asked) writeWalk(world.id, { state: 'away' })
  }, [asked, world.id])
  return (
    <div className="page fg-page">
      {desk}
      <header className="fg-page-head">
        <div>
          {!desk && <p className="small muted">{world.name}</p>}
          <h2 className="fg-page-title">
            Your first game <Help topic="firstGame" />
          </h2>
          <p className="muted">Fill in what you like, in any order: each part is kept as soon as you press its button. Leave whenever you want; it waits here on the Desk.</p>
        </div>
        <div className="fg-page-progress">
          <span className="fg-meter" aria-hidden="true">
            <span style={{ width: `${(count / 5) * 100}%` }} />
          </span>
          <span className="small">
            {count} of 5 parts done{next && next !== 'play' ? ` · next: ${STEPS[next].title}` : ''}
          </span>
          <span className="row end">
            <button type="button" className="small" onClick={() => writeWalk(world.id, { state: 'on', step: next ? STEP_IDS.indexOf(next) : STEP_IDS.length - 1 })}>
              One step at a time
            </button>
            <button type="button" className="ghost small" onClick={leave}>
              See the ordinary Desk
            </button>
          </span>
        </div>
      </header>
      <nav className="fg-page-jump" aria-label="Parts">
        {STEP_IDS.map((x, i) => (
          <a key={x} href={`#fg-part-${x}`} data-done={done[x] ? '' : undefined} onClick={(e) => (e.preventDefault(), document.getElementById(`fg-part-${x}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }))}>
            {done[x] ? <Ico as={CheckCircle} weight="fill" /> : <span className="fg-num">{i + 1}</span>} {STEPS[x].title}
          </a>
        ))}
      </nav>
      {STEP_IDS.map((x, i) => {
        const formId = `first-game-${x}`
        const foot = foots[x] ?? { label: 'Save' }
        const after = STEP_IDS[i + 1]
        return (
          <section key={x} id={`fg-part-${x}`} className="card fg-part" data-done={done[x] ? '' : undefined} aria-label={STEPS[x].title}>
            <div className="fg-part-head">
              <h2>
                {done[x] ? <Ico as={CheckCircle} weight="fill" className="fg-tick" /> : <span className="fg-num">{i + 1}</span>} {STEPS[x].title}
              </h2>
              {done[x] && x !== 'play' && <span className="small muted">Done · you can add more</span>}
            </div>
            <p className="fg-lede">{STEPS[x].lede}</p>
            <StepBody
              id={x}
              world={world}
              walk={walk}
              made={made}
              formId={formId}
              setFoot={(f) => setFoots((all) => (all[x]?.label === f.label && all[x]?.disabled === f.disabled && all[x]?.skip === f.skip ? all : { ...all, [x]: f }))}
              onDone={() => after && setTimeout(() => document.getElementById(`fg-part-${after}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 150)}
            />
            {x !== 'play' && !['Next', 'Skip for now'].includes(foot.label) && (
              <div className="row end fg-part-foot">
                {foot.skip && x === 'players' && (
                  <button type="button" className="ghost" onClick={() => writeWalk(world.id, { players: 'kept' })}>
                    {foot.skip}
                  </button>
                )}
                <button type="submit" form={formId} className="primary" disabled={foot.disabled}>
                  {foot.label}
                </button>
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}

function StepBody(props: StepProps & { id: StepId }) {
  switch (props.id) {
    case 'game':
      return <GameStep {...props} />
    case 'party':
      return <PartyStep {...props} />
    case 'town':
      return <TownStep {...props} />
    case 'session':
      return <SessionStep {...props} />
    case 'players':
      return <PlayersStep {...props} />
    case 'play':
      return <PlayStep {...props} />
  }
}

/** Tells the foot what its button says, only when that changes. */
function useFoot(setFoot: (f: Foot) => void, label: string, disabled = false, skip?: string) {
  useEffect(() => setFoot({ label, disabled, skip }), [setFoot, label, disabled, skip])
}

/** A step's typed rows, kept on the device as they're typed, so leaving or changing shape loses nothing. */
function useDraft<T>(world: World, step: StepId, start: () => T) {
  const [value, set] = useState<T>(() => (readWalk(world.id)?.drafts?.[step] as T | undefined) ?? start())
  const change = (next: T | ((was: T) => T)) =>
    set((was) => {
      const v = typeof next === 'function' ? (next as (was: T) => T)(was) : next
      writeDraft(world.id, step, v)
      return v
    })
  const clear = (fresh: T) => {
    writeDraft(world.id, step, undefined)
    set(fresh)
  }
  return [value, change, clear] as const
}

/** A step's save, never twice at once (a double press makes one campaign, not two). */
function useOnce() {
  const busy = useRef(false)
  return async (fn: () => Promise<unknown>) => {
    if (busy.current) return
    busy.current = true
    try {
      await fn()
    } finally {
      busy.current = false
    }
  }
}

/** The generators, loaded the first time Surprise me is pressed. */
const surprise = () => import('./surprise')
async function coinsOf(world: World) {
  const { menuCoinsOf } = await import('../menu/menuSave')
  return menuCoinsOf(world, world.system)
}

// ---------- 1. the campaign ----------

function GameStep({ world, walk, made, formId, onDone, setFoot }: StepProps) {
  const once = useOnce()
  const c = made.campaign
  const [draft, setDraft, clear] = useDraft(world, 'game', () => (c ? { name: c.name, system: c.system === GAME_SYSTEMS[0] ? '' : c.system } : { name: suggestedCampaignName(made.campaigns.length), system: world.system === GAME_SYSTEMS[0] ? '' : world.system }))
  const { name, system } = draft
  const othersSee = !c && made.campaigns.some((x) => x.visibility !== 'gm')
  const changed = !!c && (c.name !== name.trim() || c.system !== (system || GAME_SYSTEMS[0]))
  useFoot(setFoot, c ? (changed ? 'Save and go on' : 'Next') : 'Make the campaign', !name.trim())
  // The made campaign's own name and game, once it is made here or elsewhere.
  useEffect(() => {
    if (c) clear({ name: c.name, system: c.system === GAME_SYSTEMS[0] ? '' : c.system })
    // Only when the campaign itself changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c?.id])
  const save = async () => {
    if (c) {
      if (changed) {
        const was = { name: c.name, system: c.system }
        await db.campaigns.update(c.id, { name: name.trim(), system: system || GAME_SYSTEMS[0] })
        toast(`Saved the campaign “${name.trim()}”.`, () => db.campaigns.update(c.id, was))
      }
      return onDone()
    }
    const { campaign, undo } = await makeCampaign(world.id, name.trim(), system)
    const before = readWalk(world.id) ?? walk
    writeWalk(world.id, { campaignId: campaign.id })
    toast(`Made the campaign “${campaign.name}”.${campaign.visibility === 'players' ? ' Players can see its name.' : ''}`, async () => {
      await undo()
      writeWalk(world.id, { campaignId: before.campaignId, step: 0 })
    })
    onDone()
  }
  return (
    <form id={formId} className="form fg-form fg-narrow" onSubmit={(e) => (e.preventDefault(), void once(save))}>
      <label>
        What’s the campaign called?
        <input value={name} onFocus={(e) => e.target.select()} onChange={(e) => setDraft({ name: e.target.value, system })} placeholder="e.g. The Lantern Gutters" />
      </label>
      <label>
        Which game?
        <select value={system} onChange={(e) => setDraft({ name, system: e.target.value })}>
          {!system && <option value="">Not picked yet (no rules in particular)</option>}
          {/* The world's own words for its game, when they aren't on the list: without their line the browser shows the first game while another is kept (WORLDBUILDING-2). */}
          {notListed(GAME_SYSTEMS, system, world.system).map((s) => (
            <option key={s}>{s}</option>
          ))}
          {gamesInOrder(GAME_SYSTEMS).map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <p className="fg-gm-note small">
        <Ico as={Eye} />{' '}
        {othersSee || c?.visibility === 'gm'
          ? 'Players already see another campaign, so this one starts GM only. Step 5 can reveal it.'
          : 'Players can see the campaign’s name straight away. Its sessions and pages start GM only, so nothing more reaches them until you reveal it.'}
      </p>
    </form>
  )
}

// ---------- 2. the party ----------

function PartyStep({ world, made, formId, onDone, setFoot }: StepProps) {
  const once = useOnce()
  const [text, setText, clear] = useDraft(world, 'party', () => '')
  const names = partyNames(text)
  const c = made.campaign
  useFoot(setFoot, !c ? 'Make the campaign first' : names.length ? `Add ${names.length === 1 ? names[0] : `${names.length} characters`}` : made.party.length ? 'Next' : 'Skip for now', !c)
  const save = async () => {
    if (!c) return
    if (!names.length) return onDone()
    // As the campaign page's “Add player characters” makes them: visible to players (12b).
    await makeParty(world.id, c.id, names)
    clear('')
    onDone()
  }
  return (
    <form id={formId} className="form fg-form fg-narrow" onSubmit={(e) => (e.preventDefault(), void once(save))}>
      {made.party.length > 0 && (
        <div className="fg-made">
          <span className="small muted">In the party</span>
          <ul className="fg-chips">
            {made.party.map((p) => (
              <li key={p.id}>
                <Link to={pagePath(world.id, p.id)}>{p.name}</Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      <label>
        {made.party.length ? 'More characters, one a line' : 'Their characters’ names, one a line'}
        <TextArea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Brannoc the Bold\nIsolde Fenn\nWren\nOsk Hallow'} box="add-party" />
      </label>
      <p className="muted small">They start visible to players, so each player can find and claim their own; your GM notes on them stay hidden. Players who join can also write up their own for you to approve.</p>
    </form>
  )
}

// ---------- 3. the town, its places and people ----------

const TOWN_KINDS: TownKind[] = ['Village', 'Town', 'City']
const PLACE_KINDS: PlaceKind[] = ['Inn', 'Shop', 'Temple', 'Landmark', 'Other place']

interface TownRow {
  name: string
  kind: TownKind
  line: string
  /** Surprise me's page text, kept while the name is the one it dealt. */
  body?: string
  bodyFor?: string
}
interface PlaceRow extends Omit<TownRow, 'kind'> {
  key: string
  kind: PlaceKind
}
interface PersonRow {
  key: string
  name: string
  role: string
  line: string
  /** A place row's key, a made place's id, or '' for the town itself. */
  where: string
  body?: string
  bodyFor?: string
  ancestry?: string
}
interface TownDraft {
  town: TownRow
  places: PlaceRow[]
  people: PersonRow[]
}

const placeRow = (kind: PlaceKind = 'Inn'): PlaceRow => ({ key: newId(), name: '', kind, line: '' })
const personRow = (): PersonRow => ({ key: newId(), name: '', role: '', line: '', where: '' })
const isEmpty = (r: { name: string; line: string }) => !r.name.trim() && !r.line.trim()
const freshTown = (has: boolean): TownDraft => ({ town: { name: '', kind: 'Town', line: '' }, places: has ? [placeRow('Inn'), placeRow('Shop')] : [placeRow('Inn'), placeRow('Shop'), placeRow('Temple')], people: has ? [personRow(), personRow()] : [personRow(), personRow(), personRow()] })
/** The page's text, only while the row still has the name Surprise me dealt it. */
const bodyOf = (r: { name: string; body?: string; bodyFor?: string }) => (r.body && r.bodyFor === r.name.trim() ? r.body : '')

function TownStep({ world, walk, made, formId, onDone, setFoot }: StepProps) {
  const once = useOnce()
  const has = !!made.town
  const [d, setD, clear] = useDraft<TownDraft>(world, 'town', () => freshTown(has))
  const [more, setMore] = useState(false)
  const [dealing, setDealing] = useState(false)
  const showRows = !has || more
  const filledPlaces = d.places.filter((r) => r.name.trim())
  const filledPeople = d.people.filter((r) => r.name.trim())
  const needsTown = !has && !d.town.name.trim()
  const n = (has ? 0 : 1) + filledPlaces.length + filledPeople.length
  const anyRow = filledPlaces.length > 0 || filledPeople.length > 0
  useFoot(setFoot, needsTown ? (anyRow ? 'Name the town first' : made.town ? 'Next' : 'Skip for now') : n && showRows ? makeWords(n) : 'Next', needsTown && anyRow)
  const setTown = (t: Partial<TownRow>) => setD((x) => ({ ...x, town: { ...x.town, ...t } }))
  const setPlace = (key: string, p: Partial<PlaceRow>) => setD((x) => ({ ...x, places: x.places.map((r) => (r.key === key ? { ...r, ...p } : r)) }))
  const setPerson = (key: string, p: Partial<PersonRow>) => setD((x) => ({ ...x, people: x.people.map((r) => (r.key === key ? { ...r, ...p } : r)) }))

  /** A generated keeper in the first empty person row (or a new one), at that place. */
  const seat = (people: PersonRow[], keeper: Awaited<ReturnType<typeof dealPlace>>['keeper'], where: string) => {
    if (!keeper) return people
    const at = people.findIndex(isEmpty)
    const row: PersonRow = { ...keeper, key: at >= 0 ? people[at].key : newId(), where }
    return at >= 0 ? people.map((r, i) => (i === at ? row : r)) : [...people, row]
  }
  const dealPlace = async (kind: PlaceKind) => {
    const g = await surprise()
    const p = g.surprisePlace(kind, await coinsOf(world))
    const k = p.keeper
    return { row: { name: p.name, line: p.line, body: p.body, bodyFor: p.name }, keeper: k && { name: k.name, role: k.role, line: g.npcLine(k), body: npcBody(k), bodyFor: k.name, ancestry: k.ancestry } }
  }
  const dealPerson = async () => {
    const g = await surprise()
    const k = g.surprisePerson()
    return { name: k.name, role: k.role, line: g.npcLine(k), body: npcBody(k), bodyFor: k.name, ancestry: k.ancestry }
  }
  /** Fills every empty row, never one with anything typed in it. */
  const surpriseAll = async () => {
    setDealing(true)
    try {
      const g = await surprise()
      const town = !has && isEmpty(d.town) ? g.surpriseTown() : undefined
      let people = d.people
      const places: PlaceRow[] = []
      for (const r of d.places) {
        if (!isEmpty(r)) {
          places.push(r)
          continue
        }
        const p = await dealPlace(r.kind)
        if (!people.some((x) => x.where === r.key)) people = seat(people, p.keeper, r.key)
        places.push({ ...r, ...p.row })
      }
      const filled: PersonRow[] = []
      for (const r of people) filled.push(isEmpty(r) ? { ...r, ...(await dealPerson()) } : r)
      setD((x) => ({ town: town ? { name: town.name, kind: town.kind, line: town.line, body: town.body, bodyFor: town.name } : x.town, places, people: filled }))
    } finally {
      setDealing(false)
    }
  }
  const surpriseTown = async () => {
    const t = (await surprise()).surpriseTown()
    setTown({ name: t.name, kind: t.kind, line: t.line, body: t.body, bodyFor: t.name })
  }
  const surprisePlace = async (key: string) => {
    const r = d.places.find((x) => x.key === key)
    if (!r) return
    const p = await dealPlace(r.kind)
    setD((x) => ({ ...x, places: x.places.map((y) => (y.key === key ? { ...y, ...p.row } : y)), people: x.people.some((y) => y.where === key) ? x.people : seat(x.people, p.keeper, key) }))
  }
  const surprisePerson = async (key: string) => {
    const p = await dealPerson()
    setPerson(key, p)
  }

  const save = async () => {
    if (needsTown || !showRows || !n) {
      if (!needsTown || !anyRow) onDone()
      return
    }
    const townId = made.town?.id ?? newId()
    const placeIds = new Map(filledPlaces.map((r) => [r.key, newId()]))
    const rows: (PageRow & { id: string })[] = []
    if (!made.town)
      rows.push({ id: townId, name: d.town.name.trim(), type: 'location', line: d.town.line.trim(), tags: [d.town.kind.toLowerCase()], body: bodyOf(d.town) })
    for (const r of filledPlaces) {
      const body = bodyOf(r)
      rows.push({
        id: placeIds.get(r.key)!,
        name: r.name.trim(),
        // An inn and a shop are shops, as the Generators page makes them; the rest are places.
        type: r.kind === 'Inn' || r.kind === 'Shop' ? 'shop' : 'location',
        line: r.line.trim(),
        tags: [r.kind === 'Inn' ? 'tavern' : r.kind === 'Other place' ? 'place' : r.kind.toLowerCase()],
        gmTags: body ? ['generated'] : undefined,
        body,
        parentId: townId,
      })
    }
    const whereId = (w: string) => placeIds.get(w) ?? (made.places.some((p) => p.id === w) ? w : townId)
    for (const r of filledPeople) {
      const body = bodyOf(r)
      rows.push({
        id: newId(),
        name: r.name.trim(),
        type: 'npc',
        line: r.line.trim(),
        tags: [],
        gmTags: body ? ['generated'] : undefined,
        body,
        fields: [...(body && r.ancestry ? [{ key: 'Ancestry', value: r.ancestry }] : []), ...(r.role.trim() ? [{ key: 'Role', value: r.role.trim() }] : [])],
        // Located in its place (the person's “Located in”), or in the town.
        parentId: whereId(r.where),
      })
    }
    const pages = await makePages(world.id, rows)
    const before = readWalk(world.id) ?? walk
    const madePlaces = filledPlaces.map((r) => placeIds.get(r.key)!)
    const madePeople = pages.filter((p) => p.type === 'npc').map((p) => p.id)
    writeWalk(world.id, { townId, placeIds: [...(before.placeIds ?? []), ...madePlaces], peopleIds: [...(before.peopleIds ?? []), ...madePeople] })
    const words = [!made.town && d.town.name.trim(), madePlaces.length && `${madePlaces.length} ${madePlaces.length === 1 ? 'place' : 'places'}`, madePeople.length && `${madePeople.length} ${madePeople.length === 1 ? 'person' : 'people'}`].filter(Boolean)
    toast(`Made ${words.join(', ').replace(/, ([^,]*)$/, ' and $1')}. All GM only for now.`, async () => {
      await db.entities.bulkDelete(pages.map((p) => p.id))
      writeWalk(world.id, { townId: before.townId, placeIds: before.placeIds, peopleIds: before.peopleIds })
    })
    clear(freshTown(true))
    setMore(false)
    onDone()
  }

  const whereOptions = [...d.places.filter((r) => r.name.trim()).map((r) => ({ value: r.key, label: r.name.trim() })), ...made.places.map((p) => ({ value: p.id, label: p.name }))]
  const townName = made.town?.name ?? (d.town.name.trim() || 'the town')
  return (
    <form id={formId} className="form fg-form" onSubmit={(e) => (e.preventDefault(), void once(save))}>
      {has && (
        <div className="fg-made">
          <span className="small muted">Made</span>
          <p>
            <Link to={pagePath(world.id, made.town!.id)}>{made.town!.name}</Link>
            {made.town!.summary && <span className="muted">: {made.town!.summary}</span>}
          </p>
          {made.places.length > 0 && (
            <ul className="fg-chips" aria-label="Places">
              {made.places.map((p) => (
                <li key={p.id}>
                  <Link to={pagePath(world.id, p.id)}>{p.name}</Link>
                </li>
              ))}
            </ul>
          )}
          {made.people.length > 0 && (
            <ul className="fg-chips fg-chips-people" aria-label="People">
              {made.people.map((p) => (
                <li key={p.id}>
                  <Link to={pagePath(world.id, p.id)}>{p.name}</Link>
                </li>
              ))}
            </ul>
          )}
          {!more && (
            <button type="button" className="small" onClick={() => setMore(true)}>
              <Ico as={Plus} /> Add more places or people
            </button>
          )}
        </div>
      )}
      {showRows && (
        <>
          <div className="fg-surprise">
            <button type="button" onClick={() => void surpriseAll()} disabled={dealing}>
              <Ico as={DiceFive} /> Surprise me
            </button>
            <span className="small muted">Fills every empty row from the app’s generators. Change anything you like.</span>
          </div>
          {!has && (
            <fieldset className="fg-block">
              <legend>The town</legend>
              <div className="fg-row fg-row-town">
                <input aria-label="The town’s name" placeholder="Its name, e.g. Thornbury" value={d.town.name} onChange={(e) => setTown({ name: e.target.value })} />
                <select aria-label="What it is" value={d.town.kind} onChange={(e) => setTown({ kind: e.target.value as TownKind })}>
                  {TOWN_KINDS.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
                <input aria-label="The town in a line" placeholder="In a line, e.g. a market town on a river crossing" value={d.town.line} onChange={(e) => setTown({ line: e.target.value })} />
                <button type="button" className="ghost fg-dice" aria-label="Surprise me: the town" title="Surprise me" onClick={() => void surpriseTown()}>
                  <Ico as={DiceFive} />
                </button>
              </div>
            </fieldset>
          )}
          <fieldset className="fg-block">
            <legend>Places in {townName}</legend>
            <div className="fg-cols small muted" aria-hidden="true">
              <span>Name</span>
              <span>What it is</span>
              <span>In a line</span>
            </div>
            {d.places.map((r, i) => (
              <div key={r.key} className="fg-row">
                <input aria-label={`Place ${i + 1}: name`} placeholder="Name" value={r.name} onChange={(e) => setPlace(r.key, { name: e.target.value })} />
                <select aria-label={`Place ${i + 1}: what it is`} value={r.kind} onChange={(e) => setPlace(r.key, { kind: e.target.value as PlaceKind })}>
                  {PLACE_KINDS.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
                <input aria-label={`Place ${i + 1}: in a line`} placeholder="In a line" value={r.line} onChange={(e) => setPlace(r.key, { line: e.target.value })} />
                <RowButtons what={`place ${i + 1}`} onSurprise={() => void surprisePlace(r.key)} onRemove={() => setD((x) => ({ ...x, places: x.places.filter((y) => y.key !== r.key), people: x.people.map((y) => (y.where === r.key ? { ...y, where: '' } : y)) }))} />
              </div>
            ))}
            <button type="button" className="small ghost fg-add" onClick={() => setD((x) => ({ ...x, places: [...x.places, placeRow('Other place')] }))}>
              <Ico as={Plus} /> Another place
            </button>
          </fieldset>
          <fieldset className="fg-block">
            <legend>People</legend>
            <div className="fg-cols fg-cols-people small muted" aria-hidden="true">
              <span>Name</span>
              <span>Who they are</span>
              <span>In a line</span>
              <span>Where</span>
            </div>
            {d.people.map((r, i) => (
              <div key={r.key} className="fg-row fg-row-person">
                <input aria-label={`Person ${i + 1}: name`} placeholder="Name" value={r.name} onChange={(e) => setPerson(r.key, { name: e.target.value })} />
                <input aria-label={`Person ${i + 1}: who they are`} placeholder="e.g. innkeeper" value={r.role} onChange={(e) => setPerson(r.key, { role: e.target.value })} />
                <input aria-label={`Person ${i + 1}: in a line`} placeholder="In a line" value={r.line} onChange={(e) => setPerson(r.key, { line: e.target.value })} />
                <select aria-label={`Person ${i + 1}: where`} value={whereOptions.some((o) => o.value === r.where) ? r.where : ''} onChange={(e) => setPerson(r.key, { where: e.target.value })}>
                  <option value="">{`In ${townName}`}</option>
                  {whereOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      At {o.label}
                    </option>
                  ))}
                </select>
                <RowButtons what={`person ${i + 1}`} onSurprise={() => void surprisePerson(r.key)} onRemove={() => setD((x) => ({ ...x, people: x.people.filter((y) => y.key !== r.key) }))} />
              </div>
            ))}
            <button type="button" className="small ghost fg-add" onClick={() => setD((x) => ({ ...x, people: [...x.people, personRow()] }))}>
              <Ico as={Plus} /> Another person
            </button>
          </fieldset>
          <p className="fg-gm-note small">
            <Ico as={Eye} /> Each one becomes a page of its own, inside {townName}, GM only. Their secrets from Surprise me go in a GM-only passage.
          </p>
        </>
      )}
    </form>
  )
}

/** A generated person's page text, as the Generators page writes it (the secret in a GM-only passage). */
function npcBody(n: { manner: string; ancestry: string; role: string; look: string; wants: string; secret: string }) {
  return `${capital(personWithLook(n))}.\n\n**Wants:** ${n.wants}.\n\n:::gm\n**Secret:** ${n.secret}.\n:::`
}

function RowButtons({ what, onSurprise, onRemove }: { what: string; onSurprise: () => void; onRemove: () => void }) {
  return (
    <span className="fg-row-buttons">
      <button type="button" className="ghost fg-dice" aria-label={`Surprise me: ${what}`} title="Surprise me" onClick={onSurprise}>
        <Ico as={DiceFive} />
      </button>
      <button type="button" className="ghost fg-dice" aria-label={`Take out ${what}`} title="Take this row out" onClick={onRemove}>
        <Ico as={X} />
      </button>
    </span>
  )
}

// ---------- 4. the first session ----------

interface SceneRow {
  key: string
  text: string
  where: string
}
interface SessionDraft {
  title: string
  start: string
  scenes: SceneRow[]
  clues: string
  fight: { name: string; foes: string[]; scene: string }
}
const sceneRow = (): SceneRow => ({ key: newId(), text: '', where: '' })
const freshSession = (): SessionDraft => ({ title: 'Session 1', start: '', scenes: [sceneRow(), sceneRow(), sceneRow()], clues: '', fight: { name: '', foes: ['', ''], scene: '' } })

function SessionStep({ world, walk, made, formId, onDone, setFoot }: StepProps) {
  const once = useOnce()
  const [d, setD, clear] = useDraft<SessionDraft>(world, 'session', freshSession)
  const has = !!made.session
  const c = made.campaign
  const filled = d.scenes.filter((r) => r.text.trim())
  const foes = foesOf(d.fight.foes)
  useFoot(setFoot, !c ? 'Make the campaign first' : has ? 'Next' : 'Make the session', !c)
  const wheres = [...(made.town ? [made.town] : []), ...made.places]
  const setFight = (f: Partial<SessionDraft['fight']>) => setD((x) => ({ ...x, fight: { ...x.fight, ...f } }))

  /** Three scenes and a fight from the town and its people, into the empty rows only. */
  const suggest = async () => {
    const s = (await surprise()).suggestScenes(made)
    setD((x) => {
      // Each idea goes into the next empty row, or a new one; a row with words in it is left alone.
      const scenes = [...x.scenes]
      let fightKey = ''
      for (const idea of s.scenes) {
        const at = scenes.findIndex((r) => !r.text.trim())
        const row = at >= 0 ? { ...scenes[at], text: idea.text, where: idea.where } : { key: newId(), text: idea.text, where: idea.where }
        if (at >= 0) scenes[at] = row
        else scenes.push(row)
        if (idea.fight) fightKey = row.key
      }
      const fightEmpty = !x.fight.name.trim() && x.fight.foes.every((l) => !l.trim())
      return { ...x, start: x.start.trim() ? x.start : s.start, scenes, fight: fightEmpty ? { name: s.fight.name, foes: s.fight.foes, scene: fightKey } : x.fight }
    })
  }

  const save = async () => {
    if (!c) return
    if (has) return onDone()
    const present = (where: string) => made.people.filter((p) => p.parentId === where).map((p) => p.id)
    const { session, undo } = await makeSession(world.id, c.id, {
      title: d.title,
      start: d.start,
      scenes: filled.map((r) => ({ text: r.text, placeId: r.where || undefined, presentIds: r.where ? present(r.where) : [], fight: d.fight.scene === r.key })),
      clues: d.clues.split('\n').map((l) => l.trim()).filter(Boolean),
      fight: foes.length ? { name: d.fight.name.trim(), foes } : undefined,
    })
    const before = readWalk(world.id) ?? walk
    writeWalk(world.id, { sessionId: session.id })
    toast(`Planned #${session.number} ${session.title}.`, async () => {
      await undo()
      writeWalk(world.id, { sessionId: before.sessionId })
    })
    clear(freshSession())
    onDone()
  }

  if (has) {
    const s = made.session!
    const prep = s.prep
    return (
      <form id={formId} className="form fg-form fg-narrow" onSubmit={(e) => (e.preventDefault(), void once(save))}>
        <div className="fg-made">
          <span className="small muted">Planned</span>
          <p>
            <strong>
              #{s.number} {s.title}
            </strong>
            : {prep?.scenes.length ?? 0} {prep?.scenes.length === 1 ? 'scene' : 'scenes'}
            {prep?.encounters.length ? `, and “${prep.encounters[0].name}” ready to run` : ''}.
          </p>
          {!!prep?.scenes.length && (
            <ol className="fg-plan">
              {prep.scenes.map((x) => (
                <li key={x.id}>
                  {x.text}
                  {x.encounterId && (
                    <span className="muted small">
                      {' '}
                      · <Ico as={Sword} /> fight
                    </span>
                  )}
                </li>
              ))}
            </ol>
          )}
          <Link className="button small" to={`${worldPath(world.id)}/s/${s.id}?tab=prep`}>
            Open its plan
          </Link>
        </div>
      </form>
    )
  }
  return (
    <form id={formId} className="form fg-form" onSubmit={(e) => (e.preventDefault(), void once(save))}>
      <div className="fg-surprise">
        <button type="button" onClick={() => void suggest()} disabled={!made.town && !made.people.length}>
          <Ico as={DiceFive} /> Suggest scenes
        </button>
        <span className="small muted">{made.town ? `Three scenes and a fight built from ${made.town.name} and its people, in the empty rows. Change anything.` : 'Make the town first and the app can suggest scenes from it.'}</span>
      </div>
      <div className="fg-two">
        <label>
          Its name
          <input value={d.title} onChange={(e) => setD((x) => ({ ...x, title: e.target.value }))} />
        </label>
        <label>
          How it opens
          <input value={d.start} onChange={(e) => setD((x) => ({ ...x, start: e.target.value }))} placeholder="Optional: drop the players straight into something" />
        </label>
      </div>
      <fieldset className="fg-block">
        <legend>
          <Ico as={FilmSlate} /> Scenes you expect
        </legend>
        {d.scenes.map((r, i) => (
          <div key={r.key} className="fg-row fg-row-scene">
            <span className="fg-num" aria-hidden="true">
              {i + 1}
            </span>
            <input aria-label={`Scene ${i + 1}`} placeholder={i === 0 ? 'e.g. Ambush at the ford' : 'What might happen'} value={r.text} onChange={(e) => setD((x) => ({ ...x, scenes: x.scenes.map((y) => (y.key === r.key ? { ...y, text: e.target.value } : y)) }))} />
            <select aria-label={`Scene ${i + 1}: where`} value={wheres.some((p) => p.id === r.where) ? r.where : ''} onChange={(e) => setD((x) => ({ ...x, scenes: x.scenes.map((y) => (y.key === r.key ? { ...y, where: e.target.value } : y)) }))}>
              <option value="">Where? (any)</option>
              {wheres.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button type="button" className="ghost fg-dice" aria-label={`Take out scene ${i + 1}`} title="Take this row out" onClick={() => setD((x) => ({ ...x, scenes: x.scenes.filter((y) => y.key !== r.key) }))}>
              <Ico as={X} />
            </button>
          </div>
        ))}
        <button type="button" className="small ghost fg-add" onClick={() => setD((x) => ({ ...x, scenes: [...x.scenes, sceneRow()] }))}>
          <Ico as={Plus} /> Another scene
        </button>
      </fieldset>
      <fieldset className="fg-block">
        <legend>
          <Ico as={Sword} /> A fight, ready to run <Help topic="firstGameFight" />
        </legend>
        <div className="fg-two">
          <label>
            Its name
            <input value={d.fight.name} onChange={(e) => setFight({ name: e.target.value })} placeholder="e.g. Bandits at the ford" />
          </label>
          <label>
            In which scene?
            <select value={filled.some((r) => r.key === d.fight.scene) ? d.fight.scene : ''} onChange={(e) => setFight({ scene: e.target.value })}>
              <option value="">None yet</option>
              {filled.map((r, i) => (
                <option key={r.key} value={r.key}>
                  {i + 1}. {r.text}
                </option>
              ))}
            </select>
          </label>
        </div>
        <span className="small muted">Who’s in it, a line each: how many, what, and HP and AC if you like.</span>
        {d.fight.foes.map((line, i) => {
          const f = foeOf(line)
          return (
            <div key={i} className="fg-foe">
              <input aria-label={`Foes, line ${i + 1}`} placeholder={i === 0 ? 'e.g. 4 bandits hp 11 ac 12' : 'e.g. bandit captain hp 65 ac 15'} value={line} onChange={(e) => setFight({ foes: d.fight.foes.map((x, j) => (j === i ? e.target.value : x)) })} />
              {f && <span className="small muted">{foeWords(f)}</span>}
            </div>
          )
        })}
        <button type="button" className="small ghost fg-add" onClick={() => setFight({ foes: [...d.fight.foes, ''] })}>
          <Ico as={Plus} /> Another line
        </button>
      </fieldset>
      <details className="fg-block fg-clues" open={!!d.clues.trim()}>
        <summary>Secrets and clues (optional)</summary>
        <label>
          A line each: things the players might find out
          <TextArea rows={3} value={d.clues} onChange={(e) => setD((x) => ({ ...x, clues: e.target.value }))} box="first-game-clues" />
        </label>
      </details>
    </form>
  )
}

// ---------- 5. what players will see ----------

function PlayersStep({ world, walk, made, formId, onDone, setFoot }: StepProps) {
  const once = useOnce()
  const { ask, dialog } = useReview()
  const c = made.campaign
  // A hidden campaign is ticked only when it would be the one players see (as What players will see does).
  const campaignHidden = c?.visibility === 'gm' ? c : undefined
  const campaignTicked = campaignHidden && made.campaigns.filter((x) => x.visibility !== 'gm').length === 0
  const party = made.party.filter((e) => e.visibility !== 'players')
  const town = [...(made.town ? [made.town] : []), ...made.places].filter((e) => e.visibility !== 'players')
  const people = made.people.filter((e) => e.visibility !== 'players')
  const [picked, setPicked] = useState<Set<string>>()
  const ticks = picked ?? new Set([...(campaignTicked ? [campaignHidden.id] : []), ...party.map((e) => e.id), ...town.map((e) => e.id)])
  const flip = (ids: string[], on: boolean) => {
    const next = new Set(ticks)
    for (const id of ids) {
      if (on) next.add(id)
      else next.delete(id)
    }
    setPicked(next)
  }
  const pickPages = [...party, ...town, ...people].filter((e) => ticks.has(e.id))
  const pickCampaign = campaignHidden && ticks.has(campaignHidden.id) ? campaignHidden : undefined
  const total = pickPages.length + (pickCampaign ? 1 : 0)
  const answered = !!walk.players
  const nothingLeft = !campaignHidden && !party.length && !town.length && !people.length
  useFoot(setFoot, answered || nothingLeft ? 'Next' : total ? `${onPhone() ? 'Reveal' : 'Review and reveal'} ${total} ${total === 1 ? 'thing' : 'things'}…` : 'Keep the rest GM only', false, answered || nothingLeft || !total ? undefined : 'Not yet')

  const reveal = async () => {
    if (answered || nothingLeft || !total) {
      if (!answered) writeWalk(world.id, { players: 'kept' })
      return onDone()
    }
    // The same review, secret-name check, writes and one Undo as What players will see.
    const ok = await revealPicked(ask, { pages: pickPages, campaigns: pickCampaign ? [pickCampaign] : [], all: made.all }, { done: () => writeWalk(world.id, { players: 'revealed' }), undone: () => writeWalk(world.id, { players: undefined }) })
    if (!ok) return
    setPicked(undefined)
    onDone()
  }

  // What players get now, in words: the campaign and the characters (12b), and anything else already shown.
  const shownParty = made.party.filter((e) => e.visibility === 'players')
  const shownOther = made.all.filter((e) => e.visibility === 'players' && e.type !== 'pc').length
  const now = [
    c && c.visibility !== 'gm' ? <>the campaign “{c.name}”</> : null,
    shownParty.length ? <>{shownParty.length === 1 ? 'the character' : `the party’s ${shownParty.length} characters`} ({shownParty.map((p) => p.name).join(', ')})</> : null,
    shownOther ? <>{shownOther} other {shownOther === 1 ? 'page' : 'pages'}</> : null,
  ].filter(Boolean) as ReactNode[]
  return (
    <form id={formId} className="form fg-form fg-narrow" onSubmit={(e) => (e.preventDefault(), void once(reveal))}>
      <p className="fg-now">
        {now.length ? (
          <>
            Players already get{' '}
            {now.map((x, i) => (
              <span key={i}>
                {i ? (i === now.length - 1 ? ' and ' : ', ') : ''}
                {x}
              </span>
            ))}
            .
          </>
        ) : (
          'Right now players get nothing of this world.'
        )}{' '}
        <Help topic="whatPlayersGet" />
      </p>
      {answered ? (
        <p className="fg-gm-note">
          <Ico as={CheckCircle} weight="fill" /> {walk.players === 'revealed' ? 'Revealed. Players get what you ticked; the rest stays GM only.' : 'Kept as it is.'} Each page’s own Reveal can change it later.
        </p>
      ) : nothingLeft ? null : (
        <div className="fg-ticks">
          {campaignHidden && (
            <fieldset>
              <legend>The campaign</legend>
              <TickBox id={campaignHidden.id} name={campaignHidden.name} ticks={ticks} flip={flip} />
            </fieldset>
          )}
          {party.length > 0 && <TickGroup title="The party" items={party} ticks={ticks} flip={flip} />}
          {town.length > 0 && <TickGroup title={made.town ? `${made.town.name} and its places` : 'The places'} items={town} ticks={ticks} flip={flip} />}
          {people.length > 0 && (
            <>
              <TickGroup title="People" items={people} ticks={ticks} flip={flip} />
              <p className="small muted fg-indent">Left unticked: players meet them first. Reveal each from their page when they do.</p>
            </>
          )}
        </div>
      )}
      <div className="fg-stays">
        <strong className="small">Stays GM only whatever you tick</strong>
        <ul className="small muted">
          <li>{made.session ? `#${made.session.number} ${made.session.title}: its plan, scenes and fight.` : 'The session and its plan.'}</li>
          <li>Your GM notes and GM-only passages on every page, the generators’ secrets among them.</li>
        </ul>
      </div>
      {dialog}
    </form>
  )
}

// ---------- 6. when do you play ----------

function PlayStep({ world, walk, made }: StepProps) {
  const s = made.session
  const shownPages = made.all.filter((e) => e.visibility === 'players').length
  // “System agnostic” is what a campaign gets when no game was picked in step 1: said here, before the first session is prepared.
  const noGame = made.campaign?.system === GAME_SYSTEMS[0]
  return (
    <div className="fg-ready">
      <ul className="fg-sum">
        <li data-ok={made.campaign ? '' : undefined}>
          <Ico as={Flag} />{' '}
          <span>
            {made.campaign ? (
              <>
                <strong>{made.campaign.name}</strong> · {noGame ? 'no game picked, so no rules in particular' : made.campaign.system}
                {noGame && walk.state === 'on' && (
                  <>
                    {'. '}
                    <button type="button" className="link" onClick={() => writeWalk(world.id, { step: 0 })}>
                      Pick a game
                    </button>
                  </>
                )}
              </>
            ) : (
              'No campaign yet'
            )}
          </span>
        </li>
        <li data-ok={made.party.length ? '' : undefined}>
          <Ico as={UsersThree} /> <span>{made.party.length ? made.party.map((p) => p.name).join(', ') : 'No party yet (players can write up their own)'}</span>
        </li>
        <li data-ok={made.town ? '' : undefined}>
          <Ico as={Buildings} />{' '}
          <span>
            {made.town ? (
              <>
                <strong>{made.town.name}</strong>, {made.places.length} {made.places.length === 1 ? 'place' : 'places'} and {made.people.length} {made.people.length === 1 ? 'person' : 'people'}
              </>
            ) : (
              'No town yet'
            )}
          </span>
        </li>
        <li data-ok={s ? '' : undefined}>
          <Ico as={FilmSlate} />{' '}
          <span>
            {s ? (
              <>
                <strong>
                  #{s.number} {s.title}
                </strong>
                , {s.prep?.scenes.length ?? 0} {s.prep?.scenes.length === 1 ? 'scene' : 'scenes'}
                {s.prep?.encounters.length ? ' and a fight' : ''}
              </>
            ) : (
              'No session yet'
            )}
          </span>
        </li>
        <li data-ok={walk.players ? '' : undefined}>
          <Ico as={Eye} />{' '}
          <span>
            Players get {shownPages} {shownPages === 1 ? 'page' : 'pages'}
            {made.campaign?.visibility === 'players' ? ' and the campaign' : ''}
          </span>
        </li>
      </ul>
      {s ? (
        <>
          <PlayDay session={s} made={made} />
          <div className="fg-go">
            <Link className="button primary fg-big" to={`${worldPath(world.id)}/s/${s.id}?tab=prep`} onClick={() => writeWalk(world.id, { state: 'away' })}>
              <Ico as={NotePencil} /> Start prep
            </Link>
            {/* (tonight's game: no day to wait for) */}
            <StartPlayingButton session={s} className="" />
            <button type="button" className="ghost" onClick={() => writeWalk(world.id, { state: 'done' })}>
              Go to the Desk
            </button>
          </div>
        </>
      ) : (
        <p className="muted">Make the first session (step 4), and the day you play it is picked here.</p>
      )}
      <p className="small muted">Whenever you like: a map in Atlas, and inviting your players. Getting started on the Desk keeps what is left.</p>
    </div>
  )
}

/** The day of the first session: its own date box, as on the session's page, saved as it is picked. */
function PlayDay({ session, made }: { session: NonNullable<Made['session']>; made: Made }) {
  const [typing, setTyping] = useState<string>()
  const seen = made.campaign && datePlayersSee(session, made.campaign)
  const words =
    seen === 'yes' ? 'Players see this date as their next game.' : seen ? 'Players don’t see this date yet.' : session.date ? '' : 'Not sure yet? Leave it empty: the Desk asks again.'
  return (
    <div className="fg-day">
      <label>
        The day you play
        <input
          type="date"
          value={typing ?? session.date}
          onChange={(e) => {
            // Typed on a keyboard, a year arrives a digit at a time (“0002”): kept in the box until it is one.
            const date = e.target.value
            setTyping(date)
            if (date >= '1900') saving(setPlayDate(session, date))
          }}
          onBlur={() => {
            if (typing === '' && session.date) saving(setPlayDate(session, ''))
            setTyping(undefined)
          }}
        />
      </label>
      {words && (
        <p className="small muted" role="status">
          {words}
        </p>
      )}
    </div>
  )
}
