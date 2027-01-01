import { useEffect, useRef, useState } from 'react'
import { BackupButton } from './BackupReminder'
import { Modal } from './components'
import { db, type World } from './db'
import { toast } from './undo'
import { useDeleteWorld } from './worldDelete'

/**
 * What a book's ⋯ on the front page opens (FIRSTRUN-31): Rename and Back up, each a small box, and
 * Delete, which is World settings' own question with the world's name to type. Fetched on the first
 * press (src/pages/Home.tsx), so the shelf doesn't carry it.
 */
export type BookAct = 'rename' | 'backup' | 'delete'

export default function BookOptions({ world, act, onClose }: { world: World; act: BookAct; onClose: () => void }) {
  if (act === 'rename') return <Rename world={world} onClose={onClose} />
  if (act === 'delete') return <Delete world={world} onClose={onClose} />
  return (
    <Modal title={`Back up “${world.name}”`} onClose={onClose}>
      <p className="muted">One file with every page, map and picture of this world. Keep it somewhere safe, like Google Drive or a USB stick; “Import backup…” brings it back on any device.</p>
      <div className="row wrap">
        <BackupButton worldId={world.id} className="primary" onDone={onClose} />
      </div>
    </Modal>
  )
}

function Rename({ world, onClose }: { world: World; onClose: () => void }) {
  const [name, setName] = useState(world.name)
  const [saving, setSaving] = useState(false)
  const to = name.trim()
  return (
    <Modal title={`Rename “${world.name}”`} onClose={onClose}>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!to || saving) return
          setSaving(true)
          // From what is saved, and Undo only while the name is still the one given here.
          let was = ''
          await db.worlds.where({ id: world.id }).modify((w) => {
            was = w.name
            if (to !== was) Object.assign(w, { name: to, updatedAt: Date.now() })
          })
          onClose()
          if (to !== was)
            toast(`“${was}” is called “${to}” now.`, () =>
              db.worlds.where({ id: world.id }).modify((w) => {
                if (w.name === to) Object.assign(w, { name: was, updatedAt: Date.now() })
              }),
            )
        }}
      >
        <label>
          Name
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} />
        </label>
        <div className="row end">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={!to || saving}>
            Rename
          </button>
        </div>
      </form>
    </Modal>
  )
}

function Delete({ world, onClose }: { world: World; onClose: () => void }) {
  const { go, dialog, recording } = useDeleteWorld(world)
  const asked = useRef(false)
  useEffect(() => {
    if (asked.current) return
    asked.current = true
    if (!recording) void go().finally(onClose)
  }, [go, onClose, recording])
  if (recording)
    return (
      <Modal title={`Delete “${world.name}”?`} onClose={onClose}>
        <p>A recording is still running in this world. Stop it first, then delete the world.</p>
        <div className="row end">
          <button className="primary" autoFocus onClick={onClose}>
            OK
          </button>
        </div>
      </Modal>
    )
  return dialog
}
