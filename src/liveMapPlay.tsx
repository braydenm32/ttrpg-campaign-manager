import { ArrowCounterClockwise, Heart } from '@phosphor-icons/react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useMe } from './atTheTable'
import { useAuthSession } from './cloud/auth'
import { onTokenAnswer, sendTokenMove, type LivePin } from './cloud/liveMap'
import { gmIdOf, type TableState } from './cloud/table'
import { newId, type Entity, type World } from './db'
import { Help } from './help'
import { useAssetUrl } from './hooks'
import { Ico } from './icons'
import type { TokenPlay } from './liveMapView'
import { initials, ringOf, viaOf } from './mapTokens.ts'
import { HP_KEY } from './players/sheetGlance'
import { sameSpot, STOP_WORDS, WHY_WORDS, type LiveRules, type StopWhy } from './tokenMoves'

/**
 * A player moving their own tokens on the map their GM is showing (src/tokenMoves.ts has how a try
 * travels and is judged). Their own tokens are the ones the GM's app says they may move (LivePin's
 * `movers` holds their user id), so only on the map shown right now, while the GM's app is open. A
 * token dropped somewhere stands there at once, faint, while the try goes to the GM's app; it turns
 * solid when the live pins say it stands there, and springs back with a short note when the GM's app
 * turns it down or doesn't answer within a few seconds. A try goes with the way the drag went (the
 * squares it crossed), so the GM's app can walk it there: when a wall or the covered map stops it on
 * the way, it settles where the live pins put it and a note says so. Undo asks to put the last move
 * back, the same way it came. While a token is dragged, its way and how far are drawn on the map
 * (TokensLayer), with a warning past its speed. Along the bottom: their characters on this map, with the hit points from their own page and
 * the conditions the turn order gives them (as the Common Room's game-night strip has them), and at
 * the top whose turn it is in a fight.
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
  /** Undo's try: once done, there is nothing left to undo. */
  undo?: boolean
}

/** The last move, for Undo: the token, where it stood, and the way it went. */
interface Last {
  pin: string
  from: Point
  path: Point[]
}

export function PlayableMap({
  world,
  pins,
  rules,
  combat,
  square,
  children,
}: {
  world: World
  /** The pins as the GM's app last sent them (only those carry who may move a token). */
  pins: LivePin[]
  rules?: LiveRules
  combat?: TableState['combat']
  /** A token's width in map pixels (0: a map without squares or hexes): how near counts as "there". */
  square: number
  /** The map itself, drawn with what it needs to let them move their tokens (none: nothing to move). */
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
  const held = rules?.hold ? WHY_WORDS.hold : rules?.turns && turn && !myTurn ? 'You can move on your turn.' : ''

  const [waiting, setWaiting] = useState<Waiting[]>([])
  const [last, setLast] = useState<Last>()
  const [note, setNote] = useState<{ text: string; at: number }>()
  const say = useCallback((text: string) => setNote({ text, at: Date.now() }), [])
  useEffect(() => {
    if (!note) return
    const t = setTimeout(() => setNote((n) => (n === note ? undefined : n)), NOTE_FOR)
    return () => clearTimeout(t)
  }, [note])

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
  /** Springs a try back (if it is still waiting), with a note saying why. */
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
      setLast(w.undo ? undefined : { pin: w.pin, from: w.from, path: w.path })
    },
    [settle, say],
  )

  // A try turned down springs back, with why; one stopped on the way stays where it got to.
  useEffect(() => (memberOf ? onTokenAnswer(memberOf, (n, why) => giveUp(n, WHY_WORDS[why]), stopped) : undefined), [memberOf, giveUp, stopped])

  // The live pins say it stands where it was put: done (by a little, as the GM's app put it in the middle of its square).
  const near = square > 0 ? square / 2 : 1
  useEffect(() => {
    const done = waiting.filter((w) => sameSpot(pins.find((p) => p.id === w.pin)?.position, w.to, near))
    if (!done.length) return
    settle(done.map((w) => w.n))
    const latest = done[done.length - 1]
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLast(latest.undo ? undefined : { pin: latest.pin, from: latest.from, path: latest.path })
  }, [pins, waiting, near, settle])

  const ask = useCallback(
    async (pin: string, to: Point, from: Point, via: Point[], undo = false) => {
      if (!memberOf || !me) return
      const n = newId()
      // (a token has one try at a time: a new one takes the place of the last)
      settle(waitingNow.current.filter((w) => w.pin === pin).map((w) => w.n))
      waitingNow.current = [...waitingNow.current, { pin, n, to, from, path: [from, ...via, to], undo }]
      setWaiting(waitingNow.current)
      // Never left waiting: no answer in a few seconds and it goes back.
      timers.current.set(n, setTimeout(() => giveUp(n, WHY_WORDS['no-answer']), ANSWER_WITHIN))
      const sent = await sendTokenMove(memberOf, { pin, to, uid: me, n, ...(via.length ? { via } : {}) })
      if (!sent) giveUp(n, WHY_WORDS['no-answer'])
    },
    [memberOf, me, settle, giveUp],
  )

  const play = useMemo<TokenPlay | undefined>(() => {
    if (!mineIds.size) return undefined
    const busy = new Set(waiting.map((w) => w.pin))
    return {
      mine: (id) => mineIds.has(id),
      canMove: (id) => mineIds.has(id) && !held && !busy.has(id),
      onTap: () => {
        if (held) say(held)
      },
      waiting: new Map(waiting.map((w) => [w.pin, w.to])),
      onMove: (id, at, via) => {
        const from = pins.find((p) => p.id === id)?.position
        if (!from || !mineIds.has(id)) return
        if (held) return say(held)
        // Put down where it stood: nothing to ask.
        if (sameSpot(from, at, 1e-6)) return
        void ask(id, at, from, via)
      },
    }
  }, [mineIds, waiting, held, ask, say, pins])

  const undo = () => {
    if (!last || waiting.length) return
    const now = pins.find((p) => p.id === last.pin)?.position
    if (!now) return setLast(undefined)
    if (held) return say(held)
    // Back the way it came (a wall it went round mustn't stop it): the spots before where it got to, last first.
    const k = last.path.findLastIndex((p) => sameSpot(p, now, near))
    const back = k > 0 ? viaOf([now, ...last.path.slice(1, k).reverse(), last.from]) : []
    void ask(last.pin, last.from, now, back, true)
  }

  const mine = pins.filter((p) => mineIds.has(p.id))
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
      {mine.length > 0 && (
        <div className="play-strip">
          <ul aria-label="You on this map">
            {mine.map((p) => {
              const c = characters.find((x) => !!p.entityId && gmIdOf(x.id) === gmIdOf(p.entityId))
              const order = combat?.order.find((t) => (c && t.entityId === gmIdOf(c.id)) || t.tokens?.includes(p.id))
              const hp = c?.fields.find((f) => !f.gm && HP_KEY.test(f.key.trim()) && f.value.trim())
              return (
                <li key={p.id}>
                  <Face name={c?.name ?? p.label} colour={p.color} page={c} />
                  <span className="play-strip-who">
                    <strong>{firstName(c?.name ?? p.label ?? 'You')}</strong>
                    {mine.length === 1 && <Help topic="movingTokens" />}
                    {order?.conditions?.map((k) => (
                      <span key={k} className="tag">
                        {k}
                      </span>
                    ))}
                  </span>
                  {hp && (
                    <span className="you-hp" title={hp.key}>
                      <Ico as={Heart} /> {hp.value}
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
          {mine.length > 1 && (
            <span className="play-strip-tip">
              <strong>Moving</strong> <Help topic="movingTokens" />
            </span>
          )}
          {held && <span className="muted small play-strip-held">{held}</span>}
          <button type="button" className="play-undo" onClick={undo} disabled={!last || waiting.length > 0} title="Ask your GM’s map to put your last move back">
            <Ico as={ArrowCounterClockwise} /> Undo
          </button>
        </div>
      )}
    </div>
  )
}

/** A character's face in the strip: their picture, or initials, in their token's ring. */
function Face({ name, colour, page }: { name: string; colour: string; page?: Entity }) {
  const url = useAssetUrl(page?.imageId)
  return (
    <span className="play-face" style={{ ['--c' as string]: ringOf('pc', colour) }} aria-hidden="true">
      {url ? <img src={url} alt="" /> : initials(name)}
    </span>
  )
}
