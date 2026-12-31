import { lazy, Suspense, useState } from 'react'
import { createPortal } from 'react-dom'
import { FileArrowUp } from '@phosphor-icons/react'
import { importsNamed } from '../appKind'
import type { Entity } from '../db'
import { Ico } from '../icons'

// The importer itself (the readers for every kind of sheet) is fetched when the button is pressed.
const ImportSheet = lazy(() => import('./ImportSheet').then((m) => ({ default: m.ImportSheet })))

/** The button that opens “Import character sheet” (src/sheets/ImportSheet.tsx). */
export function ImportSheetButton({
  worldId,
  system,
  into,
  className,
  label = 'Import character sheet',
}: {
  worldId: string
  system: string
  into?: Entity
  className?: string
  label?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        className={className}
        onClick={() => setOpen(true)}
        title={importsNamed('Bring in a character from D&D Beyond, Hero Lab, Foundry VTT, Pathbuilder, Fantasy Grounds, a PDF or any sheet’s text')}
      >
        <Ico as={FileArrowUp} /> {label}
      </button>
      {open && createPortal(
        <Suspense fallback={null}>
          <ImportSheet worldId={worldId} system={system} into={into} onClose={() => setOpen(false)} />
        </Suspense>,
        document.body,
      )}
    </>
  )
}
