import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Modal } from '../components'
import { db } from '../db'
import { Help } from '../help'
import { worldPath } from '../paths'
import { toast } from '../undo'
import { errorText } from '../errorWords'
import { intoView } from '../intoView'
import { KITS, type KitKey } from './kits'
import { openKitCard } from './cardOpen'
import { loadKitWorld } from '../example/load'

/** “Start from a kit”'s chooser (src/kit/StartKit.tsx opens it): the three kits that come with the app and a kit file. */
export default function KitChooser({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState<{ key: string; words: string }>()
  const [problem, setProblem] = useState('')
  const start = async (key: KitKey) => {
    setProblem('')
    setBusy({ key, words: 'Fetching its pages…' })
    try {
      const { kitContent } = await import('./content')
      const id = await loadKitWorld(kitContent(key), (words) => setBusy({ key, words }))
      openKitCard(id)
      navigate(worldPath(id))
    } catch (err) {
      setProblem(errorText('Couldn’t make the world from that starter world. Try again in a minute.', err))
      setBusy(undefined)
    }
  }
  const fromFile = async (file: File) => {
    setProblem('')
    setBusy({ key: 'file', words: 'Reading the file…' })
    try {
      const { importWorld } = await import('../backup')
      const made = await importWorld(file, undefined, { kit: true })
      if (!made) return setBusy(undefined)
      openKitCard(made.id)
      // “Make it yours” opens over the new Desk and says it is ready to run; a note along the bottom would lie on the card's buttons (FIRSTRUN-23).
      if (!(await db.worlds.get(made.id))?.gmScreen?.kit?.names.length) toast(`Started “${made.name}” from the starter world file. Everything in it is GM only.`)
      navigate(worldPath(made.id))
    } catch (err) {
      setProblem(`Couldn’t start a world from that file. ${errorText('Pick a file saved with “Save as a starter world” (it ends in .warded-kit.json).', err)}`)
      setBusy(undefined)
    }
  }
  return (
    <Modal title="Starter worlds" onClose={() => !busy && onClose()}>
      <div className="kit-chooser">
        <p className="muted">
          A small world ready to run on the first night: a place, a handful of people, a hook and session #1 with its scenes, clues and a fight. Pick one, then make its names your own. <Help topic="startKit" />
        </p>
        <ul className="kit-choices">
          {KITS.map((k) => (
            <li key={k.key}>
              <button className="kit-choice" disabled={!!busy} aria-busy={busy?.key === k.key} onClick={() => void start(k.key)}>
                <b>{k.name}</b>
                <span>{k.line}</span>
                <small className="muted" role={busy?.key === k.key ? 'status' : undefined}>
                  {busy?.key === k.key ? busy.words : `In it: ${k.holds}.`}
                </small>
              </button>
            </li>
          ))}
          {/* The fourth: a world saved with “Save as a starter world” (FIRSTRUN-23: two columns, so it fills the corner). */}
          <li>
            <label className={`button kit-choice kit-file${busy ? ' disabled' : ''}`}>
              <b>A starter world file…</b>
              <span>One you or a friend saved with “Save as a starter world”.</span>
              {busy?.key === 'file' && (
                <small className="muted" role="status">
                  {busy.words}
                </small>
              )}
              <input
                type="file"
                accept="application/json,.json"
                className="sr-only"
                disabled={!!busy}
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f) void fromFile(f)
                }}
              />
            </label>
          </li>
        </ul>
        {problem && (
          <p className="error" role="alert" ref={intoView}>
            {problem}
          </p>
        )}
      </div>
    </Modal>
  )
}
