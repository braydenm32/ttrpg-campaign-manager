import { CLOSER, readOpener } from './secretText.ts'

/**
 * Typing in the plain box that stands in for the formatted editor while it is fetched (`Waiting` in
 * src/TextEditor.tsx). That box shows the Markdown as it is, passage markers and all, to somebody who
 * is writing in the formatted editor and never sees a marker there: so nothing typed in it may break,
 * make or rename one (a letter added to a ":::gm" line would hand the whole passage to players).
 */

/** The passage markers of a text, in order. Two texts with the same ones have the same passages. */
export const markersOf = (text: string) =>
  text
    .split(/\r\n|\r|\n/)
    .flatMap((line) => {
      const o = readOpener(line)
      return o ? [`${o.kind}:${o.names.join(',')}:${o.one !== undefined}`] : CLOSER.test(line) ? ['close'] : []
    })
    .join('\n')

/**
 * The passages a caret is in, as the markers that opened them ("" for none). On a marker's own line it
 * is in the passage, but for the opening line's very start and the closing line's very end.
 */
export function passageAt(text: string, caret: number): string {
  const around: string[] = []
  let from = 0
  for (const line of text.split('\n')) {
    const at = caret - from
    const past = at >= line.trimEnd().length
    const o = readOpener(line)
    const tag = o ? `/${o.kind}:${o.names.join(',')}` : ''
    const closes = !o && CLOSER.test(line) && around.length > 0
    if (at <= line.length) {
      if (o && at > 0 && !(o.one !== undefined && past)) around.push(tag)
      else if (closes && past) around.pop()
      break
    }
    if (o && o.one === undefined) around.push(tag)
    else if (closes) around.pop()
    from += line.length + 1
  }
  return around.join('')
}

/** Where the words of a one-line passage (":::gm::: text :::") stand in its line. */
export function oneLine(line: string, words: string): [number, number] {
  const end = line.trimEnd().slice(0, -3).trimEnd().length
  return [end - words.length, end]
}

/**
 * What the box holds after a change, and where the caret is. Words typed on a passage's marker line
 * go on a line of their own beside it, in the passage: only at the very start of the opening line and
 * the very end of the closing one are they outside (src/editor/caretPlace.ts says the same). In a
 * passage written on one line they go in among its words. Undefined: the change would touch, make or
 * rename a marker in another way (rubbing one out, say), so it isn't made.
 */
export function typedWhileWaiting(old: string, now: string, caret: number): { text: string; caret: number } | undefined {
  const was = markersOf(old)
  // (a paste can bring one marker and break another, so the caret is asked too: is it where it was?)
  const at = caret - (now.length - old.length)
  const added = now.length > old.length && at >= 0 && now.slice(0, at) === old.slice(0, at) && now.slice(caret) === old.slice(at)
  let same = 0
  while (!added && same < caret && old[same] === now[same]) same++
  const inside = passageAt(old, added ? at : same)
  const keeps = (t: string, c: number) => markersOf(t) === was && passageAt(t, c) === inside
  if (keeps(now, caret)) return { text: now, caret }
  if (!added) return undefined
  const words = now.slice(at, caret)
  const start = at ? old.lastIndexOf('\n', at - 1) + 1 : 0
  const next = old.indexOf('\n', at)
  const end = next < 0 ? old.length : next
  const line = old.slice(start, end)
  const opener = readOpener(line)
  const closer = !opener && CLOSER.test(line)
  if (!opener && !closer) return undefined
  const past = at - start >= line.trimEnd().length
  let to: { text: string; caret: number }
  if (opener?.one !== undefined && at > start && !past) {
    const [from, till] = oneLine(line, opener.one)
    const p = start + Math.min(Math.max(at - start, from), till)
    to = { text: old.slice(0, p) + words + old.slice(p), caret: p + words.length }
  } else if (at === start || (closer && !past)) to = { text: `${old.slice(0, start)}${words}\n${old.slice(start)}`, caret: start + words.length }
  else to = { text: `${old.slice(0, end)}\n${words}${old.slice(end)}`, caret: end + 1 + words.length }
  return keeps(to.text, to.caret) ? to : undefined
}
