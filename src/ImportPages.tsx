import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { markImported } from './importedMark'
import { kindLabel, lowerKind, type EntityType } from './db'
import { Help } from './help'
import { useWords } from './building'
import { applyImport, exportMarkdown, planImport, planNotesUpdate, readFiles, updateFromNotes, type ImportPlan, type ImportSource, type NotesUpdate } from './importers'
import { canUndoImport, nMaps, nPages, rememberImport, takeImportBack, useLastImport, type ImportMade } from './lastImport'
import { newPagesPath } from './paths'
import { Ico } from './icons'
import { ArrowCounterClockwise, ArrowsClockwise, DownloadSimple, Export, Folder, Lock, NotePencil, Shield, UploadSimple } from '@phosphor-icons/react'
import { ImportSheetButton } from './sheets/ImportSheetButton'
import { ImportNotesButton } from './notes/ImportNotes'
import { alsoOnNextNote, outOfRoom, toast } from './undo'
import { inApp } from './saveFile'
import { importsNamed } from './appKind'
import { ZipError } from './zipSafe'
import { ownWords } from './errorWords'
import { heldNote } from './heldPictures'

const SOURCES: { id: ImportSource; label: string; hint: string; accept: string; folder?: boolean }[] = [
  { id: 'markdown', label: 'Obsidian or Markdown', hint: 'Pick your vault folder, a .zip of it, or some .md files.', accept: '.md,.markdown,.zip', folder: true },
  { id: 'kanka', label: 'Kanka', hint: 'In Kanka: Campaign, Export. Pick the .zip it emails you.', accept: '.zip,.json' },
  { id: 'worldanvil', label: 'World Anvil', hint: 'In World Anvil: World, Export (needs a Guild plan). Pick the .zip.', accept: '.zip,.json' },
  {
    id: 'foundry',
    label: 'Foundry VTT',
    hint: 'Pick your world’s folder (Foundry’s Data folder › worlds), a .zip of it, or files saved with “Export Data”. Journals, scenes with their notes, actors and roll tables.',
    accept: '.zip,.json,.db,.ldb,.log',
    folder: true,
  },
]

/** Why a file couldn't be read: the app's own words, never the computer's (WORDS-8; those go to the console). */
const cantRead = (e: unknown) => (ownWords(e) ? e.message : 'That file couldn’t be read. Nothing was added. Check it’s the whole export, not a part of it, and try again.')

/**
 * World settings: bring pages in from other tools, or take them out as Markdown. `compact` is the
 * same importer without its heading, character sheets or export, for a new world's Getting started.
 */
export function ImportPages({ worldId, system, compact }: { worldId: string; system: string; compact?: boolean }) {
  const words = useWords()
  const [plan, setPlan] = useState<ImportPlan>()
  // The files read, and from where, so pictures picked afterwards (a Foundry scene's) join them.
  const [picked, setPicked] = useState<{ source: ImportSource; files: Map<string, Blob> }>()
  const [busy, setBusy] = useState('')
  const [done, setDone] = useState('')
  // Set while what the line says was added can still be looked at or taken back.
  const [added, setAdded] = useState(false)
  const last = useLastImport(worldId)
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [skipExisting, setSkipExisting] = useState(true)

  const read = async (source: ImportSource, list: FileList | null) => {
    if (!list?.length) return
    setBusy('Reading files…')
    setError('')
    setDone('')
    setAdded(false)
    try {
      const files = await readFiles([...list])
      const p = await planImport(source, files)
      setPicked({ source, files })
      if (!p.pages.length && !p.maps?.length) setError(`Couldn’t find any pages in those files. Check you picked the ${SOURCES.find((s) => s.id === source)!.label} export.`)
      else setPlan(p)
    } catch (e) {
      console.warn('Reading the import:', e instanceof ZipError ? e.reason : e)
      setError(cantRead(e))
    } finally {
      setBusy('')
    }
  }

  const counts = plan
    ? (Object.entries(
        plan.pages.reduce<Record<string, number>>((n, p) => ({ ...n, [p.type]: (n[p.type] ?? 0) + 1 }), {}),
      ) as [EntityType, number][])
    : []

  return (
    <section className={compact ? 'import-compact' : undefined}>
      {!compact && (
        <h2>
          Import pages <Help topic="importPages" />
        </h2>
      )}
      {!plan ? (
        <div className="import-sources">
          {SOURCES.map((s) => (
            <div key={s.id} className="row wrap">
              <label className="button">
                <Ico as={UploadSimple} /> {s.label}
                <input type="file" className="sr-only" multiple accept={s.accept} onChange={(e) => (read(s.id, e.target.files), (e.target.value = ''))} />
              </label>
              {s.folder && (
                <label className="button">
                  <Ico as={Folder} /> Pick a folder
                  <input
                    type="file"
                    className="sr-only"
                    multiple
                    // Folder picking: supported by every current browser, though not in React's types.
                    {...({ webkitdirectory: '' } as object)}
                    onChange={(e) => (read(s.id, e.target.files), (e.target.value = ''))}
                  />
                </label>
              )}
              <span className="muted small">{s.hint}</span>
            </div>
          ))}
          {compact && (
            <div className="row wrap">
              <ImportNotesButton worldId={worldId} label="Hand-written notes" />
              <span className="muted small">Photos of your notebook, or typed notes. Claude turns them into pages.</span>
            </div>
          )}
        </div>
      ) : (
        <div className="card">
          <p>
            Found <strong>{plan.pages.length}</strong> page{plan.pages.length === 1 ? '' : 's'} from {plan.source}
            {counts.length > 0 && `: ${counts.map(([t, n]) => `${n} ${lowerKind(n === 1 ? kindLabel(t, worldId).one : kindLabel(t, worldId).many)}`).join(', ')}`}.
            {plan.skipped > 0 && <span className="muted"> {plan.skipped === 1 ? '1 other file was' : `${plan.skipped} other files were`} skipped.</span>}
          </p>
          {!!plan.maps?.length && <ImportedMaps plan={plan} onPictures={async (list) => {
            if (!picked || !list?.length) return
            setBusy('Reading pictures…')
            try {
              const files = new Map([...picked.files, ...(await readFiles([...list]))])
              setPicked({ ...picked, files })
              setPlan(await planImport(picked.source, files))
            } catch (e) {
              console.warn('Reading the pictures:', e)
              setError(cantRead(e))
            } finally {
              setBusy('')
            }
          }} />}
          <p className="muted small">Everything comes in <Ico as={Lock} /> {words.hidden}. The type of each page is a guess; change any page’s type when you edit it.</p>
          <label className="inline-check import-skip small">
            <input type="checkbox" checked={skipExisting} onChange={(e) => setSkipExisting(e.target.checked)} />
            Skip pages with the same name as one already in this world
          </label>
          <div className="row">
            <button
              className="primary"
              disabled={!!busy}
              onClick={async () => {
                setBusy('Importing…')
                try {
                  const counts: { maps: number; pictures?: number; made?: ImportMade } = { maps: 0 }
                  const n = await applyImport(worldId, plan, skipExisting, counts)
                  // Getting started's first step ticks on a real import.
                  if (n > 0 || counts.maps > 0) markImported(worldId)
                  const maps = counts.maps
                  if (!n && !maps) {
                    // Every page was skipped for its name: said, rather than “Added 0 pages”.
                    const none = 'Nothing was added: this world already has a page of each of those names.'
                    setDone(none)
                    if (compact) toast(none)
                    return setPlan(undefined)
                  }
                  if (counts.made) rememberImport(worldId, counts.made)
                  setAdded(true)
                  const here = plan.pages.length - n
                  setDone(`✓ Added ${nPages(n)}${maps ? ` and ${nMaps(maps)} (in Atlas › Maps)` : ''}.${here > 0 ? ` ${here} ${here === 1 ? 'was' : 'were'} left out, because this world has a page of that name.` : ''}${heldNote(counts.pictures ?? 0)}`)
                  // In Getting started the importer may be folded away afterwards, so say it where it stays on screen too.
                  if (compact) {
                    const said = `Added ${nPages(n)}. ${n === 1 ? 'It’s' : 'They’re'} ${words.hidden} until you ${words.building ? 'make' : 'reveal'} ${n === 1 ? 'it' : 'them'}${words.building ? ' Public' : ''}.`
                    if (n > 0) alsoOnNextNote({ label: 'See them', run: async () => void navigate(newPagesPath(worldId)) }, said)
                    toast(said, async () => {
                      const back = await takeImportBack(worldId)
                      setAdded(false)
                      setDone(back)
                    })
                  }
                  setPlan(undefined)
                } catch (e) {
                  console.warn('Import failed', e)
                  setError(
                    outOfRoom(e)
                      ? 'Not enough room on this device for these pages and their pictures, so nothing was added. Free some space (old recordings, big files, or Recently deleted in World settings › Data and backups), then try again.'
                      : `Couldn’t add the pages, so nothing was added. ${ownWords(e) ? e.message : 'Try again.'}`,
                  )
                } finally {
                  setBusy('')
                }
              }}
            >
              Import {plan.pages.length} page{plan.pages.length === 1 ? '' : 's'}
              {plan.maps?.some((m) => m.image) ? ` and ${plan.maps.filter((m) => m.image).length} map${plan.maps.filter((m) => m.image).length === 1 ? '' : 's'}` : ''}
            </button>
            <button onClick={() => (setPlan(undefined), setPicked(undefined))}>Cancel</button>
          </div>
        </div>
      )}
      {busy && <p className="muted small">{busy}</p>}
      {done && (
        <p className="small import-done" role="status">
          {done}{' '}
          {added && !!last && canUndoImport(last) && (
            <span className="row wrap import-after">
              {last.pages.length > 0 && (
                <Link className="button small" to={newPagesPath(worldId)}>
                  See {last.pages.length === 1 ? 'it' : 'them'}
                </Link>
              )}
              <button
                type="button"
                className="small"
                onClick={async () => {
                  const said = await takeImportBack(worldId)
                  setAdded(false)
                  setDone(said)
                }}
              >
                <Ico as={ArrowCounterClockwise} /> Undo the import
              </button>
            </span>
          )}
        </p>
      )}
      {error && <p className="error small" role="alert">{error}</p>}
      {!compact && (
        <>
      <UpdateFromNotes worldId={worldId} />
      <h3 className="data-heading">
        <Ico as={NotePencil} /> Hand-written notes <Help topic="importNotes" />
      </h3>
      <div className="row wrap">
        <ImportNotesButton worldId={worldId} />
        <span className="muted small">Photos or scans of your notebook, or notes you typed. Claude turns them into pages for you to look over.</span>
      </div>
      <h3 className="data-heading">
        <Ico as={Shield} /> Character sheets <Help topic="importSheet" />
      </h3>
      <div className="row wrap">
        <ImportSheetButton worldId={worldId} system={system} />
        <span className="muted small">{importsNamed('From D&D Beyond, Foundry VTT, Pathbuilder, a fillable PDF, or any sheet’s text.')}</span>
      </div>
      <h3 className="data-heading">
        <Ico as={Export} /> Export as Markdown <Help topic="exportMarkdown" />
      </h3>
      <button onClick={async () => (await exportMarkdown(worldId)) && toast(inApp() ? 'Pages saved as Markdown.' : 'Pages saved as Markdown. Look in your Downloads (or Files) folder.')}>
        <Ico as={DownloadSimple} /> Download pages as Markdown (.zip)
      </button>
        </>
      )}
    </section>
  )
}

/**
 * "Update from Obsidian": pick the vault again. Pages whose note changed are refreshed if nobody edited
 * them here; pages edited here are listed, to replace only if ticked; new notes come in GM only.
 * Picking a folder needs a computer (an iPhone can pick a .zip of the vault).
 */
function UpdateFromNotes({ worldId }: { worldId: string }) {
  const words = useWords()
  const [u, setU] = useState<NotesUpdate>()
  const [replace, setReplace] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState('')
  const [said, setSaid] = useState('')
  // New pages came in with the update: they can be seen together, as after an import.
  const [fresh, setFresh] = useState(false)
  const [error, setError] = useState('')
  const read = async (list: FileList | null) => {
    if (!list?.length) return
    setBusy('Reading your notes…')
    setError('')
    setSaid('')
    try {
      const plan = await planImport('markdown', await readFiles([...list]))
      if (!plan.pages.length) setError('Couldn’t find any notes there. Pick your vault folder, or a .zip of it.')
      else {
        setU(await planNotesUpdate(worldId, plan))
        setReplace(new Set())
      }
    } catch (e) {
      console.warn('Reading the update:', e instanceof ZipError ? e.reason : e)
      setError(cantRead(e))
    } finally {
      setBusy('')
    }
  }
  const picker = (folder: boolean) => (
    <input
      type="file"
      className="sr-only"
      multiple
      accept={folder ? undefined : '.md,.markdown,.zip'}
      {...(folder ? ({ webkitdirectory: '' } as object) : {})}
      onChange={(e) => (read(e.target.files), (e.target.value = ''))}
    />
  )
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
  const go = async () => {
    if (!u) return
    setBusy('Updating…')
    try {
      const { updated, added, made } = await updateFromNotes(worldId, u, replace)
      if (added && made) rememberImport(worldId, made)
      setFresh(!!added)
      setSaid(`✓ ${plural(updated, 'page')} updated, ${plural(added, 'new page')} added (${words.hidden}).`)
      setU(undefined)
    } catch (e) {
      console.warn('Updating from notes failed', e)
      setError(outOfRoom(e) ? 'Not enough room on this device for the update, so nothing was changed. Free some space, then try again.' : `Couldn’t update, so nothing was changed. ${ownWords(e) ? e.message : 'Try again.'}`)
    } finally {
      setBusy('')
    }
  }
  return (
    <div className="notes-update" id="settings-update-notes">
      <h3 className="data-heading">
        <Ico as={ArrowsClockwise} /> Update from Obsidian <Help topic="updateFromNotes" />
      </h3>
      {!u ? (
        <div className="row wrap">
          <label className="button">
            <Ico as={Folder} /> Pick the vault again
            {picker(true)}
          </label>
          <label className="button">
            .zip or notes
            {picker(false)}
          </label>
          <span className="muted small">Changed notes refresh their pages; new notes come in {words.hidden}. Nothing is deleted.</span>
        </div>
      ) : (
        <div className="card">
          <p>
            {u.refresh.length || u.added.length || u.ask.length ? (
              <>
                {plural(u.refresh.length, 'page')} to update from changed notes, {plural(u.added.length, 'new note')} to add
                {u.same > 0 && <span className="muted">, {u.same} unchanged</span>}.
              </>
            ) : (
              'Nothing has changed since the last import.'
            )}
          </p>
          {u.refresh.length > 0 && <p className="small muted">Updating: {u.refresh.slice(0, 8).map((r) => r.name).join(', ')}{u.refresh.length > 8 ? ` and ${u.refresh.length - 8} more` : ''}.</p>}
          {u.ask.length > 0 && (
            <fieldset className="notes-ask">
              <legend className="small">
                Changed here too, or not from a note: tick the ones to replace with the note. The rest stay as they are.
              </legend>
              {u.ask.map((a) => (
                <label key={a.id} className="inline-check small">
                  <input
                    type="checkbox"
                    checked={replace.has(a.id)}
                    onChange={(e) =>
                      setReplace((r) => {
                        const next = new Set(r)
                        if (e.target.checked) next.add(a.id)
                        else next.delete(a.id)
                        return next
                      })
                    }
                  />
                  {a.name} <span className="muted">({a.why === 'edited' ? 'edited here since the import' : 'already in this world, not from a note'})</span>
                </label>
              ))}
            </fieldset>
          )}
          <div className="row">
            <button className="primary" disabled={!!busy || !(u.refresh.length || u.added.length || replace.size)} onClick={() => void go()}>
              Update
            </button>
            <button onClick={() => setU(undefined)}>Cancel</button>
          </div>
        </div>
      )}
      {busy && <p className="muted small">{busy}</p>}
      {said && (
        <p className="small" role="status">
          {said} {fresh && <Link to={newPagesPath(worldId)}>See the new pages</Link>}
        </p>
      )}
      {error && <p className="error small" role="alert">{error}</p>}
    </div>
  )
}

/**
 * The maps an import brings (Foundry's scenes) and their pins. Foundry keeps a scene's picture where
 * the GM put it, often outside the world's folder, so a map whose picture wasn't among the files says
 * which file it needs, and "Add pictures" takes them now (any number at once, or a folder).
 */
function ImportedMaps({ plan, onPictures }: { plan: ImportPlan; onPictures: (list: FileList | null) => void }) {
  const maps = plan.maps ?? []
  const ready = maps.filter((m) => m.image)
  const waiting = maps.filter((m) => !m.image)
  const pins = ready.reduce((n, m) => n + m.pins.length, 0)
  return (
    <div className="imported-maps">
      {ready.length > 0 && (
        <p className="small">
          {ready.length} map{ready.length === 1 ? '' : 's'} with {pins} pin{pins === 1 ? '' : 's'} on {ready.length === 1 ? 'it' : 'them'}, each pin on the page its note opened in Foundry.
        </p>
      )}
      {waiting.length > 0 && (
        <>
          <p className="small">
            {waiting.length} map{waiting.length === 1 ? ' needs its' : 's need their'} picture{waiting.length === 1 ? '' : 's'}, which {waiting.length === 1 ? 'wasn’t' : 'weren’t'} in the files you picked. Add {waiting.length === 1 ? 'it' : 'them'} here, or {waiting.length === 1 ? 'that map is' : 'those maps are'} left out:
          </p>
          <ul className="small muted">
            {waiting.slice(0, 8).map((m) => (
              <li key={m.key}>
                {m.name}: <code>{m.missing?.split('/').pop()}</code>
              </li>
            ))}
            {waiting.length > 8 && <li>and {waiting.length - 8} more</li>}
          </ul>
          <div className="row wrap">
            <label className="button small">
              Add pictures
              <input type="file" className="sr-only" multiple accept="image/*,.zip" onChange={(e) => (onPictures(e.target.files), (e.target.value = ''))} />
            </label>
            <label className="button small">
              <Ico as={Folder} /> Add a folder of pictures
              <input type="file" className="sr-only" multiple {...({ webkitdirectory: '' } as object)} onChange={(e) => (onPictures(e.target.files), (e.target.value = ''))} />
            </label>
          </div>
        </>
      )}
    </div>
  )
}
