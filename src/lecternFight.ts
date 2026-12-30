import { useState, type FocusEvent } from 'react'
import { db, type Combatant, type LecternState } from './db'
import { addHappened } from './sessions'
import { onPhone } from './onPhone'
import { toast } from './undo'
import { fightLine } from './fightLine'
import { BIN_TABLES, binPin, restoreFromBin } from './bin'
import { fighterOf, healthOf, sideOf } from './mapTokens'

/**
 * The Lectern's fight on a laptop, the parts that keep it steady under the pointer (round 3,
 * SESSION-6, SESSION-9, JOURNEYS-4): rows that hold their place while the GM works in the list,
 * and End fight's line in “What happened”.
 */

/**
 * The tokens of the foes who fell in this fight (8.2): ones that stand for a foe marked defeated or at 0
 * hit points. A token made for a combatant is found on any map of the world; one tied to its page only
 * (fighterOf) counts just on the map players are shown, as the same person's token elsewhere is not this
 * fight's. Characters and allies who are down stay where they lie: what becomes of them is the table's to say.
 */
async function fallenTokens(worldId: string, combat: LecternState['combat']) {
  const fallen = combat.round > 0 ? combat.combatants.filter((c) => c.side === 'foe' && healthOf(c) === 'down') : []
  if (!fallen.length) return []
  const ids = new Set(fallen.map((c) => c.id))
  const shown = (await db.worlds.get(worldId))?.showing?.mapId
  return (await db.pins.where({ worldId }).toArray()).filter((p) => {
    if (!p.token || p.party || p.kind !== 'point' || sideOf(p.token.side) !== 'foe') return false
    if (p.token.fighter) return ids.has(p.token.fighter)
    return p.mapId === shown && ids.has(fighterOf(p, combat.combatants)?.id ?? '')
  })
}

/**
 * Takes the fallen foes' tokens off their maps (with the fight gone players would see them standing
 * again, JOURNEYS-5). Each goes to the recycle bin as “Take off the map” sends it. Only inside endFight's
 * one write: a combatant whose hidden token goes while the fight still stands would be named to the
 * table (wouldBeNamed in src/mapTokens.ts). Answers with how many went, and the way back.
 */
async function takeFallenOff(sessionId: string) {
  const s = await db.sessions.get(sessionId)
  const bins: string[] = []
  if (s?.lectern)
    for (const p of await fallenTokens(s.worldId, s.lectern.combat)) {
      const gone = await binPin(p.id)
      if (gone) bins.push(gone.bin)
    }
  return {
    count: bins.length,
    back: async () => {
      for (const b of bins) await restoreFromBin(b)
    },
  }
}

/**
 * End fight: takes the fallen foes off the map, clears the fight and adds its line to “What happened”,
 * with one Undo that puts the fight and the tokens back and takes the line out again (if it is still
 * there as written).
 */
export async function endFight(sessionId: string, time = new Date()) {
  let before: LecternState['combat'] | undefined
  let line = ''
  let count = 0
  const fallen = await db.transaction('rw', BIN_TABLES, async () => {
    const off = await takeFallenOff(sessionId)
    await db.sessions
      .where('id')
      .equals(sessionId)
      .modify((s) => {
        if (!s.lectern) return
        before = s.lectern.combat
        count = before.combatants.length
        const words = fightLine(before)
        line = words && `- ${time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} ${words}`
        s.lectern = { ...s.lectern, combat: { round: 0, combatants: [] } }
        if (line) addHappened(s, line)
      })
    return off
  })
  if (!before) return
  const back = before
  const off = fallen.count === 1 ? ' The fallen foe is off the map.' : fallen.count ? ` The ${fallen.count} fallen foes are off the map.` : ''
  toast(`Fight ended (${count} cleared).${off}${line ? ' A line about it is in What happened.' : ''}`, async () => {
    // The tokens first: a fight back without its hidden foe's token would name that foe to the table.
    await fallen.back()
    await db.sessions
      .where('id')
      .equals(sessionId)
      .modify((s) => {
        // A fight begun since stays: the old one comes back only into an empty list.
        if (s.lectern && s.lectern.combat.combatants.length === 0) s.lectern = { ...s.lectern, combat: back }
        if (!line || !s.happened) return
        const lines = s.happened.split('\n')
        const at = lines.lastIndexOf(line)
        if (at >= 0) {
          lines.splice(at, 1)
          s.happened = lines.join('\n')
        }
      })
  })
}

/**
 * On a laptop the initiative list holds still while the GM works in it (SESSION-6, SESSION-9):
 * - a foe brought to 0 stays in its row, marked Down, until the pointer and the focus have both left
 *   the list or the turn moves on, so a quick second −5 never lands on whoever slid up into its place;
 * - while an initiative box is being typed in, the rows keep their order, so Tab goes down the list
 *   as it was and nothing jumps; the new order comes in once the boxes are left.
 * A phone keeps its own ways (the owner's 10b): nothing is held there.
 */
export function useSteadyRows(list: Combatant[], activeId: string | undefined) {
  const [inside, setInside] = useState({ pointer: false, focus: false })
  const [held, setHeld] = useState<{ ids: string[]; turn?: string }>({ ids: [] })
  const [order, setOrder] = useState<string[] | null>(null)
  const up = list.filter((c) => !c.defeated).map((c) => c.id).join('|')
  const [last, setLast] = useState(up)
  const isIn = inside.pointer || inside.focus
  if (up !== last) {
    setLast(up)
    // Only a foe that damage brought to 0: “Defeated” pressed by hand moves it to Down at once, as it says.
    const gone = last.split('|').filter((id) => list.some((c) => c.id === id && c.defeated && c.side === 'foe' && c.hp === 0))
    if (isIn && gone.length && !onPhone()) setHeld((h) => ({ ids: [...new Set([...(h.turn === activeId ? h.ids : []), ...gone])], turn: activeId }))
  } else if (held.ids.length && (!isIn || held.turn !== activeId)) setHeld({ ids: [] })
  const heldIds = new Set(held.ids.filter((id) => list.some((c) => c.id === id && c.defeated)))
  const rank = order && new Map(order.map((id, i) => [id, i]))
  const rows = list
    .filter((c) => !c.defeated || heldIds.has(c.id))
    .map((c, i) => ({ c, i }))
    .sort((a, b) => (rank ? (rank.get(a.c.id) ?? 1e6 + a.i) - (rank.get(b.c.id) ?? 1e6 + b.i) : a.i - b.i))
    .map(({ c }) => c)
  const leaves = (e: FocusEvent<HTMLElement>) => !e.currentTarget.contains(e.relatedTarget as Node | null)
  const listProps = {
    onPointerEnter: () => setInside((s) => (s.pointer ? s : { ...s, pointer: true })),
    onPointerLeave: () => setInside((s) => (s.pointer ? { ...s, pointer: false } : s)),
    onFocus: (e: FocusEvent<HTMLElement>) => {
      setInside((s) => (s.focus ? s : { ...s, focus: true }))
      if ((e.target as HTMLElement).classList.contains('init-box') && !order) setOrder(rows.map((c) => c.id))
    },
    onBlur: (e: FocusEvent<HTMLElement>) => {
      if (leaves(e)) setInside((s) => (s.focus ? { ...s, focus: false } : s))
      const next = e.relatedTarget as HTMLElement | null
      if (!next?.classList.contains('init-box') || leaves(e)) setOrder(null)
    },
  }
  return { rows, held: heldIds, listProps }
}

/** A run of quick −5 / −1 / +1 presses on one fighter while its note is up: where it started, so one Undo takes it all back. */
export interface HpRun {
  id: string
  hp: Combatant['hp']
  tempHp?: number
  /** The note it is told in (src/undo.tsx). */
  toast: number
  /** It brought a foe down: the turn as it was then. */
  down?: { activeId?: string; round: number }
}
let hpRun: HpRun | undefined
export const lastHpRun = () => hpRun
export const keepHpRun = (run: HpRun | undefined) => void (hpRun = run)
