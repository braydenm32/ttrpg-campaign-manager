import { useId } from 'react'
import gold from './assets/logo.svg'

/*
 * The logo, the Warded Compass: a band of twelve runes round a needle star. The only place that draws it
 * inside the app. Its colours are the look's (src/looks.css): --logo-band and --logo-needle on a page, and
 * --chrome-logo-band and --chrome-logo-needle on the menu bar, which can be dark in a pale look. Candlelit
 * wears the gold picture instead, as it always has (--logo-gold there turns it on). On a world's book it
 * is stamped in gold whatever the look: the cloth is the world's own colour, which no look knows.
 */

// The runes are cut out of the band and the needle has a hole at its middle, so whatever is behind shows through.
const RUNES =
  'M299 77.1L292.8 100.2M298 80.5L309.4 79.9M296.2 87.5L307.5 86.8M386.1 125.9L369.1 142.9M380.1 131.9L380.1 120M380.1 131.9L392 131.9M432.4 203.8L409.3 210M432.4 203.8L429.4 215.7M429.4 215.7L420.9 206.9M420.9 206.9L412.1 220.4M435.6 296.7L408.6 304.3M431.8 310.6L412.4 290.4M386.1 386.1L369.1 369.1M386.1 375.9L386.1 386.1M375.9 386.1L386.1 386.1M303.6 433.7L293.3 427.8L299.3 417.5L309.5 423.4L303.6 433.7M305.5 408.3L299.3 417.5L289.3 412.7M213 434.9L219.2 411.8M214.6 429.1L205.7 420.5L217.7 417.5M129.3 389.5L146.3 372.5M131.9 386.9L121.7 381.8M136.9 381.8L126.8 376.8M78.3 303.6L101.5 297.4M86.4 301.4L80.5 311.7M86.4 301.4L76.1 295.5M77.1 213L100.2 219.2M77.1 213L85.7 204.2M85.7 204.2L88.7 216.1M88.7 216.1L103 208.8M120.8 131L148 137.8M131 120.8L137.8 148M208.4 78.3L214.6 101.5M203.3 87.1L208.4 78.3M217.2 83.4L208.4 78.3'
const NEEDLE =
  'M256 128L276 236L384 256L276 276L256 384L236 276L128 256L236 236ZM267 256a11 11 0 1 0-22 0a11 11 0 1 0 22 0ZM210.7 301.3L234.6 290.4L232.6 279.4L221.6 277.4ZM301.3 301.3L290.4 277.4L279.4 279.4L277.4 290.4ZM301.3 210.7L277.4 221.6L279.4 232.6L290.4 234.6ZM210.7 210.7L221.6 234.6L232.6 232.6L234.6 221.6Z'

/** The logo as decoration: it says nothing to a screen reader, because the name always stands beside it. `on` is what it is drawn on. */
export function Logo({ className = '', on = 'page' }: { className?: string; on?: 'page' | 'bar' | 'book' }) {
  const id = `runes-${useId().replace(/\W/g, '')}`
  return (
    <span className={`logo on-${on} ${className}`} aria-hidden="true">
      <img className="logo-gold" src={gold} alt="" />
      {on !== 'book' && (
        <svg className="logo-ink" viewBox="54 54 404 404">
          <mask id={id} maskUnits="userSpaceOnUse" x="54" y="54" width="404" height="404">
            <circle cx="256" cy="256" r="172" fill="none" stroke="#fff" strokeWidth="40" />
            <path d={RUNES} fill="none" stroke="#000" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
          </mask>
          <g className="logo-band">
            <circle cx="256" cy="256" r="172" strokeWidth="40" mask={`url(#${id})`} />
            <circle cx="256" cy="256" r="196" strokeWidth="3" />
            <circle cx="256" cy="256" r="148" strokeWidth="3" />
          </g>
          <path className="logo-needle" d={NEEDLE} fillRule="evenodd" />
        </svg>
      )}
    </span>
  )
}
