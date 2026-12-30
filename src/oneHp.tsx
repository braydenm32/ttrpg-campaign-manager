import { useEffect, useRef, useState } from 'react'
import { db, type Combatant, type Entity, type LecternState } from './db'
import { hpPair } from './encounters'

/**
 * One HP number for each player character: in a fight, a player character's row in the initiative
 * list and the hit points on their page are the same number. Damage on the tracker is written to the
 * page (so The party, the TV and the player's phone show it), and a player changing their HP on
 * their phone changes the tracker. Only player characters with a page, and only a hit points detail
 * that isn't GM-only (the one the player's phone shows and changes): a character whose only HP
 * detail is GM-only keeps it to the tracker, as before. Never NPC or foe pages. The GM can turn it
 * off for a fight (the tracker is a scratch copy then).
 */

/** Same rule as the player's HP tile (src/players/sheetGlance.tsx HP_KEY), which a page shares. */
export const HP_KEY = /^(hp|hit points|health)/i

/** Where a page keeps the hit points both sides use: the first one that isn't GM-only and has a number. */
export function pageHpIndex(e: Entity) {
  return e.fields.findIndex((f) => !f.gm && HP_KEY.test(f.key.trim()) && hpPair(f.value).hp !== null)
}

/** The hit points on a page, now and at most, or undefined if it has none both sides can use. */
export function pageHp(e: Entity) {
  const i = pageHpIndex(e)
  return i < 0 ? undefined : hpPair(e.fields[i].value)
}

/**
 * The detail's new words, in the way it was written: “13 / 20” stays a pair ("9 / 20"), and a lone
 * “13” becomes “9 / 13” once it's below the most (so the most isn't lost).
 */
export function hpWords(old: string, hp: number, max: number | null | undefined) {
  const pair = old.match(/(\d+)(\s*(?:\/|of|out of)\s*)(\d+)/i)
  if (pair) return old.replace(pair[0], `${hp}${pair[2]}${max ?? pair[3]}`)
  if (max != null && max !== hp) return `${hp} / ${max}`
  const lone = old.match(/\d+/)
  return lone ? old.replace(lone[0], String(hp)) : String(hp)
}

/** The player characters with a page in a fight, by their place in it, as they are now (a copy: the fight can change under it). */
export const pcHps = (l: LecternState) =>
  new Map(l.combat.combatants.flatMap((c) => (c.side === 'pc' && c.entityId ? [[c.id, { entityId: c.entityId, hp: c.hp, maxHp: c.maxHp }] as const] : [])))

/**
 * Writes characters' hit points on their pages quietly: no version in History for each click (sync still sends it).
 * `editLectern` (src/playing.ts) calls it inside the write that changed the fight, so a hit is on both or on neither.
 */
export async function writeHpToPages(list: { entityId: string; hp?: Combatant['hp']; maxHp?: Combatant['maxHp'] }[]) {
  for (const { entityId, hp, maxHp } of list) {
    if (hp == null) continue
    await db.entities
      .where('id')
      .equals(entityId)
      .modify((e) => {
        const i = e.type === 'pc' ? pageHpIndex(e) : -1
        if (i < 0) return
        const words = hpWords(e.fields[i].value, hp, maxHp)
        if (words === e.fields[i].value) return
        e.fields[i] = { ...e.fields[i], value: words }
        e.updatedAt = Date.now()
      })
  }
}

/**
 * One character's two numbers settled, from what is saved now and not from what a screen last drew (a
 * hit can land between the two): the page takes the fight's number, or the fight takes the page's,
 * but only while the fight still says `mine`, what the screen judged it by.
 */
async function settle(sessionId: string, id: string, way: 'page' | 'tracker', mine: number | null) {
  await db.transaction('rw', db.sessions, db.entities, async () => {
    const s = await db.sessions.get(sessionId)
    const c = s?.lectern?.combat.combatants.find((x) => x.id === id)
    if (!c?.entityId || s?.lectern?.scratchHp) return
    if (way === 'page') return writeHpToPages([{ entityId: c.entityId, hp: c.hp, maxHp: c.maxHp }])
    const e = await db.entities.get(c.entityId)
    const page = e && pageHp(e)
    if (!page || page.hp === null || (c.hp ?? null) !== mine || page.hp === mine) return
    await db.sessions
      .where('id')
      .equals(sessionId)
      .modify((x) => {
        const f = x.lectern?.combat.combatants.find((y) => y.id === id)
        if (!f) return
        f.hp = page.hp
        if (page.max !== null && page.max !== page.hp) f.maxHp = page.max
        else if (f.maxHp == null) f.maxHp = page.max
      })
  })
}

/**
 * Keeps the tracker's player characters and their pages agreeing, while the Lectern is open. A change
 * made to the fight is already on the page (`editLectern` writes both at once), so what this hears is a
 * change from elsewhere: a player on their phone, the page's editor, another device. The first look
 * takes the page's number (a player may have changed it since). After that, whichever side changed
 * since they last agreed wins; if both did, the tracker (the GM, at the table) wins.
 */
export function useOneHp(sessionId: string, lectern: LecternState, entities: Entity[]) {
  const agreed = useRef(new Map<string, number | null>())
  // A change on its way to one side (the page, or the tracker): until it has landed, that side's old
  // number is stale and mustn't be copied back. Given up on after a few seconds (a change that couldn't be written).
  const waiting = useRef(new Map<string, { hp: number; to: 'page' | 'tracker'; at: number }>())
  // Looks again once a wait has run out, even if nothing else changes.
  const [tick, setTick] = useState(0)
  const on = !lectern.scratchHp
  const combatants = lectern.combat.combatants
  useEffect(() => {
    if (!on) {
      agreed.current.clear()
      waiting.current.clear()
      return
    }
    for (const c of combatants) {
      if (c.side !== 'pc' || !c.entityId) continue
      const e = entities.find((x) => x.id === c.entityId)
      const page = e && e.type === 'pc' ? pageHp(e) : undefined
      if (!e || !page || page.hp === null) continue
      const mine = c.hp ?? null
      const toPage = (hp: number) => {
        agreed.current.set(c.id, hp)
        waiting.current.set(c.id, { hp, to: 'page', at: Date.now() })
        void settle(sessionId, c.id, 'page', hp)
      }
      const takePage = () => {
        const hp = page.hp!
        agreed.current.set(c.id, hp)
        waiting.current.set(c.id, { hp, to: 'tracker', at: Date.now() })
        void settle(sessionId, c.id, 'tracker', mine)
      }
      const due = waiting.current.get(c.id)
      if (due) {
        const late = Date.now() - due.at >= 3000
        if (due.to === 'page') {
          // The GM changed it again before the last number reached the page: send the newer one.
          if (mine !== null && mine !== due.hp) {
            toPage(mine)
            continue
          }
          if (page.hp !== due.hp && !late) continue
          waiting.current.delete(c.id)
          // (late and still another number: the page was changed meanwhile, so it is judged afresh below)
          if (page.hp === due.hp) continue
        } else {
          // The player changed it again before the last number reached the tracker: take the newer one.
          if (page.hp !== due.hp) takePage()
          else if (mine === due.hp || late) waiting.current.delete(c.id)
          continue
        }
      }
      const was = agreed.current.get(c.id)
      if (was === undefined) {
        if (page.hp !== mine) takePage()
        else agreed.current.set(c.id, mine)
      } else if (mine !== was && page.hp === was) {
        if (mine !== null) toPage(mine)
        else agreed.current.set(c.id, mine)
      } else if (page.hp !== was && mine === was) {
        takePage()
      } else if (page.hp !== was && mine !== was) {
        // Both changed: the tracker (the GM, at the table) wins.
        if (mine !== null && mine !== page.hp) toPage(mine)
        else agreed.current.set(c.id, mine)
      }
    }
    if (waiting.current.size === 0) return
    const t = setTimeout(() => setTick((n) => n + 1), 3100)
    return () => clearTimeout(t)
  }, [combatants, entities, on, sessionId, tick])
}
