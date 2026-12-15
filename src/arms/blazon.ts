/** The blazon: a coat of arms in a herald's words, written from the design so the two always agree. */
import { canCross, canFace, chargeOf, postureWord } from './charges'
import { ARRANGEMENT_NAMES, DIVISION_NAMES, EDGE, ORDINARY, PATTERN_NAMES, isOrdinary, tinctureOf, type Arms, type Around, type Edge, type Main, type Paint, type Small } from './model'

const NUMBERS = ['no', 'a', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight']
const paintWord = (p: Paint) => (p === 'counterchanged' ? 'counterchanged' : tinctureOf(p).word)
const an = (word: string) => (/^([aeio]|hour)/i.test(word) ? 'an' : 'a')
const lineWord = (line?: string) => (line && line !== 'plain' ? ` ${line}` : '')

/** “three towers”, “a lion rampant contourny”, “two swords in saltire”: everything but the tincture. */
function chargeWords(c: { what: string; n: number; posture?: string; sinister?: boolean }, arrangement?: string, lies = false): string {
  const info = chargeOf(c.what)
  const one = info?.word ?? c.what.replace(/-/g, ' ')
  const many = info?.plural ?? `${one}s`
  const posture = postureWord(c.what, c.posture, lies)
  return [c.n === 1 ? `${an(one)} ${one}` : `${NUMBERS[c.n] ?? c.n} ${many}`, posture, c.sinister && canFace(c.what) ? 'contourny' : '', arrangement ?? ''].filter(Boolean).join(' ')
}

/** Two long things crossed, as the picture draws them (see `planArms`). */
export const isCrossed = (main: Main) => main.arrangement === 'crossed' && main.n === 2 && canCross(main.what)

function arrangementOf(main: Main): string {
  if (main.n === 1) return ''
  if (main.arrangement && (main.arrangement !== 'crossed' || isCrossed(main))) return main.arrangement === 'two-one' ? '' : ARRANGEMENT_NAMES[main.arrangement].word
  return main.n === 2 ? 'in fess' : main.n === 4 ? 'two and two' : main.n === 5 ? 'in saltire' : main.n === 6 ? 'three, two and one' : ''
}

const smallWords = (on: Small) => `${chargeWords(on)} ${paintWord(on.t)}`

function mainWords(main: Main, around: Around | undefined): string {
  // A tincture is said once when the things either side of it share it.
  const shared = around && !main.on && around.t === main.t
  if (isOrdinary(main.what)) {
    const o = ORDINARY[main.what]
    const body = `${main.n === 1 ? `${an(o.word)} ${o.word}` : `${NUMBERS[main.n]} ${o.small}`}${lineWord(main.line)}`
    // One charge by an ordinary sits above a fess and under a chevron; more stand round it.
    const alone = around?.n === 1 ? (main.what === 'chevron' ? ' and in base ' : main.what === 'fess' ? ' and in chief ' : '') : ''
    const others = around ? `${chargeWords(around)} ${paintWord(around.t)}` : ''
    if (main.on) return `on ${body} ${paintWord(main.t)}${around && !alone ? ` between ${others}` : ''} ${smallWords(main.on)}${alone ? `${alone}${others}` : ''}`
    return `${body}${shared ? '' : ` ${paintWord(main.t)}`}${around ? `${alone || ' between '}${others}` : ''}`
  }
  // Crossed things lie as the crossing has them, whatever way they were lying before.
  const body = chargeWords(main, arrangementOf(main), !isCrossed(main))
  if (!around) return `${body} ${paintWord(main.t)}`
  const others = `${chargeWords(around)} ${paintWord(around.t)}`
  return `${body}${shared ? '' : ` ${paintWord(main.t)}`}${around.chief ? ` and in chief ${others}` : ` between ${others}`}`
}

/** “on a chief gules three crescents argent”; after “within”, “a bordure argent charged with eight roundels gules”. */
function edgeWords(e: Edge, within = false): string {
  const body = `a ${EDGE[e.what].word}${lineWord(e.line)} ${tinctureOf(e.t).word}`
  return e.on ? (within ? `${body} charged with ${smallWords(e.on)}` : `on ${body} ${smallWords(e.on)}`) : body
}

/** The blazon of a coat of arms, as one sentence. */
export function blazon(arms: Arms): string {
  const f = arms.field
  let field: string
  if (f.kind === 'per' && f.division && f.t2) field = `${DIVISION_NAMES[f.division].word}${lineWord(f.line)} ${tinctureOf(f.t).word} and ${tinctureOf(f.t2).word}`
  else if (f.kind === 'varied' && f.pattern && f.t2) field = `${PATTERN_NAMES[f.pattern].word} ${tinctureOf(f.t).word} and ${tinctureOf(f.t2).word}`
  else {
    const word = tinctureOf(f.t).word
    field = `${word[0].toUpperCase()}${word.slice(1)}${f.semy ? ` semy of ${chargeOf(f.semy.what)?.plural ?? `${f.semy.what}s`} ${tinctureOf(f.semy.t).word}` : ''}`
  }
  const parts: string[] = []
  const bordure = arms.edge?.find((e) => e.what === 'bordure')
  if (arms.main) parts.push(`${mainWords(arms.main, arms.around)}${bordure ? ` within ${edgeWords(bordure, true)}` : ''}`)
  for (const e of arms.edge ?? []) if (e.what !== 'bordure' || !arms.main) parts.push(edgeWords(e))
  if (!parts.length) return `${field}.`
  const last = parts.pop()!
  return `${field}, ${parts.length ? `${parts.join(', ')} and ${last}` : last}.`
}
