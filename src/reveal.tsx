import { useState, type ReactNode } from 'react'
import { Eye, EyeClosed, Lock, Television, Warning } from '@phosphor-icons/react'
import { useWords, useWordsHere, wordsFor, type Words } from './building'
import { Modal } from './components'
import { db, saveEntity, type Entity, type Visibility, type World } from './db'
import { Help } from './help'
import { Ico } from './icons'
import { splitSecrets } from './Markdown'
import { secretNames } from './SecretNamesWarning'
import { useWorldPlayers } from './players/Secrets'
import { curtainDown, revealAndShow, revealShowNote, stopShowing } from './showing'
import { toast } from './undo'

/**
 * Showing things to players, one way everywhere: a control that says what something is now ("GM
 * only", "Players can see this", "Revealed to Sam"), a short review of what players will get before
 * anything is revealed, and Undo afterwards. Hiding needs no review (nothing new reaches anyone),
 * but it gets Undo too.
 */

export interface Review {
  title: string
  /** What players will get. */
  see?: ReactNode[]
  /** What stays with the GM. */
  kept?: ReactNode[]
  /** A warning worth reading first (names of GM-only pages in the text, say). */
  warn?: ReactNode
  /** Any other words, under the title. */
  note?: ReactNode
  /** The main button's words, and any other choices beside it (each answers with its value). */
  confirm: string
  others?: { label: ReactNode; value: string }[]
}

/**
 * A review step for one screen: `ask` opens it and answers with the button pressed ('ok', another
 * choice's value, or null for Cancel). Put `dialog` somewhere in the screen.
 */
export function useReview() {
  const [open, setOpen] = useState<{ r: Review; done: (v: string | null) => void }>()
  const ask = (r: Review) =>
    new Promise<string | null>((resolve) =>
      setOpen({
        r,
        done: (v) => {
          setOpen(undefined)
          resolve(v)
        },
      }),
    )
  const dialog = open ? <ReviewDialog review={open.r} onDone={open.done} /> : null
  return { ask, dialog }
}

function ReviewDialog({ review: r, onDone }: { review: Review; onDone: (v: string | null) => void }) {
  return (
    <Modal title={r.title} onClose={() => onDone(null)}>
      <div className="review-step">
        {r.note && <p className="small">{r.note}</p>}
        {!!r.see?.length && (
          <>
            <h3 className="small">
              <Ico as={Eye} /> Players will see
            </h3>
            <ul className="small">
              {r.see.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          </>
        )}
        {!!r.kept?.length && (
          <>
            <h3 className="small">
              <Ico as={Lock} /> Still kept from them
            </h3>
            <ul className="small muted">
              {r.kept.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          </>
        )}
        {r.warn && (
          <p className="secret-names small" role="status">
            <Ico as={Warning} /> {r.warn}
          </p>
        )}
        <div className="row end wrap review-step-buttons">
          <button type="button" onClick={() => onDone(null)}>
            Cancel
          </button>
          {r.others?.map((o) => (
            <button key={o.value} type="button" onClick={() => onDone(o.value)}>
              {o.label}
            </button>
          ))}
          <button type="button" className="primary" autoFocus onClick={() => onDone('ok')}>
            {r.confirm}
          </button>
        </div>
      </div>
    </Modal>
  )
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** What players get of a page once it's revealed, and what they don't, in plain words. */
export function pageReveal(e: Entity, pages: Entity[]) {
  const see: string[] = []
  const kept: string[] = []
  const segs = splitSecrets(e.body ?? '')
  const text = segs.filter((s) => s.kind === 'text').some((s) => s.body.trim())
  see.push(['the name', e.summary.trim() && 'the summary', text && 'the description'].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1'))
  const open = e.fields.filter((f) => !f.gm && f.key.trim())
  const shut = e.fields.filter((f) => f.gm && f.key.trim())
  if (open.length) see.push(`${plural(open.length, 'detail')}: ${open.map((f) => f.key).join(', ')}`)
  if (e.status && e.statusKnown) see.push('their status')
  if (e.tags.length) see.push(`tags: ${e.tags.join(', ')}`)
  if (e.imageId) see.push('the picture')
  if (e.playerBody) see.push('what the player wrote')
  const known = (e.relations ?? []).filter((r) => r.known).length
  if (known) see.push(`${plural(known, 'relationship')} marked “Players know”, with ${known === 1 ? 'its note' : 'their notes'} (to pages they can see)`)
  // Quests have no list of their own for players: they're in the Common Room's Leads.
  // Last, and worded to follow "Players will see" (alone in a list, or after a semicolon for several pages).
  if (e.type === 'quest') see.push('it under Leads, in the Common Room')
  const gmPassages = segs.filter((s) => s.kind === 'gm').length
  const forPassages = segs.filter((s) => s.kind === 'for')
  if (e.gmNotes.trim()) kept.push('GM notes')
  if (gmPassages) kept.push(plural(gmPassages, 'GM-only passage'))
  if (forPassages.length)
    kept.push(`${plural(forPassages.length, 'passage')} for some characters only (${[...new Set(forPassages.flatMap((s) => (s.kind === 'for' ? s.names : [])))].join(', ')} see theirs)`)
  if (shut.length) kept.push(`${plural(shut.length, 'GM-only detail')}: ${shut.map((f) => f.key).join(', ')}`)
  if (e.gmTags?.length) kept.push('GM-only tags')
  if (e.status && !e.statusKnown) kept.push('their status')
  const hiddenRel = (e.relations ?? []).length - known
  if (hiddenRel) kept.push(plural(hiddenRel, 'relationship') + ' not marked “Players know”')
  const names = secretNames([e.summary, e.body, e.playerBody], pages)
  return { see, kept, warn: names.length ? `These GM-only pages are named in it, so players will read their names: ${names.join(', ')}.` : undefined }
}

/**
 * The same review for several pages at once (starting a scene that reveals two NPCs, say): what
 * players get of each, what stays hidden, and one warning for GM-only names in any of them.
 */
export function pagesReveal(list: Entity[], pages: Entity[]) {
  if (list.length === 1) return pageReveal(list[0], pages)
  const see: ReactNode[] = []
  const kept: ReactNode[] = []
  const names = new Set<string>()
  for (const e of list) {
    const r = pageReveal(e, pages)
    see.push(<><strong>{e.name}</strong>: {r.see.join('; ')}</>)
    if (r.kept.length) kept.push(<><strong>{e.name}</strong>: {r.kept.join('; ')}</>)
    for (const n of secretNames([e.summary, e.body, e.playerBody], pages)) if (!list.some((x) => x.name === n)) names.add(n)
  }
  return { see, kept, warn: names.size ? `These GM-only pages are named in them, so players will read their names: ${[...names].join(', ')}.` : undefined }
}

/** "Sam", "Sam and Ana", "Sam, Ana and Wren", or "2 players" when the names aren't known here. */
export function whoByName(e: Pick<Entity, 'revealedTo'>, names: string[]) {
  if (!e.revealedTo?.length) return ''
  if (!names.length) return plural(e.revealedTo.length, 'player')
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/**
 * Asks before a page goes out (or goes out wider), with the same review the page's own control
 * uses. For places that reveal a page on the way to something else: the Lectern's "Show players",
 * "Reveal this page to Sam" on a question, a quest reward. True if the GM said yes.
 */
export async function askToReveal(ask: (r: Review) => Promise<string | null>, list: Entity[], how: { title: string; note?: ReactNode; confirm: string }) {
  if (!list.length) return true
  const pages = await db.entities.where({ worldId: list[0].worldId }).toArray()
  return (await ask({ ...how, ...pagesReveal(list, pages) })) === 'ok'
}

/** Who can see a page right now, in words: for the summary strip and the control. */
export function pageAudience(e: Entity, names: string[], words: Pick<Words, 'hidden' | 'shown'> = wordsFor(false)) {
  if (e.visibility === 'players') return { kind: 'players' as const, label: words.shown }
  if (e.revealedTo?.length)
    return { kind: 'some' as const, label: `Revealed to ${names.length ? names.join(', ') : plural(e.revealedTo.length, 'player')}` }
  return { kind: 'gm' as const, label: words.hidden }
}

/**
 * The one visibility control on a page: says what the page is now, and changes it after a short
 * review (revealing) or straight away (hiding), with Undo either way.
 */
export function PageVisibility({ entity: e, world, entities }: { entity: Entity; world: World | null | undefined; entities: Entity[] }) {
  const { ask, dialog } = useReview()
  const players = useWorldPlayers(e.revealedTo?.length ? world : undefined, entities)
  const names = players.filter((p) => e.revealedTo?.includes(p.userId)).map((p) => p.name)
  // A worldbuilding world has no players: the same control says Private and Public there.
  const words = useWords()
  const who = pageAudience(e, names, words)
  const shownAlone = world?.showing?.kind === 'page' && world.showing.entityId === e.id
  // One of several up at once comes off by itself once hidden (players only get pages they can see).
  const up = new Set(world?.spread?.items.map((i) => i.handoutId))
  const onScreen = shownAlone || !!world?.handouts?.some((h) => h.kind === 'page' && h.entityId === e.id && up.has(h.id))
  const worldId = e.worldId

  const reveal = async () => {
    const { see, kept, warn } = pageReveal(e, entities)
    const answer = await ask({
      title: words.building ? `Make “${e.name}” public?` : `Reveal “${e.name}” to players?`,
      note: who.kind === 'some' ? `${who.label} now. This lets every player read it.` : undefined,
      see,
      kept,
      warn,
      confirm: words.building ? 'Make it public' : 'Reveal to players',
      others: [
        ...(words.building ? [] : [{ label: <><Ico as={Television} /> Reveal and show on their screens</>, value: 'show' }]),
        ...(who.kind === 'some' ? [{ label: 'Hide from them too', value: 'hide' }] : []),
      ],
    })
    if (!answer) return
    const before = await db.entities.get(e.id)
    if (!before) return
    if (answer === 'hide') {
      await saveEntity({ ...before, revealedTo: undefined, updatedAt: Date.now() })
      toast(`“${e.name}” is GM only again.`, () => db.entities.update(e.id, { revealedTo: before.revealedTo, updatedAt: Date.now() }))
      return
    }
    // "Reveal and show" hands back its own Undo: behind the curtain the reveal only waits there, so
    // Undo has to take it out of the waiting list too, or opening the curtain would reveal it after all.
    const held = answer === 'show' && (await curtainDown(worldId))
    const undoShow = answer === 'show' ? await revealAndShow(worldId, before) : undefined
    if (answer !== 'show') await saveEntity({ ...before, visibility: 'players', revealAt: undefined, updatedAt: Date.now() })
    toast(answer === 'show' ? revealShowNote(e.name, held) : words.building ? `“${e.name}” is public.` : `“${e.name}” revealed to players.`, async () => {
      if (undoShow) return undoShow()
      await db.entities.update(e.id, { visibility: before.visibility, updatedAt: Date.now() })
    })
  }
  const hide = async () => {
    // Revealed to everyone and, before that, to some players by name: those players keep it unless the GM says otherwise.
    const keepers = whoByName(e, names)
    const answer = await ask({
      title: keepers ? `Hide “${e.name}” from players?` : words.building ? `Make “${e.name}” private again?` : `Make “${e.name}” GM only again?`,
      note: words.building ? (
        'It stays out of anything you share or print for others, until you make it public again.'
      ) : (
        <>
          Players stop seeing it straight away.
          {keepers && <> <strong>{keepers} can still see it</strong>: it was revealed to them by name.</>}
          {onScreen && ' It’s on their screens right now, and will come off.'} Anything they already read, they may remember.
        </>
      ),
      confirm: keepers ? `Hide from everyone else` : words.building ? 'Make it private' : 'Make it GM only',
      others: keepers ? [{ label: `Hide from ${keepers} too`, value: 'all' }] : undefined,
    })
    if (!answer) return
    const before = await db.entities.get(e.id)
    if (!before) return
    const all = answer === 'all'
    if (shownAlone) await stopShowing(worldId)
    await saveEntity({ ...before, visibility: 'gm', ...(all ? { revealedTo: undefined } : {}), updatedAt: Date.now() })
    toast(keepers && !all ? `“${e.name}” is hidden from players. ${keepers} can still see it.` : `“${e.name}” is ${words.building ? 'private' : 'GM only'} again.`, () =>
      db.entities.update(e.id, { visibility: 'players', revealedTo: before.revealedTo, updatedAt: Date.now() }),
    )
  }

  return (
    <>
      <span className="vis-control-wrap">
        <button
          type="button"
          className={`vis-control ${who.kind}`}
          onClick={who.kind === 'players' ? hide : reveal}
          title={
            words.building
              ? who.kind === 'players'
                ? 'Public: this page goes out when you share or print the world (not its private notes or private passages). Click to make it private.'
                : 'Private: only you see this page. Click to see what would go out, then make it public.'
              : who.kind === 'players'
                ? 'Every player can read this page (not its GM notes or GM-only passages). Click to make it GM only.'
                : 'Click to see what players would get, then reveal it.'
          }
        >
          <Ico as={who.kind === 'players' ? Eye : who.kind === 'some' ? EyeClosed : Lock} /> {who.label}
          <span className="vis-change">{who.kind === 'players' ? (words.building ? 'Make private' : 'Hide') : words.building ? 'Make public…' : 'Reveal…'}</span>
        </button>
        <Help topic="pageVisibility" keep />
      </span>
      {dialog}
    </>
  )
}

/**
 * The same control for a map, a pin or anything else with a visibility: reveals after a short
 * review of `see`, hides straight away, Undo for both.
 */
export function VisibilityControl({
  value,
  onChange,
  name,
  see,
  kept,
  warn,
  compact,
  fact,
}: {
  value: Visibility
  onChange: (v: Visibility) => unknown
  /** What it is, for the words: “the map “Cinderford””. */
  name: string
  see?: ReactNode[]
  kept?: ReactNode[]
  /** Something to read before revealing it (a session recording: the whole audio goes out). */
  warn?: ReactNode
  compact?: boolean
  /** A single fact (a pin) says "Players know" when revealed; a whole thing (a map, a file) says "Players can see this". */
  fact?: boolean
}) {
  const { ask, dialog } = useReview()
  // A worldbuilding world has no players: Public and Private there, as on a page.
  const words = useWords()
  const shared = words.building ? words.shown : fact ? 'Players know' : 'Players can see this'
  const flip = async () => {
    if (value === 'gm') {
      const ok = await ask(words.building ? { title: `Make ${name} public?`, see, kept, warn, confirm: 'Make it public' } : { title: `Reveal ${name} to players?`, see, kept, warn, confirm: 'Reveal to players' })
      if (!ok) return
      await onChange('players')
      toast(words.building ? `${name.charAt(0).toUpperCase()}${name.slice(1)} is public.` : `Revealed ${name} to players.`, () => onChange('gm'))
    } else {
      await onChange('gm')
      toast(`${name.charAt(0).toUpperCase()}${name.slice(1)} is ${words.building ? 'private' : 'GM only'} again.`, () => onChange('players'))
    }
  }
  return (
    <>
      <button
        type="button"
        className={`vis-control ${value === 'players' ? 'players' : 'gm'} ${compact ? 'compact' : ''}`}
        onClick={flip}
        title={value === 'gm' ? (words.building ? 'Private. Click to see what would go out, then make it public.' : 'GM only. Click to review and reveal it.') : `${shared}. Click to make it ${words.building ? 'private' : 'GM only'}.`}
      >
        <Ico as={value === 'players' ? Eye : Lock} /> {value === 'players' ? shared : words.hidden}
        <span className="vis-change">{value === 'players' ? (words.building ? 'Make private' : 'Hide') : words.building ? 'Make public…' : 'Reveal…'}</span>
      </button>
      {dialog}
    </>
  )
}

/** In GM lists: a small mark on what players can read (GM-only things carry the lock instead). */
export function SeenMark({ entity: e }: { entity: Pick<Entity, 'visibility' | 'revealedTo'> }) {
  // A world with no game says Public and Private, as the words beside these marks do (the owner's 6a).
  const words = useWordsHere()
  if (e.visibility === 'players')
    return (
      <span className="seen-mark players" title={words.shown}>
        <Ico as={Eye} />
        <span className="sr-only">{words.shown}</span>
      </span>
    )
  return (
    <span className={`seen-mark gm ${e.revealedTo?.length ? 'some' : ''}`} title={e.revealedTo?.length ? 'GM only, revealed to some players' : words.hidden}>
      <Ico as={e.revealedTo?.length ? EyeClosed : Lock} />
      <span className="sr-only">{e.revealedTo?.length ? 'Revealed to some players' : words.hidden}</span>
    </span>
  )
}
