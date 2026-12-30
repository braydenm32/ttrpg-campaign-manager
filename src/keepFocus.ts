/**
 * Keeps the keyboard's place when the thing pressed goes away because of the press (a row removed, a
 * bar redrawn, a note closed): the browser drops the focus to the top of the page then, and Tab starts
 * from the beginning again (A11Y-13). Called from the press itself, it waits for that to happen (a
 * change saved to the device draws a moment later) and puts the focus on what `next` finds. It does
 * nothing when the focus was never lost, or the person has moved on by themselves.
 */
export function keepFocus(next: () => HTMLElement | null | undefined) {
  const was = document.activeElement
  if (!was || was === document.body) return
  const until = Date.now() + 1500
  const look = () => {
    const at = document.activeElement
    if (at && at !== document.body) {
      if (at !== was) return
    } else {
      const el = next()
      if (el) return el.focus()
    }
    if (Date.now() < until) requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
}

/** Whether a button was pressed with the keyboard (or by a screen reader), not a mouse or a finger. */
export const byKeyboard = (e: { detail: number }) => e.detail === 0
