/**
 * The words “Filter coarse words in what players write” covers (src/softWords.ts): slurs, and one
 * other word as harsh. Ordinary swearing stays, and so does any word a world needs for itself: a dyke
 * by the sea, a chink in the armour, a spook in the attic, a gypsy caravan, the goddess Hebe and a Maine Coon are left alone.
 * Written with every letter moved thirteen places along the alphabet (n for a, o for b), so nobody has
 * to meet them reading the code, or finds them by searching it; add one the same way. Fetched only
 * when there is something a player wrote to show, so it is never part of the first page.
 */
const MOVED = `
  avttre avttref avttn avttnf snttbg snttbgf xvxr xvxrf fcvp fcvpf jrgonpx jrgonpxf tbbx tbbxf cnxv cnxvf enturnq
  enturnqf gbjryurnq gbjryurnqf fnaqavttre fnaqavttref genaal genaavrf furznyr furznyrf ergneq ergneqf ergneqrq
  ornare ornaref xnssve xnssvef tbyyvjbt tbyyvjbtf nob nobf obbat obbatf pbba pbbaf cvxrl cvxrlf mvccreurnq
  mvccreurnqf qntb qntbf phag phagf
`
const back = (w: string) => w.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 97 + 13) % 26) + 97))

export const COARSE = MOVED.trim().split(/\s+/).map(back)
/** Words that end in one of the above and mean something harmless with the word before them. */
export const FINE_AFTER = /maine[\s-]$/i

/** Look-alikes people write a word with to slip it past: a number or a sign that stands for a letter. */
const STANDS_FOR: Record<string, string> = { '0': 'o', '1': 'i', '!': 'i', '|': 'i', '3': 'e', '4': 'a', '@': 'a', '5': 's', $: 's', '7': 't' }

/** The text one plain letter for each of its own (so places line up): no capitals, accents or stand-ins. */
function plain(text: string) {
  const units = text.split('')
  const inWord = (i: number, step: number) => /\p{L}/u.test(units[i + step] ?? '') || (!!STANDS_FOR[units[i + step]] && /\p{L}/u.test(units[i + 2 * step] ?? ''))
  return units
    .map((c, i) => {
      // A stand-in only inside a word: the “!” that ends a sentence is no i, and “@sam” begins with no a.
      if (STANDS_FOR[c]) return inWord(i, -1) && inWord(i, 1) ? STANDS_FOR[c] : c
      const letter = c.normalize('NFKD')[0]?.toLowerCase() ?? c
      return letter.length === 1 ? letter : c
    })
    .join('')
}

/** What hides the words of a list: a whole word only (never letters inside another), however its letters are drawn out. */
export function softener(words: string[], fineAfter?: RegExp): (text: string) => string {
  const find = new RegExp(`(^|[^\\p{L}])(${words.map((w) => [...w].map((c) => `${c}+`).join('')).join('|')})(?!\\p{L})`, 'gu')
  return (text) => {
    if (!text) return text
    let out = ''
    let at = 0
    for (const m of plain(text).matchAll(find)) {
      const from = m.index + m[1].length
      const to = from + m[2].length
      if (fineAfter?.test(text.slice(Math.max(0, from - 12), from))) continue
      out += text.slice(at, from) + text[from] + '•'.repeat(to - from - 1)
      at = to
    }
    return at ? out + text.slice(at) : text
  }
}
