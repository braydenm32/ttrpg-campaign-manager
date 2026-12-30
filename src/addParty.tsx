import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { blankEntity, db } from './db'
import { Help } from './help'
import { TextArea } from './stretch'
import { toast } from './undo'

/** The names typed in the box, one a line, blanks and repeats left out. */
export function partyNames(text: string) {
  const seen = new Set<string>()
  return text
    .split('\n')
    .map((n) => n.replace(/\s+/g, ' ').trim())
    .filter((n) => n && !seen.has(n.toLowerCase()) && seen.add(n.toLowerCase()))
}

/** The player characters for those names, in that campaign, visible to players as one made by hand is (12b). */
export const partyPages = (worldId: string, campaignId: string, names: string[]) => names.map((name) => ({ ...blankEntity(worldId, 'pc', name), campaignId, visibility: 'players' as const }))

/**
 * Makes the player characters in a campaign as the box below does (visible to players, the owner's
 * 12b), with its Undo note. Your first game's party step (src/firstGame/) makes them through it too.
 */
export async function makeParty(worldId: string, campaignId: string, names: string[], undone?: () => void) {
  const pages = partyPages(worldId, campaignId, names)
  await db.entities.bulkAdd(pages)
  toast(names.length === 1 ? `Added ${names[0]} to the party.` : `Added ${names.length} player characters to the party.`, async () => {
    await db.entities.bulkDelete(pages.map((p) => p.id))
    undone?.()
  })
  return pages
}

/**
 * The campaign page's empty "The party" (the owner's answer 16d): one name a line makes the player
 * characters in this campaign in one go, with Undo. Like New › Player character they start visible to
 * players (12b); their GM notes and secret passages stay hidden as on every page. With `onDone` it is
 * the box “+ Add characters” opens under a party that already has some (FIRSTRUN-25).
 */
export function AddPartyBox({ worldId, campaignId, onDone }: { worldId: string; campaignId: string; /** Opened from “+ Add characters” under a party that has some: once they are added, or on Cancel. */ onDone?: () => void }) {
  const [text, setText] = useState('')
  // Asked here, so the box never shows for a moment while the page's list of pages is still loading
  // (it would push the rest of the page down, and a party that has characters would flash it).
  const party = useLiveQuery(
    () => db.entities.where({ worldId }).filter((e) => e.type === 'pc' && !e.template && (!e.campaignId || e.campaignId === campaignId)).count(),
    [worldId, campaignId],
  )
  const names = partyNames(text)
  const add = async () => {
    if (!names.length) return
    await makeParty(worldId, campaignId, names)
    setText('')
    onDone?.()
  }
  if (!onDone && party !== 0) return null
  return (
    <form
      className="add-party"
      onSubmit={(e) => {
        e.preventDefault()
        void add()
      }}
    >
      <label>
        Their characters’ names, one a line <Help topic="addParty" />
        <TextArea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Brannoc the Bold\nIsolde Fenn'} box="add-party" />
      </label>
      <p className="muted small">They start visible to players, so each player can find and claim their own; your GM notes on them stay hidden. Players who join can also write up their own for you to approve.</p>
      <span className="row wrap">
        <button className="primary" disabled={!names.length}>
          Add player characters{names.length > 1 ? ` (${names.length})` : ''}
        </button>
        {onDone && (
          <button type="button" onClick={onDone}>
            Cancel
          </button>
        )}
      </span>
    </form>
  )
}
