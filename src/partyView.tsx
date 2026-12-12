/**
 * Party's view on the GM's screens (Round 4): the choice in the Tokens bar ("Uncovering: By hand |
 * Party's view") and "Sees in the dark" on a player character's token card. What the party sees is
 * worked out by src/partySight.ts, heard by PartySightHost (src/partySightHost.tsx).
 */
import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { db, type Entity, type Pin, type WorldMap } from './db'
import { Help } from './help'
import { darkFeetOf } from './mapSight'
import { partyView, setTokenDark, setUncover } from './partySight'
import { toast } from './undo'
import './partyView.css'

// ---------- the choice ----------

/** "Uncovering: By hand | Party's view", in the Tokens bar after the players' switches. */
export function UncoverChoice({ map }: { map: WorldMap }) {
  const party = partyView(map)
  const [busy, setBusy] = useState(false)
  const choose = async (on: boolean) => {
    if (on === party || busy) return
    setBusy(true)
    try {
      const listed = map.fog?.unseen?.length ?? 0
      const fogWasOn = !!map.fog?.on
      const undo = await setUncover(map.id, on)
      if (!undo) return
      toast(
        on
          ? fogWasOn
            ? 'Party’s view: the map now also uncovers itself where the characters can see.'
            : 'Party’s view: players see only what the characters can see.'
          : listed
            ? 'By hand: what’s uncovered stays, and foes out of sight are shown again.'
            : 'By hand: what’s uncovered stays; you uncover the rest.',
        undo,
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <span className="tokens-uncover" role="group" aria-label="How the map is uncovered">
      <b className="tokens-players-word">Uncovering</b> <Help topic="partyView" />
      <span className="segmented" role="radiogroup" aria-label="Uncovering">
        <button type="button" role="radio" aria-checked={!party} className={party ? '' : 'on'} disabled={busy} onClick={() => void choose(false)}>
          By hand
        </button>
        <button type="button" role="radio" aria-checked={party} className={party ? 'on' : ''} disabled={busy} onClick={() => void choose(true)}>
          Party’s view
        </button>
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
