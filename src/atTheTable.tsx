import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Entity, type Session, type World } from './db'
import { roll, rollName, statRoll, typedRoll, type Roll } from './dice'
import { DiceRoller, RollResult, useDeviceRolls, type ShownRoll } from './diceRoller'
import { bonusFor, withBonus } from './rollCall'
import {
  answerCall,
  answerSignal,
  gmIdOf,
  goLiveWith,
  linkAsHost,
  linkAsPlayer,
  publishTable,
  sendSecretRoll,
  sendSignal,
  setLiveSession,
  shareRoll,
  tableStateFor,
  useLiveSession,
  useTable,
  type SignalKind,
  type TableState,
} from './cloud/table'
import { useCharacterOwners } from './players/owners'
import { playingUnsaved, usePlaying } from './sound/player'
import { Ico } from './icons'
import { Broadcast, Coffee, DiceFive, HandWaving, Megaphone, Path, ShoppingBag, Sparkle, Sword, Timer } from '@phosphor-icons/react'
import { pagePath, worldPath } from './paths'
import { askQuestion, buyItem, claimedCharacters } from './cloud/players'
import { priceOf } from './shopStock'
import { conditionsFor } from './sheetSetup'
import { fightTokens } from './mapTokens.ts'
import { systemOf } from './gameSystem'
import { plainLinks } from './text'
import { stripForTable } from './Markdown'
import { TableRoller } from './tableRoller'
import { beep } from './gameClock'
import { toast } from './undo'
import { errorText } from './errorWords'

/**
 * The live table, both ends: the GM's app tells players what's happening (TableHost) and hears
 * their signals (TableSignals); a player's app listens (PlayerTableLink) and says when it's their
 * turn. The Common Room and the Lectern use the pieces below.
 */

/** For the GM: keeps players' Common Room in step with the session they went live with. Draws nothing. */
export function TableHost({ world }: { world: World }) {
  const sessionId = useLiveSession(world.id)
  // Until a new lookup answers, the last answer comes back: each one counts only for what it looked up.
  const found = useLiveQuery(async () => sessionId && { id: sessionId, session: (await db.sessions.get(sessionId)) ?? null }, [sessionId])
  const session = !sessionId ? null : found && found.id === sessionId ? found.session : undefined
  // A live session that's been deleted stops being live.
  useEffect(() => {
    if (sessionId && session === null) setLiveSession(world.id, undefined)
  }, [sessionId, session, world.id])
  const campaignId = session?.campaignId
  const foundCampaign = useLiveQuery(async () => campaignId && { id: campaignId, campaign: (await db.campaigns.get(campaignId)) ?? null }, [campaignId])
  const campaign = !campaignId ? null : foundCampaign && foundCampaign.id === campaignId ? foundCampaign.campaign : undefined
  const lectern = session?.lectern
  const ids = [lectern?.sceneId, lectern?.journey?.toId, lectern?.speaking?.entityId, ...(lectern?.combat.combatants.map((c) => c.entityId) ?? [])].filter((x): x is string => !!x)
  const key = ids.join(',')
  const pages = useLiveQuery(
    async () => new Map((await db.entities.bulkGet(key ? key.split(',') : [])).filter((e): e is Entity => !!e).map((e) => [e.id, e])),
    [key],
  )
  const sounds = useLiveQuery(() => db.sounds.where({ worldId: world.id }).toArray(), [world.id])
  // The tokens players get that stand for each combatant (for the turn ring on their maps): looked at
  // again whenever a token or a map changes, as well as the fight.
  const tokens = useLiveQuery(() => fightTokens(session), [session])
  const playing = usePlaying()
  // Characters players have claimed go by their names (as this device last heard, offline too).
  const { owners } = useCharacterOwners(world)
  const approved = [...owners].filter(([, o]) => !o.pending).map(([id]) => id)
  const claimedKey = approved.length ? approved.sort().join(',') : [...claimedCharacters(world.id)].sort().join(',')
  const claimed = useMemo(() => new Set(claimedKey ? claimedKey.split(',') : []), [claimedKey])
  const ready = session !== undefined && pages !== undefined && sounds !== undefined && campaign !== undefined && tokens !== undefined
  const state = ready && session && session.worldId === world.id ? tableStateFor(session, pages, [...sounds, ...playingUnsaved(playing, sounds)], playing, campaign ?? undefined, { curtain: !!world.screen?.curtain, conditions: conditionsFor(world, systemOf(world, campaign)), tokens, claimed, system: systemOf(world, campaign) }) : null
  const json = ready ? JSON.stringify(state) : ''
  const latest = useRef<TableState | null>(null)
  useEffect(() => {
    if (!json) return
    latest.current = JSON.parse(json)
    publishTable(world.id, latest.current)
  }, [json, world.id])
  useEffect(() => linkAsHost(world.id, () => latest.current), [world.id])
  return null
}

/** For the GM, in the top bar of every screen in the world: the session they're live with, and Stop. */
export function LiveBadge({ world }: { world: World }) {
  const sessionId = useLiveSession(world.id)
  const session = useLiveQuery(() => (sessionId ? db.sessions.get(sessionId) : undefined), [sessionId])
  if (!sessionId || session?.id !== sessionId) return null
  return (
    <div className="live-badge" role="status">
      <Link to={`${worldPath(world.id)}/s/${session.id}/lectern`} title={`Players are following session ${session.number} live. Open its Lectern`}>
        <span className="live-dot" /> Live<span className="live-badge-session"> · #{session.number}</span>
      </Link>
      <button className="ghost small" onClick={() => setLiveSession(world.id, undefined)} title="Stop sharing this session live with players">
        Stop
      </button>
    </div>
  )
}

/**
 * The Lectern's switch for the live link: players see nothing of a session until the GM goes
 * live with it. Going live with one session stops any other in the same world.
 */
export function GoLive({ world, session }: { world: World; session: Session }) {
  const live = useLiveSession(world.id)
  const lookup = useLiveQuery(() => (live && live !== session.id ? db.sessions.get(live) : undefined), [live, session.id])
  const other = lookup?.id === live ? lookup : undefined
  if (!world.cloud?.enabled) return null
  const goLive = () => goLiveWith(world.id, session)
  if (live === session.id)
    return (
      <span className="live-badge" role="status">
        <span className="live-dot" /> Live to players
        <button className="ghost small" onClick={() => setLiveSession(world.id, undefined)} title="Stop sharing this session live. Players stop seeing it as being played">
          Stop
        </button>
      </span>
    )
  return (
    <span className="row wrap">
      {other && <span className="muted small">Session {other.number} is live now.</span>}
      <button className="go-live" onClick={goLive} title={other ? `Stops session ${other.number} and goes live with this one` : 'Players’ Common Room starts showing this session as being played'}>
        <Ico as={Broadcast} /> {other ? 'Go live with this one instead' : 'Go live to players'}
      </button>
    </span>
  )
}

const SIGNAL_TEXT: Record<SignalKind, string> = {
  act: 'would like to do something.',
  break: 'needs a break.',
  inspiration: 'wants to use inspiration.',
  want: 'would like something from a shop.',
  bought: 'bought something from a shop.',
}
const SIGNAL_ICON = { act: HandWaving, break: Coffee, inspiration: Sparkle, want: ShoppingBag, bought: ShoppingBag }

/** "Sam would like Longsword (15 gp), from Anvil & Ember": the item and its shop as the GM has them, never as the player wrote them. */
function WantedItem({ id, who, bought }: { id: string; who: string; bought?: boolean }) {
  const found = useLiveQuery(async () => {
    const item = await db.entities.get(id)
    return { item, shop: item?.heldBy ? await db.entities.get(item.heldBy) : undefined }
  }, [id])
  if (!found?.item) return <><b>{who}</b> {SIGNAL_TEXT[bought ? 'bought' : 'want']}</>
  const price = priceOf(found.item)
  // What a player bought is in the party's stash by now (or about to be): it is the price they paid that matters.
  if (bought)
    return (
      <>
        <b>{who}</b> bought <Link to={pagePath(found.item.worldId, found.item.id)}>{found.item.name}</Link>
        {price ? ` (${price})` : ''} for the party.
      </>
    )
  return (
    <>
      <b>{who}</b> would like <Link to={pagePath(found.item.worldId, found.item.id)}>{found.item.name}</Link>
      {price ? ` (${price})` : ''}
      {found.shop ? `, from ${found.shop.name}` : ''}.
    </>
  )
}

/** For the GM: players' signals, wherever the GM is in the app. */
export function TableSignals({ world }: { world: World }) {
  const { signals } = useTable(world.id)
  if (!signals.length) return null
  return (
    <div className="table-signals" role="status">
      {signals.map((s) => (
        <div key={s.id} className={`table-signal signal-${s.kind}`}>
          <span>
            <Ico as={SIGNAL_ICON[s.kind]} /> {(s.kind === 'want' || s.kind === 'bought') && s.entityId ? <WantedItem id={s.entityId} who={s.who} bought={s.kind === 'bought'} /> : <><b>{s.who}</b> {SIGNAL_TEXT[s.kind]}</>}
          </span>
          {s.kind === 'inspiration' && s.entityId && (
            <button
              onClick={async () => {
                const e = await db.entities.get(s.entityId!)
                if (e) await db.entities.update(e.id, { inspiration: Math.max(0, (e.inspiration ?? 0) - 1), updatedAt: Date.now() })
                answerSignal(world.id, s.id)
              }}
            >
              Use it (−1)
            </button>
          )}
          <button onClick={() => answerSignal(world.id, s.id)}>OK</button>
        </div>
      ))}
    </div>
  )
}

/**
 * A player's characters here, by local id and by the GM's id, and the name to sign rolls with.
 * A character they've asked for isn't theirs until the GM approves it: no turns, roll calls or name from it yet.
 */
export function useMe(world: World) {
  const { owners } = useCharacterOwners(world)
  const ids = [...owners.entries()].filter(([, o]) => o.mine && !o.pending).map(([id]) => id)
  const key = ids.join(',')
  const characters = useLiveQuery(async () => (await db.entities.bulkGet(key ? key.split(',') : [])).filter((e): e is Entity => !!e), [key]) ?? []
  const me = world.shared?.members?.find((m) => m.userId === world.shared?.me)
  return {
    characters,
    gmIds: new Set(characters.map((c) => gmIdOf(c.id))),
    who: characters.map((c) => c.name.split(' ')[0]).join(' & ') || me?.name || 'A player',
  }
}

/**
 * A player's roller for the tables their GM lets them roll ("Players can roll this"): on the
 * table's page, and in the Common Room while the GM plays live. In a joined world each roll goes to
 * the whole table like a dice roll, with anything just for this player (a ":::for" passage) taken out
 * first; it never uses a line up. Previewing, or with no table to reach, only this device sees it.
 */
export function SharedTableRoller({ world, tables, entities, fixed, choices }: { world: World; tables: Entity[]; entities: Entity[]; fixed?: Entity; choices?: Entity[] }) {
  const { who } = useMe(world)
  const cloudId = world.shared?.memberOf
  const onRolled = async ({ table, n, text }: { table: string; n: number; text: string }) => {
    if (!cloudId) return undefined
    const safe = plainLinks(stripForTable(text)).replace(/\s+/g, ' ').trim()
    if (!safe) return 'That one was just for you, so only you saw it.'
    const ok = await shareRoll(cloudId, { who, expr: table.slice(0, 60), total: n, detail: safe.slice(0, 300) })
    return ok ? 'Everyone at the table sees this roll.' : 'Only you saw that one: the table couldn’t be reached.'
  }
  return <TableRoller tables={tables} choices={choices} fixed={fixed} worldId={world.id} entities={entities} showSecrets={false} onRolled={onRolled} />
}

/** For a player in a joined world: listens to the table, and says when it's their turn. */
export function PlayerTableLink({ world }: { world: World }) {
  const cloudId = world.shared!.memberOf!
  useEffect(() => linkAsPlayer(cloudId), [cloudId])
  // One stack at the top of the screen, so neither box hides the other's buttons.
  return (
    <div className="table-prompts">
      <RollCallPrompt world={world} cloudId={cloudId} />
      <YourTurn world={world} cloudId={cloudId} />
    </div>
  )
}

/** For a player: the GM called for a roll that includes them. A Roll button, with their bonus filled in. */
function RollCallPrompt({ world, cloudId }: { world: World; cloudId: string }) {
  const { table, answered } = useTable(cloudId)
  const { characters } = useMe(world)
  const call = table?.call
  const asked = call ? characters.filter((c) => !call.to.length || call.to.includes(gmIdOf(c.id))) : []
  const [bonus, setBonus] = useState<Record<string, string>>({})
  const [closed, setClosed] = useState('')
  const [error, setError] = useState('')
  if (!call || !asked.length || closed === call.id) return null
  const done = answered[call.id]
  const go = async (c: Entity, typed?: number) => {
    const b = bonus[c.id] ?? String(bonusFor(c, call.label))
    try {
      const r = typed !== undefined ? typedRoll(typed) : roll(withBonus(call.dice, Number(b) || 0))
      setError('')
      const sent = await answerCall(
        cloudId,
        { callId: call.id, entityId: gmIdOf(c.id), who: c.name.split(' ')[0], expr: `${call.label}: ${r.typed ? 'real dice' : r.expr}`, total: r.total, detail: r.detail, crit: r.crit, outcome: r.outcome, typed: r.typed },
        !!call.secret,
      )
      // A secret roll that didn't reach the GM went nowhere else, so say so rather than "only your GM sees it".
      if (!sent) setError(`Couldn’t reach your GM${call.secret ? ', so they haven’t seen it' : ''}. Tell them you rolled ${r.total}.`)
    } catch (err) {
      setError((err as Error).message)
    }
  }
  return (
    <div className="your-turn roll-call-prompt" role="alert">
      <Ico as={Megaphone} />
      <div>
        <strong>
          {call.initiative ? 'Your GM asks for initiative' : `Your GM asks for a roll: ${call.label}`}
          {call.dc !== undefined && <span className="muted"> (DC {call.dc})</span>}
        </strong>
        {done !== undefined ? (
          <div className="small">
            You rolled <b>{done}</b>{call.dc !== undefined && (done >= call.dc ? ' ✓' : ' ✗')}.{' '}
            {error ? '' : call.initiative ? 'It’s in your GM’s turn order.' : call.secret ? 'Only your GM (and any co-GM) sees it.' : 'Everyone at the table sees it.'}
          </div>
        ) : (
          asked.map((c) => (
            <form
              key={c.id}
              className="row wrap small"
              onSubmit={(e) => {
                e.preventDefault()
                void go(c)
              }}
            >
              {asked.length > 1 && <span>{c.name.split(' ')[0]}</span>}
              <span>
                {call.dice} +
              </span>
              <input
                className="hp-input"
                type="number"
                value={bonus[c.id] ?? String(bonusFor(c, call.label))}
                onChange={(e) => setBonus({ ...bonus, [c.id]: e.target.value })}
                aria-label="Your bonus"
                title="Your bonus for this roll"
              />
              <button className="primary">
                <Ico as={DiceFive} /> Roll
              </button>
              <RealDice onAdd={(n) => void go(c, n)} />
            </form>
          ))
        )}
        {error && <div className="error small">{error}</div>}
      </div>
      <button onClick={() => setClosed(call.id)}>{done !== undefined ? 'OK' : 'Later'}</button>
    </div>
  )
}

/** "Or type in your real dice": for a player rolling real dice at the table. */
function RealDice({ onAdd }: { onAdd: (total: number) => void }) {
  const [open, setOpen] = useState(false)
  const [v, setV] = useState('')
  if (!open)
    return (
      <button type="button" className="link small" onClick={() => setOpen(true)}>
        or type in real dice
      </button>
    )
  const n = Number(v)
  const ok = v.trim() !== '' && Number.isFinite(n)
  return (
    <span className="row">
      <input
        className="hp-input"
        inputMode="numeric"
        autoFocus
        value={v}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            if (ok) onAdd(Math.round(n))
          }
        }}
        aria-label="What your real dice showed, with your bonus"
        title="What your real dice showed, with your bonus added"
      />
      <button type="button" className="small" disabled={!ok} onClick={() => ok && onAdd(Math.round(n))}>
        Send
      </button>
    </span>
  )
}

function YourTurn({ world, cloudId }: { world: World; cloudId: string }) {
  const { table } = useTable(cloudId)
  const { gmIds, characters } = useMe(world)
  const combat = table?.combat
  const turn = combat?.order.find((t) => t.id === combat.turnId)
  const mine = !!turn?.entityId && gmIds.has(turn.entityId)
  const key = mine ? `${combat!.round}:${turn!.id}` : ''
  const [closed, setClosed] = useState('')
  useEffect(() => {
    if (key) navigator.vibrate?.([120, 60, 120])
  }, [key])
  if (!key || closed === key) return null
  const name = characters.find((c) => gmIdOf(c.id) === turn!.entityId)?.name ?? turn!.name
  return (
    <div className="your-turn" role="alert">
      <Ico as={Sword} /> <strong>Your turn, {name.split(' ')[0]}!</strong>
      <span className="muted small">Round {combat!.round}</span>
      <button onClick={() => setClosed(key)}>OK</button>
    </div>
  )
}

/** Whose turn it is, for players: the order, with them marked. */
export function TurnOrder({ combat, mine }: { combat: NonNullable<TableState['combat']>; mine: Set<string> }) {
  const i = combat.order.findIndex((t) => t.id === combat.turnId)
  const next = combat.order.length > 1 ? combat.order[(i + 1) % combat.order.length] : undefined
  return (
    <div className="turn-order">
      <div className="muted small">Turn order · round {combat.round}</div>
      <ol>
        {combat.order.map((t) => {
          const you = !!t.entityId && mine.has(t.entityId)
          return (
            <li key={t.id} className={`side-${t.side} ${t.id === combat.turnId ? 'active' : ''} ${you ? 'you' : ''}`}>
              <span>{t.name}</span>
              {you && <span className="tag">you</span>}
              {t.id === combat.turnId ? <span className="small">now</span> : t.id === next?.id ? <span className="small muted">next</span> : null}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/**
 * For a player who joined the world, on a shop's Stock table: "I'd like this" asks the GM for an item.
 * It goes as a question on the item's page (kept in the GM's Questions, private to them), and as a
 * note that pops up if the GM has the app open. The GM still does the selling ("Sold to the party").
 */
export function WantThis({ world, item, shop }: { world: World; item: Entity; shop: Entity }) {
  const { who } = useMe(world)
  const cloudId = world.shared?.memberOf
  const [state, setState] = useState<'' | 'sending' | 'failed'>('')
  if (!cloudId) return null
  const asked = (world.shared?.questions ?? []).some((q) => q.entityId === item.id && !q.answer && q.body.startsWith('I’d like this'))
  if (asked) return <span className="small muted want-asked">Asked your GM</span>
  const go = async () => {
    setState('sending')
    const price = priceOf(item, false)
    try {
      await askQuestion(cloudId, item.id, `I’d like this: ${item.name}${price ? ` (${price})` : ''}, from ${shop.name}.`)
      void sendSignal(cloudId, 'want', who, gmIdOf(item.id))
      setState('')
      toast(`Your GM has your request for “${item.name}”. They sell it to the party when it’s agreed.`)
    } catch {
      setState('failed')
    }
  }
  return (
    <>
      <button className="small" disabled={state === 'sending'} onClick={() => void go()} aria-label={`I’d like ${item.name}`} title="Asks your GM for it">
        <Ico as={ShoppingBag} /> I’d like this
      </button>
      {state === 'failed' && <span className="error small"> Couldn’t reach your GM. Try again, or tell them.</span>}
    </>
  )
}

/**
 * Buy, in a shop the GM opened for buying: asks once ("Buy for 2 gp?"), then the server takes the
 * price from the party's purse and puts the item in the party's stash, and the GM gets a word of it.
 */
export function BuyThis({ world, item }: { world: World; item: Entity }) {
  const { who } = useMe(world)
  const cloudId = world.shared?.memberOf
  const [state, setState] = useState<'' | 'asking' | 'buying'>('')
  const [error, setError] = useState('')
  const price = priceOf(item, false)
  if (!cloudId || !price) return null
  const go = async () => {
    setState('buying')
    setError('')
    try {
      const got = await buyItem(cloudId, item.id, price)
      void sendSignal(cloudId, 'bought', who, got.id)
      toast(`You bought “${got.name}” for ${got.amount} ${got.coin}. It’s in the party’s stash; the purse has ${got.left} ${got.coin} left.`)
      setState('')
    } catch (e) {
      setError(errorText('Couldn’t buy it. Try again in a moment.', e, 'No connection, so nothing was bought. Try again in a moment.'))
      setState('')
    }
  }
  return (
    <>
      {state === 'asking' ? (
        <span className="row wrap buy-ask">
          <button className="small primary" onClick={() => void go()}>
            Buy for {price}
          </button>
          <button className="small" onClick={() => setState('')}>
            Not now
          </button>
        </span>
      ) : (
        <button className="small" disabled={state === 'buying'} onClick={() => setState('asking')} aria-label={`Buy ${item.name}`} title="From the party’s purse, into the party’s stash">
          <Ico as={ShoppingBag} /> {state === 'buying' ? 'Buying…' : 'Buy'}
        </button>
      )}
      {error && <div className="error small">{error}</div>}
    </>
  )
}

/** "I'd like to do something" and "I need a break": a quiet word to the GM. */
export function SignalButtons({ cloudId, who }: { cloudId?: string; who: string }) {
  const { sent } = useTable(cloudId)
  const [last, setLast] = useState<{ id: string; kind: SignalKind } | 'failed'>()
  const go = async (kind: SignalKind) => {
    if (!cloudId) return
    const id = await sendSignal(cloudId, kind, who)
    setLast(id ? { id, kind } : 'failed')
  }
  return (
    <div className="signal-buttons">
      <div className="row wrap">
        <button disabled={!cloudId} onClick={() => go('act')} title="Lets your GM know you have something you'd like to do, without interrupting">
          <Ico as={HandWaving} /> I’d like to do something
        </button>
        <button disabled={!cloudId} onClick={() => go('break')} title="Asks your GM for a short break">
          <Ico as={Coffee} /> I need a break
        </button>
      </div>
      {!cloudId ? (
        <p className="muted small">Players’ buttons work once they’ve joined the world.</p>
      ) : last === 'failed' ? (
        <p className="error small">Couldn’t reach your GM. Check your connection, or just tell them.</p>
      ) : last ? (
        <p className="small">{sent[last.id] === 'seen' ? '✓ Your GM saw it.' : 'Sent to your GM.'}</p>
      ) : null}
    </div>
  )
}

/**
 * A player's dice: the one roller (src/diceRoller.tsx). While the GM plays live, rolls go to the whole
 * table, or with "Just to my GM" to the GM alone; the rest of the time they're just for you, here.
 */
export function TableDice({ worldId, cloudId, who, system }: { worldId: string; cloudId?: string; who: string; system?: string }) {
  const { rolls } = useTable(cloudId)
  const [local, setLocal] = useState<ShownRoll[]>([])
  const [toGM, setToGM] = useState(false)
  const mine = useDeviceRolls(worldId)
  const onRoll = async (r: Roll) => {
    if (!cloudId) return void setLocal((l) => [{ ...r, who, id: crypto.randomUUID() }, ...l].slice(0, 30))
    const out = { who, expr: r.expr, total: r.total, detail: r.detail, crit: r.crit, outcome: r.outcome, typed: r.typed }
    if (toGM) return (await sendSecretRoll(cloudId, out)) ? undefined : 'Couldn’t reach your GM, so nobody saw that one. Tell them what you rolled.'
    return (await shareRoll(cloudId, out)) ? undefined : 'Only you saw that one: the table couldn’t be reached.'
  }
  return (
    <DiceRoller
      className="table-dice"
      system={system}
      onRoll={onRoll}
      log={cloudId ? rolls : local}
      big={false}
      mine={mine}
      extra={
        cloudId && (
          <label className="row small just-to-gm">
            <input type="checkbox" checked={toGM} onChange={(e) => setToGM(e.target.checked)} />
            <span>
              Just to my GM <span className="muted">(a sneaky roll: nobody else at the table sees it)</span>
            </span>
          </label>
        )
      }
      note={cloudId ? (toGM ? 'Only your GM (and any co-GM) sees your next rolls.' : 'Everyone at the table sees your rolls.') : 'Just for you: nobody else sees these rolls while your GM isn’t playing live.'}
    />
  )
}

/**
 * A character's details with the ones you roll with as buttons ("Stealth +5", "Wisdom 14", "Spot
 * Hidden 45"): tap one, then Roll, or type in what your own dice showed. While the GM is live the
 * roll goes to the table like any other; otherwise only you see it.
 */
export function RollableFacts({ facts, system, cloudId, who, name }: { facts: Entity['fields']; system?: string; cloudId?: string; who: string; name: string }) {
  const [picked, setPicked] = useState<{ key: string; expr: string }>()
  const [last, setLast] = useState<ShownRoll>()
  const [real, setReal] = useState('')
  const [note, setNote] = useState('')
  const send = async (r: Roll) => {
    setLast({ ...r, who, id: crypto.randomUUID() })
    setNote('')
    if (!cloudId) return
    const ok = await shareRoll(cloudId, { who, expr: r.expr, total: r.total, detail: r.detail, crit: r.crit, outcome: r.outcome, typed: r.typed })
    if (!ok) setNote('Only you saw that one: the table couldn’t be reached.')
  }
  const n = Number(real)
  return (
    <>
      <dl className="room-facts">
        {facts.map((f, i) => {
          const expr = statRoll(f.key, f.value, system)
          return (
            <div key={i}>
              <dt>{f.key}</dt>
              <dd>
                {expr ? (
                  <button
                    type="button"
                    className={`link stat-roll ${picked?.key === f.key ? 'on' : ''}`}
                    title={`Roll ${f.key} (${rollName(expr)})`}
                    aria-pressed={picked?.key === f.key}
                    onClick={() => {
                      setPicked(picked?.key === f.key ? undefined : { key: f.key, expr })
                      setReal('')
                    }}
                  >
                    {f.value} <Ico as={DiceFive} />
                  </button>
                ) : (
                  plainLinks(f.value)
                )}
              </dd>
            </div>
          )
        })}
      </dl>
      {picked && (
        <form
          className="row wrap stat-roll-box"
          onSubmit={(e) => {
            e.preventDefault()
            if (real.trim() && Number.isFinite(n)) {
              void send(typedRoll(Math.round(n), picked.key))
              setReal('')
            }
          }}
        >
          <button type="button" className="primary" onClick={() => void send({ ...roll(picked.expr), expr: `${picked.key}: ${picked.expr}` })}>
            <Ico as={DiceFive} /> Roll {picked.key}
          </button>
          <span className="muted small">or real dice:</span>
          <input className="hp-input" inputMode="numeric" value={real} onChange={(e) => setReal(e.target.value)} placeholder="17" aria-label={`What your dice showed for ${picked.key}`} />
          <button disabled={!real.trim() || !Number.isFinite(n)}>Add</button>
        </form>
      )}
      {last && <RollResult r={last} />}
      {picked && <p className="muted small">{cloudId ? `Everyone at the table sees ${name}’s roll.` : 'Just for you: nobody else sees it while your GM isn’t playing live.'}</p>}
      {note && <p className="error small">{note}</p>}
    </>
  )
}

/** The time now, updated every so often (for countdowns). */
export function useNow(every = 1000, on = true) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on) return
    const t = setInterval(() => setNow(Date.now()), every)
    return () => clearInterval(t)
  }, [every, on])
  return now
}

/** Timers already rung (id and end time), so a second watcher or a remount doesn't ring them again. */
const rungTimers = new Set<string>()

/**
 * On the GM's own device, wherever they are in the app: when a Lectern timer runs out, it beeps and
 * says so in a note. Only timers that run out while the app is open: one found long finished later
 * stays quiet (its row just says "Time's up").
 */
export function TimerWatcher({ worldId }: { worldId: string }) {
  const running = useLiveQuery(
    async () =>
      (await db.sessions.where({ worldId }).toArray()).flatMap((s) => (s.lectern?.timers ?? []).flatMap((t) => (t.endsAt !== undefined ? [{ key: `${t.id}:${t.endsAt}`, label: t.label, endsAt: t.endsAt }] : []))),
    [worldId],
  )
  const key = (running ?? []).map((t) => t.key).join(',')
  useEffect(() => {
    const now = Date.now()
    const waits = (running ?? [])
      .filter((t) => !rungTimers.has(t.key) && t.endsAt > now - 10_000)
      .map((t) =>
        setTimeout(() => {
          if (rungTimers.has(t.key)) return
          rungTimers.add(t.key)
          beep()
          toast(t.label ? `Timer “${t.label}”: time’s up.` : 'A timer has run out.')
        }, Math.max(0, t.endsAt - now)),
      )
    return () => waits.forEach(clearTimeout)
    // The list is read again only when a timer starts, stops or changes (key).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return null
}

/** Milliseconds left on a timer: counting down while running, frozen while paused. */
export const timeLeft = (t: { endsAt?: number; left?: number }, now: number) => Math.max(0, t.endsAt !== undefined ? t.endsAt - now : (t.left ?? 0))

/** "4:05", or "1:02:00" for long ones. */
export function clockText(ms: number) {
  const total = Math.ceil(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const sec = String(total % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

/** Countdowns the GM is running, as players see them. */
/** "Day 3 on the road to Hollowmere, about 2 days to go", with a bar for how far along: what players see of a journey. */
export function JourneyLine({ journey: j, big }: { journey: NonNullable<TableState['journey']>; big?: boolean }) {
  const to = j.to ? ` to ${j.to}` : ''
  const words =
    j.daysLeft === undefined
      ? j.to
        ? `Arrived at ${j.to}`
        : 'Journey’s end'
      : j.day
        ? `Day ${j.day} on the road${to}, about ${j.daysLeft === 1 ? 'a day' : `${j.daysLeft} days`} to go`
        : `Setting out${j.to ? ` for ${j.to}` : ''}, about ${j.daysLeft === 1 ? 'a day' : `${j.daysLeft} days`} away`
  return (
    <div className={`journey-line ${big ? 'big' : ''}`}>
      <span>
        <Ico as={Path} /> {words}
      </span>
      <progress max={1} value={j.progress} aria-label="How far along the road" />
    </div>
  )
}

export function TimerList({ timers }: { timers: NonNullable<TableState['timers']> }) {
  const now = useNow(500, timers.some((t) => t.endsAt !== undefined))
  return (
    <ul className="timer-list">
      {timers.map((t) => {
        const left = timeLeft(t, now)
        return (
          <li key={t.id} className={left === 0 ? 'done' : t.endsAt === undefined ? 'paused' : ''}>
            <Ico as={Timer} /> <span>{t.label || 'Timer'}</span>
            <b className="timer-time">{left === 0 ? 'Time’s up' : clockText(left)}</b>
            {t.endsAt === undefined && left > 0 && <span className="small muted">paused</span>}
          </li>
        )
      })}
    </ul>
  )
}

/** Timers in a line, for the strip at the top of the Common Room. */
export function TimerInline({ timers }: { timers: NonNullable<TableState['timers']> }) {
  const now = useNow(1000, timers.some((t) => t.endsAt !== undefined))
  return (
    <>
      {timers.map((t) => {
        const left = timeLeft(t, now)
        return (
          <span key={t.id} className={left === 0 ? 'timer-done' : ''}>
            <Ico as={Timer} /> {t.label || 'Timer'}: {left === 0 ? 'time’s up' : clockText(left)}
          </span>
        )
      })}
    </>
  )
}
