import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { World } from './db'
import { addFamilyKind, FAMILY, familyKind } from './families'
import { Help } from './help'
import { Ico } from './icons'
import { ShieldChevron } from '@phosphor-icons/react'
import { typePath } from './paths'
import { toast } from './undo'

/**
 * The one button that adds the Family kind of page to a world (src/families.ts), with its help tip.
 * Once the world has the kind it is a link to the world's families instead (or nothing, with `quiet`).
 */
export function FamilyKindButton({ world, quiet }: { world: World; quiet?: boolean }) {
  const [busy, setBusy] = useState(false)
  const kind = familyKind(world)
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
            const { added, undo } = await addFamilyKind(world)
            if (added) toast(`Added ${FAMILY.many}: a kind of page with its own sheet and a template. A family’s page can have a coat of arms.`, undo)
          } finally {
            setBusy(false)
          }
        }}
      >
        <Ico as={ShieldChevron} /> Add {FAMILY.many} as a kind of page
      </button>
      <Help topic="familyKind" />
    </>
  )
}
