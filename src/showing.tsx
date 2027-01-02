import { underlayOf } from './mapDrawing'
import { somebodySees, useSomebodySees, READY_TO_SHOW } from './screenSeen'
import { useLiveQuery } from 'dexie-react-hooks'
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Help } from './help'
import { LecternPanel } from './lecternPanel'
import { db, newId, saveEntity, type Asset, type Entity, type HeldShow, type ShowBoard, type Showing, type Spot, type Spread, type World, type WorldMap } from './db'
import { dropRevealDays } from './revealDates'
import { picturesOver } from './pictureLayerList'
import { liftFileIds } from './liftPins'
import { fogChangedHere, mapPictureIds, renderPlayerFog } from './fog'
import { A_MAP, isLiveMap, LiveMap, SEE_THE_MAP, useShownMap } from './liveMap'
import { saveFileAsAsset, useAssetUrl, useBlobUrl, useVisibleEntities } from './hooks'
import { CANT_KEEP_PICTURES, useCantKeepPictures } from './pictures'
import { Markdown, stripForTable, stripSecrets } from './Markdown'
import { schedule } from './cloud/sync'
import { Ico } from './icons'
import { ArrowSquareOut, Cards, CaretLeft, Clock, DeviceMobile, DeviceTablet, Lock, MapTrifold, Scroll, SquaresFour, Television } from '@phosphor-icons/react'
import { playerLabel, useWorldPlayers } from './players/Secrets'
import { RedHand } from './players/redHand'
import { Modal, useDialog } from './components'
import { masterPath, screenPath, worldPath } from './paths'
import { useBuilding } from './building'
import { inApp } from './saveFile'
import { askToReveal, useReview } from './reveal'
import { askMapFirst } from './firstNight'
import { saveFailed, toast, warnUntilClosed } from './undo'
import { linkInNote } from './groupPost'
import { saveShowBoard, showBoardsOf } from './showBoards'
import { visibleHandouts } from './counts'
import './spread.css'
import { editClock } from './gameClock'
import { linkWordsOnly } from './links'
import { TextArea } from './stretch'
import { CardsPicker, CardsView, TurnCards } from './cardsView'
import { cardsUp } from './cards'
import { forShowing, gmIdOf, liveSessionOf, ownTableSession } from './cloud/table'
import { artUpNow, SceneArtNow, sceneArtWithUndo } from './sceneArt'
import { forDevice, toolboxName } from './onPhone'
import { PagePicker } from './PagePicker'
import { useNarrow } from './narrow'
import { setTableTouch, useTableTouch } from './tableTouch'

/** The arranging board for showing several at once: only loaded when the GM opens it. */
const ArrangeBoard = lazy(() => import('./showBoard'))

/**
 * "Show to players": the GM puts a picture, a page or some text on every player's screen.
 * It's kept on the world (World.showing), so it reaches players with the next sync: players who
 * joined get it as a pop-up, and the Table screen (a second window for a TV at the table) shows
 * it full size. The server only passes on a page the viewer may see, and strips secret passages
 * from text (public.player_view).
 *
 * Several at once: the GM lays handouts out on an arranging board (src/showBoard.tsx, kept in the
 * GM-only gmScreen) and shows them together. Each becomes a handout as usual, and World.spread says
 * which handouts are up and where each sits, so the server's filtering of handouts covers it too.
 *
 * A map shown from its own "Show this map (live)" button (ShowMapButton) is a picture like any other, the
 * players' copy of it, that also says which map it is (Showing.mapId): while it's up it follows
 * the fog and shows the pins players may see (src/liveMap.tsx).
 */

/** The same thing shown twice is one handout. */
export const sameHandout = (a: Omit<Showing, 'id' | 'at'>, b: Omit<Showing, 'id' | 'at'>) =>
  // Cards are the same reading only when they are the very same cards (src/cards.ts).
  a.cards || b.cards
    ? !!a.cards && !!b.cards && a.cards.map((c) => c.id).join() === b.cards.map((c) => c.id).join()
    : a.kind === b.kind && (a.kind === 'image' ? a.assetId === b.assetId : a.kind === 'page' ? a.entityId === b.entityId : a.text === b.text)

/**
 * Map pictures players must never be shown, each with the picture to show instead (once there is
 * one): the clean picture of a fogged map would show everything under the fog, and so would its
 * players' copy; the GM's copy of a map with secrets on it shows the secrets. Keep in step with
 * "fogged" in public.player_view, which never sends these.
 */
export async function unshowableImages(worldId: string) {
  return unshowableIn(await db.maps.where({ worldId }).toArray())
}

function unshowableIn(maps: WorldMap[]) {
  const instead = new Map<string, string | undefined>()
  for (const m of maps) {
    if (m.fog?.on) {
      instead.set(m.imageId, m.fog.imageId)
      if (m.playerImageId) instead.set(m.playerImageId, m.fog.imageId)
    } else if (m.playerImageId) instead.set(m.imageId, m.playerImageId)
    // the uploaded picture a map is drawn on can show what the drawing covers (rock over a secret room): players get the map as they see it
    const under = underlayOf(m)
    if (under && under !== m.imageId) instead.set(under, m.fog?.on ? m.fog.imageId : m.playerImageId || m.imageId)
    // (one with a layer lifted off shows what the fog hides, and is taken back with its layer: it is only ever had on the map itself, src/liftPins.ts)
    for (const id of liftFileIds(m.id)) instead.set(id, m.fog?.on ? m.fog.imageId : m.playerImageId || m.imageId)
  }
  return instead
}

/** What a shown picture is called when it belongs to a page or map players can't see. */
export const A_PICTURE = 'A picture'

/** What players would see a picture called, and the name of the GM-only page or map it belongs to, if any (that name they mustn't see). */
export interface PictureTitle {
  title: string
  secret?: string
  /** It belongs to no page players can't see, but its file is named after one ("sister-vey.png"). */
  byFile?: boolean
}

const mapPictures = (m: Pick<WorldMap, 'id' | 'imageId' | 'playerImageId' | 'fog' | 'drawing'>) => [m.imageId, m.playerImageId, m.fog?.imageId, underlayOf(m), ...liftFileIds(m.id)]
const seenByPlayers = (e: Entity) => e.visibility === 'players' && !e.template
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
/** A name's words, any case, whatever is between them ("sister-vey_2.png": sister, vey, 2, png). */
const wordsOf = (s: string) => s.normalize('NFKC').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)

/**
 * Names pictures for players, given all of a world's pages and maps. A picture is called after a
 * page players can see that uses it; one that belongs only to pages or maps players can't see is
 * "A picture" (its file is usually named after that page too, so neither name will do), for the GM
 * to call something else before showing. Anything else goes by its file's name, unless that name
 * has a page's or map's name in it that players aren't told (an old portrait, "Sister Vey 2.png").
 */
export function pictureTitles(pages: Entity[], maps: WorldMap[]) {
  const pagesOf = new Map<string, Entity[]>()
  for (const e of pages) if (e.imageId) pagesOf.set(e.imageId, [...(pagesOf.get(e.imageId) ?? []), e])
  const hiddenMap = new Map<string, string>()
  for (const m of maps) if (m.visibility !== 'players') for (const id of mapPictures(m)) if (id) hiddenMap.set(id, m.name)
  // Names players aren't told: of pages and maps they can't see, unless something they can see is called that too.
  const known = [...pages.filter(seenByPlayers).map((e) => e.name), ...maps.filter((m) => m.visibility === 'players').map((m) => m.name)]
  const secrets = [...pages.filter((e) => !seenByPlayers(e)).map((e) => e.name), ...maps.filter((m) => m.visibility !== 'players').map((m) => m.name)]
    .filter((n) => n.trim() && !known.some((k) => sameName(k, n)))
    .map((name) => ({ name, words: wordsOf(name) }))
  // A file "named after" one: its whole name, word for word (a short one like "Ash" only as the file's whole name, not in "ash-tree.png").
  const namedAfter = (file: string) => {
    const words = wordsOf(file)
    return secrets.find((s) => sameName(file, s.name) || (s.name.trim().length >= 4 && s.words.length > 0 && words.some((_, i) => s.words.every((w, j) => words[i + j] === w))))?.name
  }
  return (asset: Pick<Asset, 'id' | 'name'>): PictureTitle => {
    const users = pagesOf.get(asset.id) ?? []
    const seen = users.find(seenByPlayers)
    if (seen) return { title: seen.name }
    const secret = users[0]?.name ?? hiddenMap.get(asset.id)
    if (secret !== undefined) return { title: A_PICTURE, secret }
    const file = pictureName(asset.name)
    const after = file ? namedAfter(file) : undefined
    return after !== undefined ? { title: A_PICTURE, secret: after, byFile: true } : { title: file || A_PICTURE }
  }
}

/** The same for one picture, read from this device's copy of the world. */
export async function pictureTitleOf(worldId: string, assetId: string): Promise<PictureTitle> {
  const [asset, pages, maps] = await Promise.all([db.assets.get(assetId), db.entities.where({ worldId }).toArray(), db.maps.where({ worldId }).toArray()])
  return pictureTitles(pages, maps)(asset ?? { id: assetId, name: '' })
}

/**
 * A picture's heading as it goes out: never the name of a page or map players can't see that uses
 * the picture ("A picture" instead), nor a file name that's after one, whichever way it's shown (an
 * older handout or board too). If players should know that name, the GM reveals the page.
 */
async function headingForPlayers(worldId: string, assetIds: string[], title: string) {
  if (!title.trim()) return title
  const ids = new Set(assetIds)
  const [pages, maps, assets] = await Promise.all([db.entities.where({ worldId }).toArray(), db.maps.where({ worldId }).toArray(), db.assets.bulkGet([...ids])])
  const users = pages.filter((e) => !!e.imageId && ids.has(e.imageId))
  const known = users.filter(seenByPlayers).map((e) => e.name)
  const secret = [
    ...users.filter((e) => !seenByPlayers(e)).map((e) => e.name),
    ...maps.filter((m) => m.visibility !== 'players' && mapPictures(m).some((id) => !!id && ids.has(id))).map((m) => m.name),
  ]
  if (secret.some((n) => sameName(n, title)) && !known.some((n) => sameName(n, title))) return A_PICTURE
  // Still called by its file's name, and that's after a page or map players can't see.
  const titleOf = pictureTitles(pages, maps)
  return assets.some((a) => !!a && sameName(title, pictureName(a.name)) && titleOf(a).byFile) ? A_PICTURE : title
}

/**
 * Shows something to every player, and keeps it in the world's handouts so they can read it again
 * later. A map picture players mustn't see is swapped for their copy, or not shown at all (false).
 */
export async function showToPlayers(worldId: string, what: Omit<Showing, 'id' | 'at'>) {
  let s = what
  const instead = s.kind === 'image' && s.assetId ? await unshowableImages(worldId) : undefined
  if (instead?.has(s.assetId!)) {
    const safe = instead.get(s.assetId!)
    if (!safe) {
      warnUntilClosed('This is the full picture of a fogged map, so players can’t be shown it. Open the map once so the app can make the fogged copy, then show that.')
      return false
    }
    s = { ...s, assetId: safe }
  }
  if (s.kind === 'image' && what.assetId) s = { ...s, title: await headingForPlayers(worldId, [what.assetId, s.assetId!], s.title) }
  const shown = { ...s, id: newId(), at: Date.now() }
  // The curtain is down: it waits, in the GM's own settings, until the curtain opens.
  if (await curtainDown(worldId)) {
    await hold(worldId, (h) => ({ ...h, showing: shown, spread: null, handouts: [shown, ...h.handouts.filter((x) => !sameHandout(x, s))] }))
    return true
  }
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      w.showing = shown
      w.spread = null
      // Something for everyone takes the place of one shown to some players only.
      w.showingFor = null
      w.handouts = [shown, ...(w.handouts ?? []).filter((h) => !sameHandout(h, s))].slice(0, 100)
    })
  // Don't wait for the usual pause after an edit: the table is waiting.
  schedule(200)
  // Players away from the table find it later: the note that says it is up has a link for the group chat.
  linkInNote(await db.worlds.get(worldId), shown.title.trim() ? `New handout: “${shown.title.trim()}”. It’s in the Common Room.` : 'A new handout is in the Common Room.')
  return true
}

/**
 * "Show to…": a handout for some players only (their user ids). It pops up on their phones and waits
 * in their Handouts; it never goes on the TV, on anyone else's phone, or to the group chat, and
 * what's on everyone's screens stays as it is. Returns a function that takes it back (for Undo).
 */
export async function showToSome(worldId: string, what: Omit<Showing, 'id' | 'at' | 'to'>, to: string[]) {
  if (!to.length) return undefined
  let s = what
  const instead = s.kind === 'image' && s.assetId ? await unshowableImages(worldId) : undefined
  if (instead?.has(s.assetId!)) {
    const safe = instead.get(s.assetId!)
    if (!safe) {
      toast('This is the full picture of a fogged map, so players can’t be shown it. Open the map once so the app can make the fogged copy, then show that.')
      return undefined
    }
    s = { ...s, assetId: safe }
  }
  const before = await db.worlds.get(worldId)
  const shown: Showing = { ...s, to: [...new Set(to)], id: newId(), at: Date.now() }
  // The curtain is down: it waits with everything else, and goes to their phones when it opens.
  if (before?.screen?.curtain) {
    await hold(worldId, (h) => ({ ...h, showingFor: shown, handouts: [shown, ...h.handouts] }))
    return async () => {
      await hold(worldId, (h) => ({
        ...h,
        showingFor: h.showingFor?.id === shown.id ? (before.gmScreen?.held?.showingFor ?? null) : h.showingFor,
        handouts: h.handouts.filter((x) => x.id !== shown.id),
      }))
      // If the curtain opened meanwhile, it comes off their phones too.
      await db.worlds
        .where('id')
        .equals(worldId)
        .modify((w) => {
          w.handouts = (w.handouts ?? []).filter((h) => h.id !== shown.id)
          if (w.showingFor?.id === shown.id) w.showingFor = before.showingFor ?? null
        })
      schedule(200)
    }
  }
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      w.showingFor = shown
      w.handouts = [shown, ...(w.handouts ?? [])].slice(0, 100)
    })
  schedule(200)
  return async () => {
    await db.worlds
      .where('id')
      .equals(worldId)
      .modify((w) => {
        w.handouts = (w.handouts ?? []).filter((h) => h.id !== shown.id)
        if (w.showingFor?.id === shown.id) w.showingFor = before?.showingFor ?? null
      })
    schedule(200)
  }
}

/**
 * Show this page, from wherever a page is picked by name (Show players' Pages, search's “>show …”):
 * a page players can already read goes up at once with the usual Undo note; one they can't gets the
 * same review as on the page itself (with its secret-name check), then is revealed and shown, with
 * one Undo for both. Says whether it went up (or waits behind the curtain).
 */
export async function showPageNow(worldId: string, p: Entity, ask: Parameters<typeof askToReveal>[0]) {
  if (p.visibility === 'players') return showWithUndo(worldId, { kind: 'page', title: p.name, entityId: p.id })
  const ok = await askToReveal(ask, [p], { title: `Reveal “${p.name}” to players and show it?`, note: 'Every player can read it from now on, and it goes on their screens.', confirm: 'Reveal and show' })
  if (!ok) return false
  // Read again after the question: it may have changed meanwhile.
  const now = (await db.entities.get(p.id)) ?? p
  const held = await curtainDown(worldId)
  const undo = await revealAndShow(worldId, now)
  toast(revealShowNote(now.name, held, await somebodySees(await db.worlds.get(worldId))), undo, 'Hide it again')
  return true
}

/** The note after "Reveal and show". Behind the curtain both wait until it opens. */
export const revealShowNote = (name: string, held: boolean, seen = true) =>
  held ? `“${name}” waits behind the curtain: it’s revealed and shown when the curtain opens.` : `“${name}” is revealed and ${seen ? 'on the players’ screens.' : READY_TO_SHOW}`

/**
 * Reveals a page to everyone and puts it on their screens, for an NPC who just walked in. Returns
 * a function that takes it back (for Undo): the page hidden again if it was, and the handouts and
 * what's on screen as they were.
 */
export async function revealAndShow(worldId: string, page: Entity) {
  const before = await db.worlds.get(worldId)
  const wasHidden = page.visibility !== 'players'
  const isPage = (x?: Showing | null) => x?.kind === 'page' && x.entityId === page.id
  let daysBack: (() => Promise<void>) | undefined
  /** Undo once it's out: the page hidden again if it was, and the handouts and what's on screen as they were. */
  const takeBack = async () => {
    if (wasHidden) await db.entities.update(page.id, { visibility: page.visibility, revealAt: page.revealAt, updatedAt: Date.now() })
    await daysBack?.()
    await db.worlds
      .where('id')
      .equals(worldId)
      .modify((w) => {
        const shown = (w.handouts ?? []).find((h) => h.kind === 'page' && h.entityId === page.id)
        if (!shown) return
        w.handouts = before?.handouts ?? (w.handouts ?? []).filter((h) => h.id !== shown.id)
        if (w.showing?.id === shown.id) {
          w.showing = before?.showing ?? null
          w.spread = before?.spread ?? null
        }
      })
    schedule(200)
  }
  // Behind the curtain, the reveal waits with the show.
  if (await curtainDown(worldId)) {
    const was = before?.gmScreen?.held
    if (wasHidden) await hold(worldId, (h) => ({ ...h, reveal: [...new Set([...h.reveal, page.id])] }))
    await showToPlayers(worldId, { kind: 'page', title: page.name, entityId: page.id })
    // Undo takes the page back out of what's waiting (the reveal too, or opening the curtain would
    // still reveal it), leaving anything shown since. If the curtain opened meanwhile, it comes off players' screens.
    return async () => {
      if (!(await curtainDown(worldId))) return takeBack()
      await hold(worldId, (h) => {
        const stillUp = isPage(h.showing)
        return {
          ...h,
          reveal: was?.reveal.includes(page.id) ? h.reveal : h.reveal.filter((id) => id !== page.id),
          showing: stillUp ? (was?.showing ?? null) : h.showing,
          spread: stillUp ? (was?.spread ?? null) : h.spread,
          handouts: was?.handouts.some(isPage) ? h.handouts : h.handouts.filter((x) => !isPage(x)),
        }
      })
    }
  }
  // (revealed, a date it was waiting for has done its job: src/revealDates.ts; Undo puts it back)
  if (wasHidden) {
    daysBack = await dropRevealDays(worldId, [page.id])
    await db.entities.update(page.id, { visibility: 'players', revealAt: undefined, updatedAt: Date.now() })
  }
  await showToPlayers(worldId, { kind: 'page', title: page.name, entityId: page.id })
  return takeBack
}

/**
 * Takes a handout off the list (and off players' screens, if it's up now). With hidePage, its page
 * is hidden from players again; players it was revealed to by name keep it unless alsoNamed is set.
 * Returns a function that puts it all back (for Undo).
 */
export async function removeHandout(worldId: string, id: string, hidePage?: string, alsoNamed = false) {
  const before = await db.worlds.get(worldId)
  const page = hidePage ? await db.entities.get(hidePage) : undefined
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      w.handouts = (w.handouts ?? []).filter((h) => h.id !== id)
      if (w.showing?.id === id) w.showing = null
      // Taken off the table too, if it's one of several up now.
      if (w.spread?.items.some((i) => i.handoutId === id)) {
        const items = w.spread.items.filter((i) => i.handoutId !== id)
        w.spread = items.length ? { ...w.spread, items } : null
      }
    })
  if (page) await saveEntity({ ...page, visibility: 'gm', ...(alsoNamed ? { revealedTo: undefined } : {}), updatedAt: Date.now() })
  schedule(200)
  return async () => {
    if (page) await db.entities.update(page.id, { visibility: page.visibility, revealedTo: page.revealedTo, updatedAt: Date.now() })
    const was = before?.handouts?.find((h) => h.id === id)
    await db.worlds
      .where('id')
      .equals(worldId)
      .modify((w) => {
        if (was && !(w.handouts ?? []).some((h) => h.id === id)) w.handouts = [...(w.handouts ?? []), was].sort((a, b) => b.at - a.at)
        if (before?.showing?.id === id && !w.showing) w.showing = before.showing
        if (before?.spread?.items.some((i) => i.handoutId === id) && (!w.spread || w.spread.id === before.spread.id)) w.spread = before.spread
      })
    schedule(200)
  }
}

// ——— The curtain: table screens show the title card, and what the GM shows waits ———

/** Whether the curtain is down on this world's table screens. */
export const curtainDown = async (worldId: string) => !!(await db.worlds.get(worldId))?.screen?.curtain

/** Changes what's waiting behind the curtain (in gmScreen, which players never get). */
async function hold(worldId: string, fn: (h: HeldShow) => HeldShow) {
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      w.gmScreen = { pages: [], rolls: [], ...w.gmScreen, held: fn(w.gmScreen?.held ?? { handouts: [], reveal: [] }) }
    })
}

/** Puts back what was waiting behind the curtain (for Undo), or clears it. */
async function setHeld(worldId: string, held: HeldShow | undefined) {
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      if (w.gmScreen) w.gmScreen = { ...w.gmScreen, held }
    })
}

/**
 * Brings the curtain down: table screens (the TV, and players' own) show the title card, and
 * whatever the GM shows next waits behind it (so do the turn order and timers on phones).
 */
export async function closeCurtain(worldId: string) {
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => void (w.screen = { ...w.screen, curtain: true }))
  schedule(200)
}

/**
 * Opens the curtain: what waited behind it goes up (pages revealed first), into players'
 * Handouts too, and table screens fade back in.
 */
export async function openCurtain(worldId: string) {
  const before = await db.worlds.get(worldId)
  const held = before?.gmScreen?.held
  for (const id of held?.reveal ?? []) {
    const page = await db.entities.get(id)
    if (page && page.visibility !== 'players') await saveEntity({ ...page, visibility: 'players', updatedAt: Date.now() })
  }
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      w.screen = { ...w.screen, curtain: undefined }
      if (!held) return
      if (held.showing || held.spread) {
        w.showing = held.showing ?? null
        w.spread = held.spread ?? null
      }
      if (held.showingFor) w.showingFor = held.showingFor
      // Scene art put up (or taken down) behind the curtain.
      if (held.sceneArt !== undefined) w.sceneArt = held.sceneArt
      if (held.handouts.length) w.handouts = [...held.handouts, ...(w.handouts ?? []).filter((h) => !held.handouts.some((x) => x.id === h.id || sameHandout(x, h)))].slice(0, 100)
      if (w.gmScreen) w.gmScreen = { ...w.gmScreen, held: undefined }
    })
  schedule(200)
  // Ones shown to some players only never go to the group chat.
  const forAll = held?.handouts.filter((h) => !h.to?.length) ?? []
  if (forAll.length) linkInNote(await db.worlds.get(worldId), `New handout${forAll.length > 1 ? 's' : ''}: ${titlesInWords(forAll.map((h) => h.title))}. In the Common Room.`)
}

/** Undo for something shown behind the curtain: out of what's waiting, and what waited before back up (unless something else went up since). */
export async function unholdShown(worldId: string, shownId: string, before: HeldShow | undefined) {
  await hold(worldId, (h) => {
    const up = h.showing?.id === shownId
    return {
      ...h,
      showing: up ? (before?.showing ?? null) : h.showing,
      spread: up ? (before?.spread ?? null) : h.spread,
      handouts: before?.handouts.some((x) => x.id === shownId) ? h.handouts : h.handouts.filter((x) => x.id !== shownId),
    }
  })
}

/** Pages to reveal when the curtain opens (a scene started behind it). Returns an Undo that takes back only the ones it added. */
export async function holdReveals(worldId: string, ids: string[]) {
  const was = (await db.worlds.get(worldId))?.gmScreen?.held?.reveal ?? []
  const added = ids.filter((id) => !was.includes(id))
  if (added.length) await hold(worldId, (h) => ({ ...h, reveal: [...new Set([...h.reveal, ...added])] }))
  return async () => {
    if (added.length) await hold(worldId, (h) => ({ ...h, reveal: h.reveal.filter((id) => !added.includes(id)) }))
  }
}

/** In words for the GM: what's waiting behind the curtain, or '' for nothing. */
export function heldInWords(world: World) {
  const h = world.gmScreen?.held
  if (!h) return ''
  if (h.spread) return spreadTitle(h.spread, h.spread.items.length)
  if (h.showing) return h.showing.title.trim() || 'Untitled'
  return h.showingFor ? `${h.showingFor.title.trim() || 'Untitled'} (for some players)` : ''
}

export async function stopShowing(worldId: string) {
  await db.worlds.update(worldId, { showing: null, spread: null, showingFor: null })
  schedule(200)
}

/**
 * Shows something (as showToPlayers) with the usual note and Undo, for a slip of the finger: Undo
 * takes it off players' screens and out of their Handouts (unless it was there before), and puts
 * back what was up, unless the GM has shown something else since. Says whether it was shown (or is
 * waiting behind the curtain): false when it couldn't be, with the reason already said.
 */
export async function showWithUndo(worldId: string, what: Omit<Showing, 'id' | 'at'>, alsoUndo?: () => unknown) {
  const before = await db.worlds.get(worldId)
  if (!(await showToPlayers(worldId, what))) return false
  if (before?.screen?.curtain) {
    const held = (await db.worlds.get(worldId))?.gmScreen?.held?.showing
    toast(`“${held?.title.trim() || 'Untitled'}” is ready behind the curtain. It goes up when you open it.`, async () => {
      await setHeld(worldId, before.gmScreen?.held)
      await alsoUndo?.()
    })
    return true
  }
  const shown = (await db.worlds.get(worldId))?.showing
  if (!shown) return false
  const seen = await somebodySees(before)
  toast(`“${shown.title.trim() || 'Untitled'}” is ${seen ? 'on the players’ screens.' : READY_TO_SHOW}${isLiveMap(shown) ? ' It stays live: fog you clear or put back shows there at once.' : ''}`, async () => {
    await db.worlds
      .where('id')
      .equals(worldId)
      .modify((w) => {
        if (!(w.handouts ?? []).some((h) => h.id === shown.id)) return
        w.handouts = before?.handouts ?? (w.handouts ?? []).filter((h) => h.id !== shown.id)
        if (w.showing?.id === shown.id) {
          w.showing = before?.showing ?? null
          w.spread = before?.spread ?? null
        }
      })
    await alsoUndo?.()
    schedule(200)
  })
  return true
}

/** What's on players' screens now, in words for the GM, or '' for nothing: the handout or board, and the in-game clock. */
export function onScreensNow(world: World) {
  const shown = world.showing ? `${world.showing.title.trim() || 'Untitled'}${isLiveMap(world.showing) ? ' (live map)' : ''}` : ''
  const what = world.spread ? spreadTitle(world.spread, world.spread.items.length) : shown
  const parts = [what, world.gameTime ? 'the time of day' : '', world.sceneArt ? 'scene art' : ''].filter(Boolean)
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : (parts[0] ?? '')
}

/**
 * Takes everything off players' screens: what's shown (it stays in Handouts) and the in-game clock.
 * Returns a function that puts it all back (for Undo), or undefined if nothing was up.
 */
export async function clearPlayersScreens(worldId: string) {
  const before = await db.worlds.get(worldId)
  const clock = !!before?.gameTime
  const held = before?.gmScreen?.held
  const art = before?.sceneArt ?? null
  if (!before || (!before.showing && !before.spread && !before.showingFor && !clock && !held && !art)) return undefined
  await db.worlds.update(worldId, { showing: null, spread: null, showingFor: null, sceneArt: null })
  if (held) await setHeld(worldId, undefined)
  if (clock) await editClock(worldId, (c) => ({ ...c, shown: undefined }))
  schedule(200)
  return async () => {
    await db.worlds
      .where('id')
      .equals(worldId)
      .modify((w) => {
        // Unless something else has gone up since.
        if (w.showing || w.spread || w.showingFor) return
        w.showing = before.showing ?? null
        w.spread = before.spread ?? null
        w.showingFor = before.showingFor ?? null
      })
    if (art)
      await db.worlds
        .where('id')
        .equals(worldId)
        .modify((w) => void (w.sceneArt ??= art))
    if (held) await setHeld(worldId, held)
    if (clock) await editClock(worldId, (c) => ({ ...c, shown: true }))
    schedule(200)
  }
}

/** "Stop showing": clears players' screens, the in-game clock too, and what waits behind the curtain, with Undo. The curtain stays as it is. */
export async function stopShowingAll(worldId: string, curtain = false) {
  const undo = await clearPlayersScreens(worldId)
  // (what the session puts up is not a thing shown, and stays: said, or the table screen looks as if Stop hadn't worked, MAPSPLAY-26)
  const l = undo ? (await ownTableSession(worldId, liveSessionOf(worldId)))?.lectern : undefined
  const left = [l?.combat?.activeId && 'the turn order', l?.timers?.some((t) => !t.hidden) && 'the timers', l?.speaking && 'who’s speaking'].filter((x): x is string => !!x)
  const stays = left.length && !curtain && !l?.share?.off ? ` The table screen still has ${left.join(', ').replace(/, ([^,]*)$/, ' and $1')}.` : ''
  if (undo) toast(curtain ? 'Players’ screens are clear and nothing waits behind the curtain. It stays down.' : `Players’ screens are clear.${stays}`, undo)
}

/** "“A”, “B” and “C”", for a note about several handouts. */
export function titlesInWords(titles: string[]) {
  const q = titles.map((t) => `“${t.trim() || 'Untitled'}”`)
  return q.length > 1 ? `${q.slice(0, -1).join(', ')} and ${q[q.length - 1]}` : (q[0] ?? '')
}

/**
 * Shows everything on the GM's arranging board at once, laid out as arranged. Each one becomes a
 * handout (the same thing shown before keeps its handout), pages in `reveal` are revealed first,
 * and a map picture players mustn't see goes as their copy or not at all. Returns the spread's id
 * and a function that takes it all back (for Undo), or undefined when there was nothing to show.
 */
export async function showSpread(worldId: string, board: ShowBoard, reveal: Entity[] = []) {
  const before = await db.worlds.get(worldId)
  const instead = await unshowableImages(worldId)
  const blocked: string[] = []
  const items: { what: Omit<Showing, 'id' | 'at'>; spot: Spot & { noTitle?: boolean } }[] = []
  for (const it of board.items) {
    const what: Omit<Showing, 'id' | 'at'> = { kind: it.kind, title: it.title, assetId: it.assetId, entityId: it.entityId, text: it.text }
    if (what.kind === 'image' && what.assetId && instead.has(what.assetId)) {
      const safe = instead.get(what.assetId)
      if (!safe) {
        blocked.push(what.title)
        continue
      }
      what.assetId = safe
    }
    if (what.kind === 'image' && it.assetId) what.title = await headingForPlayers(worldId, [it.assetId, what.assetId!], what.title)
    if (what.kind === 'page' && !(what.entityId && (await db.entities.get(what.entityId)))) continue
    items.push({ what, spot: { x: it.x, y: it.y, w: it.w, h: it.h, ...(it.noTitle ? { noTitle: true } : {}) } })
  }
  if (blocked.length)
    warnUntilClosed(`${titlesInWords(blocked)} ${blocked.length > 1 ? 'are full pictures of fogged maps' : 'is the full picture of a fogged map'}, so players can’t be shown ${blocked.length > 1 ? 'them' : 'it'}. Open the map once so the app can make the fogged copy, then put that on the spread.`)
  if (!items.length) return undefined
  // Behind the curtain: the spread, its handouts and its reveals wait until it opens.
  if (await curtainDown(worldId)) {
    const was = before?.gmScreen?.held
    const at = Date.now()
    const id = newId()
    await hold(worldId, (h) => {
      const old = [...h.handouts, ...(before?.handouts ?? [])]
      const fresh: Showing[] = items.map(({ what }, i) => ({ ...what, id: old.find((x) => sameHandout(x, what))?.id ?? newId(), at: at - i }))
      return {
        showing: null,
        spread: { id, at, ...(board.title?.trim() ? { title: board.title.trim() } : {}), items: items.map(({ spot }, i) => ({ ...spot, handoutId: fresh[i].id })) },
        handouts: [...fresh, ...h.handouts.filter((x) => !fresh.some((f) => f.id === x.id || sameHandout(f, x)))],
        reveal: [...new Set([...h.reveal, ...reveal.filter((p) => p.visibility !== 'players').map((p) => p.id)])],
      }
    })
    return { id, undo: () => setHeld(worldId, was) }
  }
  const revealed: Entity[] = []
  for (const p of reveal) {
    const now = await db.entities.get(p.id)
    if (!now || now.visibility === 'players') continue
    revealed.push(now)
    await db.entities.update(p.id, { visibility: 'players', updatedAt: Date.now() })
  }
  const at = Date.now()
  const spread: Spread = { id: newId(), at, ...(board.title?.trim() ? { title: board.title.trim() } : {}), items: [] }
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      const old = w.handouts ?? []
      // Newest first, in the board's order; one shown before keeps its handout, so players aren't told it's new.
      const fresh: Showing[] = items.map(({ what }, i) => ({ ...what, id: old.find((h) => sameHandout(h, what))?.id ?? newId(), at: at - i }))
      w.handouts = [...fresh, ...old.filter((h) => !fresh.some((f) => f.id === h.id || sameHandout(f, h)))].slice(0, 100)
      spread.items = items.map(({ spot }, i) => ({ ...spot, handoutId: fresh[i].id }))
      w.spread = spread
      w.showing = null
    })
  schedule(200)
  linkInNote(await db.worlds.get(worldId), `New handouts: ${titlesInWords(items.map((i) => i.what.title))}. They’re in the Common Room.`)
  const undo = async () => {
    await db.transaction('rw', db.entities, async () => {
      for (const p of revealed) await db.entities.update(p.id, { visibility: p.visibility, updatedAt: Date.now() })
    })
    await db.worlds
      .where('id')
      .equals(worldId)
      .modify((w) => {
        if (w.spread?.id !== spread.id) return
        w.handouts = before?.handouts ?? []
        w.spread = before?.spread ?? null
        w.showing = before?.showing ?? null
      })
    schedule(200)
  }
  return { id: spread.id, undo }
}

/** One of several handouts up now, with where it sits. */
export type SpreadItem = Spread['items'][number] & { handout: Showing }

/**
 * The handouts up now (World.spread) that players get, each with its spot: as public.player_view
 * sends them, so the players' screen on the GM's own device shows no more than a player's phone.
 */
export function useSpreadItems(world: World | null | undefined, shared?: boolean): SpreadItem[] {
  const worldId = world?.id ?? ''
  const entities = useVisibleEntities(worldId)
  const maps = useLiveQuery(() => db.maps.where({ worldId }).toArray(), [worldId]) ?? []
  if (!world?.spread) return []
  // On the table screen (shared), not a page that's revealed to this player alone either.
  const forAll = entities.filter((e) => e.visibility === 'players' && !(shared && e.secretForYou))
  const shown = new Map(visibleHandouts(world, forAll, false, maps).map((h) => [h.id, h]))
  return world.spread.items.flatMap((i) => {
    const handout = shown.get(i.handoutId)
    return handout ? [{ ...i, handout }] : []
  })
}

/** Reading order for a list: top to bottom, then left to right (things roughly level count as one row). */
export const readingOrder = <T extends Spot>(items: T[]) => [...items].sort((a, b) => Math.round(a.y / 12) - Math.round(b.y / 12) || a.x - b.x)

/** One handout on the table: a picture with its name under it, or a page or text as a sheet of paper. */
export function SpreadPiece({ showing, worldId, noTitle, preview, shared }: { showing: Showing; worldId: string; noTitle?: boolean; preview?: boolean; shared?: boolean }) {
  return (
    <>
      <ShowingView showing={showing} worldId={worldId} big fixed preview={preview} shared={shared} />
      {!noTitle && <div className="spread-name">{showing.title}</div>}
    </>
  )
}

/**
 * Several handouts at once. On the players' screen (big) they sit as the GM arranged them, on a
 * 16:9 table that scales to the window, text and all; on a phone or in the Common Room they're a
 * list, one under another, in reading order.
 */
export function SpreadView({ items, worldId, big, shared }: { items: SpreadItem[]; worldId: string; big?: boolean; shared?: boolean }) {
  if (big)
    return (
      <div className="spread-stage">
        {items.map((i, n) => (
          <div key={i.handoutId} className={`spread-item kind-${i.handout.kind} ${i.noTitle ? 'no-name' : ''}`} style={{ left: `${i.x}%`, top: `${i.y}%`, width: `${i.w}%`, height: `${i.h}%`, zIndex: n + 1 }}>
            <SpreadPiece showing={i.handout} worldId={worldId} noTitle={i.noTitle} shared={shared} />
          </div>
        ))}
      </div>
    )
  return (
    <ul className="spread-list">
      {readingOrder(items).map((i) => (
        <li key={i.handoutId} className="handout-paper">
          <div className="handout-title">{i.handout.title}</div>
          <ShowingView showing={i.handout} worldId={worldId} />
        </li>
      ))}
    </ul>
  )
}

/** How large a shown text is written: a line or two for the whole table to read, a longer letter as before. */
const letterSize = (text: string) => {
  // (a line of its own takes the room of a good few letters)
  const room = text.length + 40 * (text.match(/\n/g)?.length ?? 0)
  return room <= 160 ? 'short' : room <= 600 ? 'middling' : 'long'
}

/** What's being shown, as players see it: never a secret passage or a page they can't see. */
export function ShowingView({
  showing,
  worldId,
  big,
  preview,
  fixed,
  shared,
}: {
  showing: Showing
  worldId: string
  big?: boolean
  preview?: boolean
  /** A map keeps all of itself in view and can't be moved (the players' screen, a piece among several). */
  fixed?: boolean
  /** On the table screen, which the whole table may see: nothing that's for this player alone. */
  shared?: boolean
}) {
  const entities = useVisibleEntities(worldId)
  const strip = shared ? stripForTable : stripSecrets
  const live = isLiveMap(showing)
  // On the table screen, a map's picture is always the players' copy, even if the GM put
  // something secret on the map after showing it (the builder then redraws that very picture).
  const maps = useLiveQuery(async () => (shared && showing.kind === 'image' && !live ? db.maps.where({ worldId }).toArray() : []), [shared, showing.kind, live, worldId])
  const instead = maps && showing.assetId ? unshowableIn(maps) : undefined
  const withheld = !!shared && (!maps || (!!instead?.has(showing.assetId!) && !instead.get(showing.assetId!)))
  const assetId = instead?.has(showing.assetId!) ? instead.get(showing.assetId!) : showing.assetId
  const image = useAssetUrl(showing.kind === 'image' && !live && !withheld ? assetId : undefined)
  // preview: the GM's arranging board, showing a page not revealed yet as players will see it once it is.
  const page = showing.kind === 'page' ? entities.find((e) => e.id === showing.entityId && (preview || e.visibility === 'players') && !(shared && e.secretForYou)) : undefined
  const pageImage = useAssetUrl(page?.imageId)
  const cantKeep = useCantKeepPictures()
  // A picture that never arrives says so, rather than "Loading" forever.
  const [slow, setSlow] = useState<string>()
  useEffect(() => {
    if (showing.kind !== 'image' || live || image || withheld) return
    const t = setTimeout(() => setSlow(showing.id), 8000)
    return () => clearTimeout(t)
  }, [showing.kind, live, showing.id, image, withheld])
  return (
    <div className={`showing-view ${big ? 'big' : ''}`}>
      {showing.kind === 'image' &&
        (live ? (
          // A map: the players' copy, with the pins they may see, following the fog while it's up.
          <LiveMap showing={showing} worldId={worldId} big={fixed} />
        ) : image ? (
          <img src={image} alt={showing.title} />
        ) : withheld && maps ? (
          <p className="muted">This map has secrets on it now, so it isn’t on the table screen. Show it again from the map.</p>
        ) : (
          <p className="muted">{cantKeep ? CANT_KEEP_PICTURES : slow === showing.id ? 'This picture hasn’t reached this device. Ask your GM to show it again.' : 'Loading the picture…'}</p>
        ))}
      {showing.kind === 'text' && showing.cards && <CardsView showing={showing} big={big} />}
      {showing.kind === 'text' && !showing.cards && (
        // A letter or a note is on parchment, in letters as large as its length allows (MAPSPLAY-25).
        <div className={`handout-paper shown-letter ${letterSize(strip(showing.text ?? ''))}`}>
          <Markdown text={strip(showing.text ?? '')} entities={entities} worldId={worldId} showSecrets={false} allHeadings stillLinks={big} />
        </div>
      )}
      {showing.kind === 'page' &&
        (page ? (
          <>
            {pageImage && <img src={pageImage} alt={page.name} />}
            {!pageImage && page.imageId && cantKeep && <p className="muted">{CANT_KEEP_PICTURES}</p>}
            {page.summary && <p className="lead">{linkWordsOnly(page.summary)}</p>}
            <Markdown text={shared ? stripForTable(page.body) : page.body} entities={entities} worldId={worldId} showSecrets={false} stillLinks={big} />
          </>
        ) : (
          <p className="muted">{shared && entities.some((e) => e.id === showing.entityId && e.secretForYou) ? 'This page isn’t on the table screen.' : 'This page isn’t revealed to players.'}</p>
        ))}
    </div>
  )
}

const seenKey = (worldId: string) => `codex.seenShowing.${worldId}`
const readSeen = (worldId: string) => {
  try {
    return localStorage.getItem(seenKey(worldId)) ?? ''
  } catch {
    return ''
  }
}

/** "3 handouts": what several at once are called when the GM gave them no heading. */
export const spreadTitle = (spread: Pick<Spread, 'title'>, count: number) => spread.title?.trim() || `${count} handouts`

/**
 * Whether the player is busy with something here: typing (a text box, a list or anything editable has
 * the focus) or an open box of the app. A map the GM puts up then waits for them (a banner) instead of
 * taking them away from it.
 */
function busyHere() {
  const at = document.activeElement
  if (at instanceof HTMLElement && (at.isContentEditable || at.matches('textarea, select, input:not([type=button], [type=submit], [type=reset], [type=checkbox], [type=radio], [type=range], [type=color], [type=file], [type=image])'))) return true
  return !!document.querySelector('dialog[open], [role="dialog"], .modal-backdrop')
}

/**
 * For players: pops up whatever the GM shows, once; a button brings it back. A live map (from a map's
 * own "Show players") goes straight to the map, full screen over wherever they were (LiveMapLayer),
 * unless they're typing or have a box open: then a banner offers it. Back leaves them where they were,
 * with the same button to go back to it while it's up; a new showing (another map, or the same one
 * shown again) comes up again, and when the GM stops showing it closes by itself.
 */
export function ShowingPopup({ world }: { world: World }) {
  const [seen, setSeen] = useState(() => readSeen(world.id))
  const items = useSpreadItems(world)
  const showing = world.showing
  // A live map: whether it opened full screen or waits for them, decided once for each showing, before
  // anything is drawn (so a box the last showing had open doesn't count).
  const liveMap = !world.spread && showing && isLiveMap(showing) ? showing : undefined
  const [jump, setJump] = useState<{ key: string; now: boolean }>()
  useLayoutEffect(() => {
    if (!liveMap || seen === liveMap.id || jump?.key === liveMap.id) return
    // (it reads the page as it stands, so it can only be decided once it's drawn)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setJump({ key: liveMap.id, now: !busyHere() })
  }, [liveMap, seen, jump])
  // Drawings and rulers on the map belong to its showing: when the GM stops showing it or shows another, they go.
  const memberOf = world.shared?.memberOf
  const liveId = liveMap?.id
  const liveMapId = liveMap?.mapId ? gmIdOf(liveMap.mapId) : undefined
  useEffect(() => {
    if (memberOf) forShowing(memberOf, liveId, liveMapId)
  }, [memberOf, liveId, liveMapId])
  // “See the map” on “Your turn!” (src/atTheTable.tsx): straight to the map, whatever was picked before.
  useEffect(() => {
    if (!liveId) return
    const see = () => {
      setJump({ key: liveId, now: true })
      setSeen('')
    }
    window.addEventListener(SEE_THE_MAP, see)
    return () => window.removeEventListener(SEE_THE_MAP, see)
  }, [liveId])
  // Several at once: seen once its handouts were, so moving them about on the TV doesn't pop it up again.
  const now = world.spread
    ? items.length
      ? { key: `spread:${items.map((i) => i.handoutId).sort().join(',')}`, title: spreadTitle(world.spread, items.length), body: <SpreadView items={items} worldId={world.id} /> }
      : undefined
    : showing
      ? // A card turned over pops it up again, so nobody misses the moment.
        { key: showing.cards ? `${showing.id}:${cardsUp(showing)}` : showing.id, title: showing.title, body: <ShowingView showing={showing} worldId={world.id} /> }
      : undefined
  if (!now) return null
  const close = () => {
    try {
      localStorage.setItem(seenKey(world.id), now.key)
    } catch {
      // Storage blocked: it just closes for now.
    }
    setSeen(now.key)
  }
  if (seen === now.key)
    return (
      <button className="showing-reopen" onClick={() => setSeen('')}>
        <Ico as={Television} /> Your GM is showing: {now.title}
      </button>
    )
  if (liveMap) {
    // (deciding: nothing for the moment before it's drawn)
    if (jump?.key !== liveMap.id) return null
    if (!jump.now)
      return (
        <div className="map-up-banner" role="status">
          <Ico as={MapTrifold} /> <span>Your GM put a map up.</span>
          <button type="button" className="primary" onClick={() => setJump({ key: liveMap.id, now: true })}>
            Open the map
          </button>
          {/* (closed as Back closes it: the button to go back to it then opens the map itself) */}
          <button
            type="button"
            className="ghost"
            onClick={() => {
              setJump({ key: liveMap.id, now: true })
              close()
            }}
          >
            Later
          </button>
        </div>
      )
    return <LiveMapLayer showing={liveMap} world={world} onBack={close} />
  }
  return (
    <ShowingModal title={now.title} close={close}>
      {now.body}
    </ShowingModal>
  )
}

/**
 * A live map on a player's own device, full screen over wherever they were: a bar with Back, the map's
 * title as players know it and a Live light, the map filling the rest (drag and pinch), and their own
 * tokens to move with the strip along the bottom (src/liveMapPlay.tsx). Escape is Back too (after a
 * help tip pinned open, which it closes first). It takes the focus (on Back) while it's open and gives
 * it back to where it was when it closes.
 */
function LiveMapLayer({ showing, world, onBack }: { showing: Showing; world: World; onBack: () => void }) {
  const worldId = world.id
  const back = useRef(onBack)
  const backButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    back.current = onBack
  })
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('.modal-backdrop, .help[data-pinned]') && back.current()
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [])
  useEffect(() => {
    const was = document.activeElement
    backButton.current?.focus()
    return () => {
      if (was instanceof HTMLElement && was.isConnected) was.focus()
    }
  }, [])
  return (
    <section className="live-map-layer" role="dialog" aria-modal="true" aria-label={`Map: ${showing.title}`}>
      <header className="live-map-layer-bar">
        <button type="button" className="ghost live-map-back" onClick={onBack} ref={backButton}>
          <Ico as={CaretLeft} /> Back
        </button>
        <h2>{showing.title}</h2>
        <span className="live-map-end">
          <span className="live-map-live" title="Your GM is showing this map now. It changes as they uncover it.">
            <span className="live-dot" /> Live
          </span>
          <RedHand world={world} />
        </span>
      </header>
      <LiveMap showing={showing} worldId={worldId} play />
    </section>
  )
}

function ShowingModal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useDialog(close)
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal showing-modal" role="dialog" aria-modal="true" aria-label={title} ref={ref} tabIndex={-1}>
        <header>
          <h2><Ico as={Television} /> {title}</h2>
          <button className="ghost" onClick={close} aria-label="Close">
            ×
          </button>
        </header>
        {children}
      </div>
    </div>
  )
}

/**
 * For the GM: a reminder of what players can see right now, with a way to stop. "Stop showing" is
 * always in the same spot, curtain or not, so a quick tap to end a showing never opens the curtain:
 * behind it, Stop showing clears what waits there (and anything still on phones) and the curtain
 * stays down. Opening it is its own button, set apart.
 */
export function ShowingBanner({ world }: { world: World }) {
  const what = onScreensNow(world)
  const curtain = !!world.screen?.curtain
  const phone = useNarrow()
  const { pathname } = useLocation()
  const seen = useSomebodySees(world, !!what)
  if (!what && !curtain) return null
  // On a phone, on the very map that is live, the map needs the room: one slim line (6.3a). What it is and where else it shows is in Show players.
  if (phone && !curtain && !world.spread && isLiveMap(world.showing) && !!world.showing?.mapId && pathname.endsWith(`/maps/${world.showing.mapId}`))
    return (
      <div className="player-banner showing-banner slim" role="group" aria-label="On players’ screens">
        <span className="live-dot" aria-hidden />
        <strong>Live</strong>
        <button type="button" className="link" onClick={() => stopShowingAll(world.id, false)} aria-label="Stop showing" title="Take this map off players’ screens">
          Stop
        </button>
      </div>
    )
  // On a phone, one line (SESSION-24): what players see, and Stop. The table screen's own button is in Show players.
  if (phone && !curtain)
    return (
      <div className="player-banner showing-banner one-line" role="group" aria-label="On players’ screens">
        <Ico as={Television} />
        <span title={what}>
          <span className="sr-only">{seen ? 'Showing players: ' : 'Ready to show: '}</span>
          <strong>{what}</strong>
        </span>
        <button className="primary" onClick={() => stopShowingAll(world.id, false)} title="Take it all off players’ screens">
          Stop showing
        </button>
      </div>
    )
  const held = curtain ? heldInWords(world) : ''
  const anything = !!what || !!held || !!world.showingFor || !!world.gmScreen?.held
  return (
    <div className="player-banner showing-banner">
      <Ico as={Television} />{' '}
      {curtain ? (
        <span>
          The curtain is down on the table screen{held ? <>: <strong>{held}</strong> waits behind it</> : ''}.
          {what && (
            <>
              {' '}Still on players’ phones: <strong>{what}</strong>.
            </>
          )}
        </span>
      ) : (
        <span>
          {seen ? 'Showing players: ' : 'Ready to show: '}
          <strong>{what}</strong>
        </span>
      )}
      {curtain && (
        <button className="ghost" onClick={() => openCurtain(world.id)} title="Take the curtain off the table screen: what waits behind it goes up on players’ screens">
          Open the curtain
        </button>
      )}
      <TableScreenButton world={world} />
      {anything && (
        <button
          className="primary"
          onClick={() => stopShowingAll(world.id, curtain)}
          title={curtain ? 'Take it all down and clear what waits behind the curtain. The curtain stays down.' : 'Take it all off players’ screens'}
        >
          Stop showing
        </button>
      )}
      <Help topic="stopShowing" />
    </div>
  )
}

/**
 * The one "Table screen" button and, beside it, "Usable with a touchscreen" (13c, 13.1a, 13.2a): a tick
 * kept on this device (src/tableTouch.ts), offered only in the GM's own copy of a world with a game.
 * Unticked it opens the table screen for a TV in a new tab, as it always did; ticked, the same screen with
 * touch on (the master screen, src/masterScreen.tsx, at its own address) in a window of its own. Nobody
 * at the table can turn it on or off: neither screen offers it. `icon`: the panel heading's own look.
 */
function TableScreenButton({ world, icon }: { world: World; icon?: boolean }) {
  const building = useBuilding(world)
  const ticked = useTableTouch()
  const offered = !building && !world.shared
  const touch = offered && ticked
  return (
    <span className="table-screen-pick">
      <Link
        className="button"
        to={touch ? masterPath(world.id) : screenPath(world.id)}
        target="_blank"
        onClick={touch ? inOwnWindow : undefined}
        aria-label={touch ? 'Open the table screen, usable with a touchscreen' : 'Open the table screen'}
        title={
          touch
            ? 'Open the table screen for a touchscreen in the middle of the table that everyone can reach, in a window of its own: the map you show, to move tokens on'
            : 'Open the table screen, for a TV or second monitor at the table'
        }
      >
        {icon && <Ico as={touch ? DeviceTablet : ArrowSquareOut} />} Table screen
      </Link>
      {offered && (
        <span className="table-touch">
          <label className="check" title="Only this device remembers it. Nobody at the table can change it.">
            <input type="checkbox" checked={ticked} onChange={(e) => setTableTouch(e.target.checked)} />
            Usable with a touchscreen
          </label>
          <Help topic="tableTouch" keep />
        </span>
      )}
    </span>
  )
}

/**
 * Opens the table screen with touch on (the master screen) in a window of its own (a browser's plain window, with no tabs, that can be
 * dragged to another screen or a touchscreen), as big as the screen. Never sharing anything with this
 * tab (noopener): the live session is this tab's own. In the desktop app, or with a key held (a new tab,
 * say), the link does as any link does.
 */
function inOwnWindow(e: ReactMouseEvent<HTMLAnchorElement>) {
  if (inApp() || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  e.preventDefault()
  window.open(e.currentTarget.href, '_blank', `noopener,popup,width=${screen.availWidth},height=${screen.availHeight}`)
}

/**
 * Puts a board up on players' screens: pages on it not revealed yet get the usual review first, then
 * everything goes up as arranged, with Undo. Returns the spread's id, or undefined if nothing went up.
 */
export async function putUpBoard(worldId: string, board: ShowBoard, entities: Entity[], ask: Parameters<typeof askToReveal>[0]) {
  const byId = new Map(entities.map((e) => [e.id, e]))
  // A page deleted since it went on the board just drops off.
  const items = board.items.filter((i) => i.kind !== 'page' || (!!i.entityId && byId.has(i.entityId)))
  if (!items.length) return undefined
  const hidden = items.flatMap((i) => {
    const e = i.kind === 'page' ? byId.get(i.entityId!) : undefined
    return e && e.visibility !== 'players' ? [e] : []
  })
  if (hidden.length) {
    const one = hidden.length === 1
    const ok = await askToReveal(ask, hidden, {
      title: one ? `Reveal “${hidden[0].name}” to players and show it with the rest?` : `Reveal ${hidden.length} pages to players and show them with the rest?`,
      note: `Every player can read ${one ? 'it' : 'them'} from now on, and ${one ? 'it goes' : 'they go'} on their screens.`,
      confirm: 'Reveal and show',
    })
    if (!ok) return undefined
  }
  const done = await showSpread(worldId, { ...board, items }, hidden)
  if (!done) return undefined
  await saveShowBoard(worldId, { ...board, shown: done.id, changed: undefined })
  const waiting = await curtainDown(worldId)
  toast(`${titlesInWords(items.map((i) => i.title))} ${items.length > 1 ? 'are' : 'is'} ${waiting ? 'ready behind the curtain.' : (await somebodySees(await db.worlds.get(worldId))) ? 'on the players’ screens.' : READY_TO_SHOW}`, done.undo, hidden.length && !waiting ? 'Undo (and hide again)' : undefined)
  return done.id
}

/**
 * The GM's boards, each ready to go up with one tap, and the way to the arranging screen (to make
 * or change one): the Spreads tab of Show players, at the Lectern and on the Show players screen.
 */
function ShowBoards({ world, sceneIds }: { world: World; sceneIds?: string[] }) {
  const entities = useVisibleEntities(world.id)
  const { ask, dialog } = useReview()
  // Which board the arranging screen opens on: one picked here, or (null) the board in hand.
  const [open, setOpen] = useState<string | null>()
  const [fresh, setFresh] = useState(false)
  const boards = showBoardsOf(world).filter((b) => b.items.length)
  return (
    <div className="show-boards">
      {boards.length > 0 && (
        <ul className="show-board-list" aria-label="Spreads ready to show">
          {boards.map((b) => {
            const live = !!world.spread && world.spread.id === b.shown
            return (
              <li key={b.id} className={live ? 'on' : ''}>
                <button
                  className="show-board-go"
                  disabled={live && !b.changed}
                  aria-pressed={live}
                  title={live ? (b.changed ? 'Show the changes on players’ screens' : 'On players’ screens now') : `Put all ${b.items.length} on players’ screens`}
                  onClick={() => putUpBoard(world.id, b, entities, ask)}
                >
                  <Ico as={Television} /> <span className="grow-text-line">{b.name}</span>
                  <span className="muted small">{live ? (b.changed ? 'update' : 'showing') : b.items.length}</span>
                </button>
                <button className="ghost small" onClick={() => setOpen(b.id)} aria-label={`Arrange ${b.name}`}>
                  Arrange
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {/* “+ New spread” opens an empty spread; one already made opens from Arrange beside it. */}
      <button
        type="button"
        className="show-several new-board"
        onClick={() => {
          setFresh(true)
          setOpen(null)
        }}
      >
        + New spread
      </button>
      {open !== undefined && (
        <Suspense fallback={null}>
          <ArrangeBoard
            world={world}
            sceneIds={sceneIds}
            boardId={open ?? undefined}
            fresh={fresh && open === null}
            onClose={() => {
              setOpen(undefined)
              setFresh(false)
            }}
          />
        </Suspense>
      )}
      {dialog}
    </div>
  )
}

/**
 * A button that puts one thing up at once is named for what it sends (the owner's 23b): “Show players”
 * is only ever the panel (the Lectern's, and the screen of that name that keeps Handouts).
 */
export const showThis = (kind: Showing['kind']) => ({ image: 'Show this picture', page: 'Show this page', text: 'Show this text' })[kind]
/** The button that puts a map up live (ShowMapButton), and the map tool that holds it. */
export const SHOW_MAP = 'Show this map (live)'

/**
 * A one-click "show this" button, for pages and pictures. A picture goes out called what players
 * may know it as (pictureTitles), asking first when it belongs to a page or map they can't see.
 */
export function ShowButton({ worldId, what, disabled }: { worldId: string; what: Omit<Showing, 'id' | 'at'>; disabled?: string }) {
  const { askTitle, dialog } = usePictureTitle()
  const show = async () => {
    if (what.kind !== 'image' || !what.assetId) return void showWithUndo(worldId, what)
    const title = await askTitle(await pictureTitleOf(worldId, what.assetId))
    if (title !== null) await showWithUndo(worldId, { ...what, title })
  }
  return (
    <>
      <button type="button" title={disabled || 'Put this on every player’s screen'} disabled={!!disabled} onClick={show}>
        <Ico as={Television} /> {showThis(what.kind)}
      </button>
      {dialog}
    </>
  )
}

/**
 * "Show to…": the same as Show players, for some players only (it pops up on their phones, never on
 * the TV or anyone else's). `only`: the players who may be picked (a page revealed to some players
 * by name can go only to them); `preset`: ticked to start with.
 */
export function ShowToSome({ worldId, what, only, preset }: { worldId: string; what: Omit<Showing, 'id' | 'at' | 'to'>; only?: string[]; preset?: string[] }) {
  const world = useLiveQuery(() => db.worlds.get(worldId), [worldId])
  const all = useWorldPlayers(world, [])
  const players = only ? all.filter((p) => only.includes(p.userId)) : all
  const [to, setTo] = useState<string[]>(preset ?? [])
  const [open, setOpen] = useState(false)
  const { askTitle, dialog } = usePictureTitle()
  if (!world?.cloud?.enabled || !players.length) return null
  const chosen = players.filter((p) => to.includes(p.userId))
  const go = async () => {
    let title = what.title
    if (what.kind === 'image' && what.assetId) {
      const t = await askTitle(await pictureTitleOf(worldId, what.assetId))
      if (t === null) return
      title = t
    }
    const waits = await curtainDown(worldId)
    const undo = await showToSome(worldId, { ...what, title }, chosen.map((p) => p.userId))
    if (!undo) return
    setOpen(false)
    const names = chosen.map((p) => p.name)
    const who = `${titlesInWords(names).replace(/[“”]/g, '')}’s phone${names.length > 1 ? 's' : ''}`
    toast(waits ? `“${title.trim() || 'Untitled'}” waits behind the curtain. It goes to ${who} when you open it.` : `“${title.trim() || 'Untitled'}” is on ${who}, and nobody else’s.`, undo)
  }
  return (
    <span className="show-to">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} title="Show it to some players only, on their phones">
        <Ico as={DeviceMobile} /> Show to…
      </button>
      {open && (
        <span className="show-to-pick card" role="group" aria-label="Show to which players">
          {players.map((p) => (
            <label key={p.userId} className="inline-check small">
              <input type="checkbox" checked={to.includes(p.userId)} onChange={(e) => setTo(e.target.checked ? [...to, p.userId] : to.filter((x) => x !== p.userId))} />
              {playerLabel(p)}
            </label>
          ))}
          <button type="button" className="primary small" disabled={!chosen.length} onClick={() => void go()}>
            {chosen.length ? `Show to ${chosen.map((p) => p.name).join(', ')}` : 'Pick who sees it'}
          </button>
          <Help topic="showToSome" keep />
        </span>
      )}
      {dialog}
    </span>
  )
}

/**
 * "Show this map (live)" on a map: puts the map on every player's screen as players may see it (their copy
 * of the picture: the fog kept, GM-only pieces and labels left out; and only the pins they can see),
 * by the same road as any picture (showWithUndo), so the note, Undo and Handouts are the same. A map
 * players can't see goes out under a name the GM gives it (asked first). While it's up it stays
 * live (src/liveMap.tsx); the button then says so.
 */
function useShowMap(world: World | null | undefined) {
  const { askTitle, dialog } = usePictureTitle()
  const review = useReview()
  const [busy, setBusy] = useState(false)
  const shown = world && !world.spread && isLiveMap(world.showing) ? world.showing! : undefined
  /** Whether this map is the one up live now. */
  const isUp = (m: WorldMap) => !!shown && (shown.mapId === m.id || (!shown.mapId && !!shown.assetId && mapPictureIds(m).includes(shown.assetId)))
  const show = async (given: WorldMap) => {
    setBusy(true)
    let map = given
    // Revealed here but not shown after all (the fog's copy failed): it goes back to GM only.
    let revealed = false
    let pinsBack: (() => Promise<void>) | undefined
    let done = false
    const hideAgain = async () => {
      await db.maps.update(given.id, { visibility: 'gm' })
      await pinsBack?.()
    }
    try {
      // A GM-only map goes out as a bare picture: say so, and offer to reveal it first (JOURNEYS-1).
      if (map.visibility === 'gm' && !world?.hideGame) {
        const { how, pins } = await askMapFirst(review.ask, map)
        if (how === null) return
        if (how === 'ok') {
          await db.maps.update(map.id, { visibility: 'players' })
          map = { ...map, visibility: 'players' }
          revealed = true
          pinsBack = (await pins?.done())?.undo
        }
      }
      // The players' copy of a fogged map has to be there (and up to date) before it can go anywhere.
      if (map.fog?.on) {
        await renderPlayerFog(map.id).catch(() => {})
        if (!(await db.maps.get(map.id))?.fog?.imageId) {
          toast(`The players’ copy of this map, with its fog, couldn’t be made just now, so nothing was shown. Try “${SHOW_MAP}” again in a moment.`)
          return
        }
      }
      const title = await askTitle(map.visibility === 'players' ? { title: map.name } : { title: A_MAP, secret: map.name }, true)
      if (title === null) return
      // This device keeps it live (see fogChangedHere). Players are sent the map's id only if they can see the map.
      fogChangedHere(map.id)
      done = await showWithUndo(map.worldId, { kind: 'image', title, assetId: map.imageId, live: true, ...(map.visibility === 'players' ? { mapId: map.id } : {}) }, revealed ? hideAgain : undefined)
    } finally {
      if (revealed && !done) await hideAgain()
      setBusy(false)
    }
  }
  return {
    isUp,
    show,
    busy,
    dialogs: (
      <>
        {dialog}
        {review.dialog}
      </>
    ),
  }
}

/** The button on a map's own page (the Maps tab of Show players has one per map). */
export function ShowMapButton({ map, world }: { map: WorldMap; world: World | null | undefined }) {
  const { isUp, show, busy, dialogs } = useShowMap(world)
  return (
    <>
      {isUp(map) ? (
        <span className="map-live-chip" role="status" title="This map is on players’ screens now. Fog you clear or put back, and pins you reveal, show there at once. “Stop showing” at the top takes it down.">
          <span className="live-dot" /> On players’ screens
        </span>
      ) : (
        <button type="button" disabled={busy} onClick={() => void show(map)} title="Put this map on every player’s screen, as players may see it: fog kept, GM-only pins and pieces left out. It stays live while it’s up.">
          <Ico as={Television} /> <span className="tool-word">{SHOW_MAP}</span>
        </button>
      )}
      {dialogs}
    </>
  )
}

/**
 * The Maps tab of Show players (the owner's 7.3a, JOURNEYS-26): each map goes up live, with the pins and
 * tokens players may see, as from its own page; “As a plain picture” is the second choice, the bare
 * picture that used to be all a map gave here (it was listed among the pictures, without a word).
 */
function MapsPicker({ world, sceneIds }: { world: World; sceneIds: string[] }) {
  const maps = useLiveQuery(() => db.maps.where({ worldId: world.id }).toArray(), [world.id])
  const { isUp, show, busy, dialogs } = useShowMap(world)
  const { askTitle, dialog } = usePictureTitle()
  const [find, setFind] = useState('')
  if (!maps) return null
  if (!maps.length)
    return (
      <p className="muted small">
        No maps in this world yet. <Link to={`${worldPath(world.id)}/maps`}>Draw or upload one</Link>, and it can go up from here.
      </p>
    )
  const plain = async (m: WorldMap) => {
    // (the players' copy of a fogged map, as it stands now)
    if (m.fog?.on) await renderPlayerFog(m.id).catch(() => {})
    const title = await askTitle(m.visibility === 'players' ? { title: m.name } : { title: A_PICTURE, secret: m.name })
    if (title !== null) await showWithUndo(world.id, { kind: 'image', title, assetId: m.imageId })
  }
  // This scene's own map first (the one that shows its place), then the newest.
  const first = (m: WorldMap) => !!m.locationId && sceneIds.includes(m.locationId)
  const needle = find.trim().toLowerCase()
  const listed = maps.filter((m) => !needle || m.name.toLowerCase().includes(needle)).sort((a, b) => Number(first(b)) - Number(first(a)) || b.createdAt - a.createdAt)
  return (
    <div className="show-maps">
      {maps.length > 6 && <input type="search" className="search" placeholder="Find a map…" aria-label="Find a map" value={find} onChange={(e) => setFind(e.target.value)} />}
      {listed.length === 0 && <p className="muted small">No map’s name has “{find.trim()}” in it.</p>}
      <ul className="show-maps-list">
        {listed.map((m) => (
          <li key={m.id} className="show-map-row">
            <MapThumb map={m} />
            <span className="show-map-name">
              <strong>{m.name}</strong>
              {m.visibility !== 'players' && (
                <span className="muted small">
                  <Ico as={Lock} /> GM only
                </span>
              )}
            </span>
            <span className="show-map-buttons">
              {isUp(m) ? (
                <span className="map-live-chip" role="status">
                  <span className="live-dot" /> On players’ screens
                </span>
              ) : (
                <button type="button" className="primary" disabled={busy} aria-label={`Show “${m.name}” live`} title="With the pins and tokens players may see. It stays live while it’s up." onClick={() => void show(m)}>
                  <Ico as={Television} /> Show live
                </button>
              )}
              <button type="button" className="ghost small" disabled={busy} aria-label={`Show “${m.name}” as a plain picture`} title="Only its picture, with no pins and no tokens. It doesn’t change while it’s up." onClick={() => void plain(m)}>
                As a plain picture
              </button>
            </span>
          </li>
        ))}
      </ul>
      {dialogs}
      {dialog}
    </div>
  )
}

function MapThumb({ map }: { map: WorldMap }) {
  const url = useAssetUrl(map.imageId)
  return <span className="show-map-thumb">{url && <img src={url} alt="" loading="lazy" />}</span>
}

/**
 * Before showing the picture of a page or map players can't see: asks what players should see it
 * called ("A picture" to start with), since its own name would give the secret away. `askTitle`
 * answers with the title, or null for Cancel; any other picture's title comes straight back.
 */
export function usePictureTitle() {
  const [open, setOpen] = useState<{ pic: PictureTitle; map?: boolean; done: (title: string | null) => void }>()
  /** `map`: the picture is a map going up live, and the dialog's button says so. */
  const askTitle = (pic: PictureTitle, map?: boolean) =>
    pic.secret === undefined
      ? Promise.resolve(pic.title)
      : new Promise<string | null>((resolve) =>
          setOpen({
            pic,
            map,
            done: (title) => {
              setOpen(undefined)
              resolve(title)
            },
          }),
        )
  const dialog = open ? <PictureTitleDialog pic={open.pic} map={open.map} onDone={open.done} /> : null
  return { askTitle, dialog }
}

function PictureTitleDialog({ pic, map, onDone }: { pic: PictureTitle; map?: boolean; onDone: (title: string | null) => void }) {
  const [title, setTitle] = useState(pic.title)
  // Its own name would give it away: reveal the page for that.
  const givesAway = !!pic.secret && sameName(title, pic.secret)
  return (
    <Modal title={map ? 'Show this map?' : 'Show this picture?'} onClose={() => onDone(null)}>
      <form
        className="form review-step"
        onSubmit={(e) => {
          e.preventDefault()
          if (!givesAway) onDone(title.trim() || A_PICTURE)
        }}
      >
        <p className="small">
          {pic.byFile ? 'Its file is named after' : 'It’s the picture of'} “{pic.secret}”, which players can’t see, so they aren’t told that name. <Help topic="pictureTitle" />
        </p>
        <label>
          What players see it called
          <input autoFocus value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} onFocus={(e) => e.target.select()} aria-invalid={givesAway} />
        </label>
        {givesAway && (
          <p className="error small" role="alert">
            That’s the name players don’t know yet. To show it, reveal the page first.
          </p>
        )}
        <div className="row end wrap review-step-buttons">
          <button type="button" onClick={() => onDone(null)}>
            Cancel
          </button>
          <button className="primary" disabled={givesAway}>
            <Ico as={Television} /> {map ? SHOW_MAP : showThis('image')}
          </button>
        </div>
      </form>
    </Modal>
  )
}

type ShowTab = 'image' | 'map' | 'art' | 'page' | 'text' | 'cards' | 'boards'
const SHOW_TABS: [ShowTab, string][] = [
  ['image', 'Pictures'],
  ['map', 'Maps'],
  ['art', 'Scene art'],
  ['page', 'Pages'],
  ['text', 'Text'],
  ['cards', 'Cards'],
  ['boards', 'Spreads'],
]
/** Pictures listed before "Show all". */
const FIRST_PICTURES = 8

/**
 * The Lectern's panel: what's on players' screens (with Stop) at the top, then tabs to pick a
 * picture (this scene's first, with a search), a page (revealing it if need be), some text, or a
 * board of several at once. The players' TV screen opens from the button in the heading.
 */
/**
 * `tv`: the live copy of the table screen and its controls (src/tvScreen.tsx), put at the top; given
 * what to show, it puts that right under its curtain (the owner's 15b). `faces`: the scene's faces,
 * to show who's speaking (the Lectern's, src/speaking.tsx: the owner's 14a).
 */
export function ShowPanel({ world, sceneText, sceneIds = [], tv, faces, wide, sectionId = 'lectern-show', heading = 'Show players' }: { world: World; sceneText?: string; sceneIds?: string[]; tv?: (show?: ReactNode) => ReactNode; faces?: ReactNode; /** On a page of its own (the Show players screen): the table screen on the left, what to show on the right. */ wide?: boolean; sectionId?: string; /** Its heading (the Show players screen, already called so, gives it another). */ heading?: string }) {
  const entities = useVisibleEntities(world.id)
  const pictures = useShowablePictures(world.id, entities, sceneIds)
  const [tab, setTab] = useState<ShowTab>('image')
  // The pictures, pages, text and spreads stay folded behind one button, so the panel is the curtain and what's up.
  // On the Show players screen (wide) on a laptop the choices start open beside the TV; on a phone they'd push the list far down.
  const [picking, setPicking] = useState(() => !!wide && typeof window !== 'undefined' && window.matchMedia('(min-width: 901px)').matches)
  const [text, setText] = useState('')
  const [title, setTitle] = useState('')
  const revealed = entities.filter((e) => e.visibility === 'players')
  const hidden = entities.filter((e) => e.visibility !== 'players' && !e.template)
  const { ask, dialog } = useReview()
  const { askTitle, dialog: titleDialog } = usePictureTitle()
  // The picture of a page players can't see goes out under a name they may know (asked first).
  const showPicture = async (p: Showable) => {
    const title = await askTitle(p)
    if (title !== null) await showWithUndo(world.id, { kind: 'image', title, assetId: p.asset.id })
  }
  // A page players can't see yet gets the same review as on the page itself, then is revealed and shown (with Undo).
  const showPage = (p: Entity) => showPageNow(world.id, p, ask)
  const live = !!(world.showing || world.spread || world.gameTime)
  const seen = useSomebodySees(world, live)
  // What to show and what is up now (beside the table screen's copy when `wide`, under its curtain otherwise).
  const show = (
    <>
      {live && <NowShowing world={world} />}
      {/* Behind the curtain with nothing up: the banner's Stop showing, here, since a laptop's Lectern leaves the banner out (SESSION-2). */}
      {!live && !!world.screen?.curtain && !!(heldInWords(world) || world.showingFor) && (
        <div className="row show-curtain-stop">
          <button type="button" onClick={() => stopShowingAll(world.id, true)} title="Clear what waits behind the curtain. The curtain stays down.">
            Stop showing
          </button>
          <span className="muted small">Clears what waits behind the curtain; it stays down.</span>
        </div>
      )}
      <SceneArtNow world={world} />
      {!picking ? (
        <button type="button" className="show-something" aria-expanded={false} onClick={() => setPicking(true)}>
          <Ico as={Television} /> Show something… <span className="muted small">a picture, map, scene art, page, text, cards or a spread</span>
        </button>
      ) : (
        <>
          <div className="row spread show-picking">
            <span className="muted small">What to show</span>
            <button type="button" className="ghost small" aria-expanded onClick={() => setPicking(false)}>
              Done
            </button>
          </div>
        <div className="show-tabs" role="tablist" aria-label="What to show">
          {SHOW_TABS.map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              className={tab === k ? 'on' : ''}
              title={k === 'boards' ? 'Spreads: several things at once, laid out ahead of time' : k === 'art' ? 'A picture behind the table screen and players’ live card' : undefined}
              onClick={() => setTab(k)}
            >
              {label}
            </button>
          ))}
        </div>
        {tab === 'image' && (
          <PicturePicker
            pictures={pictures.filter((p) => !p.map)}
            maps={pictures.some((p) => p.map)}
            isOn={(id) => world.showing?.kind === 'image' && world.showing.assetId === id}
            onPick={(p) => void showPicture(p)}
            uploadTitle="Upload a picture, ready to show"
            // Uploading only gets it ready: it waits first in the list, picked out, until the GM taps it to show it.
            onUpload={async (f) => {
              try {
                return await saveFileAsAsset(world.id, f, f.name, ['handout'])
              } catch (err) {
                saveFailed(`“${f.name}”`, err)
              }
            }}
            uploadedNote={forDevice('Uploaded, and not shown yet. Click it to show it to players.')}
          />
        )}
        {tab === 'map' && <MapsPicker world={world} sceneIds={sceneIds} />}
        {tab === 'art' && (
          <>
            <p className="muted small">
              A picture behind everything on the table screen and players’ live card, until you take it down. <Help topic="sceneArt" />
            </p>
            <PicturePicker
              pictures={pictures}
              verb="Put up behind the scene:"
              isOn={(id) => artUpNow(world)?.assetId === id}
              onPick={(p) => void sceneArtWithUndo(world.id, p.asset.id, true)}
              uploadTitle="Upload a picture, ready to put up as scene art"
              // As with Pictures (JOURNEYS-13): uploading only gets it ready, first in the list and picked out, until it is tapped.
              onUpload={async (f) => {
                try {
                  return await saveFileAsAsset(world.id, f, f.name, ['scene art'])
                } catch (err) {
                  saveFailed(`“${f.name}”`, err)
                }
              }}
              uploadedNote={forDevice('Uploaded, and not up yet. Click it to put it up behind the scene.')}
            />
          </>
        )}
        {tab === 'page' && (
          // Found by typing (SESSION-10), this scene's place and people first; a page players can't see yet asks before it is revealed and shown.
          <div className="show-page-find">
            <PagePicker
              entities={entities.filter((e) => !e.template)}
              suggested={sceneIds}
              recent
              locks
              label="Find a page to show"
              make={false}
              placeholder="Find a page to show…"
              onPick={(id) => {
                const p = entities.find((x) => x.id === id)
                if (p) void showPage(p)
              }}
            />
            <p className="muted small">
              {revealed.length} revealed, {hidden.length} not revealed yet. Picking one players can’t see yet asks first, then reveals it and shows it.
            </p>
          </div>
        )}
        {tab === 'text' && (
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault()
              if (!text.trim()) return
              void showWithUndo(world.id, { kind: 'text', title: title.trim() || 'From your GM', text })
            }}
          >
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title, e.g. A letter sealed in red wax" />
            <TextArea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="What the players read. Links like [[Page name]] work." />
            <div className="row wrap">
              <button className="primary" disabled={!text.trim()}>
                Show
              </button>
              {sceneText?.trim() && (
                <button type="button" onClick={() => setText(stripSecrets(sceneText))}>
                  Use the scene text
                </button>
              )}
            </div>
          </form>
        )}
        {tab === 'cards' && <CardsPicker world={world} show={(what) => showWithUndo(world.id, what)} />}
        {tab === 'boards' && (
          <div className="show-boards-tab">
            <p className="muted small">
              Lay out a few pictures, pages and notes ahead of time, then put the whole spread up with one tap. <Help topic="showSeveral" />
            </p>
            <ShowBoards world={world} sceneIds={sceneIds} />
          </div>
        )}
        </>
      )}
      {faces}
    </>
  )
  const foot = (
    <>
      {dialog}
      {titleDialog}
      {!wide && !!world.handouts?.length && (
        <div className="show-foot small">
          <Link to={`${worldPath(world.id)}/handouts?at=handouts-list`}>Handouts ({world.handouts.length})</Link>
          <span className="muted">Everything you’ve shown, to show again</span>
        </div>
      )}
    </>
  )
  return (
    <LecternPanel
      id="show"
      sectionId={sectionId}
      name="Show players"
      keywords="handout picture screen tv reveal several board boards spread spreads table screen"
      title={<><Ico as={Television} /> {heading} <Help topic="showPlayers" /></>}
      extra={
        <>
          {/* Nothing up needs no words on screen (no Stop strip says it); a screen reader still hears it. */}
          <span className={live || world.screen?.curtain ? 'show-live on' : 'sr-only'} role="status">
            {world.screen?.curtain ? 'Curtain down' : !live ? 'Nothing on screen' : seen ? 'On screen' : 'Ready to show'}
          </span>
          <TableScreenButton world={world} icon />
        </>
      }
    >
      {wide ? (
        <div className="show-wide">
          <div className="show-wide-tv">{tv?.()}</div>
          <div className="show-wide-side">
            {show}
            {foot}
          </div>
        </div>
      ) : (
        <>
          {tv ? tv(show) : show}
          {foot}
        </>
      )}
    </LecternPanel>
  )
}

type Showable = ReturnType<typeof useShowablePictures>[number]

/**
 * Picking a picture, the same in the Lectern's Show players and on the arranging board: a search and
 * Upload, this scene's pictures first, then the first few of the rest with "Show all".
 */
export function PicturePicker({
  pictures,
  isOn,
  onPick,
  onUpload,
  verb = 'Show',
  uploadTitle,
  uploadedNote,
  maps,
}: {
  pictures: Showable[]
  /** Maps were left out of the list, because they have a tab of their own beside this one: a line says where. */
  maps?: boolean
  isOn: (assetId: string) => boolean
  /** The picture picked, with what players would see it called (title) and the name they mustn't (secret). */
  onPick: (picture: Showable) => void
  /** Gives back the new picture's id when it is only got ready (not shown): it then waits first in the list, picked out. */
  onUpload: (file: File) => Promise<string | void>
  /** What a tap does, for each picture's tip ("Show Jeb", "Add Jeb"). */
  verb?: string
  uploadTitle: string
  /** Said under a picture just uploaded and waiting. */
  uploadedNote?: string
}) {
  const [find, setFind] = useState('')
  const [all, setAll] = useState(false)
  const [just, setJust] = useState<string>()
  const needle = find.trim().toLowerCase()
  const waiting = needle ? undefined : pictures.find((p) => p.asset.id === just)
  const found = (needle ? pictures.filter(({ asset, name }) => [name, asset.name, ...asset.tags].some((x) => x.toLowerCase().includes(needle))) : pictures).filter((p) => p !== waiting)
  const scene = needle ? [] : found.filter((p) => p.first)
  const rest = needle ? found : found.filter((p) => !p.first)
  const listed = all || needle ? rest : rest.slice(0, FIRST_PICTURES)
  const thumb = (p: Showable) => <Thumb key={p.asset.id} asset={p.asset} name={p.name} verb={verb} on={isOn(p.asset.id)} secret={p.secret !== undefined} onClick={() => onPick(p)} />
  return (
    <div className="show-pictures">
      <div className="row show-find">
        <input type="search" className="search" placeholder="Find a picture…" aria-label="Find a picture" value={find} onChange={(e) => setFind(e.target.value)} />
        <label className="button" title={uploadTitle}>
          + Upload
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (!f) return
              const id = await onUpload(f)
              if (id) setJust(id)
              e.target.value = ''
            }}
          />
        </label>
      </div>
      {waiting && (
        <div className="show-just-uploaded">
          <h3 className="show-group">Just uploaded</h3>
          <div className="show-thumbs show-pics">{thumb(waiting)}</div>
          {uploadedNote && !isOn(waiting.asset.id) && <p className="muted small">{uploadedNote}</p>}
        </div>
      )}
      {pictures.length === 0 ? (
        <p className="muted small">No pictures in this world yet. Upload one here, or in {toolboxName()} › Files.</p>
      ) : found.length === 0 ? (
        <p className="muted small">No picture’s name or tag has “{find.trim()}” in it.</p>
      ) : (
        <>
          {scene.length > 0 && (
            <>
              <h3 className="show-group">This scene</h3>
              <div className="show-thumbs show-pics">{scene.map(thumb)}</div>
            </>
          )}
          {rest.length > 0 && (
            <>
              <h3 className="show-group">{needle ? `Found · ${rest.length}` : `${scene.length ? 'All pictures' : 'Pictures'} · ${rest.length}`}</h3>
              <div className="show-thumbs show-pics">{listed.map(thumb)}</div>
            </>
          )}
          {listed.length < rest.length && (
            <button type="button" className="show-all-pics" onClick={() => setAll(true)}>
              Show all {rest.length}
            </button>
          )}
        </>
      )}
      {maps && <p className="muted small">Looking for a map? It’s under Maps, where it goes up live.</p>}
    </div>
  )
}

/** What's on players' screens now, with a big Stop: a picture's thumbnail, else an icon. */
function NowShowing({ world }: { world: World }) {
  const showing = world.spread ? undefined : world.showing
  const liveMap = useShownMap(world.id, showing)
  const entities = useVisibleEntities(world.id)
  const page = showing?.kind === 'page' ? entities.find((e) => e.id === showing.entityId) : undefined
  const picture = useAssetUrl(showing?.kind === 'image' ? showing.assetId : page?.imageId)
  // Only the in-game clock is up (from its own panel): it's what players see, so it's said here too.
  const clockOnly = !world.spread && !showing
  const what = onScreensNow(world)
  const seen = useSomebodySees(world, true)
  return (
    <div className="now-showing" role="status">
      <span className="now-showing-pic" aria-hidden="true">
        {picture ? <img src={picture} alt="" /> : <Ico as={world.spread ? SquaresFour : isLiveMap(showing) ? MapTrifold : showing?.cards ? Cards : showing?.kind === 'text' ? Scroll : clockOnly ? Clock : Television} />}
      </span>
      <span className="now-showing-what">
        <span className="muted small">{world.screen?.curtain ? 'On players’ phones (the curtain covers the table screen)' : seen ? 'On players’ screens' : 'Ready to show. Open the table screen to see it.'}</span>
        <strong>{clockOnly ? 'The time of day' : what}</strong>
        {liveMap && (
          <span className="small">
            <Link to={`${worldPath(world.id)}/maps/${liveMap.id}`}>Open the map</Link> to clear fog: it shows there at once. <Help topic="liveMap" />
          </span>
        )}
      </span>
      <button type="button" className="primary" title="Take everything off players’ screens, the time of day too" onClick={() => stopShowingAll(world.id)}>
        Stop
      </button>
      {showing?.cards && <TurnCards world={world} showing={showing} />}
    </div>
  )
}

/**
 * The pictures the GM can show, named, newest first, with pictures of this scene's pages first.
 * Never a map picture players mustn't see (their own copy is in the list anyway) or a fog layer.
 * Each has the GM's name for it (name), what players would see it called (title) and, for the
 * picture of a page or map players can't see, that page's or map's name (secret); a map's own picture is
 * marked (map), for a list that has the maps elsewhere.
 */
export function useShowablePictures(worldId: string, entities: Entity[], sceneIds: string[] = []) {
  const found = useLiveQuery(async () => {
    const maps = await db.maps.where({ worldId }).toArray()
    const fogged = unshowableIn(maps)
    // A picture the GM lays over a map and keeps GM only is never offered (by accident it would give the map's secrets away).
    const world = await db.worlds.get(worldId)
    const layers = new Set(Object.keys(world?.gmScreen?.pictureLayers ?? {}).flatMap((id) => picturesOver(world, id).flatMap((l) => (l.players ? [] : [l.imageId]))))
    const [images, pages] = await Promise.all([
      db.assets
        .where({ worldId })
        .filter((a) => a.mime.startsWith('image/') && !a.tags.includes('fog') && !layers.has(a.id) && !fogged.has(a.id))
        .reverse()
        .sortBy('createdAt'),
      // Every page, hidden and template ones too, so none of their names slips out (by a picture, or a file named after one).
      db.entities.where({ worldId }).toArray(),
    ])
    return { images, titleOf: pictureTitles(pages, maps), ofMaps: new Set(maps.flatMap(mapPictures)) }
  }, [worldId])
  const scene = sceneIds.join('|')
  // Worked out again only when the pictures, the pages or the scene change, never on a turn or a hit at the Lectern (SPEED-1).
  return useMemo(() => {
    // A picture is named for the page it belongs to ("Jeb Marrowick"), not its file key ("sil:npc-jeb-marrowick").
    const pageOf = new Map(entities.filter((e) => e.imageId).map((e) => [e.imageId!, e]))
    const inScene = new Set(scene.split('|').filter(Boolean))
    return (found?.images ?? [])
      .map((a) => ({ asset: a, name: pictureName(a.name, pageOf.get(a.id)?.name), ...found!.titleOf(a), first: inScene.has(pageOf.get(a.id)?.id ?? ''), map: !pageOf.has(a.id) && found!.ofMaps.has(a.id) }))
      .sort((a, b) => Number(b.first) - Number(a.first))
  }, [found, entities, scene])
}

/**
 * What to call a picture: its page's name when a page uses it, else its file name without the
 * ending; a bare key from an older copy of the example world ("sil:npc-jeb-marrowick") reads as words.
 */
export function pictureName(fileName: string, pageName?: string) {
  if (pageName) return pageName
  const key = fileName.match(/^[a-z]+:(.+)$/)
  if (!key) return fileName.replace(/\.[^.]+$/, '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim() || fileName
  const words = key[1].replace(/^(npc|loc|f|h|i|item)-/, '').replace(/[-_]+/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** A picture to show, with its name under it (and marked while it's on players' screens). */
export function Thumb({
  asset,
  name,
  onClick,
  on,
  verb = 'Show',
  secret,
}: {
  asset: Parameters<typeof useBlobUrl>[0]
  name: string
  onClick: () => void
  on?: boolean
  /** What a tap does, for its tip ("Show Jeb", "Use Jeb"). */
  verb?: string
  /** The picture of a page or map players can't see: marked with a lock, as players aren't told its name. */
  secret?: boolean
}) {
  const url = useBlobUrl(asset)
  return (
    <button type="button" className={`show-thumb named ${on ? 'on' : ''}`} title={`${verb} ${name}${secret ? ' (players aren’t told its name)' : ''}`} aria-pressed={on} onClick={onClick}>
      <span className="thumb-img">{url && <img src={url} alt="" loading="lazy" />}</span>
      <span className="thumb-name">
        {secret && <Ico as={Lock} />}
        {secret && <span className="sr-only">Hidden from players: </span>}
        {name}
      </span>
    </button>
  )
}

/** "This session is being recorded", for players: on the players' screen and in the Common Room while the GM's app records. */
export function BeingRecorded({ help }: { help?: boolean }) {
  return (
    <p className="recording-bar being-recorded" role="status">
      <span className="rec-dot" aria-hidden="true" /> This session is being recorded {help && <Help topic="beingRecorded" />}
    </p>
  )
}
