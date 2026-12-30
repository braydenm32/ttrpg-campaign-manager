import { useState } from 'react'
import { ArrowBendDownRight, Copy, DownloadSimple, Eye, Lock, Tag, Trash, X } from '@phosphor-icons/react'
import { useWords } from './building'
import { CopyPagesDialog } from './copyPagesDialog'
import { db, deleteEntity, restoreDeletedPage, saveEntity, type Entity, type PageVersion } from './db'
import { dropRevealDays } from './revealDates'
import { Help } from './help'
import { Ico } from './icons'
import { exportMarkdown } from './importers'
import { canHold, withBelow } from './nesting'
import { PagePicker } from './PagePicker'
import { askToReveal, useReview } from './reveal'
import { stopShowing } from './showing'
import { cleanTag, tagChanges, tagCounts, withoutTag, withTag } from './tags'
import { toast } from './undo'

const count = (n: number) => `${n} ${n === 1 ? 'page' : 'pages'}`

/**
 * What can be done with the pages ticked in a table (src/pageTable.tsx), together: reveal or hide
 * them, give them a tag or take one off, put them under another page, copy them to another world,
 * save them as a file to pass on, or delete them. Each asks first where it matters (revealing shows
 * what players will get, as on a page) and leaves an Undo. Only ever the owner's, in their own world.
 */
export function PickedPages({ worldId, picked, all, clear }: { worldId: string; picked: Entity[]; all: Entity[]; clear: () => void }) {
  const words = useWords()
  const { ask, dialog } = useReview()
  const [doing, setDoing] = useState<'tag' | 'move' | 'copy'>()
  const [tag, setTag] = useState('')
  const [busy, setBusy] = useState(false)
  const n = picked.length
  const hidden = picked.filter((e) => e.visibility !== 'players')
  const shown = picked.filter((e) => e.visibility === 'players')
  const theirTags = tagCounts(picked)
  const ids = new Set(picked.map((e) => e.id))

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    try {
      await work()
    } finally {
      setBusy(false)
    }
  }
  /** Writes a change to each page as it is right now, keeping a version, and gives back how to undo it. */
  const change = async (list: Entity[], patch: (now: Entity) => Partial<Entity>) => {
    const before: Entity[] = []
    for (const e of list) {
      const now = await db.entities.get(e.id)
      if (!now) continue
      before.push(now)
      await saveEntity({ ...now, ...patch(now), updatedAt: Date.now() })
    }
    return (keys: (keyof Entity)[]) => async () => {
      for (const b of before) await db.entities.update(b.id, { ...Object.fromEntries(keys.map((k) => [k, b[k]])), updatedAt: Date.now() })
    }
  }

  const reveal = () =>
    run(async () => {
      const ok = await askToReveal(ask, hidden, {
        title: words.building ? `Make ${count(hidden.length)} public?` : `Reveal ${count(hidden.length)} to players?`,
        confirm: words.building ? 'Make them public' : 'Reveal to players',
      })
      if (!ok) return
      // (revealed, a date they were waiting for has done its job, the day in the world too: src/revealDates.ts)
      const daysBack = hidden.length ? await dropRevealDays(hidden[0].worldId, hidden.map((e) => e.id)) : undefined
      const undo = await change(hidden, () => ({ visibility: 'players', revealAt: undefined }))
      toast(words.building ? `${count(hidden.length)} made public.` : `${count(hidden.length)} revealed to players.`, async () => {
        await undo(['visibility', 'revealAt'])()
        await daysBack?.()
      })
    })
  const hide = () =>
    run(async () => {
      const kept = shown.filter((e) => e.revealedTo?.length)
      const answer = await ask({
        title: words.building ? `Make ${count(shown.length)} private again?` : `Make ${count(shown.length)} GM only again?`,
        note: words.building
          ? 'They stay out of anything you share or print for others, until you make them public again.'
          : `Players stop seeing them straight away. Anything they already read, they may remember.${kept.length ? ` ${count(kept.length)} revealed to some players by name ${kept.length === 1 ? 'stays' : 'stay'} with those players.` : ''}`,
        confirm: words.building ? 'Make them private' : 'Make them GM only',
      })
      if (answer !== 'ok') return
      // One of them up on players' screens by itself comes down, as it does when hidden from its own page.
      const world = await db.worlds.get(worldId)
      if (world?.showing?.kind === 'page' && shown.some((e) => e.id === world.showing?.entityId)) await stopShowing(worldId)
      const undo = await change(shown, () => ({ visibility: 'gm' }))
      toast(`${count(shown.length)} ${words.building ? 'private' : 'GM only'} again.`, undo(['visibility']))
    })
  /** The ticked pages as they are right now: the list on screen can be a moment behind a change just made. */
  const fresh = async () => (await db.entities.bulkGet(picked.map((e) => e.id))).filter((e): e is Entity => !!e)
  const addTag = () =>
    run(async () => {
      if (!cleanTag(tag)) return
      const changes = tagChanges(await fresh(), 'tags', (t) => withTag(t, tag))
      if (!changes.length) return void toast(`${n === 1 ? 'It already has' : 'They all already have'} that tag.`)
      const undo = await change(changes.map((c) => c.page), (now) => ({ tags: withTag(now.tags, tag) }))
      toast(`Tagged ${count(changes.length)} “${changes[0].after.at(-1)}”.`, undo(['tags']))
      setTag('')
    })
  const removeTag = (t: string) =>
    run(async () => {
      const changes = tagChanges(await fresh(), 'tags', (x) => withoutTag(x, t))
      if (!changes.length) return
      const undo = await change(changes.map((c) => c.page), (now) => ({ tags: withoutTag(now.tags, t) }))
      toast(`“${t}” taken off ${count(changes.length)}.`, undo(['tags']))
    })
  // A page that can hold every ticked page, and isn't one of them or under one of them.
  const below = new Set(picked.flatMap((e) => [...withBelow(e.id, all)]))
  const homes = all.filter((p) => !below.has(p.id) && !p.template && picked.every((e) => canHold(p, e)))
  const moveTo = (parentId: string | undefined) =>
    run(async () => {
      const moving = (await fresh()).filter((e) => e.parentId !== parentId)
      if (!moving.length) return
      const undo = await change(moving, () => ({ parentId }))
      const home = parentId ? all.find((p) => p.id === parentId)?.name : undefined
      toast(home ? `${count(moving.length)} moved under ${home}.` : `${count(moving.length)} moved to the top of the list.`, undo(['parentId']))
      setDoing(undefined)
    })
  const remove = () =>
    run(async () => {
      const answer = await ask({
        title: `Delete ${count(n)}?`,
        note: `${n === 1 ? picked[0].name : picked.slice(0, 6).map((e) => e.name).join(', ') + (n > 6 ? ` and ${n - 6} more` : '')}. Pages inside or under them move up a level, and map pins stop opening them. You can bring them back with Undo, or later from Recently deleted in World settings › Data and backups (on this device).`,
        confirm: n === 1 ? 'Delete it' : `Delete ${n} pages`,
        danger: true,
      })
      if (answer !== 'ok') return
      const versions: PageVersion[] = []
      for (const e of picked) {
        const v = await deleteEntity(e.id)
        if (v) versions.push(v)
      }
      clear()
      toast(`${count(n)} deleted. ${n === 1 ? 'It’s' : 'They’re'} in Recently deleted (World settings › Data and backups).`, async () => {
        // Last out, first back: a page goes back before the pages that sat under it look for it.
        for (const v of versions.reverse()) await restoreDeletedPage(v)
      })
    })

  return (
    <div className="picked-pages help-keep" role="group" aria-label="The ticked pages">
      <div className="row wrap">
        <strong>{count(n)} ticked</strong>
        <Help topic="pickPages" keep />
        {hidden.length > 0 && (
          <button type="button" className="small" disabled={busy} onClick={reveal}>
            <Ico as={Eye} /> {words.building ? 'Make public' : 'Reveal'}
            {hidden.length < n ? ` (${hidden.length})` : ''}
          </button>
        )}
        {shown.length > 0 && (
          <button type="button" className="small" disabled={busy} onClick={hide}>
            <Ico as={Lock} /> {words.building ? 'Make private' : 'Hide'}
            {shown.length < n ? ` (${shown.length})` : ''}
          </button>
        )}
        <button type="button" className={`small ${doing === 'tag' ? 'on' : ''}`} aria-expanded={doing === 'tag'} onClick={() => setDoing(doing === 'tag' ? undefined : 'tag')}>
          <Ico as={Tag} /> Tags
        </button>
        <button type="button" className={`small ${doing === 'move' ? 'on' : ''}`} aria-expanded={doing === 'move'} onClick={() => setDoing(doing === 'move' ? undefined : 'move')}>
          <Ico as={ArrowBendDownRight} /> Move
        </button>
        <button type="button" className="small" onClick={() => setDoing('copy')}>
          <Ico as={Copy} /> Copy to another world…
        </button>
        <button type="button" className="small" disabled={busy} onClick={() => void exportMarkdown(worldId, { only: (e) => ids.has(e.id), name: n === 1 ? picked[0].name : `${n} pages` })} title={words.building ? 'A small file of these pages, private notes and all, to pass to another writer or bring into another world' : 'A small file of these pages, GM notes and all, to pass to another GM or bring into another world'}>
          <Ico as={DownloadSimple} /> Save as a file to share
        </button>
        <button type="button" className="small danger" disabled={busy} onClick={remove}>
          <Ico as={Trash} /> Delete
        </button>
        <button type="button" className="link small" onClick={clear}>
          <Ico as={X} /> Untick all
        </button>
      </div>
      {doing === 'tag' && (
        <form
          className="row wrap picked-more"
          onSubmit={(e) => {
            e.preventDefault()
            if (tag.trim()) void addTag()
          }}
        >
          <input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="A tag for all of them…" aria-label="Tag to add to the ticked pages" list="picked-tags" />
          <datalist id="picked-tags">
            {tagCounts(all).map((t) => (
              <option key={t.tag} value={t.tag} />
            ))}
          </datalist>
          <button className="small primary" disabled={busy || !tag.trim()}>
            Add tag
          </button>
          {theirTags.length > 0 && <span className="muted small">Take off:</span>}
          {theirTags.map((t) => (
            <button key={t.tag} type="button" className="tag tag-off" disabled={busy} onClick={() => removeTag(t.tag)} aria-label={`Take “${t.tag}” off the ticked pages`} title={`On ${t.n} of the ${n}`}>
              {t.tag} ×
            </button>
          ))}
        </form>
      )}
      {doing === 'move' && (
        <div className="row wrap picked-more">
          <PagePicker entities={homes} onPick={(id) => void moveTo(id)} placeholder="Put them under…" label="The page to put the ticked pages under" />
          {picked.some((e) => e.parentId) && (
            <button type="button" className="small" disabled={busy} onClick={() => moveTo(undefined)}>
              To the top of the list
            </button>
          )}
          {homes.length === 0 && <span className="muted small">No page can hold all of these. A place holds anything; other pages hold pages of their own kind.</span>}
        </div>
      )}
      {doing === 'copy' && <CopyPagesDialog pages={picked} worldId={worldId} onClose={() => setDoing(undefined)} />}
      {dialog}
    </div>
  )
}
