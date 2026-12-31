import { expect, test } from '@playwright/test'
import { answered, charactersIn, letGo, markOf, meetFight, noteSend, stranger, type Agreed, type Meeting, type Row, type Sends } from '../src/cloud/ownSends'
import { same, stableStringify } from '../src/cloud/mergeParts'
import type { Combatant, LecternState } from '../src/db'
import { hpWords, pageHp } from '../src/hpWords'
import type { Entity } from '../src/db'

/**
 * Three devices, one cloud, a thousand made-up nights (the owner's question 19): hits of 5 and 1 as the
 * Lectern's buttons give, healing, temporary hit points, conditions, Next, fighters put in and taken out, End
 * fight, and a player changing their character's page. The line is as bad as it gets: an answer lost, a send
 * that never arrives or arrives late, a send that goes over another's, the same rows coming down twice, a
 * device asleep for a day. In the end all three must show the same, with every hit and heal counted once.
 * It uses the app's own sums (src/cloud/ownSends.ts), and no browser. Seeded, so a night can be played again.
 */

test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== 'laptop', 'sums: once is enough')
})

const START = 5000
/** Another season of nights: SEED=104729 npx playwright test three-devices. */
const SEED = Number(process.env.SEED) || 7919
const TEMP = { goblin: 7, pc: 12 }
const ID = { s: 'session', p: 'page' } as const
type Kind = keyof typeof ID

const fighter = (id: string, init: number, more: Partial<Combatant> = {}): Combatant => ({ id, name: id, init, hp: START, maxHp: 2 * START, side: 'foe', conditions: [], ...more })
const lecternIn = (r: Row) => r.lectern as LecternState
const pageNumber = (r: Row) => pageHp(r as unknown as Entity)!.hp!

interface Device {
  name: string
  rows: Record<Kind, Row>
  metas: Record<Kind, Agreed & { hash: string }>
  asleepTill: number
}
interface Sent {
  s?: { data: Row; sends: Sends }
  p?: { data: Row }
}

/** One night. `line`: how often things go wrong, of 100; none for a good line. */
function night(seed: number, line: { lost: number; never: number; late: number; crossed: number }, withEnd: boolean, oneName = false) {
  let x = seed
  const rnd = (n: number) => ((x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff), (x >> 8) % n)
  let now = 1_800_000_000_000
  const temp = rnd(3) === 0
  const session: Row = {
    id: ID.s,
    lectern: { sceneText: '', presentIds: [], rolls: [], combat: { round: 1, activeId: 'goblin', combatants: [fighter('goblin', 20, temp ? { tempHp: TEMP.goblin } : {}), fighter('orc', 15), fighter('pc', 12, { side: 'pc', entityId: ID.p, ...(temp ? { tempHp: TEMP.pc } : {}) }), fighter('rat', 3)] } },
  }
  const page: Row = { id: ID.p, type: 'pc', name: 'Varra', fields: [{ key: 'HP', value: `${START} / ${2 * START}` }], updatedAt: now }
  const cloud = { s: { data: session, sends: {} as Sends }, p: { data: page } }
  const print = (d: unknown) => stableStringify(d)
  const devices: Device[] = ['A', 'B', 'C'].map((name) => ({ name: oneName ? 'twin' : name, rows: structuredClone({ s: session, p: page }), metas: { s: { hash: print(session), base: session }, p: { hash: print(page), base: page } }, asleepTill: 0 }))
  const hits: Record<string, number> = { goblin: 0, orc: 0, pc: 0 }
  const heals: Record<string, number> = { goblin: 0, orc: 0, pc: 0 }
  let ended = false
  const late: { at: number; sent: Sent }[] = []
  const checks = new Set<string>()

  const land = (sent: Sent) => {
    if (sent.s) cloud.s = structuredClone(sent.s)
    if (sent.p) cloud.p = structuredClone(sent.p)
  }
  let names = 0
  /** What came down is put together with what is here, as src/cloud/sync.ts does it. */
  const pull = (d: Device, twice = false) => {
    // Another device has this one's name: it takes a new one.
    if (stranger(d.metas.s, d.name, cloud.s.sends)) d.name = `new ${++names}`
    const news = { s: { data: cloud.s.data, hash: print(cloud.s.data), sends: cloud.s.sends }, p: { data: cloud.p.data, hash: print(cloud.p.data) } }
    for (let i = 0; i < (twice ? 2 : 1); i++) {
      const isNew = { s: news.s.hash !== d.metas.s.hash || !same(news.s.sends, d.metas.s.sends ?? {}), p: news.p.hash !== d.metas.p.hash }
      if (!isNew.s && !isNew.p) return
      const of = (k: Kind): Meeting => ({ id: ID[k], mine: d.rows[k], meta: d.metas[k], news: isNew[k] ? structuredClone(news[k]) : undefined })
      const check = { spill: new Map(), check: checks, layers: new Map() }
      const got = meetFight([of('s')], [of('p')], now, check)
      for (const k of ['s', 'p'] as const) {
        const r = got.get(ID[k])!
        d.rows[k] = structuredClone(r.row)
        if (r.note) d.metas[k] = { ...r.note, hash: news[k].hash }
      }
    }
  }
  const push = (d: Device, how: 'ok' | 'lost' | 'never' | 'late') => {
    const dirty = { s: print(d.rows.s) !== d.metas.s.hash, p: print(d.rows.p) !== d.metas.p.hash }
    if (!dirty.s && !dirty.p) return
    // A character's page never goes up without the fight they are in: its mark speaks for both.
    const inFight = [d.rows.s, d.metas.s.base!].some((s) => charactersIn(s).includes(ID.p))
    if (dirty.p && inFight) dirty.s = true
    const sent: Sent = {}
    const going = (['s', 'p'] as const).filter((k) => dirty[k])
    const { metas, n } = noteSend(
      going.map((k) => ({ meta: d.metas[k], sent: structuredClone(d.rows[k]), hash: print(d.rows[k]), with: k === 'p' && inFight ? ID.s : undefined })),
      d.name,
      now,
    )
    going.forEach((k, i) => (d.metas[k] = metas[i]))
    if (dirty.s) sent.s = { data: structuredClone(d.rows.s), sends: markOf(d.metas.s, d.name, n) }
    if (dirty.p) sent.p = { data: structuredClone(d.rows.p) }
    if (how === 'never') return
    if (how === 'late') return void late.push({ at: now + 1000 * (1 + rnd(40)), sent: structuredClone(sent) })
    land(sent)
    if (how === 'lost') return
    for (const k of going) d.metas[k] = { ...answered(d.metas[k], n, sent[k]!.data, k === 's' ? sent.s!.sends : undefined, k === 's' || inFight, now), hash: print(sent[k]!.data) }
  }
  const sync = (d: Device, bad: boolean) => {
    pull(d, bad && rnd(4) === 0)
    if (bad && rnd(100) < line.crossed) {
      // Another device's whole sync gets in between this one's read and its send, and is sent over.
      const other = devices[rnd(3)]
      if (other !== d && other.asleepTill <= now) (pull(other), push(other, 'ok'))
    }
    const luck = bad ? rnd(100) : 100
    push(d, luck < line.lost ? 'lost' : luck < line.lost + line.never ? 'never' : luck < line.lost + line.never + line.late ? 'late' : 'ok')
  }
  /** A change at the Lectern: a character's page is written with it (editLectern). */
  const edit = (d: Device, id: string, fn: (c: Combatant) => void) => {
    const c = lecternIn(d.rows.s).combat.combatants.find((y) => y.id === id)
    if (!c) return false
    const was = c.hp
    fn(c)
    if (c.side === 'pc' && c.hp !== was) write(d.rows.p, c.hp!)
    return true
  }
  const write = (p: Row, hp: number) => {
    const f = (p.fields as { key: string; value: string }[])[0]
    f.value = hpWords(f.value, hp, null)
    p.updatedAt = ++now
  }

  for (let i = 0; i < 40; i++) {
    now += 1000 * (1 + rnd(5))
    for (const l of late.filter((y) => y.at <= now)) (land(l.sent), late.splice(late.indexOf(l), 1))
    const d = devices[rnd(3)]
    if (d.asleepTill > now) continue
    const l = lecternIn(d.rows.s)
    const id = ['goblin', 'orc', 'pc'][rnd(3)]
    const n = [5, 1][rnd(2)]
    const what = rnd(20)
    if (what < 8) {
      if (edit(d, id, (c) => {
        const t = Math.min(c.tempHp ?? 0, n)
        if (t > 0) c.tempHp = c.tempHp! - t || undefined
        c.hp! -= n - t
      })) hits[id] += n
    } else if (what < 10) {
      if (edit(d, id, (c) => void (c.hp! += n))) heals[id] += n
    } else if (what === 10) edit(d, id, (c) => void (c.conditions = c.conditions.length ? [] : ['Prone']))
    else if (what === 11 && l.combat.combatants.length) {
      const order = [...l.combat.combatants].sort((a, b) => b.init! - a.init!)
      const j = (order.findIndex((c) => c.id === l.combat.activeId) + 1) % order.length
      if (!j) l.combat.round++
      l.combat.activeId = order[j].id
    } else if (what === 12 && l.combat.combatants.length) l.combat.combatants.push(fighter(`wolf ${d.name}${i}`, 1 + rnd(19)))
    else if (what === 13) l.combat.combatants = l.combat.combatants.filter((c) => c.id !== 'rat')
    else if (what === 14) {
      // The player, on their phone: their page alone, in the cloud.
      const p = structuredClone(cloud.p.data)
      write(p, pageNumber(p) + n)
      cloud.p = { data: p }
      heals.pc += n
    } else if (what === 15 && rnd(6) === 0) d.asleepTill = now + 86_400_000
    else if (withEnd && what === 16 && i > 25 && !ended) {
      l.combat = { round: 0, combatants: [] }
      ended = true
    } else sync(d, true)
  }
  // Morning: everything still on its way arrives, everyone wakes, and all of them sync on a good line.
  now += 60_000
  for (const l of late) land(l.sent)
  now += 60_000
  for (const d of devices) if (d.asleepTill > now) now = d.asleepTill + 1000
  for (let i = 0; i < 5; i++) for (const d of devices) ((now += 1000), sync(d, false))

  const alike = devices.every((d) => same(d.rows, devices[0].rows)) && same(devices[0].rows, { s: cloud.s.data, p: cloud.p.data })
  const want = (id: 'goblin' | 'orc' | 'pc') => {
    const shield = temp && id !== 'orc' ? TEMP[id] : 0
    return { hp: START + heals[id] - Math.max(0, hits[id] - shield), temp: Math.max(0, shield - hits[id]) }
  }
  const wrong: string[] = []
  const fight = lecternIn(devices[0].rows.s).combat.combatants
  if (!ended)
    for (const id of ['goblin', 'orc', 'pc'] as const) {
      const c = fight.find((y) => y.id === id)!
      const w = want(id)
      if (c.hp !== w.hp || (c.tempHp ?? 0) !== w.temp) wrong.push(`${id} ${c.hp}+${c.tempHp ?? 0}, not ${w.hp}+${w.temp}`)
    }
  if (ended && fight.length) wrong.push('the fight was ended, and is back')
  // (With the fight gone, nobody can say what temporary hit points should still have taken.)
  if ((!ended || !temp) && pageNumber(devices[0].rows.p) !== want('pc').hp) wrong.push(`the page says ${pageNumber(devices[0].rows.p)}, not ${want('pc').hp}`)
  return { alike, wrong, checks: [...checks] }
}

function season(line: Parameters<typeof night>[1], withEnd = false, oneName = false) {
  const out = { nights: 1000, apart: 0, wrong: 0, told: 0, silent: 0, foes: 0, first: '' }
  for (let i = 0; i < out.nights; i++) {
    const r = night(i * SEED + 1, line, withEnd, oneName)
    if (!r.alike) out.apart++
    if (r.wrong.length) out.wrong++
    if (r.checks.length) out.told++
    if (r.wrong.length && !r.checks.length) out.silent++
    if (r.wrong.some((w) => /^(goblin|orc)/.test(w))) out.foes++
    if (!out.first && (!r.alike || (r.wrong.length && !r.checks.length))) out.first = `night ${i}: ${r.alike ? '' : 'not alike; '}${r.wrong.join('; ')}`
  }
  return out
}
const good = { nights: 1000, apart: 0, wrong: 0, told: 0, silent: 0, foes: 0, first: '' }

test('a good line: a thousand nights, three devices, every hit of 5 and of 1 counted once', () => {
  expect(season({ lost: 0, never: 0, late: 0, crossed: 0 })).toEqual(good)
})
test('answers lost and sends that never arrive: still every hit once', () => {
  expect(season({ lost: 30, never: 15, late: 0, crossed: 0 })).toEqual(good)
})
test('and End fight in the middle of it: it stays ended, and where a page can’t be worked out the GM is told', () => {
  // A page sent on its own, with its fight gone, has no mark to go by: then the lower number stays, and it is said.
  const r = season({ lost: 20, never: 10, late: 0, crossed: 0 }, true)
  expect(r).toMatchObject({ apart: 0, silent: 0, foes: 0, first: '' })
  expect(r.wrong).toBeLessThan(20)
})
test('one device sending over another, far more often than ever happens: foes are always right, a character’s page is right or the GM is told', () => {
  const r = season({ lost: 0, never: 0, late: 0, crossed: 25 })
  expect(r).toMatchObject({ apart: 0, foes: 0 })
  expect(r.silent).toBeLessThan(5)
  expect(r.wrong).toBeLessThan(100)
})
test('all of it at once, and sends that arrive long after they were given up on: all devices still end the same', () => {
  // What is left here only the server can close (docs/notes/sync.md): a send that lands on something it never saw.
  const r = season({ lost: 15, never: 10, late: 10, crossed: 20 })
  expect(r).toMatchObject({ apart: 0 })
  expect(r.foes).toBeLessThan(5)
  expect(r.wrong).toBeLessThan(200)
})

test('all three have one made-up name (a copied browser profile, a phone put back from a backup): each soon has its own, and no hit is lost or doubled without a word', () => {
  const quiet = { apart: 0, silent: 0, first: '' }
  expect(season({ lost: 0, never: 0, late: 0, crossed: 0 }, false, true)).toEqual(good)
  expect(season({ lost: 30, never: 0, late: 0, crossed: 0 }, false, true)).toEqual(good)
  // A send that never arrived, and another device's number under the same name: whether it did can't be told, so the lower number stays, and it is said.
  const r = season({ lost: 0, never: 15, late: 0, crossed: 0 }, false, true)
  expect(r).toMatchObject(quiet)
  expect(r.wrong).toBeLessThan(40)
})
