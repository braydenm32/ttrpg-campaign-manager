import { Link } from 'react-router-dom'
import { Printer } from '@phosphor-icons/react'
import { Ico } from './icons'
import { useViewMode } from './viewMode'
import { canPrint, PRINT_ELSEWHERE } from './appKind'

/** Opens the print page for a page or a session. In the player view it opens the player copy, so a GM previewing as a player never prints secrets by surprise. */
export function PrintButton({ to }: { to: string }) {
  const { isGM } = useViewMode()
  if (!canPrint()) return <PrintElsewhere short />
  return (
    <Link className="button" to={isGM ? to : `${to}?copy=players`} title="Print this, or save it as a PDF">
      <Ico as={Printer} /> Print
    </Link>
  )
}

/** Where a phone's or tablet's app would have Print (its web view has none, LAUNCH-7): where to print instead. `short`: beside other buttons. */
export function PrintElsewhere({ short }: { short?: boolean }) {
  return (
    <span className="muted small print-elsewhere">
      <Ico as={Printer} /> {short ? 'To print, use a computer or wardedatlas.com.' : PRINT_ELSEWHERE}
    </span>
  )
}
