import { useState } from 'react'
import { Link } from 'react-router-dom'
import { addBeastKind, BEAST, beastKind } from './beasts'
import type { World } from './db'
import { Help } from './help'
import { Ico } from './icons'
import { PawPrint } from '@phosphor-icons/react'
import { typePath } from './paths'
import { toast } from './undo'

/**
 * The one button that adds the Beast kind of page to a world (src/beasts.ts), with its help tip.
 * Once the world has the kind it is a link to the world's beasts instead (or nothing, with `quiet`).
 */
export function BeastKindButton({ world, quiet }: { world: World; quiet?: boolean }) {
  const [busy, setBusy] = useState(false)
  const kind = beastKind(world)
  if (kind)
    return quiet ? null : (
      <Link className="small" to={typePath(world.id, 'custom', kind.id)}>
        {kind.icon} Your world’s {kind.many.toLowerCase()}
      </Link>
    )
  return (
    <>
      <button
        type="button"
        className="small"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          try {
            const { added, undo } = await addBeastKind(world)
            if (added) toast(`Added ${BEAST.many}: a kind of page with its own sheet, a template and four tables to roll on.`, undo)
          } finally {
            setBusy(false)
          }
        }}
      >
        <Ico as={PawPrint} /> Add {BEAST.many} as a kind of page
      </button>
      <Help topic="beastKind" />
    </>
  )
}
