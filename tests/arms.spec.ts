import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, open, setView, test } from './fixtures'
import { getRecord, patchRecord, putBack } from './lib/records'
import type { Entity } from '../src/db'
import { adviceFor, complexity } from '../src/arms/advice'
import { blazon } from '../src/arms/blazon'
import { CHARGES, CHARGE_GROUPS, CHARGE_GROUP_NAMES, artOf, chargeOf } from '../src/arms/charges'
import { armsSvg } from '../src/arms/draw'
import { parseExampleFiles } from '../src/example/parse'
import { inside } from '../src/arms/geometry'
import { planArms } from '../src/arms/layout'
import { ORDINARIES, ORDINARY, SHIELDS, readArms, type Arms } from '../src/arms/model'
import { surprise } from '../src/arms/random'

/**
 * The coat-of-arms maker (src/arms): a design is kept as words, read back through `readArms`, drawn
 * as SVG and written as a blazon. These hold the sums; the last tests use the maker in the app.
 */

const arms = (a: Omit<Arms, 'v' | 'shield'> & { shield?: Arms['shield'] }): Arms => readArms({ v: 1, shield: 'heater', ...a })!

test('a design is built again from fixed words: nothing else kept beside it survives', () => {
  expect(readArms(null)).toBeUndefined()
  expect(readArms({ v: 2, field: { kind: 'plain', t: 'gules' } })).toBeUndefined()
  // A bare shield, with every oddity dropped.
  expect(readArms({ v: 1, shield: '<svg onload=x>', field: { kind: 'plain', t: 'url(#x)' }, extra: 'x' })).toEqual({ v: 1, shield: 'heater', field: { kind: 'plain', t: 'argent' } })
  // A charge's id is letters, digits and hyphens; anything else is no charge at all.
  expect(readArms({ v: 1, field: { kind: 'plain', t: 'gules' }, main: { what: '"><script>alert(1)</script>', n: 1, t: 'or' } })?.main).toBeUndefined()
  // A charge from a later version is kept, to be drawn as a disc.
  const later = readArms({ v: 1, field: { kind: 'plain', t: 'gules' }, main: { what: 'sea-lion', n: 2, t: 'or', posture: 'rampant' } })!
  expect(later.main).toEqual({ what: 'sea-lion', n: 2, t: 'or', posture: 'rampant' })
  expect(blazon(later)).toBe('Gules, two sea lions in fess Or.')
  expect(armsSvg(later)).toContain('<svg')
  // Counts are whole and small; a line only where a line can go; charges only on one band, never on three.
  expect(readArms({ v: 1, field: { kind: 'plain', t: 'gules' }, main: { what: 'mullet', n: 9999, t: 'or' } })?.main?.n).toBe(6)
  expect(readArms({ v: 1, field: { kind: 'plain', t: 'gules' }, main: { what: 'mullet', n: 2.5, t: 'or' } })?.main?.n).toBe(1)
  expect(readArms({ v: 1, field: { kind: 'plain', t: 'gules' }, main: { what: 'cross', n: 3, t: 'or', line: 'wavy' } })?.main).toEqual({ what: 'cross', n: 1, t: 'or' })
  expect(readArms({ v: 1, field: { kind: 'plain', t: 'gules' }, main: { what: 'fess', n: 3, t: 'or', on: { what: 'mullet', n: 3, t: 'sable' } } })?.main).toEqual({ what: 'fess', n: 3, t: 'or' })
  expect(readArms({ v: 1, field: { kind: 'plain', t: 'gules' }, main: { what: 'fess', n: 1, t: 'or', on: { what: 'mullet', n: 4, t: 'sable' } } })?.main?.on?.n).toBe(3)
  // Swapped colours need a field of two parts.
  expect(readArms({ v: 1, field: { kind: 'plain', t: 'gules' }, main: { what: 'mullet', n: 1, t: 'counterchanged' } })?.main?.t).toBe('argent')
  expect(readArms({ v: 1, field: { kind: 'per', division: 'pale', t: 'gules', t2: 'or' }, main: { what: 'mullet', n: 1, t: 'counterchanged' } })?.main?.t).toBe('counterchanged')
  // One of each edge at most, in the app's own order, and nothing round a thing that isn't there.
  const edged = readArms({ v: 1, field: { kind: 'plain', t: 'or' }, around: { what: 'mullet', n: 3, t: 'sable' }, edge: [{ what: 'chief', t: 'gules' }, { what: 'chief', t: 'azure' }, { what: 'bordure', t: 'vert', line: 'wavy' }, { what: 'moat', t: 'vert' }, 'x'] })!
  expect(edged.around).toBeUndefined()
  expect(edged.edge).toEqual([{ what: 'bordure', t: 'vert' }, { what: 'chief', t: 'gules' }])
  // Reading twice changes nothing.
  for (let i = 0; i < 60; i++) {
    const a = surprise(`again ${i}`, SHIELDS[i % SHIELDS.length])
    expect(readArms(a)).toEqual(a)
    expect(readArms(JSON.parse(JSON.stringify(a)))).toEqual(a)
  }
})

test('the blazon says what is on the shield, in a herald’s order', () => {
  expect(blazon(arms({ field: { kind: 'plain', t: 'gules' }, main: { what: 'lion', n: 1, t: 'or', posture: 'rampant' } }))).toBe('Gules, a lion rampant Or.')
  expect(blazon(arms({ field: { kind: 'per', division: 'pale', t: 'argent', t2: 'sable' }, main: { what: 'tower', n: 1, t: 'counterchanged' } }))).toBe('Per pale argent and sable, a tower counterchanged.')
  expect(blazon(arms({ field: { kind: 'plain', t: 'azure' }, main: { what: 'chevron', n: 1, t: 'or' }, around: { what: 'mullet', n: 3, t: 'argent' } }))).toBe('Azure, a chevron Or between three mullets argent.')
  expect(blazon(arms({ field: { kind: 'plain', t: 'vert' }, main: { what: 'fess', n: 1, t: 'argent', on: { what: 'rose', n: 3, t: 'gules' } } }))).toBe('Vert, on a fess argent three roses gules.')
  expect(blazon(arms({ field: { kind: 'plain', t: 'or' }, main: { what: 'eagle', n: 1, t: 'sable' }, edge: [{ what: 'chief', t: 'gules', on: { what: 'crescent', n: 3, t: 'argent' } }] }))).toBe('Or, an eagle displayed sable and on a chief gules three crescents argent.')
  expect(blazon(arms({ field: { kind: 'varied', pattern: 'barry', t: 'argent', t2: 'azure' }, main: { what: 'lymphad', n: 1, t: 'sable' }, edge: [{ what: 'bordure', t: 'gules' }] }))).toBe('Barry argent and azure, a lymphad sable within a bordure gules.')
  expect(blazon(arms({ field: { kind: 'plain', t: 'azure' }, main: { what: 'chevron', n: 1, t: 'or', on: { what: 'rose', n: 3, t: 'gules' } }, around: { what: 'tower', n: 3, t: 'argent' }, edge: [{ what: 'bordure', t: 'ermine' }] }))).toBe(
    'Azure, on a chevron Or between three towers argent three roses gules within a bordure ermine.',
  )
  // A tincture two things share is said once; a field strewn with charges; two long things crossed.
  expect(blazon(arms({ field: { kind: 'plain', t: 'sable' }, main: { what: 'wolf', n: 1, t: 'argent' }, around: { what: 'crescent', n: 3, t: 'argent' } }))).toBe('Sable, a wolf rampant between three crescents argent.')
  expect(blazon(arms({ field: { kind: 'plain', t: 'azure', semy: { what: 'fleur-de-lys', t: 'or' } } }))).toBe('Azure semy of fleurs-de-lys Or.')
  expect(blazon(arms({ field: { kind: 'plain', t: 'gules' }, main: { what: 'sword', n: 2, t: 'argent', arrangement: 'crossed' } }))).toBe('Gules, two swords in saltire argent.')
  expect(blazon(arms({ field: { kind: 'plain', t: 'gules' }, main: { what: 'sword', n: 1, t: 'argent', posture: 'fesswise' } }))).toBe('Gules, a sword fesswise argent.')
  expect(blazon(arms({ field: { kind: 'plain', t: 'or' }, main: { what: 'lion', n: 3, t: 'gules', posture: 'passant', arrangement: 'pale', sinister: true } }))).toBe('Or, three lions passant contourny in pale gules.')
  expect(blazon(arms({ field: { kind: 'per', division: 'fess', line: 'wavy', t: 'argent', t2: 'azure' }, main: { what: 'fess', n: 2, t: 'gules', line: 'embattled' } }))).toBe('Per fess wavy argent and azure, two bars embattled gules.')
  expect(blazon(arms({ field: { kind: 'plain', t: 'argent' }, main: { what: 'fess', n: 1, t: 'azure' }, around: { what: 'cup', n: 1, t: 'gules' } }))).toBe('Argent, a fess azure and in chief a cup gules.')
  expect(blazon(arms({ field: { kind: 'plain', t: 'argent' }, main: { what: 'tower', n: 1, t: 'sable' }, around: { what: 'mullet', n: 3, t: 'gules', chief: true }, edge: [{ what: 'base', t: 'vert' }, { what: 'canton', t: 'azure' }] }))).toBe(
    'Argent, a tower sable and in chief three mullets gules, a base vert and a canton azure.',
  )
  expect(blazon(arms({ field: { kind: 'varied', pattern: 'gyronny', t: 'or', t2: 'sable' } }))).toBe('Gyronny Or and sable.')
})

test('the classic rules come as advice, each with a change that mends it', () => {
  const ids = (a: Arms, free = false) => adviceFor(a, free).map((x) => x.id)
  // A colour on a colour, and the mended design has nothing against it.
  const red = arms({ field: { kind: 'plain', t: 'azure' }, main: { what: 'lion', n: 1, t: 'gules' } })
  const [note] = adviceFor(red)
  expect(note.id).toBe('main')
  expect(note.text).toContain('colour on a colour')
  expect(note.fix?.label).toBe('Make the lion gold')
  expect(adviceFor(readArms(note.fix!.arms)!)).toEqual([])
  expect(blazon(readArms(note.fix!.arms)!)).toBe('Azure, a lion rampant Or.')
  // Two colours may share a split field, and gold shows on both.
  expect(ids(arms({ field: { kind: 'per', division: 'pale', t: 'azure', t2: 'gules' }, main: { what: 'lion', n: 1, t: 'or' } }))).toEqual([])
  // A charge the colour of half the field: swap it across the line.
  const half = adviceFor(arms({ field: { kind: 'per', division: 'pale', t: 'argent', t2: 'sable' }, main: { what: 'tower', n: 1, t: 'sable' } }))
  expect(half[0].fix?.label).toBe('Swap its colours across the line')
  expect(readArms(half[0].fix!.arms)?.main?.t).toBe('counterchanged')
  // A pattern of two colours; small charges that don't show on their band; a chief the field's own kind.
  expect(ids(arms({ field: { kind: 'varied', pattern: 'paly', t: 'azure', t2: 'purpure' } }))).toEqual(['field-pattern'])
  expect(ids(arms({ field: { kind: 'plain', t: 'vert' }, main: { what: 'fess', n: 1, t: 'argent', on: { what: 'mullet', n: 3, t: 'or' } } }))).toEqual(['on-main'])
  expect(ids(arms({ field: { kind: 'plain', t: 'or' }, edge: [{ what: 'chief', t: 'argent' }] }))).toEqual(['edge-chief'])
  // The same charge twice, and two too alike.
  expect(ids(arms({ field: { kind: 'plain', t: 'or' }, main: { what: 'chevron', n: 1, t: 'sable' }, around: { what: 'mullet', n: 3, t: 'gules' } }))).toEqual([])
  expect(ids(arms({ field: { kind: 'plain', t: 'or' }, main: { what: 'wolf', n: 1, t: 'sable' }, around: { what: 'hound', n: 3, t: 'gules', chief: true } }))).toEqual(['alike'])
  expect(ids(arms({ field: { kind: 'plain', t: 'or' }, main: { what: 'mullet', n: 1, t: 'sable' }, around: { what: 'mullet', n: 3, t: 'gules' } }))).toEqual(['twice'])
  // Nothing at all, and too much.
  expect(ids(arms({ field: { kind: 'plain', t: 'or' } }))).toEqual(['bare'])
  const busy = arms({ field: { kind: 'plain', t: 'azure' }, main: { what: 'chevron', n: 1, t: 'or', on: { what: 'rose', n: 3, t: 'gules' } }, around: { what: 'tower', n: 3, t: 'argent' }, edge: [{ what: 'bordure', t: 'ermine' }] })
  expect(complexity(busy)).toBe(9)
  expect(ids(busy)).toEqual(['busy'])
  // “Anything goes” says nothing, but for the emblems the law protects.
  expect(ids(red, true)).toEqual([])
  const cross = arms({ field: { kind: 'plain', t: 'argent' }, main: { what: 'cross-couped', n: 1, t: 'gules' } })
  expect(ids(cross, true)).toEqual(['redcross'])
  expect(ids(arms({ field: { kind: 'plain', t: 'argent' }, main: { what: 'crescent', n: 1, t: 'gules' } }), true)).toEqual(['redcross'])
  expect(ids(readArms(adviceFor(cross, true)[0].fix!.arms)!, true)).toEqual([])
  // Every fix is itself a design that reads back unchanged, and mends the thing it was for.
  for (let i = 0; i < 400; i++) {
    const a = surprise(`mend ${i}`)
    // Break it: paint everything on the field the field's own colour.
    const broken = readArms({ ...a, main: a.main ? { ...a.main, t: a.field.t } : undefined, edge: a.edge?.map((e) => ({ ...e, t: a.field.t })) })!
    for (const x of adviceFor(broken)) {
      if (!x.fix) continue
      expect(readArms(x.fix.arms)).toEqual(x.fix.arms)
      expect(adviceFor(readArms(x.fix.arms)!).map((y) => y.id)).not.toContain(x.id)
    }
  }
})

test('what the picture can’t show, the blazon doesn’t say; and a mended design stays one the maker can change', () => {
  // Crossed swords lie as the crossing has them, whatever way they lay before; lions can't be crossed at all.
  const swords = arms({ field: { kind: 'plain', t: 'gules' }, main: { what: 'sword', n: 2, t: 'argent', arrangement: 'crossed', posture: 'bendwise' } })
  expect(blazon(swords)).toBe('Gules, two swords in saltire argent.')
  const turns = planArms(swords).items.flatMap((i) => (i.kind === 'charges' ? i.spots.map((s) => s.turn) : []))
  expect(turns).toEqual([-45, 45])
  const lions = arms({ field: { kind: 'plain', t: 'gules' }, main: { what: 'lion', n: 2, t: 'or', arrangement: 'crossed' } })
  expect(blazon(lions)).toBe('Gules, two lions rampant in fess Or.')
  expect(planArms(lions).items.flatMap((i) => (i.kind === 'charges' ? i.spots.map((s) => s.turn ?? 0) : []))).toEqual([0, 0])
  // One slim thing alone stands taller than a beast could, on every shield, upright or lying across, and still clear of the rim and of a chief.
  const spotsOf = (a: Arms) => planArms(a).items.flatMap((i) => (i.kind === 'charges' ? i.spots : []))
  const lion = spotsOf(arms({ field: { kind: 'plain', t: 'gules' }, main: { what: 'lion', n: 1, t: 'or' } }))[0]
  const grew: string[] = []
  for (const shield of SHIELDS) {
    for (const posture of [undefined, 'fesswise']) {
      const design = (what: string, chief: boolean) => arms({ shield, field: { kind: 'plain', t: 'gules' }, main: { what, n: 1, t: 'argent', posture }, ...(chief ? { edge: [{ what: 'chief' as const, t: 'or' }] } : {}) })
      for (const chief of [false, true]) {
        const plan = planArms(design('mace', chief))
        const [mace] = plan.items.flatMap((i) => (i.kind === 'charges' ? i.spots : []))
        const [w, h] = posture ? [mace.size / 2, mace.size * 0.22] : [mace.size * 0.22, mace.size / 2]
        const band = plan.items.find((i) => i.kind === 'shape' && i.paint === 'or')
        const under = chief && band?.kind === 'shape' ? Math.max(...band.polys[0].map((q) => q[1])) : -Infinity
        expect(chief ? under : 1, shield).toBeGreaterThan(0)
        for (const dx of [-w, w]) {
          for (const dy of [-h, h]) {
            expect(inside([mace.x + dx, mace.y + dy], plan.shield.outline), `${shield} ${posture} ${chief}`).toBe(true)
            expect(mace.y + dy, `${shield} ${posture} under the chief`).toBeGreaterThan(under + 2)
          }
        }
      }
      const [slim, wide] = [spotsOf(design('mace', false))[0].size, spotsOf(design('axe', false))[0].size]
      expect(slim, `${shield} ${posture}`).toBeGreaterThanOrEqual(wide)
      if (slim > wide * 1.1) grew.push(`${shield} ${posture}`)
    }
  }
  // (Lying across a diamond there is no room to grow into; nearly everywhere else there is.)
  expect(grew.length).toBeGreaterThanOrEqual(SHIELDS.length * 2 - 2)
  const alone = (main: NonNullable<Arms['main']>, more: Partial<Arms> = {}) => spotsOf(arms({ field: { kind: 'plain', t: 'gules' }, main, ...more }))[0].size
  expect(alone({ what: 'mace', n: 1, t: 'or' })).toBeGreaterThan(lion.size * 1.2)
  // An axe isn't slim; and a slanting mace, a pair, crossed ones, one with company or one under a canton keep the usual size.
  expect(alone({ what: 'axe', n: 1, t: 'or' })).toBe(lion.size)
  expect(alone({ what: 'mace', n: 1, t: 'or', posture: 'bendwise' })).toBe(lion.size)
  expect(alone({ what: 'mace', n: 2, t: 'or' })).toBe(alone({ what: 'axe', n: 2, t: 'or' }))
  expect(alone({ what: 'mace', n: 2, t: 'or', arrangement: 'crossed' })).toBe(alone({ what: 'axe', n: 2, t: 'or', arrangement: 'crossed' }))
  expect(alone({ what: 'mace', n: 1, t: 'or' }, { around: { what: 'mullet', n: 3, t: 'or' } })).toBe(alone({ what: 'axe', n: 1, t: 'or' }, { around: { what: 'mullet', n: 3, t: 'or' } }))
  expect(alone({ what: 'mace', n: 1, t: 'or' }, { edge: [{ what: 'canton', t: 'argent' }] })).toBe(alone({ what: 'axe', n: 1, t: 'or' }, { edge: [{ what: 'canton', t: 'argent' }] }))
  // More than one of a thing is said as people say it.
  const wontShow = (what: string) => adviceFor(arms({ field: { kind: 'plain', t: 'azure' }, main: { what, n: 3, t: 'gules' } }), false).map((a) => `${a.text} ${a.fix?.label ?? ''}`).join(' ')
  for (const [what, many] of [['butterfly', 'butterflies'], ['grapes', 'bunches of grapes'], ['scales', 'pairs of scales'], ['wheat-ear', 'ears of wheat'], ['cross-crosslet', 'crosses of crosses'], ['salamander', 'salamanders in flames'], ['fleur-de-lys', 'lilies'], ['key', 'keys'], ['fox', 'foxes'], ['oak-leaf', 'oak leaves']]) expect(wontShow(what), what).toMatch(new RegExp(`the ${many}\\b`))
  // “An hourglass”, as it is said; and a dagger by a sword is called too alike.
  expect(blazon(arms({ field: { kind: 'plain', t: 'azure' }, main: { what: 'hourglass', n: 1, t: 'or' } }))).toBe('Azure, an hourglass Or.')
  expect(blazon(arms({ field: { kind: 'plain', t: 'azure' }, main: { what: 'wheat-ear', n: 1, t: 'or' } }))).toBe('Azure, an ear of wheat Or.')
  expect(adviceFor(arms({ field: { kind: 'plain', t: 'azure' }, main: { what: 'sword', n: 1, t: 'or' }, around: { what: 'dagger', n: 3, t: 'or' } }), false).map((a) => a.id)).toContain('alike')
  // A disc has no way to face, and small charges don't lie down: neither is said.
  expect(blazon(arms({ field: { kind: 'plain', t: 'azure' }, main: { what: 'roundel', n: 1, t: 'or', sinister: true } }))).toBe('Azure, a roundel Or.')
  expect(blazon(arms({ field: { kind: 'plain', t: 'azure' }, main: { what: 'fess', n: 1, t: 'or', on: { what: 'sword', n: 3, t: 'gules', posture: 'fesswise' } } }))).toBe('Azure, on a fess Or three swords gules.')
  // A charged bordure after “within”.
  expect(blazon(arms({ field: { kind: 'plain', t: 'azure' }, main: { what: 'bend', n: 1, t: 'or' }, edge: [{ what: 'bordure', t: 'argent', on: { what: 'roundel', n: 8, t: 'gules' } }] }))).toBe('Azure, a bend Or within a bordure argent charged with eight roundels gules.')
  // A split field's lines meet where the cross on it is centred, chief or no chief.
  const quartered = planArms(arms({ field: { kind: 'per', division: 'quarterly', t: 'argent', t2: 'gules' }, main: { what: 'cross', n: 1, t: 'counterchanged' }, edge: [{ what: 'chief', t: 'azure' }] }))
  const meet = quartered.field.parts[0].map((p) => p[1]).sort((a, b) => a - b).at(-1)!
  const cross = quartered.items.find((i) => i.kind === 'shape')!
  const ys = (cross as { polys: number[][][] }).polys[0].map((p) => p[1]).filter((y) => y > 0 && y < 200)
  expect(Math.abs(meet - (Math.min(...ys) + Math.max(...ys)) / 2)).toBeLessThan(40)
  // A band that carries charges is never swapped across the line (they would vanish on half of it): it gets a colour of its own.
  const carried = arms({ field: { kind: 'per', division: 'pale', t: 'argent', t2: 'gules' }, main: { what: 'fess', n: 1, t: 'argent', on: { what: 'mullet', n: 3, t: 'gules' } } })
  const mend = adviceFor(carried).find((a) => a.id === 'main')!
  expect(mend.fix!.arms.main!.t).not.toBe('counterchanged')
  expect(mend.fix!.arms.main!.on).toEqual({ what: 'mullet', n: 3, t: 'gules' })
  // An edge the colour of half a split field is spoken of, and mended.
  const edged = arms({ field: { kind: 'per', division: 'pale', t: 'argent', t2: 'gules' }, edge: [{ what: 'chief', t: 'gules' }] })
  const said = adviceFor(edged).find((a) => a.id === 'edge-chief')!
  expect(said.text).toContain('like part of the field')
  expect(adviceFor(said.fix!.arms).some((a) => a.id === 'edge-chief')).toBe(false)
  // Blood red counts as red for the emblem the law protects.
  expect(adviceFor(arms({ field: { kind: 'plain', t: 'argent' }, main: { what: 'cross-couped', n: 1, t: 'sanguine' } }), true).map((a) => a.id)).toEqual(['redcross'])
  // A field strewn with lions writes the lion once.
  const strewn = armsSvg(arms({ field: { kind: 'plain', t: 'azure', semy: { what: 'lion', t: 'or' } }, main: { what: 'lion', n: 3, t: 'ermine' } }), { look: 'ink', px: 240 })
  expect(strewn.length).toBeLessThan(60_000)
})

test('“Surprise me” keeps the classic rules, and gives the same arms for the same name', () => {
  const seen = new Set<string>()
  for (let i = 0; i < 500; i++) {
    const a = surprise(`House ${i}`, SHIELDS[i % SHIELDS.length])
    expect(adviceFor(a), blazon(a)).toEqual([])
    expect(a.shield).toBe(SHIELDS[i % SHIELDS.length])
    expect(complexity(a)).toBeLessThanOrEqual(8)
    seen.add(blazon(a))
  }
  expect(seen.size).toBeGreaterThan(350)
  expect(surprise('The Concord Houses')).toEqual(surprise('The Concord Houses'))
  expect(surprise('The Concord Houses')).not.toEqual(surprise('The Regency Council'))
})

test('every charge has a drawing of the app’s own, made only of a path’s own letters and numbers', () => {
  expect(CHARGES.length).toBeGreaterThanOrEqual(143)
  const ids = CHARGES.map((c) => c.id)
  expect(new Set(ids).size).toBe(ids.length)
  // An id is kept on arms that people have made, so one that has shipped is never renamed or taken away (a drawing may be made again).
  const SHIPPED =
    'roundel annulet lozenge mascle billet delf cross-couped cross-formy goutte heart escutcheon mullet mullet-six estoile sun crescent lion wolf bear horse boar stag stag-head bull hound ram ' +
    'eagle raven owl swan martlet dragon wyvern griffin unicorn phoenix fish dolphin escallop serpent rose fleur-de-lys tree oak-leaf garb trefoil sword axe arrow bow spear hammer helm ' +
    'tower castle bridge lymphad key crown anvil anchor horn harp bell book cup wheel hand skull'
  for (const id of SHIPPED.split(' ')) expect(chargeOf(id), id).toBeTruthy()
  const STOOD = 'lion:rampant lion:passant wolf:rampant bear:rampant horse:rampant boar:passant stag:trippant bull:passant hound:courant ram:rampant eagle:displayed raven:close swan:naiant dragon:segreant griffin:segreant unicorn:rampant fish:naiant dolphin:naiant serpent:nowed'
  for (const [id, posture] of STOOD.split(' ').map((x) => x.split(':'))) expect(artOf(id, posture).posture?.id, id).toBe(posture)
  // Every group named, and nothing in a group the maker doesn't list.
  for (const c of CHARGES) expect(CHARGE_GROUPS as readonly string[], c.id).toContain(c.group)
  for (const g of CHARGE_GROUPS) expect(CHARGES.some((c) => c.group === g) && CHARGE_GROUP_NAMES[g], g).toBeTruthy()
  for (const c of CHARGES) {
    expect(c.id).toMatch(/^[a-z][a-z0-9-]{0,30}$/)
    expect(ORDINARIES as readonly string[]).not.toContain(c.id)
    expect(c.word && c.plural && c.plain, c.id).toBeTruthy()
    const arts = c.postures?.length ? c.postures.map((p) => p.art) : [c.art!]
    expect(arts.length, c.id).toBeGreaterThan(0)
    if (c.postures) expect(new Set(c.postures.map((p) => p.id)).size, c.id).toBe(c.postures.length)
    for (const art of arts) {
      for (const d of [art.d, art.lines ?? 'M0,0']) {
        // Path data and nothing else: no quote, bracket or letter that isn't a path command.
        expect(d, c.id).toMatch(/^[MmLlHhVvCcSsQqTtAaZz0-9 ,.\-]+$/)
        expect(d.length, c.id).toBeLessThan(6000)
        const numbers = (d.replace(/[A-Za-z]/g, ' ').match(/-?\d*\.?\d+/g) ?? []).map(Number)
        expect(numbers.every(Number.isFinite), c.id).toBe(true)
      }
      expect(art.d, c.id).toMatch(/^M/)
    }
  }
  // One that isn't known is a disc, never an error.
  expect(chargeOf('sea-lion')).toBeUndefined()
  expect(artOf('sea-lion').art.d).toMatch(/^M/)
})

test('every picture is whole and made of fixed parts, in both looks, and every charge stands on its shield', () => {
  const designs: Arms[] = []
  for (let i = 0; i < 160; i++) designs.push(surprise(`drawn ${i}`, SHIELDS[i % SHIELDS.length]))
  // Every charge and posture once, and every band with everything on and round it.
  for (const c of CHARGES) for (const p of c.postures ?? [{ id: undefined }]) designs.push(arms({ field: { kind: 'plain', t: 'argent' }, main: { what: c.id, n: 3, t: 'sable', posture: p.id } }))
  for (const o of ORDINARIES) {
    const info = ORDINARY[o]
    for (const shield of SHIELDS) for (const n of info.around) designs.push(arms({ shield, field: { kind: 'per', division: 'pale', t: 'or', t2: 'azure' }, main: { what: o, n: 1, t: 'gules', on: { what: 'mullet', n: info.on[info.on.length - 1], t: 'argent' } }, around: { what: 'roundel', n, t: 'counterchanged' }, edge: [{ what: 'bordure', t: 'ermine', on: { what: 'roundel', n: 8, t: 'gules' } }, { what: 'chief', t: 'vair', on: { what: 'heart', n: 3, t: 'or' } }] }))
  }
  for (const a of designs) {
    const plan = planArms(a)
    for (const item of plan.items) {
      if (item.kind !== 'charges' || a.field.semy?.what === item.what) continue
      expect(item.spots.length, blazon(a)).toBeGreaterThan(0)
      for (const s of item.spots) {
        expect(Number.isFinite(s.x) && Number.isFinite(s.y) && s.size > 1.5, `${blazon(a)}: ${JSON.stringify(s)}`).toBe(true)
        expect(inside([s.x, s.y], plan.shield.outline), `${blazon(a)}: ${JSON.stringify(s)}`).toBe(true)
      }
    }
    for (const look of ['flat', 'ink'] as const) {
      for (const px of [22, 240]) {
        const svg = armsSvg(a, { look, px })
        expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"') && svg.endsWith('</svg>')).toBe(true)
        // The only addresses in it point at its own drawings.
        expect(svg).not.toMatch(/NaN|undefined|Infinity|<script|href="[^#]|xlink|foreignObject|<image|\son\w+=/)
      }
    }
  }
})

test('Meridew’s realms carry arms written in their Markdown: known charges, nothing a herald would quarrel with', () => {
  const root = join(import.meta.dirname, '../worlds/meridew')
  const files = Object.fromEntries(
    readdirSync(root, { recursive: true })
      .map((p) => String(p).replaceAll('\\', '/'))
      .filter((p) => p.endsWith('.md'))
      .map((p) => [p, readFileSync(join(root, p), 'utf8')]),
  )
  const { content, problems } = parseExampleFiles(files, [])
  expect(problems.filter((p) => /arms/.test(p.message))).toEqual([])
  const withArms = content.pages.filter((p) => p.arms)
  expect(withArms.map((p) => p.name).sort()).toEqual(['Combe', 'The Cairnfolk', 'The Hive-Crown', 'The League of Weirs'])
  expect(Object.fromEntries(withArms.map((p) => [p.name, blazon(p.arms!)]))).toEqual({
    'The Hive-Crown': 'Lozengy Or and sable, on a chief gules three bees Or.',
    'The League of Weirs': 'Per fess wavy sable and argent, a key counterchanged.',
    'The Cairnfolk': 'Vert, three roundels one and two argent.',
    Combe: 'Or, a tower between three bees sable.',
  })
  for (const p of withArms) {
    expect(adviceFor(p.arms!, false), p.name).toEqual([])
    for (const what of [p.arms!.main?.what, p.arms!.around?.what, p.arms!.main?.on?.what, ...(p.arms!.edge ?? []).map((e) => e.on?.what)]) if (what && !ORDINARY[what as keyof typeof ORDINARY]) expect(chargeOf(what), `${p.name}: ${what}`).toBeTruthy()
  }
  // A line that can't be read is a problem, said in plain words.
  const bad = parseExampleFiles({ ...files, 'realms/cairnfolk.md': files['realms/cairnfolk.md'].replace(/^arms: .*$/m, 'arms: a lion') }, [])
  expect(bad.problems.some((p) => /"arms" should be a coat of arms/.test(p.message))).toBe(true)
  // So is a slip the app would quietly mend: a colour it doesn't know, a word misspelt.
  const slips = (line: string) => parseExampleFiles({ ...files, 'realms/cairnfolk.md': files['realms/cairnfolk.md'].replace(/^arms: .*$/m, line) }, []).problems.filter((p) => /"arms"/.test(p.message)).map((p) => p.message)
  expect(slips('arms: { field: { kind: plain, t: blue }, main: { what: tower, n: 3, t: argent } }')[0]).toContain('field.t: blue')
  expect(slips('arms: { feild: { kind: plain, t: azure } }')[0]).toContain('feild')
  expect(slips('arms: { field: { kind: plain, t: azure }, edge: [ { what: chief, t: or }, { what: moat, t: vert } ] }')[0]).toContain('edge[2]')
  expect(slips('arms: { shield: targe, field: { kind: plain, t: azure }, edge: [ { what: chief, t: or }, { what: base, t: or } ] }')).toEqual([])
})

test('a charge marked slim is as narrow as it says, measured as the browser draws it', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const slim = CHARGES.filter((c) => c.slim).map((c) => ({ id: c.id, slim: c.slim!, d: c.art!.d }))
  expect(slim.length).toBeGreaterThan(10)
  const boxes = await page.evaluate((list) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    document.body.append(svg)
    const out = list.map((c) => {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
      path.setAttribute('d', c.d)
      svg.append(path)
      const b = path.getBBox()
      return { id: c.id, left: b.x, right: b.x + b.width, top: b.y, bottom: b.y + b.height }
    })
    svg.remove()
    return out
  }, slim)
  for (const b of boxes) {
    const half = slim.find((c) => c.id === b.id)!.slim / 2
    expect(Math.max(50 - b.left, b.right - 50), b.id).toBeLessThanOrEqual(half + 0.5)
    expect(b.bottom - b.top, b.id).toBeGreaterThan(80)
  }
})

test('a faction gets a coat of arms: made in the editor, kept as words, shown by its name to GM and players', async ({ page, world }) => {
  const house = world.page('The Concord Houses')
  await open(page, `/w/${world.slug}/p/${house.id}?edit=1`)
  const before = await getRecord(page, 'entities', house.id)
  const worldBefore = await getRecord(page, 'worlds', world.id)
  try {
    await page.getByRole('button', { name: 'Make a coat of arms' }).click()
    const maker = page.getByRole('dialog', { name: 'Coat of arms' })
    // It opens with arms dealt for the faction's name, already drawn and worded.
    await expect(maker.getByRole('img', { name: /^Coat of arms: / }).first()).toBeVisible()
    const first = await maker.locator('.arms-blazon').innerText()
    expect(first.trim()).toBe(blazon(surprise('The Concord Houses')))
    await maker.getByRole('button', { name: 'Surprise me' }).click()
    await expect(maker.locator('.arms-blazon')).not.toHaveText(first)

    // Start again, then build one by hand: a red field and a lion in blue, which a herald would quarrel with.
    await maker.getByRole('button', { name: 'Start again' }).click()
    await expect(maker.locator('.arms-blazon')).toContainText('Argent.')
    await maker.getByRole('group', { name: 'The field’s colour' }).getByRole('button', { name: 'Red (gules)' }).click()
    await maker.getByRole('group', { name: 'What is on the field' }).getByRole('button', { name: 'Charges' }).click()
    await maker.getByRole('group', { name: 'Their colour' }).getByRole('button', { name: 'Blue (azure)' }).click()
    await expect(maker.locator('.arms-blazon')).toContainText('Gules, a lion rampant azure.')
    const advice = maker.getByRole('list', { name: 'Advice' })
    await expect(advice).toContainText('a colour on a colour')
    await advice.getByRole('button', { name: 'Make the lion gold' }).click()
    await expect(maker.locator('.arms-blazon')).toContainText('Gules, a lion rampant Or.')
    await expect(advice).toHaveCount(0)

    // Another charge by typing, three of them, and a chief.
    await maker.getByRole('button', { name: /^Charge / }).click()
    await maker.getByRole('searchbox', { name: 'Find a charge' }).fill('tow')
    await maker.getByRole('button', { name: 'Tower', exact: true }).click()
    await maker.getByRole('combobox', { name: 'How many' }).selectOption('3')
    await maker.getByRole('checkbox', { name: /Band along the top/ }).check()
    await expect(maker.locator('.arms-blazon')).toContainText('Gules, three towers Or and a chief Or.')

    // Escape asks once before the work is thrown away.
    await page.keyboard.press('Escape')
    await expect(maker.getByRole('alert')).toContainText('aren’t on the page yet')
    // Its three answers sit inside the box and the window (PAGES-1: they were off the right edge).
    const box = (await maker.boundingBox())!
    const width = page.viewportSize()!.width
    for (const name of ['Use these arms', 'Throw them away', 'Keep working']) {
      const b = (await maker.getByRole('button', { name, exact: true }).boundingBox())!
      expect(b.x, name).toBeGreaterThanOrEqual(box.x - 1)
      expect(b.x + b.width, name).toBeLessThanOrEqual(Math.min(box.x + box.width, width) + 1)
    }
    await maker.getByRole('button', { name: 'Keep working' }).click()
    await expect(maker.getByRole('alert')).toHaveCount(0)

    await maker.getByRole('button', { name: 'Use these arms' }).click()
    await expect(maker).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Change the coat of arms' })).toBeVisible()
    await page.getByRole('button', { name: 'Save', exact: true }).first().click()

    // Kept as the design alone.
    await expect.poll(async () => ((await getRecord(page, 'entities', house.id)) as unknown as Entity).arms).toEqual({ v: 1, shield: 'heater', field: { kind: 'plain', t: 'gules' }, main: { what: 'tower', n: 3, t: 'or' }, edge: [{ what: 'chief', t: 'or' }] })
    // With no picture the arms fill the picture box, “Add a picture” under them, and there is no second shield by the name (WORLDBUILDING-7).
    const pictured = !!(before as unknown as Entity).imageId
    await expect(page.locator('.arms-portrait')).toHaveCount(pictured ? 0 : 1)
    if (!pictured) {
      await expect(page.locator('.arms-portrait img.arms-picture')).toBeVisible()
      expect((await page.locator('.arms-portrait img.arms-picture').boundingBox())!.height).toBeGreaterThan(100)
      await expect(page.locator('.arms-portrait').getByRole('button', { name: 'Add a picture' })).toBeVisible()
      await expect(page.locator('.title-row .arms-badge-button')).toHaveCount(0)
    }
    // Shown on the page; a tap shows it large with its blazon.
    const badge = page.getByRole('button', { name: 'The arms of The Concord Houses: show them large' })
    await expect(badge).toBeVisible()
    await badge.click()
    const large = page.getByRole('dialog', { name: 'The arms of The Concord Houses' })
    await expect(large).toContainText('Gules, three towers Or and a chief Or.')
    await expect(large.getByRole('button', { name: 'Save as a picture' })).toBeVisible()
    await page.keyboard.press('Escape')

    // In the list of factions, and for players too (the page is one they can read).
    await open(page, `/w/${world.slug}/factions`)
    await expect(page.getByRole('link', { name: /The Concord Houses/ }).locator('img.arms-badge')).toBeVisible()
    await setView(page, world, 'player')
    await open(page, `/w/${world.slug}/p/${house.id}`)
    await expect(page.getByRole('button', { name: 'The arms of The Concord Houses: show them large' })).toBeVisible()
    await expect(page.getByRole('button', { name: /coat of arms/i })).toHaveCount(0)
  } finally {
    await setView(page, world, 'gm')
    await open(page, `/w/${world.slug}`)
    await putBack(page, 'entities', [[house.id, before]])
    await putBack(page, 'worlds', [[world.id, worldBefore]])
  }
})

test('the GM’s doors to a page’s arms (10a): More offers them on a page with none, the shield’s large view changes them, the editor jumps to its parts; players get no door', async ({ page, world }) => {
  const house = world.page('The Concord Houses')
  const w = `/w/${world.slug}`
  await open(page, w)
  const before = await getRecord(page, 'entities', house.id)
  const at = () => new URL(page.url()).searchParams.get('at')
  try {
    // None yet: More › “Coat of arms…” opens the maker over the page itself, with no editor (PAGES-26).
    await patchRecord(page, 'entities', house.id, { arms: undefined })
    await open(page, `${w}/p/${house.id}`)
    await page.locator('.page-more-toggle').click()
    await page.getByRole('button', { name: 'Coat of arms…', exact: true }).click()
    const maker = page.getByRole('dialog', { name: 'Coat of arms' })
    await expect(maker.locator('.arms-stage')).toBeVisible()
    expect(new URL(page.url()).searchParams.get('edit')).toBeNull()
    // Escape on a design just started asks; Escape again goes on with it, and so does nothing lost by a slip.
    await maker.getByRole('button', { name: 'Surprise me' }).click()
    await page.keyboard.press('Escape')
    await expect(maker.getByText('These arms aren’t on the page yet.')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(maker.getByText('These arms aren’t on the page yet.')).toHaveCount(0)
    await expect(maker).toBeVisible()
    await maker.getByRole('button', { name: 'Use these arms' }).click()
    await expect(maker).toHaveCount(0)
    await expect.poll(async () => !!(await getRecord(page, 'entities', house.id))?.arms).toBe(true)
    // …with an Undo.
    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => !!(await getRecord(page, 'entities', house.id))?.arms).toBe(false)

    // The editor's jump row: each part, in the address, and Cancel still steps back to the page it came from.
    await page.getByRole('button', { name: 'Edit', exact: true }).click()
    const row = page.getByRole('navigation', { name: 'Parts of the editor' })
    await expect(row.getByRole('button')).toHaveText(['Text', 'Details', 'Picture and arms', 'Tags', '?'])
    for (const [label, id] of [['Tags', 'edit-tags'], ['Details', 'edit-details'], ['Picture and arms', 'edit-image'], ['Text', 'edit-text']]) {
      await row.getByRole('button', { name: label, exact: true }).click()
      await expect.poll(at).toBe(id)
      await expect(page.locator(`#${id}`)).toBeInViewport()
    }
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect.poll(() => new URL(page.url()).searchParams.get('edit')).toBeNull()
    await expect(page.getByRole('heading', { level: 1, name: /The Concord Houses/ })).toBeVisible()
    // Stepped back, not swapped: Back goes where you were before the page.
    await page.goBack()
    await expect.poll(() => new URL(page.url()).pathname).toBe(w)

    // With arms: More says Change, and so does the shield's large view. Both open the maker.
    await patchRecord(page, 'entities', house.id, { arms: { v: 1, shield: 'heater', field: { kind: 'plain', t: 'gules' }, main: { what: 'tower', n: 3, t: 'or' } } })
    await open(page, `${w}/p/${house.id}`)
    await page.locator('.page-more-toggle').click()
    await expect(page.getByRole('button', { name: 'Change the coat of arms…' })).toBeVisible()
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'The arms of The Concord Houses: show them large' }).click()
    const large = page.getByRole('dialog', { name: 'The arms of The Concord Houses' })
    await large.getByRole('button', { name: 'Change the coat of arms' }).click()
    await expect(large).toHaveCount(0)
    await expect(maker.locator('.arms-stage')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(maker).toHaveCount(0)

    // Players see the shield large and nothing to change it with.
    await setView(page, world, 'player')
    await open(page, `${w}/p/${house.id}`)
    await page.getByRole('button', { name: 'The arms of The Concord Houses: show them large' }).click()
    await expect(large.getByRole('button', { name: 'Save as a picture' })).toBeVisible()
    await expect(large.getByRole('button', { name: 'Change the coat of arms' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await patchRecord(page, 'entities', house.id, { arms: undefined })
    await open(page, `${w}/p/${house.id}`)
    await page.locator('.page-more-toggle').click()
    await expect(page.getByRole('button', { name: /oat of arms…/ })).toHaveCount(0)
  } finally {
    await setView(page, world, 'gm')
    await open(page, w)
    await putBack(page, 'entities', [[house.id, before]])
  }
})

test('hatched ink or flat colour is the world’s choice, and “Anything goes” is the GM’s own', async ({ page, world }) => {
  const house = world.page('The Regency Council')
  await open(page, `/w/${world.slug}/p/${house.id}?edit=1`)
  const worldBefore = await getRecord(page, 'worlds', world.id)
  try {
    await page.getByRole('button', { name: 'Make a coat of arms' }).click()
    const maker = page.getByRole('dialog', { name: 'Coat of arms' })
    const picture = maker.locator('.arms-stage img.arms-picture')
    const flat = await picture.getAttribute('src')
    await maker.getByRole('group', { name: 'How arms are drawn in this world' }).getByRole('button', { name: 'Hatched ink' }).click()
    await expect(picture).not.toHaveAttribute('src', flat!)
    await expect.poll(async () => (await getRecord(page, 'worlds', world.id))?.armsLook).toBe('ink')

    // More colours, and no advice, once anything goes.
    await maker.getByRole('button', { name: 'Start again' }).click()
    await expect(maker.getByRole('button', { name: 'Orange (tenné)' })).toHaveCount(0)
    await expect(maker.getByRole('list', { name: 'Advice' })).toContainText('One plain colour')
    await maker.getByRole('group', { name: 'The rules of heraldry' }).getByRole('button', { name: 'Anything goes' }).click()
    await expect(maker.getByRole('button', { name: 'Orange (tenné)' })).toBeVisible()
    await expect(maker.getByRole('list', { name: 'Advice' })).toHaveCount(0)
    const saved = await getRecord(page, 'worlds', world.id)
    expect((saved?.gmScreen as { armsFree?: boolean }).armsFree).toBe(true)
    await maker.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('button', { name: 'Make a coat of arms' })).toBeVisible()

    // The same two choices are in World settings, found by “Find a setting”.
    await open(page, `/w/${world.slug}/settings?tab=world&at=arms`)
    const box = page.locator('#settings-arms')
    await expect(box.getByRole('button', { name: 'Hatched ink' })).toHaveAttribute('aria-pressed', 'true')
    await expect(box.getByRole('button', { name: 'Anything goes' })).toHaveAttribute('aria-pressed', 'true')
    await box.getByRole('button', { name: 'Flat colour' }).click()
    await expect.poll(async () => (await getRecord(page, 'worlds', world.id))?.armsLook).toBeUndefined()
  } finally {
    await putBack(page, 'worlds', [[world.id, worldBefore]])
  }
})
