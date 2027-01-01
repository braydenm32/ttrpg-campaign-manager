import { DeleteFileButton } from '../deleteAsk'
import { useLiveQuery } from 'dexie-react-hooks'
import { Help } from '../help'
import '../more.css'
import { useState } from 'react'
import { Empty, Modal, Skeleton, TagInput } from '../components'
import { VisibilityControl } from '../reveal'
import { db, type Asset } from '../db'
import { BIG_FILE, formatBytes, saveFileAsAsset, useBlobUrl, useWorld } from '../hooks'
import { changeAsset, type AssetDetails } from '../keptFiles'
import { outOfRoom, saveFailed, toast } from '../undo'
import { ShowButton, ShowToSome, unshowableImages } from '../showing'
import { Ico } from '../icons'
import { useViewMode } from '../viewMode'
import { BookOpenText, DownloadSimple, Eye, File, Folder, Lock, MusicNote } from '@phosphor-icons/react'
import { assetUses, filesForPlayers, friendlyName, keyNamed, type PlayersGet } from '../assetUses'
import { inApp, saveOnClick } from '../saveFile'
import { useWordsHere } from '../building'
import { sure } from '../review'
import { NotForPlayers } from '../NotForPlayers'

export default function Assets() {
  const { worldId } = useWorld()
  const stored = useLiveQuery(() => db.assets.where({ worldId }).reverse().sortBy('createdAt'), [worldId])
  const assets = stored ?? []
  const unshowable = useLiveQuery(() => unshowableImages(worldId), [worldId])
  const uses = useLiveQuery(() => assetUses(worldId), [worldId])
  const reach = useLiveQuery(() => filesForPlayers(worldId), [worldId])
  const [filter, setFilter] = useState('')
  const [unused, setUnused] = useState(false)
  const [uploadNote, setUploadNote] = useState('')
  const [openId, setOpenId] = useState<string>()
  const opened = openId ? assets.find((a) => a.id === openId) : undefined
  const q = filter.trim().toLowerCase()
  const nameOf = (a: Asset) => friendlyName(a.name, uses?.get(a.id))
  const isUnused = (a: Asset) => !!uses && !uses.has(a.id)
  const shown = assets.filter(
    (a) => (!q || nameOf(a).toLowerCase().includes(q) || a.name.toLowerCase().includes(q) || a.tags.some((t) => t.toLowerCase().includes(q))) && (!unused || isUnused(a)),
  )
  const unusedCount = assets.filter(isUnused).length
  const total = assets.reduce((n, a) => n + a.size, 0)
  const { isGM } = useViewMode()
  if (!isGM) return <NotForPlayers what="Files are" />
  if (!stored) return <Skeleton />

  return (
    <div className="page more-screen">
      <header className="page-header">
        <div>
          <h1>
            <Ico as={Folder} /> Files <Help topic="assets" />
          </h1>
          <div className="muted">
            {assets.length ? `${assets.length} file${assets.length === 1 ? '' : 's'} · ${formatBytes(total)} stored on this device` : 'Pictures, maps, sounds and documents for this world.'}
          </div>
        </div>
        <label className="button primary">
          + Upload files
          <input
            type="file"
            multiple
            className="sr-only"
            onChange={async (e) => {
              const files = Array.from(e.target.files ?? [])
              e.target.value = ''
              setUploadNote('')
              setUploadNote(await upload(worldId, files))
            }}
          />
        </label>
      </header>
      {uploadNote && (
        <p className="error small" role="alert">
          {uploadNote}
        </p>
      )}
      {assets.length > 0 && (
        <div className="row wrap asset-tools">
          <input className="search" placeholder="Filter by name or tag…" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter files" />
          <label className="inline-check">
            <input type="checkbox" checked={unused} onChange={(e) => setUnused(e.target.checked)} /> Not used anywhere{uses ? ` (${unusedCount})` : ''}
          </label>
          <Help topic="unusedFiles" keep />
        </div>
      )}
      {assets.length === 0 ? (
        <Empty>Nothing uploaded yet. Handouts, portraits, maps, music, PDFs: anything you upload, here or on a page, is kept here.</Empty>
      ) : shown.length === 0 ? (
        <Empty>{unused && !q ? 'Every file is used somewhere.' : `No ${unused ? 'unused ' : ''}file’s name or tag has “${filter.trim()}” in it.`}</Empty>
      ) : (
        <ul className="asset-tiles">
          {shown.map((a) => (
            <AssetTile key={a.id} asset={a} name={nameOf(a)} uses={uses?.get(a.id)} known={!!uses} onOpen={() => setOpenId(a.id)} />
          ))}
        </ul>
      )}
      {opened && (
        <Modal title={nameOf(opened)} onClose={() => setOpenId(undefined)}>
          <AssetCard asset={opened} unshowable={unshowable} uses={uses?.get(opened.id)} known={!!uses} reach={reach && (reach.get(opened.id) ?? null)} />
        </Modal>
      )}
    </div>
  )
}

/**
 * One file as a small tile (PAGES-13): its picture (or an icon), its name and size, and where it is
 * used as its tip. A click or a tap opens its card with everything else (name, tags, Show, who gets
 * it, download, delete); a PDF keeps Open on the tile.
 */
function AssetTile({ asset, name, uses, known, onOpen }: { asset: Asset; name: string; uses?: string[]; known: boolean; onOpen: () => void }) {
  const url = useBlobUrl(asset)
  const kind = asset.mime.split('/')[0]
  const where = !known ? '' : uses?.length ? `Used by ${uses.slice(0, 3).join(', ')}${uses.length > 3 ? ` and ${uses.length - 3} more` : ''}` : 'Not used anywhere'
  return (
    <li className="asset-tile">
      <button type="button" className="asset-tile-open" onClick={onOpen} title={where || undefined} aria-label={`${name}${where ? `. ${where}` : ''}`}>
        <span className="asset-thumb">
          {url && kind === 'image' ? <img src={url} alt="" loading="lazy" decoding="async" /> : <Ico as={kind === 'audio' ? MusicNote : File} />}
        </span>
        <span className="asset-tile-name">{name}</span>
        <span className="muted small">{formatBytes(asset.size)}{known && !uses?.length ? ' · unused' : ''}</span>
      </button>
      {isPdf(asset) && <OpenPdf asset={asset} />}
    </li>
  )
}

/** "“a”", "“a” and “b”", "“a”, “b” and “c”". */
const names = (list: string[]) => {
  const q = list.map((n) => `“${n}”`)
  return q.length > 1 ? `${q.slice(0, -1).join(', ')} and ${q.at(-1)}` : q.join('')
}

/**
 * Adds the files picked, one at a time. A file over 50 MB is checked with the GM first, and one that
 * doesn't fit on this device (or fails) doesn't stop the rest. Returns what to tell the GM, if anything.
 */
async function upload(worldId: string, files: File[]) {
  const full: string[] = []
  const failed: string[] = []
  for (const f of files) {
    if (
      f.size > BIG_FILE &&
      !(await sure({
        title: `Upload “${f.name}” anyway?`,
        note: `“${f.name}” is ${formatBytes(f.size)}. Files over 50 MB can’t go to the cloud, so they stay on this device only, and big files fill it up quickly.`,
        confirm: 'Upload it',
        cancel: 'Leave it out',
      }))
    )
      continue
    try {
      await saveFileAsAsset(worldId, f, f.name)
    } catch (err) {
      console.warn('Upload failed', f.name, err)
      ;(outOfRoom(err) ? full : failed).push(f.name)
    }
  }
  return [
    full.length ? `Not enough room on this device for ${names(full)}. Free some space (old recordings, big files, or Recently deleted in World settings › Data and backups), then upload ${full.length === 1 ? 'it' : 'them'} again.` : '',
    failed.length ? `Couldn’t upload ${names(failed)}. Try again.` : '',
  ]
    .filter(Boolean)
    .join(' ')
}

/** "a", "a and b", "a, b and c"; past three, "and N more". */
const andMore = (list: string[]) => {
  const shown = list.length > 3 ? [...list.slice(0, 2), `${list.length - 2} more`] : list
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : shown.join('')
}

/**
 * A file card. Who sees the file is said as it really is (see filesForPlayers): a file used by
 * something players see goes to them whatever its own mark, and the clean picture of a fogged map
 * never does, so the file's own "GM only · Reveal…" switch shows only where it decides it.
 */
function AssetCard({
  asset,
  unshowable,
  uses,
  known,
  reach,
}: {
  asset: Asset
  unshowable?: Map<string, string | undefined>
  uses?: string[]
  known: boolean
  /** Why players get it (null: nothing they see uses it; undefined: still working it out). */
  reach?: PlayersGet | null
}) {
  const url = useBlobUrl(asset)
  // A world with no game: readers, Public and Private (the owner's 6a).
  const words = useWordsHere()
  // A change that can't be saved says so and leaves the file as it was; whoever asked (a reveal's note) stops there.
  const update = (patch: AssetDetails) =>
    changeAsset(asset.id, patch).catch((err: unknown) => {
      saveFailed(`“${asset.name}”`, err)
      throw err
    })
  const quietly = (patch: AssetDetails) => void update(patch).catch(() => {})
  // What is typed in the name box shows at once; the file takes it a moment later (src/keptFiles.ts).
  const [typed, setTyped] = useState<{ name: string; saved?: boolean }>()
  if (typed?.saved && typed.name === asset.name) setTyped(undefined)
  const rename = (name: string) => {
    setTyped({ name })
    update({ name }).then(
      () => setTyped((t) => (t?.name === name ? { name, saved: true } : t)),
      () => setTyped((t) => (t?.name === name ? undefined : t)),
    )
  }
  const kind = asset.mime.split('/')[0]
  const recording = asset.tags.includes('recording')
  return (
    <div className="card asset-card">
      {url && kind === 'image' && <img src={url} alt={asset.name} loading="lazy" decoding="async" />}
      {url && kind === 'audio' && <audio controls src={url} preload="none" />}
      {kind !== 'image' && kind !== 'audio' && <div className="file-icon"><Ico as={File} /></div>}
      {/* The example's pictures are stored under internal names: they show (and are saved, once edited) as what they're for. */}
      <input
        value={typed ? typed.name : keyNamed(asset.name) ? friendlyName(asset.name, uses) : asset.name}
        onChange={(e) => rename(e.target.value)}
        onBlur={() => setTyped((t) => (t?.saved ? undefined : t))}
        aria-label="File name"
      />
      <div className="muted small">
        {formatBytes(asset.size)}
        {known && (uses?.length ? ` · Used by ${uses.slice(0, 2).join(', ')}${uses.length > 2 ? ` and ${uses.length - 2} more` : ''}` : ' · Not used anywhere')}
      </div>
      <TagInput tags={asset.tags} onChange={(tags) => quietly({ tags })} />
      {/* A map picture players mustn't see shows their copy instead (showToPlayers swaps it). */}
      {kind === 'image' && !asset.tags.includes('fog') && unshowable && (
        <>
          <ShowButton
            worldId={asset.worldId}
            what={{ kind: 'image', title: asset.name.replace(/\.[^.]+$/, ''), assetId: asset.id }}
            disabled={unshowable.has(asset.id) && !unshowable.get(asset.id) ? 'Open the map once to make the players’ fogged copy first.' : undefined}
          />
          {!(unshowable.has(asset.id) && !unshowable.get(asset.id)) && <ShowToSome worldId={asset.worldId} what={{ kind: 'image', title: asset.name.replace(/\.[^.]+$/, ''), assetId: asset.id }} />}
          {unshowable.has(asset.id) && (
            <div className="muted small">
              {unshowable.get(asset.id) ? 'Your copy of a map: players are shown theirs, without the hidden parts.' : 'The full picture of a fogged map: players can’t be shown it.'}
            </div>
          )}
        </>
      )}
      {reach?.all.length ? (
        <div className="muted small">{words.building ? 'Readers' : 'Players'} get it: {andMore(reach.all)}.</div>
      ) : reach?.some.length ? (
        <div className="muted small">Some players get it: {andMore(reach.some)}.</div>
      ) : null}
      <div className="row spread">
        {unshowable?.has(asset.id) ? (
          <span className="chip" title="Never sent to players, whatever else uses it">
            <Ico as={Lock} /> {words.hidden}
          </span>
        ) : reach?.all.length ? (
          <span className="chip shown-chip" title="Players get it through what uses it, whatever the file’s own setting">
            <Ico as={Eye} /> {words.shown}
          </span>
        ) : reach !== undefined ? (
          <VisibilityControl
            value={asset.visibility}
            onChange={(visibility) => update({ visibility })}
            name={`“${asset.name}”`}
            compact
            see={[recording ? 'the whole recording, to listen to or download' : kind === 'image' ? 'the picture' : kind === 'audio' ? 'the sound' : 'the file']}
            warn={recording ? 'This is a recording of your session: every player gets the whole audio, everything said at the table included (asides, rules talk and GM secrets).' : undefined}
          />
        ) : (
          <span />
        )}
        <div className="row">
          {isPdf(asset) && <OpenPdf asset={asset} />}
          {url && (
            <a className="button" href={url} download={asset.name} onClick={saveOnClick(() => asset.blob, asset.name)} aria-label={`Download ${asset.name}`} title="Download">
              <Ico as={DownloadSimple} />
            </a>
          )}
          <DeleteFileButton asset={asset} />
        </div>
      </div>
    </div>
  )
}

/** A PDF, by its type or its name (files from some phones come without a type). */
const isPdf = (a: Asset) => a.mime === 'application/pdf' || /\.pdf$/i.test(a.name)

/**
 * "Open" on a PDF: the browser's own PDF reader in a new tab (search, zoom and page numbers come with
 * it). The file is the copy on this device, so nothing is sent anywhere. Some phones save it instead.
 * The desktop and phone apps have no tab to read it in, so there Download, beside it, is the way.
 */
function OpenPdf({ asset }: { asset: Asset }) {
  if (inApp()) return null
  const open = () => {
    const url = URL.createObjectURL(asset.blob.type === 'application/pdf' ? asset.blob : new Blob([asset.blob], { type: 'application/pdf' }))
    const tab = window.open(url, '_blank')
    // The new tab has it by the time it's loaded; let it go a little later.
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
    if (!tab) toast('This browser didn’t open a new tab. Use Download and open the file from there.')
  }
  return (
    <button className="button" onClick={open} aria-label={`Open ${asset.name}`} title="Read it in your browser’s PDF reader, in a new tab">
      <Ico as={BookOpenText} /> Open
    </button>
  )
}
