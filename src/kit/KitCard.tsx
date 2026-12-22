import { lazy, Suspense, useState } from 'react'
import { db, type World } from '../db'
import { Help } from '../help'
import { toast } from '../undo'
import { useViewMode } from '../viewMode'
import { closeKitCard as close, kitCardOpen as isOpen } from './cardOpen'

/** The card itself, its names' sums and the renaming (src/kit/KitModal.tsx): loaded when it opens. */
const KitModal = lazy(() => import('./KitModal'))

/**
 * A kit world's “Make it yours” (the owner's 22b and 24c): on the Desk while the world has a kit's
 * names waiting (`gmScreen.kit`), as the card itself when just made, else one line to open it or put
 * it away for good. Nothing for players.
 */
export function KitCard({ world }: { world: World }) {
  const kit = world.gmScreen?.kit
  const { isGM } = useViewMode()
  const [open, setOpen] = useState(() => isOpen(world.id))
  if (!kit?.names.length || !isGM || world.shared) return null
  const putAway = async () => {
    const was = kit
    await db.worlds.where({ id: world.id }).modify((w) => {
      w.gmScreen = { pages: [], rolls: [], ...w.gmScreen, kit: undefined }
    })
    close(world.id)
    toast('Put “Make it yours” away. The names stay as they are.', () =>
      db.worlds.where({ id: world.id }).modify((w) => {
        w.gmScreen = { pages: [], rolls: [], ...w.gmScreen, kit: was }
      }),
    )
  }
  return (
    <>
      <section className="card kit-desk-line">
        <p>
          <b>Make it yours.</b> <span className="muted">Change this starter world’s names, add your party and set the play date, all in one go.</span> <Help topic="kitCard" />
        </p>
        <div className="row wrap">
          <button className="primary small" onClick={() => setOpen(true)}>
            Make it yours
          </button>
          <button className="small" onClick={() => void putAway()}>
            Put it away
          </button>
        </div>
      </section>
      {open && (
        <Suspense fallback={null}>
          <KitModal
            world={world}
            onClose={() => {
              close(world.id)
              setOpen(false)
            }}
          />
        </Suspense>
      )}
    </>
  )
}
