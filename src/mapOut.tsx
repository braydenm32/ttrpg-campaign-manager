import { Link } from 'react-router-dom'
import { DownloadSimple, Eye, Lock, Printer } from '@phosphor-icons/react'
import { canPrint } from './appKind'
import { useMenu, Modal } from './components'
import type { WorldMap } from './db'
import { Help } from './help'
import { Ico } from './icons'
import { worldPath } from './paths'
import { PrintElsewhere } from './printButton'

/**
 * The GM's way out of a map (the owner's question 29): Print and Export are one menu, each keeping its
 * two copies, Players' and Yours. On a laptop it hangs from its button in the toolbar; on a phone the
 * same lines are a box, opened from All tools.
 */

/** What it is called: a phone's app can only export (its web view can't print). */
export const mapOutName = () => (canPrint() ? 'Export or print' : 'Export')

interface MapOut {
  map: WorldMap
  building: boolean
  /** The fog of war is on. */
  fog: boolean
  /** The day the map is showing, for the address of the printed copy, and in words. */
  day?: { at: string; words: string }
  /** The pictures over the map that are hidden now, for the address of your own printed copy (`hide=`). */
  hide?: string
  /** Opens the Export box (src/ExportMap.tsx). */
  onExport: () => void
}

/** The lines: the two printed copies, then Export. */
function Ways({ map, building, fog, day, hide, onExport, onPick, menu }: MapOut & { onPick: () => void; menu?: boolean }) {
  const print = `${worldPath(map.worldId)}/print/m/${map.id}`
  const mine = [day && `at=${day.at}`, hide !== undefined && `hide=${encodeURIComponent(hide)}`].filter(Boolean).join('&')
  const role = menu ? 'menuitem' : undefined
  return (
    <>
      {canPrint() ? (
        <>
          <p className="small map-out-head">
            <Ico as={Printer} /> Print, or save as a PDF <Help topic="printMap" />
          </p>
          {day && <p className="small muted map-out-head">As the map stood on {day.words}.</p>}
          <Link role={role} className="button" to={`${print}?copy=players${day ? `&at=${day.at}` : ''}`} onClick={onPick}>
            <Ico as={Eye} />
            <span>
              {building ? 'Public copy' : 'Players’ copy'}
              <small className="muted">
                What {building ? 'readers' : 'players'} may see: {fog ? 'the fog stays on, and ' : ''}
                {building ? 'private' : 'GM-only'} pins and pieces are left out.
              </small>
            </span>
          </Link>
          <Link role={role} className="button" to={`${print}${mine ? `?${mine}` : ''}`} onClick={onPick}>
            <Ico as={Lock} />
            <span>
              Your copy
              <small className="muted">Your own picture, with the secrets{map.numbers ? ', every numbered pin and the whole key' : ''}. Not for handing out.</small>
            </span>
          </Link>
          <hr />
        </>
      ) : (
        <PrintElsewhere />
      )}
      <button
        type="button"
        role={role}
        onClick={() => {
          onPick()
          onExport()
        }}
      >
        <Ico as={DownloadSimple} />
        <span>
          Export a file…
          <small className="muted">{map.drawing?.scene === 'battle' ? 'A picture, or a virtual tabletop file with the walls and doors.' : 'A picture of the map.'}</small>
        </span>
      </button>
    </>
  )
}

export function MapOutMenu(props: MapOut) {
  const menu = useMenu()
  return (
    <span className="menu-wrap map-out" {...menu.wrapProps}>
      <button type="button" {...menu.buttonProps} title={canPrint() ? 'Print this map, save it as a PDF, or download it as a file' : 'Download this map as a file'}>
        <Ico as={DownloadSimple} /> {mapOutName()} ▾
      </button>
      {menu.open && (
        <span className="menu map-out-menu" {...menu.menuProps}>
          <Ways {...props} menu onPick={() => menu.setOpen(false)} />
        </span>
      )}
    </span>
  )
}

export function MapOutBox({ onClose, ...props }: MapOut & { onClose: () => void }) {
  return (
    <Modal title={mapOutName()} onClose={onClose}>
      <div className="print-choice">
        <Ways {...props} onPick={onClose} />
      </div>
    </Modal>
  )
}
