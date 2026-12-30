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
 * What the box holds after a change, and where the caret is. Words typed at a marker line go on a line
 * of their own beside it (after it, or before it when typed at its very start). Undefined: the change
 * would touch a marker in another way (rubbing one out, say), so it isn't made.
 */
export function typedWhileWaiting(old: string, now: string, caret: number): { text: string; caret: number } | undefined {
  const was = markersOf(old)
  if (markersOf(now) === was) return { text: now, caret }
  const at = caret - (now.length - old.length)
  if (now.length <= old.length || at < 0 || now.slice(0, at) !== old.slice(0, at) || now.slice(caret) !== old.slice(at)) return undefined
  const words = now.slice(at, caret)
  const start = old.lastIndexOf('\n', at - 1) + 1
  const next = old.indexOf('\n', at)
  const end = next < 0 ? old.length : next
  const beside =
    at === start && at < end
      ? { text: `${old.slice(0, at)}${words}\n${old.slice(at)}`, caret: at + words.length }
      : { text: `${old.slice(0, end)}\n${words}${old.slice(end)}`, caret: end + 1 + words.length }
  return markersOf(beside.text) === was ? beside : undefined
}
