/**
 * The formatted editor is fetched when an editor opens, so for a moment (longer on a slow phone or a
 * busy laptop) a plain box stands in its place (`Waiting` in src/TextEditor.tsx). What is typed there,
 * and where the caret was, is handed to the editor as it takes over: nobody waits to type, and nothing
 * typed in that moment is lost (it was: the box took no typing, and the caret went with it).
 */
export interface Handover {
  /** The words in the box, while the saved text lags behind them. */
  text?: string
  /** Something was typed there (a space at the end of a line, which the text as it is read doesn't show, is kept). */
  wrote?: boolean
  /** The caret or selection, when the box had the focus as it went (src/editor/caretPlace.ts finds the place in the editor). */
  caret?: [number, number]
}
