/**
 * Party's view on the GM's screens (Round 4): the choice in the Tokens bar ("Uncovering: By hand |
 * Party's view | Each their own", the last src/ownView.ts) and "Sees in the dark" on a player
 * character's token card. What the party sees is worked out by src/partySight.ts, heard by
 * PartySightHost (src/partySightHost.tsx).
 */
import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { db, type Entity, type Pin, type WorldMap } from './db'
import { Help } from './help'
import { darkFeetOf, uncoveringOf, type Uncovering } from './mapSight'
import { setTokenDark, setUncover } from './partySight'
import { toast } from './undo'
import './partyView.css'

// ---------- the choice ----------

/** The words a switch of Uncovering leaves in the note at the bottom. */
function switchedWords(from: Uncovering, to: Uncovering, fogWasOn: boolean, listed: number) {
  if (to === 'hand') return listed ? 'By hand: what’s uncovered stays, and foes out of sight are shown again.' : 'By hand: what’s uncovered stays; you uncover the rest.'
  if (to === 'own')
    return from === 'party'
      ? 'Each their own: from now on each player’s screen shows only what their own character has seen.'
      : fogWasOn
        ? 'Each their own: the map now also uncovers itself where the characters can see, and each player’s screen keeps to what their own character has seen.'
        : 'Each their own: each player sees only what their own character has seen.'
  if (from === 'own') return 'Party’s view: every player sees all the party has seen.'
  return fogWasOn ? 'Party’s view: the map now also uncovers itself where the characters can see.' : 'Party’s view: players see only what the characters can see.'
}

const CHOICES: [Uncovering, string][] = [
  ['hand', 'By hand'],
  ['party', 'Party’s view'],
  ['own', 'Each their own'],
]

/** "Uncovering: By hand | Party's view | Each their own", in the Tokens bar after the players' switches. */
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
    <span className="tokens-uncover" role="group" aria-label="How the map is uncovered">
      <b className="tokens-players-word">Uncovering</b> <Help topic="partyView" />
      <span className="segmented" role="radiogroup" aria-label="Uncovering">
        {CHOICES.map(([to, label]) => (
          <button key={to} type="button" role="radio" aria-checked={now === to} className={now === to ? 'on' : ''} disabled={busy} onClick={() => void choose(to)}>
            {label}
          </button>
        ))}
      </span>
    </span>
  )
}

// ---------- sees in the dark ----------

/** "Sees in the dark: [ ] ft" on a player character's token card (gmScreen.tokenDark, else the page's Darkvision). */
export function SeesInTheDark({ map, token, page }: { map: WorldMap; token: Pin; page?: Entity }) {
  const mine = useLiveQuery(() => db.worlds.get(map.worldId).then((w) => w?.gmScreen?.tokenDark ?? null), [map.worldId])
  const feet = mine === undefined ? undefined : darkFeetOf(mine ?? undefined, token.id, page)
  const [draft, setDraft] = useState<string>()
  const shown = draft ?? (feet ? String(feet) : '')
  const save = async () => {
    if (draft === undefined) return
    const n = draft.trim() === '' ? 0 : Math.round(Number(draft))
    setDraft(undefined)
    if (!Number.isFinite(n) || n < 0 || n === (feet ?? 0)) return
    const was = feet
    await setTokenDark(map.worldId, token.id, Math.min(1000, n))
    toast(n ? `“${token.label}” sees ${Math.min(1000, n)} ft in the dark.` : `“${token.label}” doesn’t see in the dark.`, () => setTokenDark(map.worldId, token.id, was))
  }
  return (
    <div className="token-dark">
      <b>Sees in the dark</b> <Help topic="seesInTheDark" />
      <input
        type="number"
        inputMode="numeric"
        min={0}
        max={1000}
        step={5}
        value={shown}
        disabled={feet === undefined}
        aria-label="Sees in the dark, in feet (empty: not at all)"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void save()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') setDraft(undefined)
        }}
      />{' '}
      ft
    </div>
  )
}
