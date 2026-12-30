/**
 * For an error that appears at the foot of a box that scrolls: `ref={intoView}` brings it into sight as
 * it is drawn, so picking a wrong file never looks as if nothing happened (FIRSTRUN-7). One function for
 * all, so React calls it once per message and not on every keystroke.
 */
export function intoView(el: HTMLElement | null) {
  el?.scrollIntoView({ block: 'nearest' })
}
