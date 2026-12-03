import { Link } from 'react-router-dom'
import { Printer } from '@phosphor-icons/react'
import { Ico } from './icons'
import { useViewMode } from './viewMode'

/** Opens the print page for a page or a session. In the player view it opens the player copy, so a GM previewing as a player never prints secrets by surprise. */
export function PrintButton({ to }: { to: string }) {
  const { isGM } = useViewMode()
  return (
    <Link className="button" to={isGM ? to : `${to}?copy=players`} title="Print this, or save it as a PDF">
      <Ico as={Printer} /> Print
    </Link>
  )
}
