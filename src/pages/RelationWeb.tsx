import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Empty, Skeleton } from '../components'
import { type Entity } from '../db'
import { Help } from '../help'
import { stillReading, useVisibleEntities, useWorld } from '../hooks'
import { byKeyboard, keepFocus } from '../keepFocus'
import { AddRelation, familyOf, linksOf, toneOf } from '../relations'
import { familyTie } from '../familyWords'
import { PagePicker } from '../PagePicker'
import { useViewMode } from '../viewMode'
import { Ico, TypeIcon } from '../icons'
import { Graph, TreeStructure } from '@phosphor-icons/react'
import { pagePath } from '../paths'
import { textWidth } from '../textWidth'
import { useCharacterOwners } from '../players/owners'
import { useNoCampaign, useWordsHere } from '../building'
import { forDevice, onPhone } from '../onPhone'

interface Edge {
  id: string
  from: string
  to: string
  kind: string
}

type Pos = Record<string, { x: number; y: number }>

/**
 * The relationship web: every page with a link, drawn as a web you can drag about, plus a family
 * tree drawn by generation. Click someone to focus on them and the people around them.
 */
export default function RelationWeb() {
  const { worldId } = useWorld()
  const { isGM, previewAs } = useViewMode()
  const { world } = useWorld()
  const noCampaign = useNoCampaign()
  const noGame = noCampaign && !world?.shared?.memberOf
  const entities = useVisibleEntities(worldId)
  const { owners } = useCharacterOwners(world)
  const [params, setParams] = useSearchParams()
  const asked = params.get('focus') ?? ''
  const mode = params.get('view') === 'family' ? 'family' : 'web'
  // Each change of view or of who's in the middle is a step back can return to.
  const setParam = (k: string, v: string) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v)
    else next.delete(k)
    setParams(next)
  }

  const byId = useMemo(() => new Map(entities.map((e) => [e.id, e])), [entities])
  const allEdges = useMemo(() => {
    const out: Edge[] = []
    for (const e of entities) for (const r of e.relations ?? []) if (byId.has(r.to)) out.push({ id: r.id, from: e.id, to: r.to, kind: r.kind })
    return out
  }, [entities, byId])
  // Which kinds of page to draw. A big world starts with just its people and factions, or the web is a tangle.
  const big = new Set(allEdges.flatMap((x) => [x.from, x.to])).size > 60
  const show = (params.get('show') ?? (big ? 'people' : 'all')) as keyof typeof SHOW
  const edges = useMemo(() => {
    const types = SHOW[show]?.types
    return types ? allEdges.filter((x) => types.includes(byId.get(x.from)!.type) && types.includes(byId.get(x.to)!.type)) : allEdges
  }, [allEdges, byId, show])

  // It opens on one person, not a tangle of everyone: a player's own character, else the most
  // connected player character, else the most connected page. "Everyone" is a choice (focus=all).
  const linked = useMemo(() => {
    const n = new Map<string, number>()
    for (const x of mode === 'family' ? edges.filter((x) => familyOf(x.kind)) : edges) for (const id of [x.from, x.to]) n.set(id, (n.get(id) ?? 0) + 1)
    return n
  }, [edges, mode])
  const mine = entities.find(
    (e) => e.type === 'pc' && linked.has(e.id) && ((owners.get(e.id)?.mine && !owners.get(e.id)?.pending) || previewAs?.characterNames.some((n) => n.toLowerCase() === e.name.toLowerCase())),
  )
  const most = (pick: (e: Entity) => boolean) => [...linked.entries()].filter(([id]) => byId.get(id) && pick(byId.get(id)!)).sort((a, b) => b[1] - a[1])[0]?.[0]
  const focus = asked === 'all' ? '' : asked && byId.has(asked) ? asked : (mine?.id ?? (linked.size > 12 ? (most((e) => e.type === 'pc') ?? most(() => true) ?? '') : ''))

  // Everyone, in a big world, is a tangle that takes a while to set out: the web draws the best-connected
  // first, with a button for all (the owner's question 29). A family tree is read whole, so it always is.
  const everyone = params.get('everyone') === '1'
  const many = mode === 'web' && !focus && linked.size > FIRST_FEW
  const [shownEdges, reach] = useMemo((): [Edge[], number] => {
    const list = mode === 'family' ? edges.filter((x) => familyOf(x.kind)) : edges
    if (!focus) {
      if (!many || everyone) return [list, 0]
      const few = new Set([...linked].sort((a, b) => b[1] - a[1]).slice(0, FIRST_FEW).map(([id]) => id))
      return [list.filter((x) => few.has(x.from) && few.has(x.to)), 0]
    }
    // Around one person: everyone within two steps (the whole family, for the tree). When two steps
    // is most of the world, one step: a web you can read beats one with everybody in it.
    const around = (steps: number) => {
      const near = new Set([focus])
      for (let step = 0; step < steps; step++)
        for (const x of list)
          if (near.has(x.from) || near.has(x.to)) {
            near.add(x.from)
            near.add(x.to)
          }
      return near
    }
    let steps = mode === 'family' ? 50 : 2
    const near = around(steps)
    if (mode !== 'family' && near.size > 24) {
      // One step: just their own links, drawn as a star.
      steps = 1
      return [list.filter((x) => x.from === focus || x.to === focus), steps]
    }
    return [list.filter((x) => near.has(x.from) && near.has(x.to)), steps]
  }, [edges, focus, mode, linked, many, everyone])
  const nodeIds = useMemo(() => [...new Set(shownEdges.flatMap((x) => [x.from, x.to]))], [shownEdges])

  const focused = focus ? byId.get(focus) : undefined
  const people = useMemo(() => {
    const ids = new Set(edges.flatMap((x) => [x.from, x.to]))
    return entities.filter((e) => ids.has(e.id))
  }, [entities, edges])

  return (
    <div className="page wide">
      <header className="page-header">
        <h1>
          <Ico as={Graph} /> Relationships <Help topic="relationWeb" />
        </h1>
        <div className="row wrap web-controls">
          <div className="segmented">
            <button className={mode === 'web' ? 'on' : ''} aria-pressed={mode === 'web'} onClick={() => setParam('view', '')}>
              Web
            </button>
            <button className={mode === 'family' ? 'on' : ''} aria-pressed={mode === 'family'} onClick={() => setParam('view', 'family')}>
              <Ico as={TreeStructure} /> Family tree
            </button>
          </div>
          <select value={show} onChange={(e) => setParam('show', e.target.value)} aria-label="Which pages to show">
            {Object.entries(SHOW).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
          {/* Type to find who goes in the middle; Clear (or Show everyone) draws everyone (CAMPAIGN-8). */}
          <PagePicker entities={people} value={focus && focus !== 'all' ? focus : ''} onPick={(id) => setParam('focus', id || 'all')} placeholder="Around… (everyone)" label="Who’s in the middle" className="web-around" />
        </div>
      </header>
      {stillReading(entities) ? (
        <Skeleton />
      ) : nodeIds.length === 0 ? (
        <Empty>
          {mode === 'family'
            ? 'No family links yet. On a character’s page, use Relationships to add “mother of”, “son of”, “married to”, “sister of”, “ancestor of” or the like.'
            : isGM
              ? 'No links yet. Open any page and use the Relationships box to say who knows, serves, loves or hates whom.'
              : noGame
                ? 'No relationships are public yet.'
                : 'Your GM hasn’t shared any relationships yet.'}
          {isGM && entities.length > 0 && <FirstTie entities={entities} onAdded={(id) => setParam('focus', id)} />}
        </Empty>
      ) : (
        <>
        {many && (
          <p className="row wrap web-few">
            <span className="muted">
              {everyone ? `All ${linked.size.toLocaleString()} are drawn.` : `The ${nodeIds.length} with the most links are drawn, of ${linked.size.toLocaleString()}.`}
            </span>
            <button className="small" onClick={() => setParam('everyone', everyone ? '' : '1')}>
              {everyone ? 'Show the best-connected' : `Show all ${linked.size.toLocaleString()}`}
            </button>
          </p>
        )}
        <div className="web-layout">
          {mode === 'web' ? (
            <WebGraph key={nodeIds.join(',')} nodeIds={nodeIds} edges={shownEdges} byId={byId} focus={focus} onPick={(id) => setParam('focus', id)} />
          ) : (
            <FamilyTree nodeIds={nodeIds} edges={shownEdges} byId={byId} focus={focus} onPick={(id) => setParam('focus', id)} />
          )}
          {focused && (
            <aside className="web-side card">
              <h2>
                <Link to={`${pagePath(worldId, focused.id)}`}>
                  <TypeIcon type={focused.type} /> {focused.name}
                </Link>
              </h2>
              {focused.summary && <p className="muted">{focused.summary}</p>}
              {isGM && <WebAdd key={focused.id} focused={focused} entities={entities} />}
              <ul className="entity-list relation-list">
                {linksOf(focused, entities).map(({ rel, other, label, back }) => {
                  const to = (
                    <button className="link" onClick={() => setParam('focus', other.id)}>
                      {other.name}
                    </button>
                  )
                  return (
                    <li key={rel.id} className={`tone-${toneOf(rel.kind)}`}>
                      {back ? (
                        <>
                          {to} <span className="muted">{label} {focused.name}</span>
                        </>
                      ) : (
                        <>
                          <span className="muted">{label}</span> {to}
                        </>
                      )}
                    </li>
                  )
                })}
              </ul>
              <button className="small" onClick={() => setParam('focus', 'all')}>
                Show everyone
              </button>
              {mode === 'web' && (
                <p className="muted small">
                  {!asked && (mine?.id === focused.id ? 'Your character, and ' : 'Starting here, with ')}
                  {!asked ? 'everyone' : 'Everyone'} {reach === 1 ? 'linked to them directly' : 'within two links'}.{!asked && forDevice(' Pick someone else above, or click a name.')}
                </p>
              )}
            </aside>
          )}
        </div>
        </>
      )}
    </div>
  )
}

/** "+ Relationship" in the side panel: the page's own add form, for the page in focus (the owner's answer 16g). */
function WebAdd({ focused, entities }: { focused: Entity; entities: Entity[] }) {
  const [adding, setAdding] = useState<false | 'mouse' | 'keys'>(false)
  return adding ? (
    <AddRelation
      entity={focused}
      entities={entities}
      focusFirst={adding === 'keys'}
      onDone={() => {
        keepFocus(() => document.querySelector<HTMLElement>('[data-add-relation]'))
        setAdding(false)
      }}
    />
  ) : (
    <button className="small" data-add-relation onClick={(e) => setAdding(byKeyboard(e) ? 'keys' : 'mouse')}>
      + Relationship
    </button>
  )
}

/** “+ Relationship” where nobody has a tie yet: who it starts from, then the same form (HISTORY-31). */
function FirstTie({ entities, onAdded }: { entities: Entity[]; onAdded: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState('')
  const who = entities.find((e) => e.id === from)
  if (!open)
    return (
      <p>
        <button className="primary" onClick={() => setOpen(true)}>
          + Relationship
        </button>
      </p>
    )
  return (
    <div className="first-tie">
      <PagePicker entities={entities.filter((e) => e.type !== 'table')} value={from} onPick={setFrom} placeholder="Who is it about?" label="Who is it about?" />
      {who && <AddRelation key={who.id} entity={who} entities={entities} focusFirst onDone={() => onAdded(who.id)} />}
    </div>
  )
}

const SHOW: Record<string, { label: string; types?: Entity['type'][] }> = {
  people: { label: 'People and factions', types: ['npc', 'pc', 'faction', 'deity'] },
  all: { label: 'Every kind of page' },
}

/** How many the web of everyone draws before “Show all” is pressed. */
const FIRST_FEW = 150

const NODE_W = 150
const NODE_H = 34

/**
 * A simple force layout: linked people pull together, everyone pushes apart. The sums run on plain
 * lists of numbers: with some 900 linked people and every pair of them weighed 300 times over, looking
 * each one up by name froze the app (SPEED-2).
 */
function layout(ids: string[], edges: Edge[]): Pos {
  const n = ids.length
  const x = new Float64Array(n)
  const y = new Float64Array(n)
  const fx = new Float64Array(n)
  const fy = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2
    x[i] = Math.cos(t) * 60 * Math.sqrt(n)
    y[i] = Math.sin(t) * 60 * Math.sqrt(n)
  }
  const at = new Map(ids.map((id, i) => [id, i]))
  const ends = edges.map((e) => [at.get(e.from)!, at.get(e.to)!])
  const ideal = 190
  const push = ideal * ideal * 0.5
  for (let iter = 0; iter < 300; iter++) {
    const cool = 1 - iter / 300
    fx.fill(0)
    fy.fill(0)
    for (let i = 0; i < n; i++) {
      const xi = x[i]
      const yi = y[i]
      let sumX = 0
      let sumY = 0
      for (let j = i + 1; j < n; j++) {
        let dx = xi - x[j]
        let dy = yi - y[j]
        let d2 = dx * dx + dy * dy
        if (d2 < 1) {
          // Two people on the same spot: nudge them apart (by index, so the layout is the same every time).
          dx = i - j
          dy = 1
          d2 = dx * dx + 1
        }
        const f = push / d2
        dx *= f
        dy *= f
        sumX += dx
        sumY += dy
        fx[j] -= dx
        fy[j] -= dy
      }
      fx[i] += sumX
      fy[i] += sumY
    }
    for (const [a, b] of ends) {
      const dx = x[b] - x[a]
      const dy = y[b] - y[a]
      const d = Math.sqrt(dx * dx + dy * dy) || 1
      const f = (d - ideal) / d / 2
      fx[a] += dx * f
      fy[a] += dy * f
      fx[b] -= dx * f
      fy[b] -= dy * f
    }
    for (let i = 0; i < n; i++) {
      // A gentle pull to the middle keeps separate groups from drifting away.
      const gx = fx[i] - x[i] * 0.01
      const gy = fy[i] - y[i] * 0.01
      const len = Math.sqrt(gx * gx + gy * gy) || 1
      const step = Math.min(len, 30 * cool + 1)
      x[i] += (gx / len) * step
      y[i] += (gy / len) * step
    }
  }
  return Object.fromEntries(ids.map((id, i) => [id, { x: x[i], y: y[i] }]))
}

/** The most people a web can have and still be given room for every name (beyond that it is a tangle whatever is done). */
const ROOMY = 300

/**
 * The web set out for the frame it is drawn in: the layout above keeps who is near whom, is spread over
 * the frame (a chain of four fills it rather than being one thin string), and then names that overlap
 * push each other apart, and a name with somebody else's line running behind it steps aside. When there
 * are more names than the frame has room for, the frame grows, so everything is drawn a little smaller.
 */
function setOut(ids: string[], edges: Edge[], width: Record<string, number>, frame: { w: number; h: number }): { pos: Pos; box: Box } {
  const start = layout(ids, edges)
  const n = ids.length
  const padX = NODE_W / 2 + 16
  const padY = NODE_H / 2 + 16
  const grow = Math.max(1, Math.sqrt((n * (NODE_W + 40) * (NODE_H + 34) * (n > 60 ? 1.3 : 1)) / (frame.w * frame.h)))
  const W = frame.w * grow
  const H = frame.h * grow
  const xs = ids.map((id) => start[id].x)
  const ys = ids.map((id) => start[id].y)
  const span = (list: number[]) => [Math.min(...list), Math.max(...list)]
  const [x0, x1] = span(xs)
  const [y0, y1] = span(ys)
  // No further apart than the layout meant, but a thin string may be opened out.
  const kx = Math.min(1.25, (W - 2 * padX) / Math.max(1, x1 - x0))
  const ky = Math.min(1.25, (H - 2 * padY) / Math.max(1, y1 - y0))
  const x = xs.map((v) => W / 2 + (v - (x0 + x1) / 2) * kx)
  const y = ys.map((v) => H / 2 + (v - (y0 + y1) / 2) * ky)
  const half = ids.map((id) => (width[id] ?? NODE_W) / 2)
  // The zoom buttons' corner.
  const zoom = { w: 150 * grow, h: 58 * grow }
  const at = new Map(ids.map((id, i) => [id, i]))
  const lines = [...new Map(edges.map((e) => [[e.from, e.to].sort().join(':'), [at.get(e.from)!, at.get(e.to)!] as const])).values()]
  const keepIn = (i: number) => {
    x[i] = Math.min(W - half[i] - 8, Math.max(half[i] + 8, x[i]))
    y[i] = Math.min(H - NODE_H / 2 - 8, Math.max(NODE_H / 2 + 8, y[i]))
    if (x[i] + half[i] > W - zoom.w && y[i] - NODE_H / 2 < zoom.h) {
      if (zoom.h - (y[i] - NODE_H / 2) <= x[i] + half[i] - (W - zoom.w)) y[i] = zoom.h + NODE_H / 2
      else x[i] = W - zoom.w - half[i]
    }
  }
  for (let round = 0; round < (n > 60 ? 600 : 240); round++) {
    let moved = false
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        // Room between two names for the words on a line: more above and below than beside.
        const ox = half[i] + half[j] + 14 - Math.abs(x[i] - x[j])
        const oy = NODE_H + 22 - Math.abs(y[i] - y[j])
        if (ox <= 0 || oy <= 0) continue
        moved = true
        if (oy < ox) {
          const d = ((y[i] < y[j] || (y[i] === y[j] && i < j) ? -1 : 1) * (oy + 1)) / 2
          y[i] += d
          y[j] -= d
        } else {
          const d = ((x[i] < x[j] || (x[i] === x[j] && i < j) ? -1 : 1) * (ox + 1)) / 2
          x[i] += d
          x[j] -= d
        }
      }
    // (weighing every name against every line is only worth it in a web small enough to follow a line in)
    if (n <= 60 && round < 180)
      for (const [a, b] of lines) {
        const dx = x[b] - x[a]
        const dy = y[b] - y[a]
        const len = Math.hypot(dx, dy) || 1
        for (let i = 0; i < n; i++) {
          if (i === a || i === b) continue
          const t = ((x[i] - x[a]) * dx + (y[i] - y[a]) * dy) / (len * len)
          if (t <= 0.02 || t >= 0.98) continue
          // How far the line passes from the name's middle, and how near is too near at the line's slant.
          const off = ((x[i] - x[a]) * dy - (y[i] - y[a]) * dx) / len
          const need = (half[i] * Math.abs(dy) + (NODE_H / 2) * Math.abs(dx)) / len + 6
          if (Math.abs(off) >= need) continue
          moved = true
          const d = ((off < 0 ? -1 : 1) * (need - Math.abs(off) + 1)) / 3
          x[i] += (dy / len) * d
          y[i] -= (dx / len) * d
        }
      }
    for (let i = 0; i < n; i++) keepIn(i)
    if (!moved) break
  }
  return { pos: Object.fromEntries(ids.map((id, i) => [id, { x: x[i], y: y[i] }])), box: { x: 0, y: 0, w: W, h: H } }
}

interface Said {
  e: Edge
  /** The line, bent when the same two people have another. */
  path: string
  /** Where its words go, or nothing when there is no clear spot for them at this zoom. */
  at?: { x: number; y: number }
}

/**
 * Every line and where its words go. Two people with several ties get a line each, every one with a
 * bend of its own; the words stand on their line, in the first spot along it that is clear of names and
 * of other words. Words with no clear spot are left out until there is room (zooming in makes it): the
 * line says them when it is pointed at, and the list beside the web has them all.
 */
function sayTies(edges: Edge[], pos: Pos, width: Record<string, number>, ui: number, focus: string, zoom?: Box): Said[] {
  const ties = new Map<string, Edge[]>()
  for (const e of edges) {
    const key = [e.from, e.to].sort().join(':')
    ties.set(key, [...(ties.get(key) ?? []), e])
  }
  const boxes: Box[] = Object.entries(pos).map(([id, p]) => ({ x: p.x - ((width[id] ?? NODE_W) / 2) * ui, y: p.y - (NODE_H / 2) * ui, w: (width[id] ?? NODE_W) * ui, h: NODE_H * ui }))
  if (zoom) boxes.push(zoom)
  const crowded = Object.keys(pos).length > ROOMY
  const spots = [0.5, 0.58, 0.42, 0.66, 0.34, 0.74, 0.26, 0.82, 0.18]
  const out: Said[] = edges.flatMap((e) => {
    const a = pos[e.from]
    const b = pos[e.to]
    if (!a || !b) return []
    const same = ties.get([e.from, e.to].sort().join(':'))!
    // The bends of a pair's lines run either side of the straight way, whichever way each line points.
    const nth = same.indexOf(e)
    const bend = (nth - (same.length - 1) / 2) * 44 * (e.from < e.to ? 1 : -1)
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
    const c = { x: (a.x + b.x) / 2 - ((b.y - a.y) / len) * bend, y: (a.y + b.y) / 2 + ((b.x - a.x) / len) * bend }
    const path = `M${a.x},${a.y} Q${c.x},${c.y} ${b.x},${b.y}`
    const on = (t: number) => ({ x: (1 - t) ** 2 * a.x + 2 * t * (1 - t) * c.x + t * t * b.x, y: (1 - t) ** 2 * a.y + 2 * t * (1 - t) * c.y + t * t * b.y })
    // From the middle outwards, first towards the name at the far end, where a star has more room.
    const far = e.to === focus ? (t: number) => 1 - t : (t: number) => t
    if (crowded) return [{ e, path, at: { x: on(0.5).x, y: on(0.5).y - 4 * ui } }]
    const w = (textWidth(e.kind, '500 12px') + 6) * ui
    const h = 15 * ui
    for (const t of spots) {
      const p = on(far(t))
      const mine = { x: p.x - w / 2, y: p.y - h / 2, w, h }
      if (boxes.some((o) => mine.x < o.x + o.w && mine.x + mine.w > o.x && mine.y < o.y + o.h && mine.y + mine.h > o.y)) continue
      boxes.push(mine)
      return [{ e, path, at: { x: p.x, y: p.y + 4 * ui } }]
    }
    return [{ e, path }]
  })
  return out
}

/** The name a box shows (a long one ends in “…”), and how wide the box is for it. */
const shortName = (e: Entity) => (e.name.length > 18 ? `${e.name.slice(0, 17)}…` : e.name)
/** The kind of page, as its line icon before the name: its own size and the gap after it. */
const NODE_ICON = 14
const NODE_ICON_ROOM = NODE_ICON + 5
const nodeWidth = (e: Entity | undefined) => (e ? Math.max(NODE_W, Math.ceil(textWidth(shortName(e), '500 13px')) + NODE_ICON_ROOM + 22) : NODE_W)

interface Box {
  x: number
  y: number
  w: number
  h: number
}

function viewBoxOf(pos: Pos): Box {
  const xs = Object.values(pos).map((p) => p.x)
  const ys = Object.values(pos).map((p) => p.y)
  const pad = 40
  let minX = Math.min(...xs) - NODE_W / 2 - pad
  let minY = Math.min(...ys) - NODE_H / 2 - pad
  let w = Math.max(...xs) + NODE_W / 2 + pad - minX
  let h = Math.max(...ys) + NODE_H / 2 + pad - minY
  // A small web stays readable instead of being blown up to fill the box.
  if (w < 900) {
    minX -= (900 - w) / 2
    w = 900
  }
  if (h < 560) {
    minY -= (560 - h) / 2
    h = 560
  }
  return { x: minX, y: minY, w, h }
}

/** A family tree's name is 13 units tall: drawn no smaller than this it is never under 12 px. */
const TREE_LEAST = 12 / 13
/** The largest a family tree is drawn. */
const MOST_ZOOM = 2.5

const boxText = (b: Box) => `${b.x} ${b.y} ${b.w} ${b.h}`

function NodeBox({ e, x, y, focus, ui = 1, onPointerDown, onClick }: { e: Entity; x: number; y: number; focus: boolean; ui?: number; onPointerDown?: (ev: ReactPointerEvent) => void; onClick?: () => void }) {
  const name = shortName(e)
  const w = nodeWidth(e)
  const mid = (w + NODE_ICON_ROOM) / 2
  const words = useWordsHere()
  // (GM only: a dashed edge, as on a map)
  const hidden = e.visibility === 'gm'
  return (
    <g className={`web-node ${focus ? 'focus' : ''} ${hidden ? 'gm' : ''}`} transform={`translate(${x} ${y}) scale(${ui}) translate(${-w / 2} ${-NODE_H / 2})`} onPointerDown={onPointerDown} onClick={onClick}>
      <rect width={w} height={NODE_H} rx={8} />
      <svg className="web-node-icon" x={mid - textWidth(name, '500 13px') / 2 - NODE_ICON_ROOM} y={(NODE_H - NODE_ICON) / 2} width={NODE_ICON} height={NODE_ICON} aria-hidden="true">
        <TypeIcon type={e.type} size={NODE_ICON} />
      </svg>
      <text x={mid} y={NODE_H / 2 + 5} textAnchor="middle">
        {name}
      </text>
      <title>{hidden ? `${e.name} (${words.hidden})` : e.name}</title>
    </g>
  )
}

type WebProps = { nodeIds: string[]; edges: Edge[]; byId: Map<string, Entity>; focus: string; onPick: (id: string) => void }

/** The web, once its frame has been measured: it is set out for the shape it is drawn in. */
function WebGraph(props: WebProps) {
  const wrap = useRef<HTMLDivElement>(null)
  const [frame, setFrame] = useState<{ w: number; h: number }>()
  useLayoutEffect(() => {
    const el = wrap.current
    if (!el) return
    const measure = () => {
      const [w, h] = [el.clientWidth, el.clientHeight]
      // Set out again only when the shape really changes (a phone turned on its side), so a web somebody has been moving about stays put.
      if (w > 0 && h > 0) setFrame((f) => (f && Math.abs(f.w - w) < f.w * 0.25 && Math.abs(f.h - h) < f.h * 0.25 ? f : { w, h }))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  return (
    <div className="web-wrap" ref={wrap}>
      {frame ? <WebDrawing key={`${frame.w}x${frame.h}`} {...props} frame={frame} /> : <svg className="web-graph" />}
    </div>
  )
}

function WebDrawing({ nodeIds, edges, byId, focus, onPick, frame }: WebProps & { frame: { w: number; h: number } }) {
  const roomy = nodeIds.length <= ROOMY
  const width = useMemo(() => Object.fromEntries(nodeIds.map((id) => [id, nodeWidth(byId.get(id))])), [nodeIds, byId])
  const { pos: initial, box: full } = useMemo(() => {
    if (roomy) return setOut(nodeIds, edges, width, frame)
    const pos = layout(nodeIds, edges)
    return { pos, box: viewBoxOf(pos) }
    // (a name that changes elsewhere doesn't send everyone back to where they started)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodeIds, edges, frame, roomy])
  const [pos, setPos] = useState<Pos>(initial)
  // The whole web shows when it opens (nothing cut off at the edges). The mouse wheel or the buttons zoom; dragging the background pans.
  const [box, setBox] = useState(full)
  const svg = useRef<SVGSVGElement>(null)
  // How many of the web's units one screen pixel is. A web too big to be given room for every name
  // draws names and labels larger (up to a point) when zoomed out, so they don't shrink to a few pixels.
  const fitted = Math.max(box.w / frame.w, box.h / frame.h)
  const ui = roomy ? 1 : Math.min(2.6, Math.max(1, fitted * 0.9))
  const said = useMemo(() => sayTies(edges, pos, width, ui, focus, box === full ? { x: full.x + full.w - 150 * fitted, y: full.y, w: 150 * fitted, h: 58 * fitted } : undefined), [edges, pos, width, ui, focus, box, full, fitted])
  const drag = useRef<{ id: string; moved: boolean } | null>(null)
  const pan = useRef<{ x: number; y: number } | null>(null)
  useEffect(() => {
    const el = svg.current
    if (!el) return
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault()
      const m = el.getScreenCTM()?.inverse()
      const at = m ? new DOMPoint(ev.clientX, ev.clientY).matrixTransform(m) : undefined
      setBox((b) => zoomBox(b, ev.deltaY > 0 ? 1 / 1.15 : 1.15, at && { x: at.x, y: at.y }))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const toSvg = (ev: { clientX: number; clientY: number }) => {
    const m = svg.current!.getScreenCTM()!.inverse()
    const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(m)
    return { x: p.x, y: p.y }
  }
  return (
    <>
      <div className="web-zoom">
        <button className="small" aria-label="Zoom in" onClick={() => setBox((b) => zoomBox(b, 1.3))}>
          +
        </button>
        <button className="small" aria-label="Zoom out" onClick={() => setBox((b) => zoomBox(b, 1 / 1.3))}>
          −
        </button>
        <button className="small" onClick={() => setBox(full)}>
          Fit
        </button>
      </div>
      <svg
        ref={svg}
        className="web-graph"
        viewBox={boxText(box)}
        onPointerDown={(ev) => {
          if (drag.current) return
          ;(ev.currentTarget as Element).setPointerCapture?.(ev.pointerId)
          pan.current = toSvg(ev)
        }}
        onPointerMove={(ev) => {
          if (pan.current) {
            const p = toSvg(ev)
            const start = pan.current
            setBox((b) => ({ ...b, x: b.x - (p.x - start.x), y: b.y - (p.y - start.y) }))
            return
          }
          if (!drag.current) return
          drag.current.moved = true
          const p = toSvg(ev)
          setPos((old) => ({ ...old, [drag.current!.id]: p }))
        }}
        onPointerUp={() => {
          pan.current = null
          if (drag.current && !drag.current.moved) onPick(drag.current.id)
          drag.current = null
        }}
        onPointerLeave={() => {
          pan.current = null
          drag.current = null
        }}
      >
        {said.map(({ e, path, at }) => (
          <g key={e.id} className={`web-edge tone-${toneOf(e.kind)}`}>
            <path d={path} markerEnd="url(#web-arrow)" vectorEffect="non-scaling-stroke" />
            {/* Wider than the line, so it can be pointed at: it says who is what to whom. */}
            <path className="web-edge-reach" d={path}>
              <title>{`${byId.get(e.from)?.name} ${e.kind} ${byId.get(e.to)?.name}`}</title>
            </path>
            {at && (
              <text x={at.x} y={at.y} textAnchor="middle" style={{ fontSize: `${12 * ui}px`, strokeWidth: `${3 * ui}px` }}>
                {e.kind}
              </text>
            )}
          </g>
        ))}
        <defs>
          <marker id="web-arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" className="web-arrow" />
          </marker>
        </defs>
        {nodeIds.map((id) => {
          const e = byId.get(id)
          const p = pos[id]
          if (!e || !p) return null
          return (
            <NodeBox
              key={id}
              e={e}
              x={p.x}
              y={p.y}
              focus={id === focus}
              ui={ui}
              onPointerDown={(ev) => {
                ;(ev.target as Element).setPointerCapture?.(ev.pointerId)
                drag.current = { id, moved: false }
              }}
            />
          )
        })}
      </svg>
    </>
  )
}

/** The view box scaled by `k` (above 1 zooms in) around a point, or around its middle. */
function zoomBox(b: Box, k: number, at?: { x: number; y: number }): Box {
  const cx = at?.x ?? b.x + b.w / 2
  const cy = at?.y ?? b.y + b.h / 2
  const w = Math.min(20000, Math.max(300, b.w / k))
  const h = (b.h * w) / b.w
  return { x: cx - ((cx - b.x) * w) / b.w, y: cy - ((cy - b.y) * h) / b.h, w, h }
}

/** Family tree: generations in rows, partners side by side, children under their parents. */
function FamilyTree({ nodeIds, edges, byId, focus, onPick }: { nodeIds: string[]; edges: Edge[]; byId: Map<string, Entity>; focus: string; onPick: (id: string) => void }) {
  // Drawn for the frame it stands in: at full size where it fits, a little smaller where that is enough, and
  // never smaller than can be read. A family wider than that slides sideways, opening with whoever is in the middle in view.
  const wrap = useRef<HTMLDivElement>(null)
  const [frameW, setFrameW] = useState(0)
  useLayoutEffect(() => {
    const el = wrap.current
    if (!el) return
    const measure = () => setFrameW(el.clientWidth)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  const { pos, parentLinks, partnerLinks, siblingLinks, farLinks } = useMemo(() => {
    const parentsOf = new Map<string, Set<string>>()
    const partners: [string, string][] = []
    const siblings: [string, string][] = []
    // [ancestor, descendant], some number of generations apart (HISTORY-31).
    const far: [string, string][] = []
    const same = new Map<string, string[]>()
    const addSame = (a: string, b: string) => {
      same.set(a, [...(same.get(a) ?? []), b])
      same.set(b, [...(same.get(b) ?? []), a])
    }
    for (const e of edges) {
      const fam = familyOf(e.kind)
      if (fam === 'parent') {
        const [parent, child] = familyTie(e.kind) === 'child' ? [e.to, e.from] : [e.from, e.to]
        parentsOf.set(child, (parentsOf.get(child) ?? new Set()).add(parent))
      } else if (fam === 'partner') {
        partners.push([e.from, e.to])
        addSame(e.from, e.to)
      } else if (fam === 'sibling') {
        siblings.push([e.from, e.to])
        addSame(e.from, e.to)
      } else if (fam === 'ancestor') {
        far.push(familyTie(e.kind) === 'descendant' ? [e.to, e.from] : [e.from, e.to])
      }
    }
    const childrenOf = new Map<string, string[]>()
    for (const [child, ps] of parentsOf) for (const p of ps) childrenOf.set(p, [...(childrenOf.get(p) ?? []), child])

    /** One family laid out by itself: rows by generation, its own middle at 0. */
    const layFamily = (family: string[]): Pos => {
      // Generations: walk out from each family's eldest, parents a row up and children a row down.
      const gen = new Map<string, number>()
      const roots = [...family].sort((a, b) => (parentsOf.has(a) ? 1 : 0) - (parentsOf.has(b) ? 1 : 0))
      for (const root of roots) {
        if (gen.has(root)) continue
        gen.set(root, 0)
        const queue = [root]
        // Everyone near first; only then across a gap in the line, to a row past all of those already
        // placed, so an ancestor never lands beside the children of the one they are far above.
        for (;;) {
          if (!queue.length) {
            const gap = far.find(([a, b]) => gen.has(a) !== gen.has(b))
            if (!gap) break
            const [above, below] = gap
            const rows = [...gen.values()]
            const next = gen.has(above) ? below : above
            gen.set(next, next === below ? Math.max(...rows) + 1 : Math.min(...rows) - 1)
            queue.push(next)
          }
          const id = queue.shift()!
          const g = gen.get(id)!
          const visit = (other: string, at: number) => {
            if (!gen.has(other)) {
              gen.set(other, at)
              queue.push(other)
            }
          }
          for (const c of childrenOf.get(id) ?? []) visit(c, g + 1)
          for (const p of parentsOf.get(id) ?? []) visit(p, g - 1)
          for (const s of same.get(id) ?? []) visit(s, g)
        }
      }
      const minGen = Math.min(...gen.values())
      const rows = new Map<number, string[]>()
      for (const id of family) {
        const g = (gen.get(id) ?? 0) - minGen
        rows.set(g, [...(rows.get(g) ?? []), id])
      }
      const order = new Map<string, number>()
      const pos: Pos = {}
      const gapX = NODE_W + 30
      for (const g of [...rows.keys()].sort((a, b) => a - b)) {
        let row = rows.get(g)!
        // Under their parents where possible.
        const score = (id: string) => {
          const ps = [...(parentsOf.get(id) ?? [])].filter((p) => order.has(p))
          return ps.length ? ps.reduce((n, p) => n + order.get(p)!, 0) / ps.length : Number.MAX_SAFE_INTEGER / 2
        }
        row = [...row].sort((a, b) => score(a) - score(b))
        // Partners next to each other.
        const placed: string[] = []
        for (const id of row) {
          if (placed.includes(id)) continue
          placed.push(id)
          for (const s of same.get(id) ?? []) if (row.includes(s) && !placed.includes(s) && partners.some(([a, b]) => (a === id && b === s) || (a === s && b === id))) placed.push(s)
          // Brothers and sisters beside them too (WORLDBUILDING-5), so their bracket stays short.
          for (const s of same.get(id) ?? []) if (row.includes(s) && !placed.includes(s) && siblings.some(([a, b]) => (a === id && b === s) || (a === s && b === id))) placed.push(s)
        }
        placed.forEach((id, i) => {
          order.set(id, i)
          pos[id] = { x: (i - (placed.length - 1) / 2) * gapX, y: g * 110 }
        })
      }
      return pos
    }

    // Each family stands by itself (HISTORY-9): people of two families in one row looked like one. They go
    // side by side, and on to a new line when they have filled the frame's width.
    const kin = new Map<string, string[]>()
    for (const e of edges) {
      kin.set(e.from, [...(kin.get(e.from) ?? []), e.to])
      kin.set(e.to, [...(kin.get(e.to) ?? []), e.from])
    }
    const met = new Set<string>()
    const families: Pos[] = []
    for (const id of nodeIds) {
      if (met.has(id)) continue
      met.add(id)
      const family = [id]
      for (let i = 0; i < family.length; i++) {
        for (const o of kin.get(family[i]) ?? []) {
          if (met.has(o)) continue
          met.add(o)
          family.push(o)
        }
      }
      // In the order the page has them, so a family by itself looks as it always did.
      const mine = new Set(family)
      families.push(layFamily(nodeIds.filter((x) => mine.has(x))))
    }
    const sizes = families.map((f) => {
      const at = Object.values(f)
      const xs = at.map((p) => p.x)
      const ys = at.map((p) => p.y)
      return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs) + NODE_W + 80, h: Math.max(...ys) - Math.min(...ys) + NODE_H + 70 }
    })
    const across = Math.max(...sizes.map((z) => z.w), frameW)
    const pos: Pos = {}
    let [left, top, tall] = [0, 0, 0]
    families.forEach((f, i) => {
      const z = sizes[i]
      if (left > 0 && left + z.w > across) {
        left = 0
        top += tall
        tall = 0
      }
      for (const [id, p] of Object.entries(f)) pos[id] = { x: left + p.x - z.x, y: top + p.y - z.y }
      left += z.w
      tall = Math.max(tall, z.h)
    })

    const parentLinks = [...parentsOf].flatMap(([child, ps]) => {
      const list = [...ps].filter((p) => pos[p])
      return pos[child] && list.length ? [{ child, parents: list }] : []
    })
    const partnerLinks = partners.filter(([a, b]) => pos[a] && pos[b])
    // A sibling tie both of whose parents' lines are drawn already says nothing more.
    const shareParent = (a: string, b: string) => [...(parentsOf.get(a) ?? [])].some((p) => parentsOf.get(b)?.has(p) && pos[p])
    const siblingLinks = siblings.filter(([a, b]) => pos[a] && pos[b] && pos[a].y === pos[b].y && !shareParent(a, b))
    // Brothers and sisters hang from one line across; each other set of parents above the same row gets a
    // height of its own where their lines would run into each other, or they would read as one family.
    const runs = new Map<string, { from: number; to: number; row: number; mid: number }>()
    for (const { child, parents } of parentLinks) {
      const key = [...parents].sort().join(':')
      const x = parents.reduce((n, p) => n + pos[p].x, 0) / parents.length
      const was = runs.get(key)
      runs.set(key, { from: Math.min(x, pos[child].x, was?.from ?? x), to: Math.max(x, pos[child].x, was?.to ?? x), row: pos[child].y, mid: 0 })
    }
    const byRow = new Map<number, { from: number; to: number; mid: number }[]>()
    for (const l of runs.values()) byRow.set(l.row, [...(byRow.get(l.row) ?? []), l])
    for (const row of byRow.values()) {
      const ends: number[] = []
      const lanes = row
        .sort((a, b) => a.from - b.from)
        .map((l) => {
          let lane = ends.findIndex((end) => end + 12 < l.from)
          if (lane < 0) lane = ends.length
          ends[lane] = l.to
          return lane
        })
      const step = Math.min(14, 52 / Math.max(1, ends.length - 1))
      row.forEach((l, i) => (l.mid = (lanes[i] - (ends.length - 1) / 2) * step))
    }
    const lineOf = (parents: string[]) => runs.get([...parents].sort().join(':'))?.mid ?? 0
    // Someone the line is drawn to already, parent by parent, needs no second line.
    const comesFrom = (id: string, from: string, met = new Set<string>()): boolean =>
      [...(parentsOf.get(id) ?? [])].some((p) => p === from || (!met.has(p) && (met.add(p), comesFrom(p, from, met))))
    const farLinks = far.filter(([above, below]) => pos[above] && pos[below] && !comesFrom(below, above))
    return { pos, parentLinks: parentLinks.map((l) => ({ ...l, shift: lineOf(l.parents) })), partnerLinks, siblingLinks, farLinks }
  }, [nodeIds, edges, frameW])

  const box = useMemo((): Box => {
    // (a long name's box is wider than most)
    const at = Object.entries(pos).map(([id, p]) => ({ y: p.y, left: p.x - nodeWidth(byId.get(id)) / 2, right: p.x + nodeWidth(byId.get(id)) / 2 }))
    const x = Math.min(...at.map((p) => p.left)) - 16
    const y = Math.min(...at.map((p) => p.y)) - NODE_H / 2 - 30
    return { x, y, w: Math.max(...at.map((p) => p.right)) + 16 - x, h: Math.max(...at.map((p) => p.y)) + NODE_H / 2 + 30 - y }
  }, [pos, byId])
  // It opens at a size that can be read; the buttons draw it larger, or smaller to see the whole family at once (HISTORY-31).
  const readable = Math.min(1, Math.max(TREE_LEAST, frameW / box.w))
  const whole = Math.min(readable, frameW / box.w)
  const [zoom, setZoom] = useState(1)
  const sized = (k: number) => Math.min(MOST_ZOOM, Math.max(whole, k))
  const scale = sized(readable * zoom)
  // (a phone's names are never smaller than drawn, 13 px: it slides sideways sooner instead, PAGES-22)
  const scale = Math.min(1, Math.max(onPhone() ? 1 : TREE_LEAST, frameW / box.w))
  const wide = frameW > 0 && Math.ceil(box.w * scale) > frameW
  // It opens on whoever is in the middle; after that, zooming keeps what is in the middle of the frame there.
  const was = useRef<{ box?: Box; focus?: string; scale: number }>({ scale: 1 })
  useLayoutEffect(() => {
    const el = wrap.current
    const before = was.current
    was.current = { box, focus, scale }
    if (!el || !wide) return
    const half = el.clientWidth / 2
    const p = pos[focus]
    if (before.box === box && before.focus === focus && before.scale !== scale) el.scrollLeft = ((el.scrollLeft + half) / before.scale) * scale - half
    else el.scrollLeft = p ? (p.x - box.x) * scale - half : 0
  }, [wide, focus, pos, box, scale])

  return (
    <div className="web-wrap">
      <div className="web-zoom">
        <button className="small" aria-label="Zoom in" disabled={scale >= MOST_ZOOM} onClick={() => setZoom(sized(scale * 1.3) / readable)}>
          +
        </button>
        <button className="small" aria-label="Zoom out" disabled={scale <= whole} onClick={() => setZoom(sized(scale / 1.3) / readable)}>
          −
        </button>
        <button className="small" title="See the whole family at once" onClick={() => setZoom(whole / readable)}>
          Fit
        </button>
      </div>
      <div className="family-wrap" ref={wrap} tabIndex={wide ? 0 : undefined} role={wide ? 'group' : undefined} aria-label={wide ? 'The family tree' : undefined}>
      <svg className="web-graph family" viewBox={boxText(box)} style={{ width: wide ? Math.ceil(box.w * scale) : '100%', height: Math.ceil(box.h * scale) }}>
        {siblingLinks.map(([a, b]) => {
          const top = pos[a].y - NODE_H / 2
          return <path key={`s-${a}-${b}`} className="family-sibling" d={`M${pos[a].x},${top} V${top - 14} H${pos[b].x} V${top}`} />
        })}
        {farLinks.map(([above, below]) => {
          const [a, c] = [pos[above], pos[below]]
          const [from, to] = [a.y + NODE_H / 2, c.y - NODE_H / 2]
          return (
            <path key={`f-${above}-${below}`} className="family-line family-far" d={to > from ? `M${a.x},${from} V${to - 16} H${c.x} V${to}` : `M${a.x},${a.y} L${c.x},${c.y}`}>
              <title>{`${byId.get(above)?.name}, ancestor of ${byId.get(below)?.name}`}</title>
            </path>
          )
        })}
        {partnerLinks.map(([a, b]) => (
          <line key={`${a}-${b}`} className="family-partner" x1={pos[a].x} y1={pos[a].y} x2={pos[b].x} y2={pos[b].y} />
        ))}
        {parentLinks.map(({ child, parents, shift }) => {
          const top = { x: parents.reduce((n, p) => n + pos[p].x, 0) / parents.length, y: pos[parents[0]].y + NODE_H / 2 }
          const c = pos[child]
          const midY = (top.y + c.y - NODE_H / 2) / 2 + shift
          return (
            <path
              key={child}
              className="family-line"
              d={`M${top.x},${parents.length > 1 ? pos[parents[0]].y : top.y} V${midY} H${c.x} V${c.y - NODE_H / 2}`}
            />
          )
        })}
        {nodeIds.map((id) => {
          const e = byId.get(id)
          const p = pos[id]
          if (!e || !p) return null
          return <NodeBox key={id} e={e} x={p.x} y={p.y} focus={id === focus} onClick={() => onPick(id)} />
        })}
      </svg>
      </div>
    </div>
  )
}
