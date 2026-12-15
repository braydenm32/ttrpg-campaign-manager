/**
 * The two choices that go for every coat of arms in a world: how they are drawn (the world's, so
 * players see the same) and whether the maker gives a herald's advice (the GM's own). In the maker
 * and in World settings › The world.
 */
import { db, type World } from '../db'
import { LOOKS, LOOK_NAMES, worldLook, type Look } from './look'

function saveLook(world: World, l: Look) {
  void db.worlds.update(world.id, { armsLook: l === 'ink' ? 'ink' : undefined, updatedAt: Date.now() })
}
function saveFree(world: World, on: boolean) {
  void db.worlds.update(world.id, { gmScreen: { pages: [], rolls: [], ...(world.gmScreen ?? {}), armsFree: on || undefined }, updatedAt: Date.now() })
}

export function ArmsSettings({ world }: { world: World }) {
  const look = worldLook(world)
  const free = !!world.gmScreen?.armsFree
  const setFree = (on: boolean) => void (on !== free && saveFree(world, on))
  return (
    <>
      <div className="segmented" role="group" aria-label="How arms are drawn in this world">
        {LOOKS.map((l) => (
          <button key={l} type="button" className={look === l ? 'on' : ''} aria-pressed={look === l} onClick={() => void (l !== look && saveLook(world, l))}>
            {LOOK_NAMES[l]}
          </button>
        ))}
      </div>
      <div className="segmented" role="group" aria-label="The rules of heraldry">
        <button type="button" className={!free ? 'on' : ''} aria-pressed={!free} onClick={() => setFree(false)}>
          Classic rules
        </button>
        <button type="button" className={free ? 'on' : ''} aria-pressed={free} onClick={() => setFree(true)}>
          Anything goes
        </button>
      </div>
    </>
  )
}
