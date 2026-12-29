import { useEffect } from 'react'
import L from 'leaflet'
import { useMap } from 'react-leaflet'

/**
 * The names written on a map, for every map screen: put in their place without asking the browser how
 * wide each one is (SPEED-1), and never one on top of another (MAPSBUILD-4, MAPSPLAY-7).
 */

/** What Leaflet keeps to itself on a tooltip, as used here. */
interface Tip {
  options: L.TooltipOptions
  _container: HTMLElement
  _getAnchor: () => L.Point
}
type Placer = (this: Tip, pos: L.Point) => void

const SET = { top: 'name-top', center: 'name-center' } as const
const tip = L.Tooltip.prototype as unknown as { _setPosition: Placer & { quick?: true } }
/*
 * Leaflet puts a name over its pin by asking how wide and tall the name is, one pin at a time, writing to
 * the page in between: the browser works the whole page out again for each, and on a phone a map with 150
 * pins stood still for 12 seconds as it opened. A name that always shows is centred by the style sheet
 * instead (`.name-top`, `.name-center` in src/liveMap.css), so nothing is asked. Names shown on hover are
 * one at a time and keep Leaflet's own way.
 */
if (!tip._setPosition.quick) {
  const leaflets = tip._setPosition
  const quick: Placer & { quick?: true } = function (pos) {
    const way = this.options.direction
    if (!this.options.permanent || (way !== 'top' && way !== 'center')) return leaflets.call(this, pos)
    const box = this._container
    if (!box.classList.contains(SET[way])) box.classList.add(SET[way], `leaflet-tooltip-${way}`)
    L.DomUtil.setPosition(box, pos.add(L.point(this.options.offset as L.PointTuple)).add(this._getAnchor()))
  }
  quick.quick = true
  tip._setPosition = quick
}

/** Clear screen pixels between two names side by side: touching, they read as one word (“QuorlBorrin”). */
const APART = 3
const crosses = (a: DOMRect, b: DOMRect) => a.left < b.right + APART && a.right + APART > b.left && a.top < b.bottom && a.bottom > b.top

/** Which names stay when two would touch: the party, what is picked, tokens (a player's own and whoever's turn it is first), realms, then the rest in the map's own order. */
function rank(el: HTMLElement, icon: Element | undefined) {
  if (el.classList.contains('here')) return 0
  if (icon?.querySelector('.active')) return 1
  if (el.classList.contains('token-label-name')) return el.parentElement!.matches('.first') ? 2 : 3
  if (el.classList.contains('realm-name')) return 4
  return 5
}

/** A token's name that has no room whole is cut to its own token's width only when that leaves this much of it (screen pixels); a stump of two letters says nothing. */
const SHORTEST = 46

/**
 * Names that would sit on top of one another are left out until there's room (zooming in brings them
 * back, and so does pointing at the pin): a heap of labels hides the map itself. Looked at again when the
 * map stops moving and whenever a name on it comes, goes or moves; every name is read first and only
 * then changed, so the browser works the page out once.
 */
export function RoomForNames() {
  const map = useMap()
  useEffect(() => {
    const box = map.getContainer()
    let timer: ReturnType<typeof setTimeout> | undefined
    let frame = 0
    let pointed: Element | null = null
    const tipOf = (icon: Element | null) => {
      const id = icon?.getAttribute('aria-describedby')
      return id ? document.getElementById(id) : null
    }
    const tidy = () => {
      const icons = new Map([...box.querySelectorAll('[aria-describedby]')].map((el) => [el.getAttribute('aria-describedby')!, el]))
      const names = [...box.querySelectorAll<HTMLElement>('.leaflet-tooltip, .token-label-name')]
      // (whole again first, so each is measured as it would be with room)
      names.forEach((el) => el.classList.remove('short'))
      const seen = names.map((el, i) => ({ el, i, rank: rank(el, icons.get(el.id)), r: el.getBoundingClientRect(), own: el.parentElement!.offsetWidth }))
      const kept: DOMRect[] = []
      const free = (r: DOMRect) => !kept.some((k) => crosses(r, k))
      const how = new Map<HTMLElement, 'short' | 'crowded'>()
      for (const { el, r, own } of seen.sort((a, b) => a.rank - b.rank || a.i - b.i)) {
        if (!r.width) continue
        if (free(r)) {
          kept.push(r)
          continue
        }
        if (el.classList.contains('token-label-name') && own >= SHORTEST && own < r.width) {
          const cut = new DOMRect(r.left + (r.width - own) / 2, r.top, own, r.height)
          if (free(cut)) {
            kept.push(cut)
            how.set(el, 'short')
            continue
          }
        }
        how.set(el, 'crowded')
      }
      const up = tipOf(pointed)
      for (const { el } of seen) {
        el.classList.toggle('short', how.get(el) === 'short')
        el.classList.toggle('crowded', how.get(el) === 'crowded' && el !== up)
      }
    }
    const soon = () => {
      clearTimeout(timer)
      timer = setTimeout(tidy, 80)
    }
    frame = requestAnimationFrame(tidy)
    // (a name put down, taken off or moved; the classes changed here aren't heard)
    const watch = new MutationObserver(soon)
    watch.observe(map.getPane('mapPane')!, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['style'] })
    // Once the map has settled into its box.
    const settled = setTimeout(tidy, 400)
    map.on('zoomend moveend resize', soon)
    const over = (e: Event) => {
      const icon = (e.target as Element | null)?.closest?.('.leaflet-marker-icon') ?? null
      if (icon === pointed) return
      pointed = icon
      const name = tipOf(icon)
      if (name?.classList.contains('crowded')) name.classList.remove('crowded')
      soon()
    }
    box.addEventListener('mouseover', over)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      clearTimeout(settled)
      watch.disconnect()
      map.off('zoomend moveend resize', soon)
      box.removeEventListener('mouseover', over)
    }
  }, [map])
  return null
}
