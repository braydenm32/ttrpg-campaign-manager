/**
 * The most dots a canvas may hold here. Safari on an iPhone or iPad allows 16,777,216 (4,096 by 4,096) and
 * says nothing when it is asked for more: everything drawn comes out blank. Elsewhere it is memory that runs
 * short first. An iPad calls itself a Mac, but a Mac has no touch screen.
 */
export function canvasMost(nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> = navigator) {
  const apple = /iPhone|iPad|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1)
  return apple ? 16_777_216 : 40_000_000
}
