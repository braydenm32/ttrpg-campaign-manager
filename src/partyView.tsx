/**
 * Party's view on the GM's screens (Round 4): the choice under How it lifts in What players see
 * (By hand | Party's view | Each their own, the last src/ownView.ts; src/mapToolbar.tsx), the Tokens
 * bar's line saying which is on, and "Sees in the dark" on a player
 * character's token card. What the party sees is worked out by src/partySight.ts, heard by
 * PartySightHost (src/partySightHost.tsx).
 */
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { db, type Entity, type Pin, type TokenLoans, type WorldMap } from './db'
import { Help } from './help'
import { darkFeetOf, eyesOf, eyeTokens, noWalls, SEES_MOST, seesOf, sightMeasure, squareFeet, uncoveringOf, type Uncovering } from './mapSight'
import { lit } from './mapLight'
import { wallsOf } from './mapWalls'
import { sideOf } from './mapTokens.ts'
import { onePress } from './onePress'
import { setSees, setTokenDark, setTokenHidden, setUncover } from './partySight'
import { toast } from './undo'
import './partyView.css'

// ---------- the choice ----------

/**
 * The words a switch of Uncovering leaves in the note at the bottom, as true as can be said in one line:
 * switched on from By hand or Party's view, what is uncovered then stays everyone's, and only what the
 * characters see from then on is each one's own.
 */
function switchedWords(from: Uncovering, to: Uncovering, fogWasOn: boolean, listed: number) {
  if (to === 'hand')
    return from === 'own'
      ? 'By hand: what’s uncovered stays, every player sees all of it again, and you uncover the rest.'
      : listed
        ? 'By hand: what’s uncovered stays, and foes out of sight are shown again.'
        : 'By hand: what’s uncovered stays; you uncover the rest.'
  if (to === 'own')
    return from === 'party'
      ? 'Each their own is on. What’s uncovered now stays everyone’s; from here each player’s screen keeps to what their own character sees.'
      : fogWasOn
        ? 'Each their own is on: the map also uncovers itself where the characters can see. What’s uncovered now stays everyone’s; from here each player’s screen keeps to what their own character sees.'
        : 'Each their own is on: the map is covered but for what the characters can see now, which is everyone’s; from here each player’s screen keeps to what their own character sees.'
  if (from === 'own') return 'Party’s view: every player now sees all the party has seen.'
  return fogWasOn ? 'Party’s view: the map now also uncovers itself where the characters can see.' : 'Party’s view: the map is covered but for what the characters can see, and uncovers itself as they look about.'
}

const CHOICES: [Uncovering, string][] = [
  ['hand', 'By hand'],
  ['party', 'Party’s view'],
  ['own', 'Each their own'],
]

/** "By hand | Party's view | Each their own", under How it lifts in What players see (its heading has the help tip). */
export function UncoverChoice({ map }: { map: WorldMap }) {
  const now = uncoveringOf(map)
  const [busy, setBusy] = useState(false)
  const choose = async (to: Uncovering) => {
    if (to === now || busy) return
    setBusy(true)
    try {
      const listed = map.fog?.unseen?.length ?? 0
      const fogWasOn = !!map.fog?.on
      const undo = await setUncover(map.id, to)
      if (!undo) return
      toast(switchedWords(now, to, fogWasOn, listed), undo)
    } finally {
      setBusy(false)
    }
  }
  return (
    <span className="segmented" role="radiogroup" aria-label="Uncovering">
      {CHOICES.map(([to, label]) => (
        <button key={to} type="button" role="radio" aria-checked={now === to} className={now === to ? 'on' : ''} disabled={busy} onClick={() => void choose(to)}>
          {label}
        </button>
      ))}
    </span>
  )
}

/**
 * “Nobody to look through” (the owner's 7.5a, MAPSPLAY-9): Party's view and Each their own see through the
 * characters' own tokens (eyesOf in src/mapSight.ts), so with none on the map, or only the one party
 * marker, nothing ever uncovers, and nothing said why. Under the choice, with a button that puts them down
 * (the Tokens tool's own ways: the next click puts everyone down, or the marker becomes their tokens).
 */
export function NobodyToLook({
  map,
  tokens,
  loans,
  marker,
  party,
  onPutDown,
  onSwap,
}: {
  map: WorldMap
  tokens: Pin[]
  loans?: TokenLoans
  /** The party's one marker is on this map. */
  marker: boolean
  /** How many player characters there are to put down. */
  party: number
  onPutDown: () => unknown
  onSwap: () => unknown
}) {
  if (uncoveringOf(map) === 'hand' || eyesOf(tokens, loans).length) return null
  const hidden = tokens.filter((p) => p.visibility === 'gm' && sideOf(p.token?.side) === 'pc')
  const show = async () => {
    const backs: (() => Promise<unknown>)[] = []
    for (const p of hidden) backs.push(await setTokenHidden(map, p, false))
    toast(hidden.length === 1 ? 'The character’s token is shown to players now.' : `The ${hidden.length} characters’ tokens are shown to players now.`, async () => {
      for (const back of backs) await back()
    })
  }
  const [why, action] = hidden.length
    ? ['The characters’ tokens on this map are hidden from players, so nothing uncovers.', { label: hidden.length === 1 ? 'Show their token' : 'Show their tokens', run: show }]
    : marker && party
      ? ['The party is one marker on this map, and only their own tokens can look about.', { label: 'Swap it for their own tokens', run: onSwap }]
      : party
        ? ['No character has a token on this map, so nothing uncovers.', { label: 'Put the party down', run: onPutDown }]
        : ['There are no player characters to put on this map yet.', undefined]
  return (
    <div className="nobody-to-look" role="status">
      <span>
        <strong>Nobody to look through.</strong> {why}
      </span>
      {action && (
        <button type="button" className="primary" onClick={() => void onePress(`look:${map.id}`, action.run)}>
          {action.label}
        </button>
      )}
    </div>
  )
}

/**
 * The Tokens panel's one line on it (under its More) (the choice's one home is What players see): which is on, and a
 * link that opens the panel.
 */
export function UncoverLine({ map, onOpen }: { map: WorldMap; onOpen: () => void }) {
  const now = uncoveringOf(map)
  return (
    <span className="tokens-uncovering small">
      <b className="tokens-players-word">Uncovering</b> {CHOICES.find(([to]) => to === now)![1]}.{' '}
      <button type="button" className="link" onClick={onOpen}>
        Change it in What players see
      </button>
    </span>
  )
}

/**
 * "They see [ ] ft" under How it lifts in What players see, while Party's view or Each their own is on
 * a map with no walls and a measure (sightMeasure); nothing otherwise.
 */
export function TheySeeBox({ map }: { map: WorldMap }) {
  const measure = uncoveringOf(map) !== 'hand' ? sightMeasure(map) : undefined
  const bare = useNoWalls(measure ? map : undefined)
  return measure && bare ? <TheySee map={map} unit={measure.unit} /> : null
}

/** Whether a map has no walls at all (noWalls, on wallsOf with the doors as they are now); undefined while it is being read, or with no map. */
function useNoWalls(map: WorldMap | undefined) {
  const [none, setNone] = useState<{ map: WorldMap; none: boolean }>()
  useEffect(() => {
    if (!map) return
    let gone = false
    void wallsOf(map)
      .then(({ walls }) => {
        if (!gone) setNone({ map, none: noWalls(walls) })
      })
      .catch(() => undefined)
    return () => {
      gone = true
    }
  }, [map])
  return map && none?.map.id === map.id ? none.none : undefined
}

/** How a number of "They see" reads in a note: "30 ft", "2 miles", "1 mile". */
const seesWords = (n: number, unit: string) => `${n} ${n === 1 && unit === 'miles' ? 'mile' : unit}`

/**
 * "They see [ ] ft" under How it lifts while Party's view is on, on a map with no walls (MapFog.sees, in the map's measure: feet on
 * squares, miles on hexes, else its scale's unit). Empty: as far as the map goes.
 */
function TheySee({ map, unit }: { map: WorldMap; unit: string }) {
  const now = seesOf(map.fog)
  const [draft, setDraft] = useState<string>()
  const shown = draft ?? (now !== undefined ? String(now) : '')
  const save = async () => {
    if (draft === undefined) return
    // (empty, or 0, means as far as the map goes: the number is taken off and the box shows empty)
    const typed = draft.trim() === '' ? 0 : Number(draft)
    setDraft(undefined)
    if (!Number.isFinite(typed) || typed < 0) return
    const next = typed === 0 ? undefined : seesOf({ sees: typed })
    if (next === now) return
    const was = await setSees(map.id, next)
    toast(next !== undefined ? `On this map the characters see ${seesWords(next, unit)} round them.` : 'On this map the characters see as far as the map goes.', () => setSees(map.id, was).then(() => undefined))
  }
  return (
    <label className="tokens-sees">
      They see <Help topic="theySee" />
      <input
        className="hp-input"
        type="number"
        inputMode="decimal"
        min={0}
        max={SEES_MOST}
        step={unit === 'ft' ? 5 : 'any'}
        value={shown}
        placeholder="all"
        aria-label={`They see, in ${unit} (empty or 0: as far as the map goes)`}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void save()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') setDraft(undefined)
        }}
      />{' '}
      {unit}
    </label>
  )
}

// ---------- sees in the dark ----------

/**
 * The box "[ ] ft" for how far one token sees in the dark (gmScreen.tokenDark, else its page's
 * Darkvision), written once it is typed, with Undo. `name`: what to call the token in the note.
 */
function DarkFeetBox({ map, token, page, name, label }: { map: WorldMap; token: Pin; page?: Entity; name: string; label: string }) {
  const mine = useLiveQuery(() => db.worlds.get(map.worldId).then((w) => w?.gmScreen?.tokenDark ?? null), [map.worldId])
  const feet = mine === undefined ? undefined : darkFeetOf(mine ?? undefined, token.id, page, squareFeet(map))
  const [draft, setDraft] = useState<string>()
  const shown = draft ?? (feet ? String(feet) : '')
  const save = async () => {
    if (draft === undefined) return
    const n = draft.trim() === '' ? 0 : Math.round(Number(draft))
    setDraft(undefined)
    if (!Number.isFinite(n) || n < 0 || n === (feet ?? 0)) return
    const was = feet
    await setTokenDark(map.worldId, token.id, Math.min(1000, n))
    toast(n ? `“${name}” sees ${Math.min(1000, n)} ft in the dark.` : `“${name}” doesn’t see in the dark.`, () => setTokenDark(map.worldId, token.id, was))
  }
  return (
    <span className="dark-feet">
      <input
        type="number"
        inputMode="numeric"
        min={0}
        max={1000}
        step={5}
        value={shown}
        disabled={feet === undefined}
        aria-label={label}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void save()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') setDraft(undefined)
        }}
      />{' '}
      ft
    </span>
  )
}

/** Whether a map is dark (the one light in which seeing in the dark matters). */
const isDark = (map: Pick<WorldMap, 'fog'>) => lit(map.fog) && map.fog.light.level === 'dark'

/**
 * "Sees in the dark: [ ] ft" on a token's card. `eye`: a player character's, or one lent to a player (what
 * it sees counts in Party's view and Each their own). Any other token's (a foe's, an ally's) is for the
 * GM alone: while its card is open on a dark map, a dashed line on the GM's map shows how far it sees
 * (DarkReach in src/darkReach.tsx).
 */
export function SeesInTheDark({ map, token, page, eye = true }: { map: WorldMap; token: Pin; page?: Entity; eye?: boolean }) {
  return (
    <div className="token-dark">
      <b>Sees in the dark</b> <Help topic="seesInTheDark" />
      <DarkFeetBox map={map} token={token} page={page} name={token.label || 'This token'} label="Sees in the dark, in feet (empty: not at all)" />
      {!eye && isDark(map) && <span className="muted small token-dark-note">Only you know this. The dashed line on your map is as far as it sees in the dark from there.</span>}
    </div>
  )
}

/**
 * Who sees in the dark, in What players see under Light, on a dark map: the characters on it (and tokens
 * lent to a player) with how far each sees, in one place, the same numbers as on their cards. Folded to
 * one line that says who.
 */
export function DarkSight({ map, tokens, loans, pages }: { map: WorldMap; tokens: Pin[]; loans?: TokenLoans; pages: Map<string, Entity> }) {
  const mine = useLiveQuery(() => db.worlds.get(map.worldId).then((w) => w?.gmScreen?.tokenDark ?? null), [map.worldId])
  const eyes = eyeTokens(tokens, loans)
  if (!eyes.length || mine === undefined) return null
  const page = (p: Pin) => (p.entityId ? pages.get(p.entityId) : undefined)
  const name = (p: Pin) => page(p)?.name || p.label || 'A token'
  const feet = eyes.map((p) => darkFeetOf(mine ?? undefined, p.id, page(p), squareFeet(map)))
  const seers = eyes.flatMap((p, i) => (feet[i] ? [`${name(p)} ${feet[i]} ft`] : []))
  return (
    <details className="dark-sight small">
      <summary>
        <b>Sees in the dark</b> <Help topic="seesInTheDark" /> {seers.length ? seers.join(', ') : 'nobody'}
      </summary>
      {uncoveringOf(map) === 'hand' && <p className="muted small">It counts once How it lifts is on Party’s view or Each their own.</p>}
      <ul>
        {eyes.map((p) => (
          <li key={p.id}>
            <span>{name(p)}</span>
            <DarkFeetBox map={map} token={p} page={page(p)} name={name(p)} label={`How far ${name(p)} sees in the dark, in feet (empty: not at all)`} />
          </li>
        ))}
      </ul>
    </details>
  )
}
