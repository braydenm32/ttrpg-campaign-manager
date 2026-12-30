/**
 * The formatted editor is fetched when an editor opens, so for a moment (longer on a slow phone or a
 * busy laptop) a plain box stands in its place (`Waiting` in src/TextEditor.tsx). What is typed there,
 * and where the caret was, is handed to the editor as it takes over: nobody waits to type, and nothing
 * typed in that moment is lost (it was: the box took no typing, and the caret went with it).
 */
export interface Handover {
  /** The words in the box, once something was typed there (the saved text can lag behind them). */
  text?: string
  /** The caret or selection, when the box had the focus as it went. */
  caret?: [number, number]
}
