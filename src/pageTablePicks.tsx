import { useRef, useState } from 'react'
import { ArrowBendDownRight, Copy, DownloadSimple, Eye, Lock, Shapes, Tag, Trash, X } from '@phosphor-icons/react'
import { kindsFor, useWords } from './building'
import { CopyPagesDialog } from './copyPagesDialog'
import { db, deleteEntity, isStoryPage, lowerKind, PICKER_TYPES, readerLabel, restoreDeletedPage, saveEntity, typeLabel, type Entity, type PageVersion } from './db'
import { dropRevealDays } from './revealDates'
import { Help } from './help'
import { useWorld } from './hooks'
import { Ico } from './icons'
import { exportMarkdown } from './importers'
import { changeKind, kindOfValue, kindValue, planKindChange, setAside } from './kindChange'
import { canHold, withBelow } from './nesting'
import { onePress } from './onePress'
import { PagePicker } from './PagePicker'
import { askToReveal, useReview } from './reveal'
import { stopShowing } from './showing'
import { cleanTag, cutTag, tagChanges, tagCounts, withoutTag, withTag } from './tags'
import { toast } from './undo'

const count = (n: number) => `${n} ${n === 1 ? 'page' : 'pages'}`
/** “Ada, Bren and 4 more”. */
const namesOf = (list: Pick<Entity, 'name'>[], most = 4) => {
  const shown = list.slice(0, list.length > most + 1 ? most : most + 1).map((e) => `“${e.name}”`)
  const rest = list.length - shown.length
  return rest ? `${shown.join(', ')} and ${rest} more` : shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : shown[0]
}

/** Puts the keyboard back on `place` while the list redraws itself: the pages may leave it, and the bar with them. */
function landOn(place: () => HTMLElement | null | undefined) {
  const until = Date.now() + 1200
  const look = () => {
    if (!document.activeElement || document.activeElement === document.body) place()?.focus()
    if (Date.now() < until) requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
}

/**
 * What can be done with the pages ticked in a table (src/pageTable.tsx), together: reveal or hide
 * them, give them another kind (src/kindChange.ts), a tag or take one off, put them under another page, copy them to another world,
 * save them as a file to pass on, or delete them. Each asks first where it matters (revealing shows
 * what players will get, as on a page) and leaves an Undo. Only ever the owner's, in their own world.
 */
export function PickedPages({ worldId, picked, all, clear }: { worldId: string; picked: Entity[]; all: Entity[]; clear: () => void }) {
  const words = useWords()
  const { world } = useWorld()
  const { ask, dialog } = useReview()
  const [doing, setDoing] = useState<'tag' | 'move' | 'copy' | 'kind'>()
  const [kind, setKind] = useState('')
  const [tag, setTag] = useState('')
  const [busy, setBusy] = useState(false)
  const bar = useRef<HTMLDivElement>(null)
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
      toast(`Tagged ${count(changes.length)} “${changes[0].after.at(-1)}”.${cutTag(tag)}`, undo(['tags']))
      setTag('')
    })
  const removeTag = (t: string) =>
    run(async () => {
      const changes = tagChanges(await fresh(), 'tags', (x) => withoutTag(x, t))
      if (!changes.length) return
      const undo = await change(changes.map((c) => c.page), (now) => ({ tags: withoutTag(now.tags, t) }))
      toast(`“${t}” taken off ${count(changes.length)}.`, undo(['tags']))
    })
  // Another kind for all of them. What would stop showing, and who sees the new kind, is said first.
  const newKind = () =>
    run(async () => {
      if (!kind) return
      const to = kindOfValue(kind)
      const one = typeLabel(to, world).one
      const pageOf = `${/^([aeiou]|NPC)/i.test(one) ? 'an' : 'a'} ${lowerKind(one)}`
      const plan = await planKindChange(worldId, picked.map((e) => e.id), to)
      if (!plan.change.length && !plan.left.length) return void toast(`${n === 1 ? 'It already is' : 'They already are'} ${n === 1 ? pageOf : lowerKind(typeLabel(to, world).many)}.`)
      const aside = plan.change.map((e) => ({ e, what: setAside(e, to) })).filter((x) => x.what.length)
      const seen = plan.change.filter((e) => e.visibility === 'players')
      const pcs = plan.change.filter((e) => e.type === 'pc')
      const left = plan.left.length ? `${namesOf(plan.left)} ${plan.left.length === 1 ? 'stays as it is' : 'stay as they are'}: ${plan.left.length === 1 ? 'it belongs' : 'they belong'} to a campaign some players don’t get, and every player can see a player character.` : ''
      if (!plan.change.length) return void toast(left)
      if (aside.length || seen.length || pcs.length || left) {
        const answer = await ask({
          title: `Turn ${plan.change.length === 1 ? `“${plan.change[0].name}” into ${pageOf}` : `${count(plan.change.length)} into ${lowerKind(typeLabel(to, world).many)}`}?`,
          note: 'Their words, details, tags, links and who can read them stay as they are.',
          more: (
            <ul className="small kind-change">
              {aside.length > 0 && (
                <li>
                  {one} pages have no place for some of what these have. It is kept, not shown, and is there again if you change the page back:
                  <ul>
                    {aside.slice(0, 8).map(({ e, what }) => (
                      <li key={e.id}>
                        <strong>{e.name}</strong>: {what.length > 1 ? `${what.slice(0, -1).join(', ')} and ${what.at(-1)}` : what[0]}
                      </li>
                    ))}
                    {aside.length > 8 && <li>and {aside.length - 8} more pages</li>}
                  </ul>
                </li>
              )}
              {pcs.length > 0 && <li>{namesOf(pcs)}: whoever plays {pcs.length === 1 ? 'this character' : 'these characters'} won’t find {pcs.length === 1 ? 'it' : 'them'} among their own until {pcs.length === 1 ? 'it is a player character' : 'they are player characters'} again.</li>}
              {seen.length > 0 && (
                <li>
                  {words.building ? 'Readers' : 'Players'} can read {seen.length === plan.change.length ? (seen.length === 1 ? 'this page' : 'these pages') : `${seen.length} of them`}, and will find {seen.length === 1 ? 'it' : 'them'} under the new kind, {readerLabel(to, world, false).many}.
                </li>
              )}
              {left && <li>{left}</li>}
            </ul>
          ),
          confirm: plan.change.length === 1 ? 'Change its kind' : `Change ${count(plan.change.length)}`,
        })
        if (answer !== 'ok') return
      }
      const done = await onePress(`kind/${worldId}/${kind}`, () => changeKind(worldId, plan.change.map((e) => e.id), to))
      setDoing(undefined)
      setKind('')
      toast(
        `${done.changed === 1 ? `“${plan.change[0].name}” is ${pageOf} now.` : `${count(done.changed)} are ${lowerKind(typeLabel(to, world).many)} now.`}${done.movedUp ? ` ${count(done.movedUp)} moved up a level, to fit.` : ''}`,
        done.undo,
      )
      landOn(() => bar.current?.querySelector<HTMLElement>('button.small[aria-expanded]') ?? document.querySelector<HTMLElement>('.page-table thead input'))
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
    <div ref={bar} className="picked-pages help-keep" role="group" aria-label="The ticked pages">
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
        <button type="button" className={`small ${doing === 'kind' ? 'on' : ''}`} aria-expanded={doing === 'kind'} onClick={() => setDoing(doing === 'kind' ? undefined : 'kind')}>
          <Ico as={Shapes} /> Kind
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
      {doing === 'kind' && (
        <form
          className="row wrap picked-more"
          onSubmit={(e) => {
            e.preventDefault()
            void newKind()
          }}
        >
          <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="The new kind for the ticked pages">
            <option value="">Make them…</option>
            {kindsFor(PICKER_TYPES, words.building).map((t) => (
              <option key={t} value={t}>
                {typeLabel({ type: t }, world).one}
              </option>
            ))}
            {world?.customTypes
              ?.filter((c) => !isStoryPage({ type: 'custom', customType: c.id }))
              .map((c) => (
                <option key={c.id} value={kindValue({ type: 'custom', customType: c.id })}>
                  {c.icon} {c.one}
                </option>
              ))}
          </select>
          <button className="small primary" disabled={busy || !kind}>
            Change kind
          </button>
          <span className="muted small">Who can read them stays the same.</span>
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
