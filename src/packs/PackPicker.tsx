/**
 * "Your packs" in the map builder's Place tool: the pieces of the GM's own map packs switched on
 * for this world. Only small previews are on the device at first; a piece's full picture downloads
 * the moment it's picked (or the whole pack at once, for playing offline), and is kept from then on.
 */
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import { db, type PackPiece } from '../db'
import { useWorld } from '../hooks'
import { Help } from '../help'
import { Atlas } from '../mapArt/atlas'
import { worldPath } from '../paths'
import type { Drawing } from '../mapDrawing'
import { fileKey, loadLook, loadPicture, lookOf, packAssetName, pictureFor, picturesToPick, registerPackPiece } from './art'
import { BUILTIN_PACK, loadBuiltinPack, packFetch } from './builtin'
import { PackTrouble } from './PackTrouble'
import { sectionOf, sectionOrder } from './sections'
import { fetchPackFile, keepPackOnDevice, pullPacks, pullWorldPacks, worldPacks } from './store'

/** Which packs' pieces suit a map: battle pieces on battle maps, town (and battle) pieces on town maps, world pieces on world maps. */
export const scenesFor = (d: Pick<Drawing, 'scene'>) => (d.scene === 'battle' ? ['battle'] : d.scene === 'city' ? ['city', 'battle'] : ['world'])

/** A pack piece's preview, from this device. */
export function PackThumb({ piece, version = 0, px = 48 }: { piece: PackPiece; version?: number; px?: number }) {
  const file = useLiveQuery(() => db.packFiles.get(fileKey(piece.id, piece.rev, version, 'thumb')), [piece.id, piece.rev, version])
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!file) return setUrl(undefined)
    const u = URL.createObjectURL(file.blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [file])
  return url ? (
    <img src={url} alt="" style={{ width: px, height: px, objectFit: 'contain' }} />
  ) : (
    <span className="pack-thumb-empty" style={{ width: px, height: px }} aria-hidden />
  )
}

export function PackPicker({ drawing, words, pool, state, onPick }: { drawing: Drawing; words: string[]; pool: string[]; state?: string; onPick: (asset: string) => void }) {
  const look = lookOf(drawing)
  const { worldId, world } = useWorld()
  const on = worldPacks(world ?? undefined)
  const found = useLiveQuery(() => db.packs.bulkGet(on), [on.join()])
  const packs = found?.filter((p) => p && !p.deleted) ?? []
  const allPacks = useLiveQuery(() => db.packs.filter((p) => !p.deleted && !p.borrowed && !p.builtin).count(), []) ?? 0
  const scenes = scenesFor(drawing)
  const pieces = useLiveQuery(() => db.packPieces.where('packId').anyOf(on).filter((p) => !p.hidden && !p.use).toArray(), [on.join()]) ?? []
  const fitting = pieces.filter((p) => scenes.includes(p.scene))
  const ids = fitting.map((p) => p.id)
  const keys = new Set(useLiveQuery(() => (ids.length ? db.packFiles.where('pieceId').anyOf(ids).primaryKeys() : []), [ids.join()]) ?? [])
  const [loading, setLoading] = useState<Record<string, boolean>>({})
  const [failed, setFailed] = useState('')
  const [shown, setShown] = useState<string>()
  const [keeping, setKeeping] = useState<{ done: number; total: number }>()

  // fresh lists from the cloud now and then, and every piece in the library (so maps and the version picker can draw them)
  useEffect(() => void Promise.all([loadBuiltinPack(), pullPacks().then(() => pullWorldPacks(on))]).catch(() => {}), [on.join()]) // eslint-disable-line react-hooks/exhaustive-deps
  // just the one preview each tile shows: the first design, in this map's look
  const shownOf = (p: PackPiece) => pictureFor(p.versions, 0, look, state)
  const previews = () => Promise.all(fitting.map((p) => fetchPackFile(p, p.rev, shownOf(p), 'thumb').catch(() => undefined)))
  useEffect(() => {
    for (const p of fitting) registerPackPiece(p)
    void previews()
  }, [fitting.map((p) => `${p.id}@${p.rev}`).join(), look.mode, look.biome, state]) // eslint-disable-line react-hooks/exhaustive-deps

  const packId = shown && packs.some((p) => p!.id === shown) ? shown : (packs.find((p) => fitting.some((x) => x.packId === p!.id))?.id ?? packs[0]?.id)
  const ready = (p: PackPiece) => picturesToPick(p.versions, look, state).every((v) => keys.has(fileKey(p.id, p.rev, v, 'full')))
  const matches = (p: PackPiece) => !words.length || words.every((w) => `${p.label} ${p.group} ${sectionOf(p)}`.toLowerCase().includes(w))
  // searching looks through every pack; otherwise one pack at a time
  const list = fitting.filter((p) => (words.length ? true : p.packId === packId) && matches(p))
  // under a dozen or so broad headings (guessed from each piece's name), not the pack's many small groups
  const bySection = new Map<string, PackPiece[]>()
  for (const p of list) bySection.set(sectionOf(p), [...(bySection.get(sectionOf(p)) ?? []), p])
  const groups = [...bySection]
    .sort(([a], [b]) => sectionOrder(a, b))
    .map(([section, items]) => [section, items.sort((a, b) => (a.group || '').localeCompare(b.group || '') || a.label.localeCompare(b.label))] as const)

  const pick = async (p: PackPiece) => {
    setFailed('')
    const name = packAssetName(p.id, p.rev)
    registerPackPiece(p)
    setLoading((l) => ({ ...l, [p.id]: true }))
    try {
      const got = await Promise.all(picturesToPick(p.versions, look, state).map((v) => loadPicture(p, p.rev, v, 'full').catch(() => false)))
      if (got.every((ok) => !ok)) {
        setFailed(`Couldn’t download ${p.label}. Are you online?`)
        return
      }
      onPick(name)
    } finally {
      setLoading((l) => ({ ...l, [p.id]: false }))
    }
  }

  // The pack that comes with the app: its list has never reached this device, or its pictures don't come (LAUNCH-6).
  const noAnswer = useSyncExternalStore(packFetch.subscribe, packFetch.failed)
  const noList = !!found && on.includes(BUILTIN_PACK) && packs.every((p) => p!.id !== BUILTIN_PACK)
  const noPictures = fitting.some((p) => p.packId === BUILTIN_PACK && !keys.has(fileKey(p.id, p.rev, shownOf(p), 'thumb')))

  if (noList && !packs.length) return noAnswer ? <PackTrouble list /> : <p className="muted small">Fetching the map pieces…</p>
  if (!on.length || !packs.length)
    return (
      <p className="muted small">
        {allPacks ? (
          <>
            Switch one of your map packs on for this world in <Link to={`${worldPath(worldId)}/settings?at=packs`}>World settings › Advanced › Map pieces</Link>.
          </>
        ) : (
          <>
            Your own pictures as map pieces: make a pack in <Link to={`${worldPath(worldId)}/packs`}>Map packs</Link>, then switch it on for this world.
          </>
        )}
      </p>
    )
  if (!fitting.length)
    return (
      <p className="muted small">
        The packs on this world have no pieces for {drawing.scene === 'battle' ? 'battle maps' : drawing.scene === 'city' ? 'town maps' : 'world maps'}. Change what a piece is for in{' '}
        <Link to={`${worldPath(worldId)}/packs`}>Map packs</Link>.
      </p>
    )

  const inPack = fitting.filter((p) => p.packId === packId)
  const here = inPack.filter(ready).length
  return (
    <div className="pack-picker">
      {(noList || noPictures) && <PackTrouble list={noList} again={previews} />}
      {packs.length > 1 && !words.length && (
        <div className="pack-chips" role="group" aria-label="Pack">
          {packs.map((k) => (
            <button key={k!.id} type="button" className={k!.id === packId ? 'on' : ''} aria-pressed={k!.id === packId} onClick={() => setShown(k!.id)}>
              {k!.name}
            </button>
          ))}
        </div>
      )}
      {!list.length && <p className="muted small">Nothing called that in your packs.</p>}
      {groups.map(([group, items]) => (
        // folded like the app's own groups: open while searching, or when it holds the piece in hand
        <details key={group} className="piece-group" open={!!words.length || items.some((p) => pool.includes(packAssetName(p.id, p.rev))) || undefined}>
          <summary>{group}</summary>
          <div className="stamp-grid">
            {items.map((p) => {
              const name = packAssetName(p.id, p.rev)
              const has = ready(p)
              return (
                <button
                  key={p.id}
                  type="button"
                  className={`pack-tile${pool.includes(name) ? ' on' : ''}`}
                  aria-pressed={pool.includes(name)}
                  title={has ? p.label : `${p.label}: downloads when you pick it`}
                  aria-label={has ? p.label : `${p.label}, preview only, downloads when you pick it`}
                  onClick={() => void pick(p)}
                >
                  <PackThumb piece={p} version={shownOf(p)} />
                  <span>{p.label}</span>
                  {loading[p.id] ? <span className="pack-badge busy" aria-hidden /> : has ? <span className="pack-badge ok" aria-hidden /> : <span className="pack-badge get" aria-hidden />}
                </button>
              )
            })}
          </div>
        </details>
      ))}
      {failed && <p className="error small" role="alert">{failed}</p>}
      {!words.length && (
        <p className="muted small pack-foot">
          {here} of {inPack.length} on this device.{' '}
          {here < inPack.length && (
            <button
              type="button"
              className="link"
              disabled={!!keeping}
              onClick={async () => {
                if (!packId) return
                setKeeping({ done: 0, total: 1 })
                const r = await keepPackOnDevice(packId, (done, total) => setKeeping({ done, total }), [look])
                setKeeping(undefined)
                if (r.failed) setFailed(`${r.failed} picture${r.failed === 1 ? '' : 's'} couldn’t be downloaded. Are you online?`)
              }}
            >
              {keeping ? `Downloading ${keeping.done} of ${keeping.total}…` : 'Download the whole pack'}
            </button>
          )}
        </p>
      )}
    </div>
  )
}

const CONDITION_ORDER = ['intact', 'damaged', 'broken', 'torn', 'burned', 'ruined', 'debris']
const conditionLabel = (s: string) => s[0].toUpperCase() + s.slice(1)

/** The conditions a pack piece comes in (intact, damaged, burned…), for placing it or changing one on the map. */
export function ConditionPicker({ asset, drawing, value, onPick }: { asset: string; drawing: Drawing; value?: string; onPick: (state: string | undefined) => void }) {
  const states = Atlas.assets[asset]?.states
  if (!states || states.length < 2) return null
  const sorted = [...states].sort((a, b) => (CONDITION_ORDER.indexOf(a) + 99) % 99 - (CONDITION_ORDER.indexOf(b) + 99) % 99)
  return (
    <label>
      <span>
        Condition <Help topic="packCondition" />
      </span>
      <select
        aria-label="Condition"
        value={value ?? 'intact'}
        onChange={(e) => {
          const s = e.target.value === 'intact' ? undefined : e.target.value
          void loadLook(asset, drawing, s)
          onPick(s)
        }}
      >
        {sorted.map((s) => (
          <option key={s} value={s}>
            {conditionLabel(s)}
          </option>
        ))}
      </select>
    </label>
  )
}
