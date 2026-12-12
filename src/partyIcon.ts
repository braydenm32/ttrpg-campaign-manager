import L from 'leaflet'

const ICONS = new Map<string, L.DivIcon>()
/**
 * How the marker looks on a map: a round token with a pennant, unlike every other pin. The same look
 * is the same icon object each time: a new one would make Leaflet let go of a marker being dragged.
 */
export function partyIcon({ active = false, gm = false }: { active?: boolean; gm?: boolean } = {}) {
  const key = `${active}|${gm}`
  let icon = ICONS.get(key)
  if (!icon) {
    icon = L.divIcon({
      className: '',
      html: `<div class="party-marker${active ? ' active' : ''}${gm ? ' hidden-pin' : ''}" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20"><path d="M6 21V3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M7 4h11l-3 4 3 4H7z" fill="currentColor"/></svg></div>`,
      iconSize: [34, 34],
      iconAnchor: [17, 17],
    })
    ICONS.set(key, icon)
  }
  return icon
}
