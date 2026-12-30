import { Polyline } from 'react-leaflet'

/**
 * A line the GM is drawing or measuring on a map: a dark line under the bright one, so it shows on a pale
 * map as well as a dark one (white alone was lost on parchment). Colours are the look's own variables
 * (src/looks.css): Leaflet draws lines as SVG, which reads them.
 */
export function MarkLine({ positions, colour = 'var(--on-picture)', weight = 3, dash, className }: { positions: [number, number][]; colour?: string; weight?: number; dash?: string; className?: string }) {
  return (
    <>
      <Polyline positions={positions} interactive={false} pathOptions={{ color: 'var(--pick-edge)', weight: weight + 2, opacity: 0.6, dashArray: dash, className: 'mark-under' }} />
      <Polyline positions={positions} interactive={false} pathOptions={{ color: colour, weight, dashArray: dash, className }} />
    </>
  )
}
