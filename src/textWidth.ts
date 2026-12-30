/**
 * How wide words are drawn, in the app's own letters: for labels that must keep clear of each other
 * (the timeline's Line, the relationship web). Measured once each and kept.
 */
const known = new Map<string, number>()
// Another look can have letters of its own, which arrive after it is put on: what was measured before no longer holds.
if (typeof document !== 'undefined') document.fonts?.addEventListener?.('loadingdone', () => known.clear())
let pen: CanvasRenderingContext2D | null | undefined

/** `font` is a weight and size with the face it uses: `textWidth('Today', '500 12px', 'body')`. */
export function textWidth(text: string, font: string, face: 'body' | 'display' = 'body') {
  const look = typeof document === 'undefined' ? '' : document.documentElement.dataset.theme
  const key = `${look}|${font}|${face}|${text}`
  const seen = known.get(key)
  if (seen !== undefined) return seen
  if (pen === undefined && typeof document !== 'undefined') pen = document.createElement('canvas').getContext('2d')
  let w = text.length * 7.2
  if (pen) {
    pen.font = `${font} ${getComputedStyle(document.documentElement).getPropertyValue(`--font-${face}`) || 'sans-serif'}`
    w = pen.measureText(text).width
  }
  // (the letters may still be on their way in: only keep what was measured with them)
  if (typeof document === 'undefined' || document.fonts?.status !== 'loading') known.set(key, w)
  return w
}
