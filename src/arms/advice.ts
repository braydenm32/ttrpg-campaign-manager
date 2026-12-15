/**
 * The classic rules of heraldry as advice: what a herald would say of a design, in plain words, each
 * with a change that mends it in one tap. Never a wall: the owner can keep any design, and “Anything
 * goes” turns the advice off (all but the one about the Red Cross's emblems, which the law protects).
 * The rules are the old ones every book of heraldry gives, written here in the app's own words.
 */
import { chargeOf } from './charges'
import { EDGE, ORDINARY, baseOf, canCounterchange, isOrdinary, tinctureOf, type Arms, type Class, type Field, type Paint, type Tincture } from './model'

export interface Advice {
  id: string
  text: string
  /** A change that mends it. */
  fix?: { label: string; arms: Arms }
}

const plain = (t: Tincture) => tinctureOf(t).plain.toLowerCase()

/** What a field counts as: a metal, a colour, or neither when it is evenly both. */
export function fieldClass(f: Field): Class {
  const a = tinctureOf(f.t).cls
  if (f.kind === 'plain' || !f.t2) return a
  const b = tinctureOf(f.t2).cls
  return a === b ? a : 'neutral'
}

const clash = (a: Class, b: Class) => a !== 'neutral' && a === b

/** Every tincture a design uses. */
export function tincturesOf(arms: Arms): Tincture[] {
  const out = new Set<Tincture>()
  const add = (p: Paint | undefined) => p && p !== 'counterchanged' && out.add(p)
  add(arms.field.t)
  if (arms.field.kind !== 'plain') add(arms.field.t2)
  add(arms.field.semy?.t)
  add(arms.main?.t)
  add(arms.main?.on?.t)
  add(arms.around?.t)
  for (const e of arms.edge ?? []) {
    add(e.t)
    add(e.on?.t)
  }
  return [...out]
}

/** How much is going on: the tinctures and the kinds of charge added up. Eight or fewer reads well. */
export function complexity(arms: Arms): number {
  const kinds = new Set<string>()
  if (arms.field.semy) kinds.add(arms.field.semy.what)
  if (arms.main) kinds.add(arms.main.what)
  if (arms.main?.on) kinds.add(arms.main.on.what)
  if (arms.around) kinds.add(arms.around.what)
  for (const e of arms.edge ?? []) {
    kinds.add(e.what)
    if (e.on) kinds.add(e.on.what)
  }
  return tincturesOf(arms).length + kinds.size
}

/** A tincture that shows up on a ground of the given kind, one the design isn't using if there is one. */
function showsOn(ground: Class, arms: Arms, avoid: Tincture[] = []): Tincture {
  const used = new Set([...tincturesOf(arms), ...avoid].map(baseOf))
  const pool: Tincture[] = ground === 'colour' ? ['or', 'argent'] : ground === 'metal' ? ['sable', 'gules', 'azure', 'vert', 'purpure'] : ['sable', 'gules', 'or', 'azure', 'argent', 'vert']
  return pool.find((t) => !used.has(t)) ?? pool.find((t) => !avoid.map(baseOf).includes(t)) ?? pool[0]
}

/** More than one of a thing, in plain words (“stars”, “wolves”, “fish”). */
const many = (one: string) =>
  /(fish|lys)$/.test(one) ? one : /(wolf|leaf|sheaf)$/.test(one) ? one.replace(/f$/, 'ves') : /[^aeiou]y$/.test(one) ? one.replace(/y$/, 'ies') : /(s|x|ch|sh)$/.test(one) ? `${one}es` : `${one}s`

/** A thing by its plain name, as the maker's own lists call it: “the star”, “the stars”, “the bars”. */
const nameOf = (what: string, n = 1) => {
  if (isOrdinary(what)) return n === 1 ? ORDINARY[what].plain.toLowerCase() : ORDINARY[what].small
  const charge = chargeOf(what)
  const one = (charge?.plain ?? what.replace(/-/g, ' ')).replace(/ \(.*\)$/, '').toLowerCase()
  return n === 1 ? one : (charge?.plains ?? many(one))
}

/** What a herald would say of the design. With `free` (“Anything goes”) only what the law itself protects. */
export function adviceFor(arms: Arms, free = false): Advice[] {
  const out: Advice[] = []
  const f = arms.field
  const change = (fn: (a: Arms) => void): Arms => {
    const copy = structuredClone(arms)
    fn(copy)
    return copy
  }

  // The red cross and the red crescent on white are protected by law almost everywhere.
  const m = arms.main
  if (f.kind === 'plain' && !f.semy && baseOf(f.t) === 'argent' && m && (m.t === 'gules' || m.t === 'sanguine') && m.n === 1 && !arms.around && !arms.edge?.length && (m.what === 'cross-couped' || m.what === 'crescent')) {
    out.push({
      id: 'redcross',
      text: `A red ${m.what === 'crescent' ? 'crescent' : 'cross'} alone on white is the emblem of the Red ${m.what === 'crescent' ? 'Crescent' : 'Cross'}, which the law protects in most countries. Change a colour, or add something to it.`,
      fix: { label: 'Make it black', arms: change((a) => void (a.main!.t = 'sable')) },
    })
  }
  if (free) return out

  const ground = fieldClass(f)
  const two = f.kind !== 'plain' && f.t2 ? [baseOf(f.t), baseOf(f.t2)] : []

  if (f.kind === 'per' && f.t2 && baseOf(f.t) === baseOf(f.t2)) {
    const t = showsOn(tinctureOf(f.t).cls, arms)
    out.push({ id: 'field-same', text: 'Both parts of the field are the same, so the split can’t be seen.', fix: { label: `Make one part ${plain(t)}`, arms: change((a) => void (a.field.t2 = t)) } })
  } else if (f.kind === 'varied' && f.t2 && tinctureOf(f.t).cls === tinctureOf(f.t2).cls && tinctureOf(f.t).cls !== 'neutral') {
    const t = showsOn(tinctureOf(f.t).cls, arms)
    out.push({ id: 'field-pattern', text: `A pattern wants a metal (gold or silver) beside a colour: ${plain(f.t)} and ${plain(f.t2)} blur together at a distance.`, fix: { label: `Make it ${plain(f.t)} and ${plain(t)}`, arms: change((a) => void (a.field.t2 = t)) } })
  }

  /** A thing laid on the field: does it show? */
  const onField = (id: string, what: string, n: number, t: Paint, set: (a: Arms, t: Paint) => void, carries = false) => {
    if (t === 'counterchanged') return
    const thing = nameOf(what, n)
    const the = `the ${thing}`
    if (ground !== 'neutral' && clash(tinctureOf(t).cls, ground)) {
      const fixT = showsOn(ground, arms)
      const kind = ground === 'metal' ? 'a metal on a metal' : 'a colour on a colour'
      out.push({ id, text: `${tinctureOf(t).plain} on ${plain(f.t)} is ${kind}, which is hard to tell apart at a distance. Put a metal (gold or silver) on a colour, or a colour on a metal.`, fix: { label: `Make ${the} ${plain(fixT)}`, arms: change((a) => set(a, fixT)) } })
    } else if (ground === 'neutral' && two.includes(baseOf(t))) {
      // A band with charges on it keeps one colour: swapped across the line, what is on it would vanish on one half.
      const swap = canCounterchange(f) && !carries
      const fixT = showsOn('neutral', arms, [f.t, f.t2!])
      out.push({
        id,
        text: `${n === 1 ? `The ${thing} is` : `The ${thing} are`} ${plain(t)}, like part of the field, and will vanish where the two meet.`,
        fix: swap ? { label: `Swap its colours across the line`, arms: change((a) => set(a, 'counterchanged')) } : { label: `Make ${the} ${plain(fixT)}`, arms: change((a) => set(a, fixT)) },
      })
    }
  }
  if (f.kind === 'plain' && f.semy) onField('semy', f.semy.what, 2, f.semy.t, (a, t) => void (a.field.semy!.t = t === 'counterchanged' ? 'or' : t))
  if (m) onField('main', m.what, m.n, m.t, (a, t) => void (a.main!.t = t), !!m.on)
  if (arms.around) onField('around', arms.around.what, arms.around.n, arms.around.t, (a, t) => void (a.around!.t = t))
  for (const e of arms.edge ?? []) {
    if (ground !== 'neutral' && clash(tinctureOf(e.t).cls, ground)) {
      const fixT = showsOn(ground, arms)
      out.push({ id: `edge-${e.what}`, text: `The ${EDGE[e.what].plain.toLowerCase()} is ${plain(e.t)} on ${plain(f.t)}: ${ground === 'metal' ? 'a metal on a metal' : 'a colour on a colour'}, hard to tell apart at a distance.`, fix: { label: `Make it ${plain(fixT)}`, arms: change((a) => void (a.edge!.find((x) => x.what === e.what)!.t = fixT)) } })
    } else if (ground === 'neutral' && two.includes(baseOf(e.t))) {
      const fixT = showsOn('neutral', arms, [f.t, f.t2!])
      out.push({ id: `edge-${e.what}`, text: `The ${EDGE[e.what].plain.toLowerCase()} is ${plain(e.t)}, like part of the field, so its edge can’t be seen there.`, fix: { label: `Make it ${plain(fixT)}`, arms: change((a) => void (a.edge!.find((x) => x.what === e.what)!.t = fixT)) } })
    }
    if (e.on && clash(tinctureOf(e.on.t).cls, tinctureOf(e.t).cls)) {
      const fixT = showsOn(tinctureOf(e.t).cls, arms)
      out.push({ id: `on-${e.what}`, text: `The ${nameOf(e.on.what, e.on.n)} on the ${EDGE[e.what].plain.toLowerCase()} won’t show: ${plain(e.on.t)} on ${plain(e.t)}.`, fix: { label: `Make ${e.on.n === 1 ? 'it' : 'them'} ${plain(fixT)}`, arms: change((a) => void (a.edge!.find((x) => x.what === e.what)!.on!.t = fixT)) } })
    }
  }
  if (m?.on && m.t !== 'counterchanged' && clash(tinctureOf(m.on.t).cls, tinctureOf(m.t).cls)) {
    const fixT = showsOn(tinctureOf(m.t).cls, arms)
    out.push({ id: 'on-main', text: `The ${nameOf(m.on.what, m.on.n)} on the ${nameOf(m.what)} won’t show: ${plain(m.on.t)} on ${plain(m.t)}.`, fix: { label: `Make ${m.on.n === 1 ? 'it' : 'them'} ${plain(fixT)}`, arms: change((a) => void (a.main!.on!.t = fixT)) } })
  }

  if (m && arms.around) {
    const a = chargeOf(m.what)
    const b = chargeOf(arms.around.what)
    if (m.what === arms.around.what) out.push({ id: 'twice', text: `The same charge is used twice. One kind of charge in one place reads best.`, fix: { label: 'Take the ones round it away', arms: change((x) => void delete x.around) } })
    else if (a?.family && a.family === b?.family) out.push({ id: 'alike', text: `${a.plain} and ${b.plain.toLowerCase()} are too alike to share a shield: at a distance they look like the same thing drawn twice.`, fix: { label: 'Take the ones round it away', arms: change((x) => void delete x.around) } })
  }

  if (f.kind === 'plain' && !f.semy && !m && !arms.edge?.length) out.push({ id: 'bare', text: 'One plain colour and nothing on it. Split the field, or add a band or a charge.' })
  const count = complexity(arms)
  if (count > 8) out.push({ id: 'busy', text: `There is a lot going on (${count} colours and kinds of thing; eight or fewer reads best). Arms were made to be known across a field.` })
  return out
}
