import { useState } from 'react'
import { Ico } from '../icons'
import { DownloadSimple } from '@phosphor-icons/react'
import { useWords } from '../building'
import type { World } from '../db'
import { Help } from '../help'
import { formatBytes } from '../hooks'
import { inApp } from '../saveFile'
import { toast } from '../undo'
import type { OneFile } from './oneFile'
import { ReadyToPublish } from '../readyToPublish'
import { StartHere } from '../startHere'
import { HiddenCampaignShown } from '../campaignReveal'
import { ownWords } from '../errorWords'

const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`

/**
 * World settings › Data and backups: “The world as one web page”. Saves the world as a single
 * .html file anyone can open (src/export/oneFile.ts): the public copy by default, or the owner's
 * own copy with everything in it. The code that makes the file is only loaded when the button is pressed.
 */
export function OneFilePanel({ world }: { world: World }) {
  const words = useWords()
  const [whole, setWhole] = useState(false)
  const [pictures, setPictures] = useState(true)
  const [busy, setBusy] = useState<string>()
  const [made, setMade] = useState<OneFile>()
  const [error, setError] = useState('')
  const hidden = words.hidden.toLowerCase() === 'gm only' ? 'GM-only' : 'private'
  const run = async () => {
    setError('')
    setMade(undefined)
    setBusy('Getting ready…')
    try {
      const { saveOneFile } = await import('./oneFile')
      const file = await saveOneFile(world.id, { whole, pictures, onProgress: setBusy })
      setMade(file)
      // The desktop or phone app asked where to save it (and the GM may have closed that without saving).
      if (file.saved) toast(inApp() ? `Saved “${file.name}”.` : `Saved “${file.name}”. Look in your Downloads (or Files) folder.`)
    } catch (e) {
      console.warn('The web page file failed', e)
      setError(ownWords(e) ? e.message : 'The file couldn’t be made. Nothing was changed: try again, and untick the pictures if it is a big world.')
    } finally {
      setBusy(undefined)
    }
  }
  const left = made?.left
  const leftOut = left ? [left.pages && many(left.pages, 'page'), left.maps && many(left.maps, 'map'), left.pins && many(left.pins, 'map pin'), left.sessions && many(left.sessions, 'session')].filter(Boolean) : []
  return (
    <section id="settings-one-file" className="one-file">
      <h2>
        The world as one web page <Help topic="oneFile" />
      </h2>
      <p className="muted">
        One file that opens in any browser, on any device, with no account and no internet: every page with its links, a list for each kind of page, the timeline, the maps with their pins, layers and past, your stories, and a search box. Email it, keep it on a memory stick, or put it on any
        website.
      </p>
      {words.building && <ReadyToPublish world={world} anchor />}
      <StartHere world={world} />
      <div className="one-file-which" role="radiogroup" aria-label="Which copy">
        <label className="check">
          <input type="radio" name="one-file-copy" checked={!whole} disabled={!!busy} onChange={() => setWhole(false)} />
          <span>
            {words.building ? 'Public copy' : 'Players’ copy'}
            <br />
            <span className="muted small">
              Only what is {words.building ? 'Public' : 'shown to players'}: {hidden} pages, {words.building ? 'private notes' : 'GM notes'} and hidden passages are left out, exactly as the wiki link leaves them out. Safe to pass on.
            </span>
          </span>
        </label>
        <label className="check">
          <input type="radio" name="one-file-copy" checked={whole} disabled={!!busy} onChange={() => setWhole(true)} />
          <span>
            Everything
            <br />
            <span className="muted small">Your own copy to read anywhere: {hidden} pages, notes and passages are in it, each one marked. Keep it to yourself.</span>
          </span>
        </label>
      </div>
      <label className="check">
        <input type="checkbox" checked={pictures} disabled={!!busy} onChange={(e) => setPictures(e.target.checked)} />
        <span>
          Include pictures and map pictures
          <br />
          <span className="muted small">They’re made smaller so the file stays easy to send. Without them the file is tiny and maps show only their pins.</span>
        </span>
      </label>
      {!whole && <HiddenCampaignShown worldId={world.id} where="this copy" />}
      <button className="primary" disabled={!!busy} onClick={run}>
        {busy ?? (
          <>
            <Ico as={DownloadSimple} /> Save as one file
          </>
        )}
      </button>
      {error && <p className="error small" role="alert">{error}</p>}
      {made && (
        <p role="status" className="one-file-done">
          Saved <b>{made.name}</b> ({formatBytes(made.file.size)}): {many(made.counts.pages, 'page')}, {many(made.counts.maps, 'map')}
          {made.counts.sessions ? `, ${many(made.counts.sessions, 'session')}` : ''} and {many(made.counts.pictures, 'picture')}.
          {made.whole
            ? ` This is your own copy with everything in it: don’t pass it on.`
            : leftOut.length
              ? ` Left out because ${words.building ? 'they’re Private' : 'players can’t see them'}: ${leftOut.join(', ')}.`
              : ` Nothing was left out: everything in this world is ${words.building ? 'Public' : 'shown to players'}.`}
        </p>
      )}
    </section>
  )
}
