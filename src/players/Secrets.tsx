import { useEffect, useState } from 'react'
import { useBuilding } from '../building'
import { Help } from '../help'
import { useAuthSession } from '../cloud/auth'
import { listPlayers } from '../cloud/players'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Entity, type World } from '../db'
import { useViewMode } from '../viewMode'
import { Ico } from '../icons'
import { EyeClosed } from '@phosphor-icons/react'

export interface PlayerChoice {
  userId: string
  name: string
  /** The characters they play (ids from the server, names once looked up), for "Sam (Wren)". */
  plays: string[]
}

/** The players who have joined the GM's synced world, with the characters they play. */
export const useWorldPlayers = (world: World | null | undefined, entities: Entity[]) => useWorldPlayersNow(world, entities).players

/** The same, and whether the list is still on its way (`waiting`): signing in is being checked, or the server hasn't answered. */
function useWorldPlayersNow(world: World | null | undefined, entities: Entity[]) {
  const { user, loading } = useAuthSession()
  const [asked, setAsked] = useState<string>()
  const [players, setPlayers] = useState<PlayerChoice[]>()
  const cloudId = world && !world.shared && world.cloud?.enabled && user ? world.id : undefined
  useEffect(() => {
    if (!cloudId) return
    let live = true
    listPlayers(cloudId)
      .then(({ members, claims }) => {
        if (!live) return
        setPlayers(
          members
            .filter((m) => m.role === 'player')
            .map((m) => ({ userId: m.userId, name: m.name, plays: claims.filter((c) => c.userId === m.userId && c.approved).map((c) => c.entityId) })),
        )
      })
      .catch(() => {
        // Offline: no player list for now.
      })
      .finally(() => live && setAsked(cloudId))
    return () => {
      live = false
    }
  }, [cloudId])
  const names = new Map(entities.map((e) => [e.id, e.name]))
  return {
    players: (players ?? []).map((p) => ({ ...p, playsIds: p.plays.filter((id) => names.has(id)), plays: p.plays.flatMap((id) => (names.has(id) ? [names.get(id)!] : [])) })),
    waiting: !!world && !world.shared && !!world.cloud?.enabled && (loading || (!!cloudId && asked !== cloudId)),
  }
}

export const playerLabel = (p: PlayerChoice) => (p.plays.length ? `${p.name} (${p.plays.join(', ')})` : p.name)

/** In the editor of a GM-only page: tick the players who should see it anyway. */
export function RevealToPicker({
  world,
  entities,
  value,
  onChange,
  topic = 'revealTo',
}: {
  world: World
  entities: Entity[]
  value: string[]
  onChange: (ids: string[]) => void
  /** Its help tip: a page's, or a pin's. */
  topic?: 'revealTo' | 'pinRevealTo'
}) {
  const players = useWorldPlayers(world, entities)
  if (!world.cloud?.enabled) return null
  const gone = value.filter((id) => !players.some((p) => p.userId === id))
  return (
    <div className="reveal-picker">
      <span className="small">
        <Ico as={EyeClosed} /> {topic === 'pinRevealTo' ? 'Show just to:' : 'Reveal just to:'} <Help topic={topic} />
      </span>
      {players.length === 0 && <span className="muted small">No players have joined yet. Invite them from World settings.</span>}
      {players.map((p) => (
        <label key={p.userId}>
          <input
            type="checkbox"
            checked={value.includes(p.userId)}
            onChange={(e) => onChange(e.target.checked ? [...value, p.userId] : value.filter((x) => x !== p.userId))}
          />
          {playerLabel(p)}
        </label>
      ))}
      {players.length > 0 && gone.length > 0 && (
        <button type="button" className="link small" onClick={() => onChange(value.filter((id) => !gone.includes(id)))}>
          Clear {gone.length} who left
        </button>
      )}
    </div>
  )
}

/** Next to a page's title: who a GM-only page has been revealed to, or (for a player) that it's just for them. */
export function RevealedToBadge({ entity, world, entities, isGM }: { entity: Entity; world: World | null | undefined; entities: Entity[]; isGM: boolean }) {
  const players = useWorldPlayers(isGM && entity.revealedTo?.length ? world : undefined, entities)
  if (!isGM) return entity.secretForYou ? <span className="badge for-you" title="Your GM revealed this to you, not the whole table"><Ico as={EyeClosed} /> Revealed to you</span> : null
  if (entity.visibility !== 'gm' || !entity.revealedTo?.length) return null
  const shown = players.filter((p) => entity.revealedTo!.includes(p.userId))
  return (
    <span className="badge reveal" title="GM only, but these players can see it">
      <Ico as={EyeClosed} /> Revealed to {shown.length ? shown.map((p) => p.name).join(', ') : `${entity.revealedTo.length} player${entity.revealedTo.length > 1 ? 's' : ''}`}
    </span>
  )
}

/**
 * In the Player view bar: see it as everyone, or as one player who has joined. Without invited
 * players (no cloud sync, say), as one of the revealed player characters instead: their ":::for"
 * passages and their Common Room, without any per-player reveals (those need a real player).
 */
export function PreviewAsPicker({ world }: { world: World }) {
  const { previewAs, setPreviewAs } = useViewMode()
  const pcs = useLiveQuery(() => db.entities.where({ worldId: world.id }).filter((e) => e.type === 'pc').toArray(), [world.id]) ?? []
  const { players, waiting } = useWorldPlayersNow(world, pcs)
  const joined = !!world.cloud?.enabled && players.length > 0
  // A worldbuilding world is looked at as “A reader” until one of the people who joined it is picked by hand.
  const building = useBuilding(world)
  const choices = joined
    ? players.map((p) => ({ id: p.userId, label: playerLabel(p), as: { userId: p.userId, name: p.name, characterNames: p.plays, characterIds: p.playsIds } }))
    : building
      ? []
      : pcs
        .filter((e) => e.visibility === 'players' && !e.template)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((e) => ({ id: `character:${e.id}`, label: e.name, as: { userId: `character:${e.id}`, name: e.name, characterNames: [e.name], characterIds: [e.id] } }))
  // The preview opens as a real player (the one picked last in this world, else the first), so the GM
  // sees what a player actually gets; "Every player" stays a choice, and is remembered too.
  const key = `previewAs.${world.id}`
  // The characters each plays count too: they decide which campaigns' pages the preview shows.
  const ids = choices.map((c) => `${c.id}:${c.as.characterIds?.join(',') ?? ''}`).join('\n')
  useEffect(() => {
    // The players who joined come a moment after the page (PLAYERS-6): nobody is picked until they are here,
    // or a reload showed the first character of the alphabet, whom nobody plays, and kept them.
    if (waiting) return
    const again = previewAs && choices.find((c) => c.id === previewAs.userId)
    if (again && again.as.characterIds?.join(',') !== previewAs?.characterIds?.join(',')) return setPreviewAs(again.as)
    // Picked before, and still one of the choices (a character picked while there was no list of players isn't).
    if (again || !choices.length || building) return
    let stored: string | null = null
    try {
      stored = localStorage.getItem(key)
    } catch {
      /* storage unavailable */
    }
    if (stored === '') return
    setPreviewAs((choices.find((c) => c.id === stored) ?? choices[0]).as)
    // Picked again only when the choices themselves change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, key, waiting, building])
  if (!choices.length || waiting) return null
  return (
    <label className="preview-as small">
      <span>
        As <Help topic="previewAs" />
      </span>
      <select
        value={previewAs?.userId ?? ''}
        onChange={(e) => {
          try {
            localStorage.setItem(key, e.target.value)
          } catch {
            /* remembered until the page closes */
          }
          setPreviewAs(choices.find((x) => x.id === e.target.value)?.as)
        }}
      >
        <option value="">{building ? 'A reader' : 'Every player'}</option>
        {choices.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
    </label>
  )
}
