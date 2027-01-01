import { type ReactNode } from 'react'
import { Eye, EyeClosed, Lock, Television } from '@phosphor-icons/react'
import { useReview, type Review } from './review'
import { useWords, useWordsHere, wordsFor, type Words } from './building'
import { buildingWorlds, db, saveEntity, type Entity, type Visibility, type World } from './db'
import { playersDetails } from './details'
import { dropRevealDays } from './revealDates'
import { Help } from './help'
import { Ico } from './icons'
import { splitSecrets, stripSecrets } from './Markdown'
import { namesRevealed, openLines } from './SecretNamesWarning'
import { asRead, handMarked, linesOf, markedWords, pageLine, textOf, type Goes } from './revealWords'
import { hiddenCampaignLine } from './campaignReveal'
import { useWorldPlayers } from './players/Secrets'
import type { PinsWithMap } from './pinsWithMap'
import { curtainDown, revealAndShow, revealShowNote, stopShowing } from './showing'
import { toast } from './undo'
import { forDevice } from './onPhone'

/**
 * Showing things to players, one way everywhere: a control that says what something is now ("GM
 * only", "Players can see this", "Revealed to Sam"), a short review of what players will get before
 * anything is revealed, and Undo afterwards. Hiding needs no review (nothing new reaches anyone),
 * but it gets Undo too.
 */

export { useReview, type Review } from './review'

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** "“Find the ford”, “Cross it”": lines as players will read them. */
const quoted = (texts: string[]) => texts.map((t) => `“${asRead(t)}”`).join(', ')

/** The steps, rewards or clocks a page has: what players get of them and what waits. */
function markedLines(see: Goes[], kept: string[], list: { text: string; known?: boolean }[], one: string, known: string) {
  const open = list.filter((x) => x.known && stripSecrets(x.text).trim())
  const shut = list.filter((x) => !x.known).length
  if (open.length) see.push({ line: `${plural(open.length, one)} marked ${known}: ${quoted(open.map((x) => x.text))}` })
  if (shut) kept.push(`${plural(shut, one)} not marked ${known}`)
}

/**
 * What to read before these pages go out: GM-only names in anything players get (namesRevealed,
 * src/SecretNamesWarning.tsx, which reads everything the lists below say), lines marked secret by hand
 * (“GM: …”, “[!secret]”: handMarked), and a page of a campaign still GM only, which the public link shows.
 */
async function warnings(list: Entity[], pages: Entity[], some?: boolean) {
  if (!list.length) return undefined
  const building = buildingWorlds.has(list[0].worldId)
  const names = namesRevealed(list, pages)
  const it = list.length === 1 ? 'it' : 'them'
  const going = new Set([...list.map((e) => e.id), ...pages.filter((p) => p.visibility === 'players').map((p) => p.id)])
  const marked = handMarked(list.flatMap((e) => [e.summary, e.body, e.playerBody, ...openLines(e, (id) => going.has(id))]))
  return (
    [
      names.length && `${building ? 'These Private pages are' : 'These GM-only pages are'} named in ${it}, so ${building ? 'readers' : 'players'} will read their names: ${names.join(', ')}.`,
      markedWords(marked, building),
      // (a world with no game has no players to hold a campaign back from; a page shown to some players by name isn't on the link)
      building || some ? undefined : await hiddenCampaignLine(list),
    ]
      .filter(Boolean)
      .join('\n\n') || undefined
  )
}

/** What players get of a page once it's revealed, with the actual words open to read (src/revealWords.tsx), what they don't, and what to know first. */
export async function pageReveal(e: Entity, pages: Entity[], some?: boolean) {
  const { goes, kept } = whatGoes(e, pages, [])
  return { see: linesOf(goes), kept, warn: await warnings([e], pages, some) }
}

/** The two lists. `also`: the pages revealed with it, so a detail that links to one of them counts as going out. */
function whatGoes(e: Entity, pages: Entity[], also: Entity[]) {
  // A worldbuilding world says Private and Public, and readers (WORLDBUILDING-2): only the words change.
  const words = wordsFor(buildingWorlds.has(e.worldId))
  const known_ = words.building ? '“Public”' : '“Players know”'
  const see: Goes[] = []
  const kept: string[] = []
  const segs = splitSecrets(e.body ?? '')
  const text = textOf(e, e.body)
  see.push({
    line: ['the name', e.summary.trim() && 'the summary', text && 'the description'].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1'),
    words: [e.name.trim(), asRead(e.summary)].filter(Boolean),
    ...(text ? { text } : {}),
  })
  const shown = new Set([e, ...also, ...pages.filter((p) => p.visibility === 'players')].map((p) => p.id))
  const going = playersDetails(e.fields, (id) => shown.has(id))
  const open = going.filter((f) => f.key.trim())
  const shut = e.fields.filter((f) => f.gm && f.key.trim())
  // A detail that links to a page players can't see goes whole, as public.player_view does it (PAGES-19).
  const linked = e.fields.filter((f) => !f.gm && f.key.trim() && !going.includes(f))
  if (open.length) see.push({ line: `${plural(open.length, 'detail')}: ${open.map((f) => f.key).join(', ')}`, words: open.filter((f) => asRead(f.value)).map((f) => `${asRead(f.key)}: ${asRead(f.value)}`) })
  if (e.status && e.statusKnown) see.push({ line: 'their status', words: [e.status] })
  if (e.tags.length) see.push({ line: `tags: ${e.tags.join(', ')}` })
  if (e.imageId) see.push({ line: 'the picture' })
  if (e.playerBody) see.push({ line: 'what the player wrote', text: textOf(e, e.playerBody, true) })
  const known = (e.relations ?? []).filter((r) => r.known).length
  if (known)
    see.push({
      line: `${plural(known, 'relationship')} marked ${known_}, with ${known === 1 ? 'its note' : 'their notes'} (to pages they can see)`,
      // (one to a page they can't see stays behind until that page is revealed)
      words: (e.relations ?? [])
        .filter((r) => r.known && shown.has(r.to))
        .map((r) => {
          const to = [...also, ...pages].find((p) => p.id === r.to)?.name
          return `${asRead(r.kind)} ${to ?? ''}${asRead(r.note) ? `: ${asRead(r.note)}` : ''}`.trim()
        }),
    })
  // A quest's steps and rewards, and a page's clocks (CAMPAIGN-2): each goes out only when it is marked so.
  markedLines(see, kept, (e.objectives ?? []).map((o) => ({ text: o.text, known: o.known })), 'step', known_)
  markedLines(see, kept, (e.rewards ?? []).map((r) => ({ text: r.text || pages.find((p) => p.id === r.itemId && shown.has(p.id))?.name || (r.known ? 'a reward' : ''), known: r.known })), 'reward', known_)
  markedLines(see, kept, (e.clocks ?? []).map((c) => ({ text: c.name, known: c.known })), 'clock', known_)
  const hooks = (e.hooks ?? []).filter((h) => stripSecrets(h.text).trim())
  if (hooks.length) see.push({ line: `${hooks.length === 1 ? '1 want or hook' : `${hooks.length} wants and hooks`}: ${quoted(hooks.map((h) => h.text))}` })
  const lines = e.type === 'table' ? (e.entries ?? []).filter((x) => !x.trim().startsWith('#') && stripSecrets(x).trim()) : []
  if (lines.length) see.push({ line: `${plural(lines.length, 'line')} of the table`, words: lines.map(asRead) })
  // Quests have no list of their own for players: they're in the Common Room's Leads.
  // Last, and worded to follow "Players will see" (alone in a list, or after a semicolon for several pages).
  if (e.type === 'quest') see.push({ line: 'it under Leads, in the Common Room' })
  const gmPassages = segs.filter((s) => s.kind === 'gm').length
  const forPassages = segs.filter((s) => s.kind === 'for')
  const forWho = [...new Set(forPassages.flatMap((s) => (s.kind === 'for' ? s.names : [])))]
  if (e.gmNotes.trim()) kept.push(words.notes)
  if (gmPassages) kept.push(plural(gmPassages, words.building ? 'private passage' : 'GM-only passage'))
  if (forPassages.length)
    kept.push(`${plural(forPassages.length, 'passage')} for some characters only (${forWho.join(', ').replace(/, ([^,]*)$/, ' and $1')} ${forWho.length === 1 ? 'sees' : 'see'} ${forPassages.length === 1 ? 'it' : forWho.length === 1 ? 'them' : 'theirs'})`)
  if (shut.length) kept.push(`${plural(shut.length, words.building ? 'private detail' : 'GM-only detail')}: ${shut.map((f) => f.key).join(', ')}`)
  if (linked.length) kept.push(`${plural(linked.length, 'detail')}: ${linked.map((f) => f.key).join(', ')} (${linked.length === 1 ? 'it links to a page' : 'they link to pages'} ${words.building ? 'readers' : 'players'} can’t see)`)
  if (e.gmTags?.length) kept.push(words.building ? 'private tags' : 'GM-only tags')
  if (e.status && !e.statusKnown) kept.push('their status')
  const hiddenRel = (e.relations ?? []).length - known
  if (hiddenRel) kept.push(plural(hiddenRel, 'relationship') + ` not marked ${known_}`)
  return { goes: see, kept }
}

/**
 * The same review for several pages at once (starting a scene that reveals two NPCs, say): what
 * players get of each, what stays hidden, and one warning for GM-only names in any of them.
 */
export async function pagesReveal(list: Entity[], pages: Entity[], how: { /** A line with its name for one page too (it goes out beside a map, say). */ named?: boolean; /** Only to some players, by name. */ some?: boolean } = {}): Promise<{ see: ReactNode[]; kept: ReactNode[]; warn?: string }> {
  if (list.length === 1 && !how.named) return pageReveal(list[0], pages, how.some)
  const see: ReactNode[] = []
  const kept: ReactNode[] = []
  for (const e of list) {
    const r = whatGoes(e, pages, list)
    see.push(pageLine(e, r.goes, list.length === 1))
    if (r.kept.length) kept.push(<><strong>{e.name}</strong>: {r.kept.join('; ')}</>)
  }
  return { see, kept, warn: await warnings(list, pages, how.some) }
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
export async function askToReveal(ask: (r: Review) => Promise<string | null>, list: Entity[], { some, ...how }: { title: string; note?: ReactNode; confirm: string; /** Only to some players, by name. */ some?: boolean }) {
  if (!list.length) return true
  const pages = await db.entities.where({ worldId: list[0].worldId }).toArray()
  return (await ask({ ...how, ...(await pagesReveal(list, pages, { some })) })) === 'ok'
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
    // (the world's pages read now: the screen's own list is empty until it has loaded, and an empty list warns of no name)
    const { see, kept, warn } = await pageReveal(e, await db.entities.where({ worldId }).filter((x) => !x.template).toArray())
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
    // Revealed, a date it was waiting for has done its job, the real one and the day in the world
    // (src/revealDates.ts): both go, and Undo puts both back once the page is GM only again.
    const daysBack = answer !== 'show' ? await dropRevealDays(worldId, [e.id]) : undefined
    if (answer !== 'show') await saveEntity({ ...before, visibility: 'players', revealAt: undefined, updatedAt: Date.now() })
    toast(answer === 'show' ? revealShowNote(e.name, held) : words.building ? `“${e.name}” is public.` : `“${e.name}” revealed to players.`, async () => {
      if (undoShow) return undoShow()
      await db.entities.update(e.id, { visibility: before.visibility, revealAt: before.revealAt, updatedAt: Date.now() })
      await daysBack?.()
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
          title={forDevice(
            words.building
              ? who.kind === 'players'
                ? 'Public: this page goes out when you share or print the world (not its private notes or private passages). Click to make it private.'
                : 'Private: only you see this page. Click to see what would go out, then make it public.'
              : who.kind === 'players'
                ? 'Every player can read this page (not its GM notes or GM-only passages). Click to make it GM only.'
                : 'Click to see what players would get, then reveal it.',
          )}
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
  also,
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
  /** More that can go out with it, asked in the same review (a map's pins: src/pinsWithMap.tsx), with its own line of what is still kept. */
  also?: () => Promise<(PinsWithMap & { kept: ReactNode[] }) | undefined>
}) {
  const { ask, dialog } = useReview()
  // A worldbuilding world has no players: Public and Private there, as on a page.
  const words = useWords()
  const shared = words.building ? words.shown : fact ? 'Players know' : 'Players can see this'
  const flip = async () => {
    if (value === 'gm') {
      const more = await also?.()
      const lists = { see, kept: more?.kept ?? kept, warn, more: more?.node }
      const ok = await ask(words.building ? { title: `Make ${name} public?`, ...lists, confirm: 'Make it public' } : { title: `Reveal ${name} to players?`, ...lists, confirm: 'Reveal to players' })
      if (!ok) return
      // (a plain no from it: nothing was revealed, and whoever asked says why)
      if ((await onChange('players')) === false) return
      const with_ = await more?.done()
      const pins = with_ ? `, with ${plural(with_.count, 'pin')}` : ''
      toast(words.building ? `${name.charAt(0).toUpperCase()}${name.slice(1)} is public${pins}.` : `Revealed ${name} to players${pins}.`, async () => {
        await onChange('gm')
        await with_?.undo()
      })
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
        title={forDevice(value === 'gm' ? (words.building ? 'Private. Click to see what would go out, then make it public.' : 'GM only. Click to review and reveal it.') : `${shared}. Click to make it ${words.building ? 'private' : 'GM only'}.`)}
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
