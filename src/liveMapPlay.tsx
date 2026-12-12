import { ArrowCounterClockwise, Heart } from '@phosphor-icons/react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useMe } from './atTheTable'
import { useAuthSession } from './cloud/auth'
import { onTokenAnswer, sendTokenMove, type LivePin } from './cloud/liveMap'
import { gmIdOf, type TableState } from './cloud/table'
import { newId, type Entity, type World } from './db'
import { Help } from './help'
import { useAssetUrl } from './hooks'
import { Ico } from './icons'
import type { TokenPlay } from './liveMapView'
import { isTurnOf } from './mapTokens.tsx'
import { feetOf, feetThisTurn, HEALTH_WORDS, healthIn, initials, NO_TALLY, ringOf, sideOf, tallyMove, turnKey, untallyMove, viaOf, type TokenGround, type TurnTally } from './mapTokens.ts'
import { HP_KEY } from './players/sheetGlance'
import { sameSpot, STOP_WORDS, WHY_WORDS, type LiveRules, type StopWhy } from './tokenMoves'

/**
 * A player moving their own tokens on the map their GM is showing (src/tokenMoves.ts has how a try
 * travels and is judged). Their own tokens are the ones the GM's app says they may move (LivePin's
 * `movers` holds their user id: their characters', and any the GM lent them), so only on the map shown
 * right now, while the GM's app is open. A token dropped somewhere stands there at once, faint, while the
 * try goes to the GM's app; it turns solid when the live pins say it stands there, and springs back with
 * a short note when the GM's app turns it down or doesn't answer within a few seconds. A try goes with
 * the way the drag went (the squares it crossed), so the GM's app can walk it there: when a wall or the
 * covered map stops it on the way, it settles where the live pins put it and a note says so. Undo asks
 * to put the last move back, the same way it came. While a token is dragged, its way and how far are
 * drawn on the map (TokensLayer), with a warning past its speed; in its own turn in a fight the feet of
 * every move it made this turn add up (a tally kept here, in memory only: a move stopped on the way counts
 * as far as it went, one turned down counts nothing, Undo takes its feet off, a new turn starts again).
 * Along the bottom: their characters on this map, with the hit points the GM's app sends for them in a
 * fight (else the ones on their own page) and the conditions the turn order gives them, any token lent to
 * them, and a foe they tapped with how hurt it looks; at the top whose turn it is in a fight.
 */

/** How long a try waits for the GM's app before the token goes back. */
const ANSWER_WITHIN = 4000
/** How long a note stays up. */
const NOTE_FOR = 4500

type Point = [number, number]

interface Waiting {
  pin: string
  n: string
  to: Point
  from: Point
  /** The way it was asked to go: where it stood, the spots on the way, and `to`. */
  path: Point[]
  /** The turn it was made in, when it was this token's own turn in a fight (its feet count toward that turn). */
  turn?: string
  /** Undo's try: once done, there is nothing left to undo, and the move it takes back (`undoes`) counts no more. */
  undo?: boolean
  undoes?: string
}

/** The last move, for Undo: the token, where it stood, the way it went, and the try's id (its feet in the turn's tally). */
interface Last {
  pin: string
  from: Point
  path: Point[]
  n: string
}

export function PlayableMap({
  world,
  pins,
  rules,
  combat,
  square,
  ground,
  children,
}: {
  world: World
  /** The pins as the GM's app last sent them (only those carry who may move a token). */
  pins: LivePin[]
  rules?: LiveRules
  combat?: TableState['combat']
  /** A token's width in map pixels (0: a map without squares or hexes): how near counts as "there". */
  square: number
  /** Where tokens stand on this map and how a drag is counted (none: a map this device doesn't have). */
  ground?: TokenGround
  /** The map itself, drawn with what it needs to let them move their tokens and look at the others. */
  children: (play: TokenPlay | undefined) => ReactNode
}) {
  const memberOf = world.shared?.memberOf
  // Who's signed in here: the GM's app names players by their user id.
  const { user } = useAuthSession()
  const me = user?.id ?? world.shared?.me
  const { characters, gmIds } = useMe(world)
  const mineIds = useMemo(() => new Set(me ? pins.filter((p) => p.token?.movers?.includes(me) && p.position).map((p) => p.id) : []), [pins, me])

  // Whose turn it is, from the turn order the GM's app sends while live.
  const turn = combat?.turnId ? combat.order.find((t) => t.id === combat.turnId) : undefined
  const myTurn = !!turn?.entityId && gmIds.has(turn.entityId)
  const thisTurn = turnKey({ round: combat?.round, turn: combat?.turnId })
  // A token's own turn: the turn order says it stands for whoever's turn it is (a lent pet on its own turn).
  const itsTurn = useCallback((id: string) => {
    const p = pins.find((x) => x.id === id)
    return !!p && isTurnOf(p, combat)
  }, [pins, combat])
  // Why one of their tokens can't move now: Hold still, or in a fight neither their character's turn nor its own.
  const heldFor = useCallback((id: string) => (rules?.hold ? WHY_WORDS.hold : rules?.turns && turn && !myTurn && !itsTurn(id) ? 'You can move on your turn.' : ''), [rules, turn, myTurn, itsTurn])
  // (the strip says so when it holds for every one of them)
  const heldAll = mineIds.size > 0 && [...mineIds].every((id) => heldFor(id)) ? heldFor([...mineIds][0]) : ''

  const [waiting, setWaiting] = useState<Waiting[]>([])
  const [last, setLast] = useState<Last>()
  const [note, setNote] = useState<{ text: string; at: number }>()
  // How far each of their tokens has gone this turn (its own turn in a fight), by this phone's own moves.
  const [tally, setTally] = useState<TurnTally>(NO_TALLY)
  // A token they tapped that isn't theirs: the strip says how hurt it looks.
  const [looked, setLooked] = useState<string>()
  const say = useCallback((text: string) => setNote({ text, at: Date.now() }), [])
  useEffect(() => {
    if (!note) return
    const t = setTimeout(() => setNote((n) => (n === note ? undefined : n)), NOTE_FOR)
    return () => clearTimeout(t)
  }, [note])

  // The pins as last heard, for a try that stopped on the way (where it got to counts toward the turn).
  const pinsNow = useRef(pins)
  useLayoutEffect(() => {
    pinsNow.current = pins
  }, [pins])
  const near = square > 0 ? square / 2 : 1
  /** A try done or stopped on the way: its feet count toward its turn (as far as it got), or Undo's take the move it undid off again. */
  const count = useCallback(
    (w: Waiting, at: Point | undefined) => {
      if (w.undoes) return setTally((t) => untallyMove(t, w.undoes!))
      if (!w.turn || !ground) return
      // (where it stands now, on the way it was asked to go: a stopped try counts only that far)
      let k = w.path.length - 1
      if (at && !sameSpot(at, w.to, near)) {
        const d = w.path.map((p) => Math.hypot(p[0] - at[0], p[1] - at[1]))
        k = d.indexOf(Math.min(...d))
      }
      const size = pinsNow.current.find((p) => p.id === w.pin)?.token?.size
      const feet = feetOf(ground, w.path.slice(0, k + 1), size)
      setTally((t) => tallyMove(t, w.turn!, { id: w.n, pin: w.pin, feet }))
    },
    [ground, near],
  )

  // The tries still waiting, as the timers and the GM's answers find them.
  const waitingNow = useRef(waiting)
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const settle = useCallback((ns: string[]) => {
    for (const n of ns) {
      clearTimeout(timers.current.get(n))
      timers.current.delete(n)
    }
    waitingNow.current = waitingNow.current.filter((w) => !ns.includes(w.n))
    setWaiting(waitingNow.current)
  }, [])
  /** Springs a try back (if it is still waiting), with a note saying why: it counts nothing. */
  const giveUp = useCallback(
    (n: string, words: string) => {
      if (!waitingNow.current.some((w) => w.n === n)) return
      settle([n])
      say(words)
    },
    [settle, say],
  )
  useEffect(() => {
    const all = timers.current
    return () => all.forEach((t) => clearTimeout(t))
  }, [])

  /** A try that went only part of the way: it stands where the live pins put it, a note says why, and Undo takes it back. */
  const stopped = useCallback(
    (n: string, why: StopWhy) => {
      const w = waitingNow.current.find((x) => x.n === n)
      if (!w) return
      settle([n])
      say(STOP_WORDS[why])
      count(w, pinsNow.current.find((p) => p.id === w.pin)?.position)
      setLast(w.undo ? undefined : { pin: w.pin, from: w.from, path: w.path, n: w.n })
    },
    [settle, say, count],
  )

  // A try turned down springs back, with why; one stopped on the way stays where it got to.
  useEffect(() => (memberOf ? onTokenAnswer(memberOf, (n, why) => giveUp(n, WHY_WORDS[why]), stopped) : undefined), [memberOf, giveUp, stopped])

  // The live pins say it stands where it was put: done (by a little, as the GM's app put it in the middle of its square).
  useEffect(() => {
    const done = waiting.filter((w) => sameSpot(pins.find((p) => p.id === w.pin)?.position, w.to, near))
    if (!done.length) return
    settle(done.map((w) => w.n))
    // eslint-disable-next-line react-hooks/set-state-in-effect
    for (const w of done) count(w, w.to)
    const latest = done[done.length - 1]
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLast(latest.undo ? undefined : { pin: latest.pin, from: latest.from, path: latest.path, n: latest.n })
  }, [pins, waiting, near, settle, count])

  const ask = useCallback(
    async (pin: string, to: Point, from: Point, via: Point[], undoes?: string) => {
      if (!memberOf || !me) return
      const n = newId()
      // (a token has one try at a time: a new one takes the place of the last)
      settle(waitingNow.current.filter((w) => w.pin === pin).map((w) => w.n))
      const turn = !undoes && thisTurn && itsTurn(pin) ? thisTurn : undefined
      waitingNow.current = [...waitingNow.current, { pin, n, to, from, path: [from, ...via, to], ...(turn ? { turn } : {}), ...(undoes !== undefined ? { undo: true, undoes } : {}) }]
      setWaiting(waitingNow.current)
      // Never left waiting: no answer in a few seconds and it goes back.
      timers.current.set(n, setTimeout(() => giveUp(n, WHY_WORDS['no-answer']), ANSWER_WITHIN))
      const sent = await sendTokenMove(memberOf, { pin, to, uid: me, n, ...(via.length ? { via } : {}) })
      if (!sent) giveUp(n, WHY_WORDS['no-answer'])
    },
    [memberOf, me, settle, giveUp, thisTurn, itsTurn],
  )

  const play = useMemo<TokenPlay | undefined>(() => {
    if (!memberOf || !me) return undefined
    const busy = new Set(waiting.map((w) => w.pin))
    return {
      mine: (id) => mineIds.has(id),
      canMove: (id) => mineIds.has(id) && !heldFor(id) && !busy.has(id),
      onTap: (id) => {
        if (mineIds.has(id)) {
          const why = heldFor(id)
          if (why) say(why)
          return
        }
        // A foe tapped: how hurt it looks, in the strip (tapped again, put away).
        setLooked((was) => (was === id ? undefined : id))
      },
      waiting: new Map(waiting.map((w) => [w.pin, w.to])),
      turnFeet: (id) => (thisTurn && itsTurn(id) ? feetThisTurn(tally, thisTurn, id) : undefined),
      onMove: (id, at, via) => {
        const from = pins.find((p) => p.id === id)?.position
        if (!from || !mineIds.has(id)) return
        const why = heldFor(id)
        if (why) return say(why)
        // Put down where it stood: nothing to ask.
        if (sameSpot(from, at, 1e-6)) return
        void ask(id, at, from, via)
      },
    }
  }, [memberOf, me, mineIds, waiting, heldFor, ask, say, pins, thisTurn, itsTurn, tally])

  const undo = () => {
    if (!last || waiting.length) return
    const now = pins.find((p) => p.id === last.pin)?.position
    if (!now) return setLast(undefined)
    const why = heldFor(last.pin)
    if (why) return say(why)
    // Back the way it came (a wall it went round mustn't stop it): the spots before where it got to, last first.
    const k = last.path.findLastIndex((p) => sameSpot(p, now, near))
    const back = k > 0 ? viaOf([now, ...last.path.slice(1, k).reverse(), last.from]) : []
    void ask(last.pin, last.from, now, back, last.n)
  }

  const mine = pins.filter((p) => mineIds.has(p.id))
  // The token they tapped, while it is on the map with a health word.
  const tapped = looked ? pins.find((p) => p.id === looked && !mineIds.has(p.id) && healthIn(p.token?.health)) : undefined
  const firstName = (name: string) => name.trim().split(/\s+/)[0] || name
  const turnName = turn ? (characters.find((c) => gmIdOf(c.id) === turn.entityId)?.name ?? turn.name) : ''
  return (
    <div className="live-map-play">
      <div className="live-map-play-map">
        {/* (the map is only handed what to call when a token is dropped: nothing kept aside is read while drawing) */}
        {/* eslint-disable-next-line react-hooks/refs */}
        {children(play)}
        {turn && (
          <div className={`turn-chip ${myTurn ? 'yours' : ''}`} role="status">
            {myTurn ? `Your turn, ${firstName(turnName)}` : `${turnName}’s turn`}
          </div>
        )}
        {note && (
          <p className="live-map-note" role="status">
            {note.text}
          </p>
        )}
      </div>
      {(mine.length > 0 || tapped) && (
        <div className="play-strip">
          <ul aria-label="You on this map">
            {mine.map((p) => {
              // Their own character (a token lent to them is moved, never read: no hit points, no conditions).
              const c = characters.find((x) => !!p.entityId && gmIdOf(x.id) === gmIdOf(p.entityId))
              const order = c ? combat?.order.find((t) => t.entityId === gmIdOf(c.id) || t.tokens?.includes(p.id)) : undefined
              const hp = c ? p.token?.hp : undefined
              const onPage = c && !hp ? c.fields.find((f) => !f.gm && HP_KEY.test(f.key.trim()) && f.value.trim()) : undefined
              return (
                <li key={p.id}>
                  <Face name={c?.name ?? p.label} colour={p.color} side={sideOf(p.token?.side)} page={c} />
                  <span className="play-strip-who">
                    <strong>{firstName(c?.name ?? p.label ?? 'You')}</strong>
                    {!c && <span className="muted small">lent to you</span>}
                    {mine.length === 1 && <Help topic="movingTokens" />}
                    {order?.conditions?.map((k) => (
                      <span key={k} className="tag">
                        {k}
                      </span>
                    ))}
                  </span>
                  {hp ? (
                    <span className="you-hp" title="Hit points">
                      <Ico as={Heart} /> HP {hp.now} / {hp.most}
                      {hp.temp ? <span className="you-hp-temp" title="Temporary hit points"> +{hp.temp}</span> : null}
                    </span>
                  ) : (
                    onPage && (
                      <span className="you-hp" title={onPage.key}>
                        <Ico as={Heart} /> {onPage.value}
                      </span>
                    )
                  )}
                </li>
              )
            })}
            {tapped && (
              <li className="play-strip-looked">
                <Face name={tapped.label} colour={tapped.color} side={sideOf(tapped.token?.side)} />
                <span className="play-strip-who">
                  <strong>{tapped.label}</strong>
                  <span className={`map-token-health-word health-${healthIn(tapped.token?.health)}`}>{HEALTH_WORDS[healthIn(tapped.token?.health)!]}</span>
                </span>
                <button type="button" className="ghost small" onClick={() => setLooked(undefined)} aria-label={`Put ${tapped.label} away`}>
                  ×
                </button>
              </li>
            )}
          </ul>
          {mine.length > 1 && (
            <span className="play-strip-tip">
              <strong>Moving</strong> <Help topic="movingTokens" />
            </span>
          )}
          {heldAll && <span className="muted small play-strip-held">{heldAll}</span>}
          {mine.length > 0 && (
            <button type="button" className="play-undo" onClick={undo} disabled={!last || waiting.length > 0} title="Ask your GM’s map to put your last move back">
              <Ico as={ArrowCounterClockwise} /> Undo
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** A token's face in the strip: their picture, or initials, in their token's ring. */
function Face({ name, colour, side, page }: { name: string; colour: string; side: 'pc' | 'ally' | 'foe'; page?: Entity }) {
  const url = useAssetUrl(page?.imageId)
  return (
    <span className="play-face" style={{ ['--c' as string]: ringOf(side, colour) }} aria-hidden="true">
      {url ? <img src={url} alt="" /> : initials(name)}
    </span>
  )
}
