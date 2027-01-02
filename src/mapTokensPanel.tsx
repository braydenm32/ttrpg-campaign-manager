import { EyeSlash, Plus, Sword, UsersThree } from '@phosphor-icons/react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { beastKind } from './beasts'
import { binPin, deletedNote } from './bin'
import { DraftText } from './components'
import { db, type Combatant, type Entity, type GmScreen, type Pin, type TokenLoans, type TokenRules, type WorldMap } from './db'
import { pinRevealed } from './fog'
import { Help } from './help'
import { useAssetUrl, useWorld } from './hooks'
import { Ico } from './icons'
import { gridOf } from './mapSquares'
import { carriedLooksOf } from './lightColour'
import { changeLook, LightLookRow } from './lightLook'
import { carriedOf, isLightKind, LIGHT_KINDS, type LightKind } from './mapLight'
import {
  cleanToken,
  fighterOf,
  HEALTH_WORDS,
  initials,
  lentTo,
  liveHealth,
  namedWords,
  partyTokensOf,
  realName,
  resizedSpot,
  ringOf,
  setCarried,
  setTokenLoan,
  sideOf,
  sizeOf,
  TOKEN_SIZES,
  tokenFor,
  tokenPatch,
  nameNow,
  wouldBeNamed,
  type Health,
  type TokenSide,
  type TokenSize,
} from './mapTokens.ts'
import type { Person } from './players/owners'
import { PagePicker } from './PagePicker'
import { outOfSight, partyView, setTokenHidden, sightWrite } from './partySight'
import { SeesInTheDark, UncoverLine } from './partyView'
import { pagePath } from './paths'
import { sure } from './review'
import { forDevice } from './onPhone'
import { loneTokens } from './tokensFight'
import { toast } from './undo'

/**
 * The GM's Tokens tool on a map (sums in src/mapTokens.ts): the bar under the toolbar, and the panel
 * beside the map with the party, everyone else, ways to add a token and the picked token's card.
 */

/** What the next click on the map puts down. */
export type Armed =
  | { kind: 'fighter'; id: string }
  | { kind: 'page'; id: string; side: TokenSide }
  | { kind: 'quick'; name: string; side: TokenSide }
  | { kind: 'party'; /** Started from What players see, which comes back once they are down. */ back?: boolean }

/**
 * The bar while the Tokens tool is on: one row, so the map keeps its room in a fight (the owner's 11a):
 * the name and its tip, what the next click does while something is about to go down, and `fight` (the
 * turn buttons, when the session in hand has a fight). Everything else that used to sit here is under
 * More in the panel beside the map (TokensMore).
 */
export function TokensBar({ hint, fight }: { hint?: string; fight?: ReactNode }) {
  return (
    <div className="map-toolbar measure-bar tokens-bar">
      <span className="bar-name"><strong>Tokens</strong> <Help topic="mapTokens" /></span>
      {hint && <span className="muted small tokens-bar-hint">{hint}</span>}
      {fight}
    </div>
  )
}

/** Whether the Tokens panel's More is open, kept on this device. */
const MORE_KEY = 'atlas.tokensMore'
function useMoreOpen() {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(MORE_KEY) === '1'
    } catch {
      return false
    }
  })
  const set = (on: boolean) => {
    setOpen(on)
    try {
      if (on) localStorage.setItem(MORE_KEY, '1')
      else localStorage.removeItem(MORE_KEY)
    } catch {
      // (not kept this time)
    }
  }
  return [open, set] as const
}

/**
 * What the Tokens tool offers beyond the bar, under More in its panel: how to use it, the device's "New
 * tokens start hidden", `players` (what players may do with their tokens: TokenRulesSwitches), one line
 * on how the map is uncovered (the choice itself is in What players see, which `onUncover` opens) and,
 * on a map with doors, how they open.
 */
export function TokensMore({
  map,
  startHidden,
  setStartHidden,
  players,
  doors,
  onUncover,
}: {
  map: WorldMap
  startHidden: boolean
  setStartHidden: (on: boolean) => void
  /** Switches for what players may do with their tokens. */
  players?: ReactNode
  /** The map's doors open and shut with a click (src/mapDoorsLayer.tsx): a word on how, on a map with doors. */
  doors?: ReactNode
  /** Opens What players see, where Uncovering is chosen. */
  onUncover: () => void
}) {
  const [open, setOpen] = useMoreOpen()
  return (
    <details className="tokens-more" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>More</summary>
      <p className="muted small">{forDevice('Drag a token to move it, or click one to open its card.')}</p>
      <label className="inline-check small" title="Tokens you put down that aren’t player characters start hidden from players, until you show them">
        <input type="checkbox" checked={startHidden} onChange={(e) => setStartHidden(e.target.checked)} /> New tokens start hidden
      </label>
      {players && (
        <span className="tokens-players" role="group" aria-label="What players may do">
          {players}
        </span>
      )}
      <UncoverLine map={map} onOpen={onUncover} />
      {doors}
    </details>
  )
}

/** One of the GM's switches: a real switch (role="switch"), its words beside it. */
function RuleSwitch({ on, label, title, onChange }: { on: boolean; label: string; title: string; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" className="token-switch" aria-checked={on} title={title} onClick={() => onChange(!on)}>
      <span className="switch-knob" aria-hidden="true" />
      {label}
    </button>
  )
}

/** Changes the GM's switches for players on maps shown to them (gmScreen.tokenRules): only what differs from the start is kept. */
export function setTokenRules(worldId: string, patch: TokenRules) {
  return db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      const next = { ...w.gmScreen?.tokenRules, ...patch }
      const kept: TokenRules = { ...(next.hold ? { hold: true } : {}), ...(next.anyTurn ? { anyTurn: true } : {}), ...(next.noDraw ? { noDraw: true } : {}) }
      const screen: GmScreen = { pages: [], rolls: [], ...w.gmScreen }
      if (Object.keys(kept).length) screen.tokenRules = kept
      else delete screen.tokenRules
      w.gmScreen = screen
      w.updatedAt = Date.now()
    })
}

/** "Players can draw" (on to start with): players may draw and share their ruler on the map being shown. The same setting under More in the Tokens panel and the Draw bar. */
export function CanDrawSwitch({ worldId, rules }: { worldId: string; rules: TokenRules | undefined }) {
  return (
    <RuleSwitch
      on={!rules?.noDraw}
      label="Players can draw"
      title="On: players can draw on the map you’re showing and share their ruler. Off: their drawings and rulers are hidden on every screen until you switch it on again."
      onChange={(on) => void setTokenRules(worldId, { noDraw: !on })}
    />
  )
}

/**
 * The GM's switches for players on a map shown to them (gmScreen.tokenRules, src/tokenMoves.ts):
 * "Hold still" (off to start with), "In a fight, only on their own turn" (on to start with) and "Can
 * draw" (on to start with). Kept with the world, for the GM alone; players' apps hear them on the live link.
 */
export function TokenRulesSwitches({ worldId, rules }: { worldId: string; rules: TokenRules | undefined }) {
  const set = (patch: TokenRules) => setTokenRules(worldId, patch)
  return (
    <>
      <b className="tokens-players-word">Players</b> <Help topic="movingTokens" />
      <RuleSwitch on={!!rules?.hold} label="Hold still" title="On: players can’t move their tokens for now. You still can." onChange={(on) => void set({ hold: on })} />
      <RuleSwitch
        on={!rules?.anyTurn}
        label="In a fight, only on their own turn"
        title="On: while a fight is going, a player can move their token only on their character’s turn. Off: any time."
        onChange={(on) => void set({ anyTurn: !on })}
      />
      <CanDrawSwitch worldId={worldId} rules={rules} />
    </>
  )
}

/**
 * "Let … move this" on a token's card: who can move it now (its character's players, and anyone it is
 * lent to), and a tick for each of the world's other players to lend it to them or take it back, with
 * Undo. Offline, or with no players joined yet, a line says they need to have joined.
 */
function TokenLending({ token, name, movers }: { token: Pin; name: string; movers: TokenMovers }) {
  const players = movers.people.filter((p) => p.role === 'player')
  const nameOf = (uid: string) => players.find((p) => p.userId === uid)?.name ?? movers.people.find((p) => p.userId === uid)?.name ?? 'A player'
  const own = sideOf(token.token?.side) === 'pc' && token.entityId ? [...(movers.players.get(token.entityId) ?? [])] : []
  const lent = lentTo(movers.loans, token.id).filter((u) => !own.includes(u))
  const list = (ids: string[]) => ids.map(nameOf).join(', ')
  const now = own.length && lent.length ? `Moved by: ${list(own)}, and lent to ${list(lent)}` : own.length ? `Moved by: ${list(own)}` : lent.length ? `Lent to ${list(lent)}` : 'Only you can move it.'
  const lend = async (userId: string, on: boolean) => {
    await setTokenLoan(movers.worldId, token.id, userId, on)
    toast(on ? `${nameOf(userId)} can move “${name}” now.` : `${nameOf(userId)} can’t move “${name}” now.`, () => setTokenLoan(movers.worldId, token.id, userId, !on))
  }
  const choices = players.filter((p) => !own.includes(p.userId))
  return (
    <div className="token-lending">
      <p className="small token-movers">{now}</p>
      {players.length === 0 ? (
        <p className="muted small">Players need to have joined this world before you can let them move it.</p>
      ) : (
        choices.length > 0 && (
          <div className="token-lend-list" role="group" aria-label={`Who else can move “${name}”`}>
            {choices.map((p) => (
              <label key={p.userId} className="inline-check small">
                <input type="checkbox" checked={lent.includes(p.userId)} onChange={(e) => void lend(p.userId, e.target.checked)} /> Let {p.name} move this
              </label>
            ))}
          </div>
        )
      )}
    </div>
  )
}

/**
 * The short note by a party member's token in the list (the card says it in full): who moves it ("moved
 * by Sam"), else who it is lent to ("lent to Kit"), else its size ("Large"), else that it is on the map.
 */
function partyNote(t: Pin, pageId: string, movers: TokenMovers | undefined) {
  const nameOf = (uid: string) => movers?.people.find((p) => p.userId === uid)?.name ?? 'a player'
  const own = [...(movers?.players.get(pageId) ?? [])]
  const lent = lentTo(movers?.loans, t.id).filter((u) => !own.includes(u))
  const size = sizeOf(t.token?.size)
  if (own.length) return `moved by ${own.map(nameOf).join(', ')}`
  if (lent.length) return `lent to ${lent.map(nameOf).join(', ')}`
  if (size) return TOKEN_SIZES[size].label
  return 'on the map'
}

/** A token's face in a list: the page's picture, or initials, in its ring. */
function TokenDot({ name, colour, side, page, hidden }: { name: string; colour?: string; side: TokenSide; page?: Entity; hidden?: boolean }) {
  const url = useAssetUrl(page?.imageId)
  return (
    <span className={`token-dot${hidden ? ' hidden' : ''}`} style={{ ['--c' as string]: ringOf(side, colour) }} aria-hidden="true">
      {url ? <img src={url} alt="" /> : initials(name)}
    </span>
  )
}

/** Who may move tokens, for the token card: the world's players by name, who plays which character, and the tokens lent out. */
export interface TokenMovers {
  worldId: string
  /** The world's players (who joined as players), as the cloud last said: none offline or before it answers. */
  people: Person[]
  /** Who plays each character (approved claims): page id → user ids. */
  players: ReadonlyMap<string, readonly string[]>
  loans?: TokenLoans
}

/**
 * Add a token's boxes open under the lists, often below the foot of the panel: brought into view as they
 * open, with the keyboard's place moved there (the button that opened them has gone), and so is the list
 * of pages as it opens (MAPSPLAY-8).
 */
const bringUp = (el: HTMLDivElement | null) => {
  if (!el) return
  el.focus({ preventScroll: true })
  el.scrollIntoView({ block: 'nearest' })
}
const bringUpList = (el: HTMLElement) => {
  requestAnimationFrame(() => el.querySelector('.page-picker-list')?.scrollIntoView({ block: 'nearest' }))
}

/** The longest name players can be given for a token. */
const NAME_MOST = 80

/** The GM's Tokens panel: the party, everyone else, adding a token, and the picked token's card. */
export function TokensPanel({
  map,
  tokens,
  pages,
  entities,
  party,
  fighters,
  armed,
  setArmed,
  selected,
  moveIt,
  select,
  showList,
  hitBox,
  seenFight,
  movers,
  marker,
  onPartyWay,
  more,
  onFightFromTokens,
  sessionHome,
  onClose,
}: {
  map: WorldMap
  /** What the Tokens bar leaves out (TokensMore), at the top of the lists. */
  more?: ReactNode
  /** The tokens here that stand for no combatant become the fight's, in the session in hand (src/tokensFight.ts). */
  onFightFromTokens?: () => void
  /** With no session in hand: where to find one, for a fight of the tokens here. */
  sessionHome?: string
  /** The tokens on this map. */
  tokens: Pin[]
  /** Every page, by id (the GM's). */
  pages: Map<string, Entity>
  /** The pages a token can be put down for. */
  entities: Entity[]
  /** The party: the campaign's player characters. */
  party: Entity[]
  /** The fight in the session in hand, in turn order. */
  fighters: Combatant[]
  armed?: Armed
  setArmed: (a: Armed | undefined) => void
  /** The token picked, whose card shows. */
  selected?: Pin
  /** Move, for its card (src/mapMove.tsx). */
  moveIt?: ReactNode
  select: (id?: string) => void
  /** The lists and Add a token (the Tokens tool is on); otherwise the card alone. */
  showList: boolean
  /** Damage and healing for a combatant of the fight in hand. */
  hitBox?: (c: Combatant) => ReactNode
  /** The combatants of the fight players are told about (fightPlayersSee), for what players see of a foe's health. */
  seenFight?: Combatant[]
  /** Who may move tokens, for "Let … move this" on the card (the GM's own world). */
  movers?: TokenMovers
  /** The party marker on this map, if it has one. */
  marker?: Pin
  /** The party as one marker, or everyone on their own token: the GM turns one into the other. */
  onPartyWay?: (way: 'marker' | 'tokens') => void
  onClose: () => void
}) {
  const [adding, setAdding] = useState(false)
  // People and creatures first: a token is seldom a quest or a note (MAPSPLAY-16).
  const { world } = useWorld()
  const beast = beastKind(world)?.id
  const standing = useMemo(() => {
    const stands = (e: Entity) => Number(e.type === 'pc' || e.type === 'npc' || (!!beast && e.customType === beast))
    return [...entities].sort((a, b) => stands(b) - stands(a))
  }, [entities, beast])
  const [side, setSide] = useState<TokenSide>('foe')
  const [quick, setQuick] = useState('')
  const inParty = new Set(party.map((pc) => pc.id))
  const others = tokens.filter((t) => !t.entityId || !inParty.has(t.entityId))
  const partyLeft = party.filter((pc) => !tokens.some((t) => t.entityId === pc.id))
  const notDown = fighters.filter((c) => !c.defeated && !tokenFor(c, tokens, fighters))
  const lone = loneTokens(tokens, fighters).length
  const nameOf = (t: Pin) => realName(t, pages, fighters)
  // One marker, or their own tokens: offered once the map has one or the other (a map with neither starts either way, as before).
  const way = marker ? 'marker' : partyTokensOf(tokens).length ? 'tokens' : undefined
  // The party's light goes with the marker only: said under the choice while the map is dim or dark and the party carries one.
  const light = map.fog?.on ? map.fog.light : undefined
  const carriedLight = !!light && light.level !== 'day' && !!light.party
  return (
    <div className="tokens-panel">
      {showList && (
        <header>
          <h2>Tokens</h2>
          <button className="ghost" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
      )}
      {showList && more}
      {showList && map.visibility !== 'players' && <p className="muted small tokens-gm-map">This map is GM only: players see its tokens once you reveal the map.</p>}
      {/* the picked token's card comes first, so its Hidden box is in reach without scrolling past the lists */}
      {selected && (
        <TokenCard
          key={selected.id}
          token={selected}
          map={map}
          name={nameOf(selected)}
          page={selected.entityId ? pages.get(selected.entityId) : undefined}
          fighter={fighterOf(selected, fighters)}
          hitBox={hitBox}
          health={liveHealth(selected, seenFight, false).health}
          seen={seenFight?.length ? fighterOf(selected, seenFight) : undefined}
          movers={movers}
          moveIt={moveIt}
          onClose={() => select()}
        />
      )}
      {showList && (
        <>
          <h3>The party</h3>
          {party.length > 0 && way && onPartyWay && (
            <div className="party-way">
              <div className="segmented" role="group" aria-label="The party on this map">
                {(['marker', 'tokens'] as const).map((w) => (
                  <button key={w} type="button" className={way === w ? 'on' : ''} aria-pressed={way === w} onClick={() => way !== w && onPartyWay(w)}>
                    {w === 'marker' ? 'One marker' : 'Their own tokens'}
                  </button>
                ))}
              </div>
              {carriedLight && <p className="muted small">The light the party carries goes with the marker only: on their own tokens, each carries what its card says.</p>}
            </div>
          )}
          {party.length ? (
            <ul className="token-list">
              {party.map((pc) => {
                const t = tokens.find((x) => x.entityId === pc.id)
                return (
                  <li key={pc.id} className={`token-row${t && selected?.id === t.id ? ' on' : ''}`}>
                    {t ? (
                      <button type="button" className="link" onClick={() => select(t.id)}>
                        <TokenDot name={pc.name} colour={t.color} side="pc" page={pc} hidden={t.visibility === 'gm'} />
                        <span className="token-row-name">{pc.name}</span>
                        {t.visibility === 'gm' ? (
                          <span className="token-row-note">
                            <Ico as={EyeSlash} /> Hidden
                          </span>
                        ) : (
                          <span className="token-row-note">{partyNote(t, pc.id, movers)}</span>
                        )}
                      </button>
                    ) : (
                      <>
                        <span className="token-row-label">
                          <TokenDot name={pc.name} side="pc" page={pc} />
                          <span className="token-row-name">{pc.name}</span>
                        </span>
                        <button
                          type="button"
                          className={`small${armed?.kind === 'page' && armed.id === pc.id ? ' on' : ''}`}
                          aria-pressed={armed?.kind === 'page' && armed.id === pc.id}
                          onClick={() => setArmed(armed?.kind === 'page' && armed.id === pc.id ? undefined : { kind: 'page', id: pc.id, side: 'pc' })}
                        >
                          Put on the map
                        </button>
                      </>
                    )}
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="muted small">No player characters in this campaign yet.</p>
          )}
          {partyLeft.length > 1 && (
            <button type="button" className={armed?.kind === 'party' ? 'on' : ''} aria-pressed={armed?.kind === 'party'} onClick={() => setArmed(armed?.kind === 'party' ? undefined : { kind: 'party' })}>
              <Ico as={UsersThree} /> Put the whole party down
            </button>
          )}
          <h3>Everyone else</h3>
          {others.length ? (
            <ul className="token-list">
              {others.map((t) => {
                const name = nameOf(t)
                const page = t.entityId ? pages.get(t.entityId) : undefined
                return (
                  <li key={t.id} className={`token-row${selected?.id === t.id ? ' on' : ''}`}>
                    <button type="button" className="link" onClick={() => select(t.id)}>
                      <TokenDot name={name} colour={t.color} side={t.token?.side ?? 'foe'} page={page} hidden={t.visibility === 'gm'} />
                      {/* (what players call it goes on a line of its own: beside the name, it squeezed the name out) */}
                      <span className="token-row-names">
                        <span className="token-row-name">{name}</span>
                        {t.visibility !== 'gm' && t.label !== name && <span className="token-row-note">players see “{t.label}”</span>}
                      </span>
                      {t.visibility === 'gm' && (
                        <span className="token-row-note">
                          <Ico as={EyeSlash} /> {outOfSight(map, t) ? 'Out of sight' : 'Hidden'}
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="muted small">No one else on this map yet.</p>
          )}
          {lone > 0 &&
            (onFightFromTokens ? (
              <button type="button" className="token-fight-start" onClick={onFightFromTokens} title="Each token here that isn’t in the fight yet becomes one of its combatants, in the session in hand">
                <Ico as={Sword} /> {fighters.length ? `Put the tokens here into the fight (${lone})` : 'Start a fight with the tokens here'}
              </button>
            ) : (
              sessionHome && (
                <p className="muted small token-fight-none">
                  A fight goes in a session. <Link to={sessionHome}>Open the Session area</Link> and start or prepare one, then come back to start the fight with the tokens here.
                </p>
              )
            ))}
          {!adding ? (
            <button type="button" className="token-add-open" onClick={() => setAdding(true)}>
              <Ico as={Plus} /> Add a token
            </button>
          ) : (
            <div className="token-add" tabIndex={-1} ref={bringUp} onFocusCapture={(e) => bringUpList(e.currentTarget)}>
              {notDown.length > 0 && (
                <div>
                  <div className="small">Tonight’s combatants</div>
                  <div className="fighter-chips" role="group" aria-label="Combatants not on the map">
                    {notDown.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className={`chip${armed?.kind === 'fighter' && armed.id === c.id ? ' on' : ''}`}
                        aria-pressed={armed?.kind === 'fighter' && armed.id === c.id}
                        onClick={() => setArmed(armed?.kind === 'fighter' && armed.id === c.id ? undefined : { kind: 'fighter', id: c.id })}
                      >
                        {c.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="row wrap">
                <span className="small">They are</span>
                <div className="segmented" role="group" aria-label="Which side">
                  {(['foe', 'ally'] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      className={side === s ? 'on' : ''}
                      aria-pressed={side === s}
                      onClick={() => {
                        setSide(s)
                        // (what is about to go down takes the side too, unless it's a player character)
                        if (armed && (armed.kind === 'quick' || (armed.kind === 'page' && armed.side !== 'pc'))) setArmed({ ...armed, side: s })
                      }}
                    >
                      {s === 'foe' ? 'Foe' : 'Ally'}
                    </button>
                  ))}
                </div>
              </div>
              <PagePicker
                entities={standing}
                locks
                label="A page to put on the map"
                placeholder="A page: find it by name…"
                onPick={(id, made) => {
                  const page = made ?? pages.get(id)
                  if (page) setArmed({ kind: 'page', id, side: page.type === 'pc' ? 'pc' : side })
                }}
              />
              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault()
                  const name = quick.trim().slice(0, 80)
                  if (!name) return
                  setArmed({ kind: 'quick', name, side })
                  setQuick('')
                }}
              >
                <input value={quick} onChange={(e) => setQuick(e.target.value)} placeholder="Or just a name: Bandit, Wolf…" aria-label="A name for a token with no page" />
                <button type="submit" disabled={!quick.trim()}>
                  Put down
                </button>
              </form>
              <button type="button" className="small ghost" onClick={() => setAdding(false)}>
                Done adding
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}

/**
 * "Carries: Nothing, Torch, Lantern…" on a token's card: the light it carries, of the kinds the Light bar
 * offers the party (LIGHT_KINDS), kept in the map's fog (setCarried), never on the pin. It lights the map
 * for players only while they get the token (not hidden, not out of sight), and only once the map is dim
 * or dark; on a map in daylight it waits.
 */
function TokenCarries({ map, token, name }: { map: WorldMap; token: Pin; name: string }) {
  const kind = carriedOf(map.fog?.light).get(token.id) ?? ''
  const look = carriedLooksOf(map.fog?.light).get(token.id) ?? {}
  const set = async (to: LightKind | undefined) => {
    const was = await setCarried(map.id, token.id, to)
    // (one pattern for every kind, its name as the pick-list shows it)
    const says = to ? `“${name}” now carries: ${LIGHT_KINDS[to].label}.` : `“${name}” now carries nothing.`
    toast(says, () => setCarried(map.id, token.id, was.kind, was.look))
  }
  return (
    <>
    <label className="token-carries">
      Carries <Help topic="tokenCarries" />
      <select value={kind} onChange={(e) => void set(isLightKind(e.target.value) ? e.target.value : undefined)} aria-label="The light this token carries">
        <option value="">Nothing</option>
        {/* the very list the Light part of What players see offers for the party's light (LIGHT_KINDS), by the same names; read
            here rather than through mapLightBar.tsx, which this card would otherwise load with the app */}
        {(Object.keys(LIGHT_KINDS) as LightKind[]).map((k) => (
          <option key={k} value={k}>
            {LIGHT_KINDS[k].label}
          </option>
        ))}
      </select>
    </label>
    {kind && <LightLookRow look={look} label="Its colour" whose="the light this token carries" set={(c) => changeLook(map.id, { token: token.id }, c, `The light “${name}” carries`)} />}
    </>
  )
}

/**
 * The picked token: who it is, the name players see, its size, hidden or not, what players see of its
 * health, who can move it, its page, taking it off, and a combatant's hit points.
 */
function TokenCard({
  token,
  map,
  name,
  page,
  fighter,
  hitBox,
  health,
  seen,
  movers,
  moveIt,
  onClose,
}: {
  token: Pin
  map: WorldMap
  name: string
  page?: Entity
  fighter?: Combatant
  hitBox?: (c: Combatant) => ReactNode
  /** The rough word players see under this foe in the fight they are told about. */
  health?: Health
  /** This token's combatant in that fight: its hit points, for the GM alone. */
  seen?: Combatant
  movers?: TokenMovers
  moveIt?: ReactNode
  onClose: () => void
}) {
  const side = token.token?.side ?? 'foe'
  const hidden = token.visibility === 'gm'
  // hidden by Party's view because no character sees it, not by the GM (its Hidden box stays unticked)
  const unseen = outOfSight(map, token)
  const size = sizeOf(token.token?.size)
  // On a map with squares a Large token covers 2 × 2 of them, a Huge one 3 × 3, a Gargantuan one 4 × 4; elsewhere it is only drawn bigger.
  const squares = !!gridOf(map)
  const resize = async (to: TokenSize | undefined) => {
    if (!token.token || to === size) return
    const was = { token: token.token, position: token.position }
    const { size: _old, ...rest } = token.token
    // (a foe that grows or shrinks onto a spot no character sees on a Party's view map goes out of sight in the same write)
    await sightWrite(map.id, () => db.pins.update(token.id, { token: cleanToken({ ...rest, ...(to ? { size: to } : {}) }), ...(token.position ? { position: resizedSpot(map, token.position, size, to) } : {}) }))
    toast(to ? `“${name}” is ${TOKEN_SIZES[to].label} now.` : `“${name}” takes one square again.`, () => sightWrite(map.id, () => db.pins.update(token.id, was)))
  }
  // Still "Enemy 1" from before its page was revealed: players read the page's name in the turn order and on the live map now (nameNow).
  const givenWay = useLiveQuery(
    async () => {
      const now = nameNow(token, page, { campaigns: await db.campaigns.where({ worldId: token.worldId }).toArray(), fighters: fighter ? [fighter] : [] })
      return now === token.label.trim() ? '' : now
    },
    [token, page, fighter],
  )
  // opened from the map or the list, the card is brought into view inside its panel or the phone's sheet
  const card = useRef<HTMLElement>(null)
  useEffect(() => {
    card.current?.scrollIntoView?.({ block: 'nearest' })
  }, [])
  return (
    <section ref={card} className="token-card" aria-label={`Token: ${name}`}>
      <header>
        <TokenDot name={name} colour={token.color} side={side} page={page} hidden={hidden} />
        <h3>{name}</h3>
        <button className="ghost" onClick={onClose} aria-label="Close the token’s card">
          ×
        </button>
      </header>
      <label className="inline-check">
        <input
          type="checkbox"
          checked={hidden && !unseen}
          onChange={async (e) => {
            const on = e.target.checked
            // In Party's view a foe's Hidden is the GM's own choice; unticked, the rule decides again at once (setTokenHidden).
            const foe = partyView(map) && sideOf(side) === 'foe'
            const undo = await setTokenHidden(map, token, on)
            toast(on ? `“${name}” is hidden from players.` : foe ? `Players see “${token.label}” when a character does.` : `Players see “${token.label}” now.`, undo)
          }}
        />{' '}
        Hidden from players
      </label>
      {unseen && <p className="muted small token-out-of-sight">Out of sight: players see it when a character does.</p>}
      {!hidden && map.fog?.on && !pinRevealed(map.fog, token) && <p className="muted small">It stands under the fog, so players won’t see it until you uncover that spot.</p>}
      {side !== 'pc' && (
        <label>
          Players see
          <DraftText value={token.label} saveOn="leave" maxLength={NAME_MOST} aria-label="The name players see" aria-describedby="token-name-most" onCommit={(v) => db.pins.update(token.id, tokenPatch(token, { label: v.trim().slice(0, NAME_MOST) || token.label }))} />
          <small className="muted" id="token-name-most">
            {NAME_MOST} letters at most.
          </small>
        </label>
      )}
      {givenWay && side !== 'pc' && (
        <p className="muted small token-name-now">
          Its page is revealed, so players read “{givenWay}” in the turn order and on the live map (unless you hide the names of foes and allies). To keep it a stranger, type another name here.
        </p>
      )}
      <label>
        Size
        <select value={size ?? ''} onChange={(e) => void resize(sizeOf(e.target.value))}>
          <option value="">Normal</option>
          {(Object.keys(TOKEN_SIZES) as TokenSize[]).map((k) => (
            <option key={k} value={k}>
              {TOKEN_SIZES[k].label}
              {squares ? ` (${TOKEN_SIZES[k].squares} × ${TOKEN_SIZES[k].squares} squares)` : ''}
            </option>
          ))}
        </select>
      </label>
      <TokenCarries map={map} token={token} name={name} />
      {/* (a player character's token, or one lent to a player, is one of the party's eyes in Party's view; any other token's is for the GM alone) */}
      <SeesInTheDark map={map} token={token} page={page} eye={sideOf(side) === 'pc' || lentTo(movers?.loans, token.id).length > 0} />
      {health && !hidden && (
        <p className="muted small token-health-note">
          {/* (the numbers are the GM's own: only on this screen, never on the live link) */}
          {seen && typeof seen.hp === 'number' && typeof seen.maxHp === 'number' ? `${seen.hp} of ${seen.maxHp} · players see ` : 'Players see '}
          <b>{HEALTH_WORDS[health]}</b>
        </p>
      )}
      {fighter && !fighter.defeated && hitBox?.(fighter)}
      {movers && <TokenLending token={token} name={name} movers={movers} />}
      <div className="row wrap">
        {moveIt}
        {page && (
          <Link className="button" to={pagePath(page.worldId, page.id)}>
            Open its page
          </Link>
        )}
        <button
          type="button"
          onClick={async () => {
            // A token players can't see keeps its combatant out of the turn order they get: off the map,
            // that combatant would be named to the table at once, so that is asked first (never inside a
            // transaction: binPin reads the pin again once the answer is in).
            const named = await wouldBeNamed(token.worldId, { pins: new Set([token.id]) })
            if (named.length) {
              const { warn, safe } = namedWords(named, 'token')
              if (!(await sure({ title: `Take “${name}” off the map?`, warn, note: safe, confirm: 'Take it off the map', danger: true }))) return
            }
            const gone = await binPin(token.id)
            onClose()
            if (gone) deletedNote(`“${name}” is off the map.`, gone.bin)
          }}
        >
          Take off the map
        </button>
      </div>
    </section>
  )
}
