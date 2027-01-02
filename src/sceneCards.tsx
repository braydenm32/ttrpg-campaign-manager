import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { pagePath, worldPath } from './paths'
import { campaignUnderWay, stampStart } from './sessions'
import { blankLectern, db, saveEntity, type Entity, type PrepScene, type Session, type World } from './db'
import { DraftText } from './components'
import { Help } from './help'
import { PagePicker } from './PagePicker'
import { TypeIcon } from './icons'
import { addCombatants, encounterCombatants, encounterLoaded } from './encounters'
import { play, stopMusicExcept } from './sound/player'
import { putUpSceneArt } from './sceneArt'
import { schedule } from './cloud/sync'
import { askToReveal, type Review } from './reveal'
import { A_PICTURE, curtainDown, holdReveals, pictureTitleOf, pictureTitles, showToPlayers, unholdShown } from './showing'
import { dismissToast, toast } from './undo'
import { layoutsOf, putUpLayout } from './tvScreen'
import { byName } from './text'
import { isLiftPicture } from './liftPins'

/**
 * Scene cards: a prep scene can carry what it needs (the place, read-aloud text, who's there, the
 * music, a planned fight, something to show the players, pages to reveal), and "Start" at the
 * Lectern sets it all going in one click.
 */

/** Whether a scene has anything for "Start" to do. */
export const hasCard = (s: PrepScene) =>
  !!(s.placeId || s.readAloud?.trim() || s.presentIds?.length || s.soundIds?.length || s.encounterId || s.show || s.revealIds?.length || s.layoutId || s.art || s.moodId)

/** What starting a scene will do, in a few words, for its button's tooltip. */
export function cardSummary(s: PrepScene, entities: Entity[], session: Session) {
  const name = (id: string) => entities.find((e) => e.id === id)?.name
  // Count only pages that are still there.
  const there = (id: string) => entities.some((e) => e.id === id)
  const here = (s.presentIds ?? []).filter(there)
  const present = here.length
  const reveal = (s.revealIds ?? []).filter(there).length
  const bits = [
    s.placeId && `scene: ${name(s.placeId) ?? 'a place'}`,
    s.readAloud?.trim() && 'read-aloud text',
    present && (present <= 3 ? `with ${here.map(name).join(', ')}` : `${present} here`),
    s.soundIds?.length && `${s.soundIds.length} sound${s.soundIds.length === 1 ? '' : 's'}`,
    s.encounterId && `fight: ${session.prep?.encounters.find((e) => e.id === s.encounterId)?.name ?? 'one you prepared'}`,
    s.show && 'show players',
    reveal && `reveal ${reveal}`,
    s.layoutId && 'table screen layout',
    s.art && 'scene art',
    s.moodId && 'music',
  ].filter(Boolean)
  return bits.join(' · ')
}

/**
 * The Lectern's scene as it is now (and which planned scenes are ticked, who's featured in the
 * session, who's in the fight and whether play has started), so a scene change can be undone.
 */
export interface SceneSnapshot {
  sceneId?: string
  sceneText: string
  presentIds: string[]
  planSceneId?: string
  done: string[]
  /** The planned fights already fought (starting a scene can fight one). */
  fought?: string[]
  entityIds: string[]
  combatantIds: string[]
  activeId?: string
  startedAt?: number
  /** Whether the session had its date in the world already (starting a session sets it). */
  hadWorldDate?: boolean
}

export function sceneSnapshot(session: Session): SceneSnapshot {
  const l = session.lectern
  return {
    sceneId: l?.sceneId,
    sceneText: l?.sceneText ?? '',
    presentIds: [...(l?.presentIds ?? [])],
    planSceneId: l?.planSceneId,
    done: (session.prep?.scenes ?? []).filter((x) => x.done).map((x) => x.id),
    fought: (session.prep?.encounters ?? []).filter((x) => x.fought).map((x) => x.id),
    entityIds: [...session.entityIds],
    combatantIds: (l?.combat.combatants ?? []).map((c) => c.id),
    activeId: l?.combat.activeId,
    startedAt: session.startedAt,
    hadWorldDate: !!session.worldDate,
  }
}

/**
 * Puts the scene back as it was: the place, the read-aloud text, who's here, which scenes are
 * ticked, and takes away the pages it added to the session, the fighters it added and the start time
 * it set.
 */
export const restoreScene = (sessionId: string, snap: SceneSnapshot) =>
  db.sessions
    .where('id')
    .equals(sessionId)
    .modify((s) => {
      s.lectern = { ...blankLectern(), ...s.lectern, sceneId: snap.sceneId, sceneText: snap.sceneText, presentIds: [...snap.presentIds], planSceneId: snap.planSceneId }
      for (const x of s.prep?.scenes ?? []) x.done = snap.done.includes(x.id)
      if (snap.fought) for (const x of s.prep?.encounters ?? []) x.fought = snap.fought.includes(x.id) || undefined
      s.entityIds = s.entityIds.filter((id) => snap.entityIds.includes(id))
      const combat = s.lectern.combat
      const kept = combat.combatants.filter((c) => snap.combatantIds.includes(c.id))
      if (kept.length !== combat.combatants.length) {
        s.lectern.combat = { ...combat, combatants: kept, activeId: kept.some((c) => c.id === combat.activeId) ? combat.activeId : snap.activeId }
      }
      if (snap.startedAt) s.startedAt = snap.startedAt
      else {
        delete s.startedAt
        delete s.playStart
        if (snap.hadWorldDate === false) delete s.worldDate
      }
    })

/**
 * Starts a scene: a new scene replaces the last one, so its read-aloud text and who's there take
 * the place of the old. A scene with no place of its own stays where the party is, and one with
 * nothing at all on its card (a plain line in the plan) leaves the text and people as they are.
 * It also loads its fight, plays its sounds, reveals its pages and puts its handout on
 * players' screens. The scene is ticked as played, and becomes the scene "Next scene" goes on from.
 * Pages it would reveal get the same review as on the page itself (one review for all of them).
 * Gives back a function that hides those pages again and puts back what was on players' screens
 * (for Undo), or false if the GM cancelled.
 */
export async function startScene(world: World, session: Session, scene: PrepScene, ask: (r: Review) => Promise<string | null>) {
  const enc = scene.encounterId ? session.prep?.encounters.find((e) => e.id === scene.encounterId) : undefined
  const reveal = (await db.entities.bulkGet(scene.revealIds ?? [])).filter((e): e is Entity => !!e && e.visibility !== 'players')
  const shownPage = scene.show?.kind === 'page' ? await db.entities.get(scene.show.entityId) : undefined
  const toReveal = [...reveal, ...(shownPage && shownPage.visibility !== 'players' && !reveal.some((r) => r.id === shownPage.id) ? [shownPage] : [])]
  // With the curtain down, the reveals wait for it like everything else shown.
  const behindCurtain = await curtainDown(world.id)
  const ok = await askToReveal(ask, toReveal, {
    title: toReveal.length === 1 ? `Starting this scene reveals “${toReveal[0].name}” to players` : `Starting this scene reveals ${toReveal.length} pages to players`,
    note: behindCurtain
      ? `The curtain is down, so ${toReveal.length === 1 ? 'it is' : 'they are'} revealed when it opens. Every player can read ${toReveal.length === 1 ? 'it' : 'them'} from then on.`
      : `Every player can read ${toReveal.length === 1 ? 'it' : 'them'} from now on. Undo straight after hides ${toReveal.length === 1 ? 'it' : 'them'} again.`,
    confirm: 'Start the scene',
  })
  if (!ok) return false
  const worldBefore = await db.worlds.get(world.id)
  let fightAlready = false
  await db.sessions
    .where('id')
    .equals(session.id)
    .modify((s) => {
      s.lectern = { ...blankLectern(), ...s.lectern }
      const l = s.lectern
      if (scene.placeId) l.sceneId = scene.placeId
      // A scene with nothing on its card (a plain line in the plan) leaves the text and people the GM set up by hand.
      if (scene.placeId || scene.readAloud?.trim() || scene.presentIds?.length) {
        l.sceneText = scene.readAloud?.trim() ? scene.readAloud : ''
        l.presentIds = [...new Set(scene.presentIds ?? [])]
      }
      l.planSceneId = scene.id
      // A new scene: nobody is speaking yet.
      l.speaking = undefined
      const fresh = l.presentIds.filter((id) => !s.entityIds.includes(id))
      if (fresh.length) s.entityIds = [...s.entityIds, ...fresh]
      // Its fight once only: not again if it's already in the turn order (a look ahead from
      // Prepare's "Fight it", or the scene started a second time), the same rule as "Fight it".
      fightAlready = !!enc && encounterLoaded(l, enc)
      if (enc && !fightAlready) {
        addCombatants(l, encounterCombatants(enc))
        const fight = s.prep?.encounters.find((x) => x.id === enc.id)
        if (fight) fight.fought = true
      }
      const mine = s.prep?.scenes.find((x) => x.id === scene.id)
      if (mine) mine.done = true
      stampStart(s, worldBefore?.calendar?.today)
    })
  const backToPlanning = await campaignUnderWay(session.campaignId)
  // Through saveEntity, so the page's History keeps the version before the reveal. Behind the
  // curtain they wait in what opening it reveals (openCurtain saves them the same way).
  const unhold = behindCurtain ? await holdReveals(world.id, toReveal.map((e) => e.id)) : undefined
  if (!behindCurtain)
    for (const e of toReveal) {
      const now = await db.entities.get(e.id)
      if (now) await saveEntity({ ...now, visibility: 'players', updatedAt: Date.now() })
    }
  // Its music takes over from the last scene's (other looping sounds and moods stop), then its other sounds play.
  const mood = scene.moodId ? await db.sounds.get(scene.moodId) : undefined
  if (mood) {
    await stopMusicExcept(mood.id).catch(() => undefined)
    await play(mood).catch(() => undefined)
  }
  const sounds = (await db.sounds.bulkGet(scene.soundIds ?? [])).filter((x) => !!x)
  for (const s of sounds) await play(s).catch(() => undefined)
  // Its scene art (behind the curtain, if it's down).
  const art = scene.art && (await db.assets.get(scene.art)) ? await putUpSceneArt(world.id, scene.art) : undefined
  let shown = false
  if (scene.show?.kind === 'page' && shownPage) shown = await showToPlayers(world.id, { kind: 'page', title: shownPage.name, entityId: shownPage.id })
  else if (scene.show?.kind === 'image') {
    const a = await db.assets.get(scene.show.assetId)
    // What the GM called it, else what players may know it as: its page's name (now that the scene's reveals are done), or "A picture" when that page, or the page its file is named after, is still hidden.
    if (a) shown = await showToPlayers(world.id, { kind: 'image', title: scene.show.title?.trim() || (await pictureTitleOf(world.id, a.id)).title, assetId: a.id })
  }
  const after = shown ? await db.worlds.get(world.id) : undefined
  const shownId = (behindCurtain ? after?.gmScreen?.held?.showing?.id : after?.showing?.id) ?? undefined
  const heldBefore = worldBefore?.gmScreen?.held
  // Its table screen layout, if it still exists.
  const layout = scene.layoutId ? layoutsOf(worldBefore).find((l) => l.id === scene.layoutId) : undefined
  if (layout) await putUpLayout(world.id, layout)
  const undo = async () => {
    await backToPlanning?.()
    if (art) await art()
    // The layout that was up before, unless the GM has changed it since (the curtain stays as it is now).
    if (layout)
      await db.worlds
        .where('id')
        .equals(world.id)
        .modify((w) => {
          if (w.screen?.layoutId !== layout.id) return
          const was = worldBefore?.screen
          w.screen = { ...w.screen, on: was?.on, partyHp: was?.partyHp, spots: was?.spots, layoutId: was?.layoutId }
        })
    // Still behind the curtain: take the reveals and the shown handout back out of what's waiting.
    if (behindCurtain && (await curtainDown(world.id))) {
      await unhold?.()
      if (shownId) await unholdShown(world.id, shownId, heldBefore)
      return
    }
    for (const e of toReveal) {
      const now = await db.entities.get(e.id)
      if (now?.visibility === 'players') await db.entities.update(e.id, { visibility: e.visibility, updatedAt: Date.now() })
    }
    // What was on players' screens (and in their handouts) before, unless the GM has shown something else since.
    if (shownId)
      await db.worlds
        .where('id')
        .equals(world.id)
        .modify((w) => {
          if (!(w.handouts ?? []).some((h) => h.id === shownId)) return
          w.handouts = worldBefore?.handouts ?? (w.handouts ?? []).filter((h) => h.id !== shownId)
          if (w.showing?.id === shownId) {
            w.showing = worldBefore?.showing ?? null
            w.spread = worldBefore?.spread ?? null
          }
        })
    if (toReveal.length || shownId || layout || art) schedule(200)
  }
  return Object.assign(undo, { fightAlready })
}

/** The planned scene being played now, and the one "Next scene" goes to: the first unplayed one after it. */
export function plannedScenes(session: Session) {
  const scenes = session.prep?.scenes ?? []
  const at = scenes.findIndex((x) => x.id === session.lectern?.planSceneId)
  const current = at >= 0 ? scenes[at] : undefined
  const next = scenes.slice(at + 1).find((x) => !x.done) ?? scenes.find((x) => !x.done && x.id !== current?.id)
  return { scenes, current, at, next }
}

/** The note shown for the last scene change, so leaving the Lectern can take it away (it would mean nothing on another screen). */
let sceneToast: number | undefined
export const clearSceneToast = () => {
  // Only the scene's own note: with none to name, dismissToast() would take away whatever note is showing (Wrap up's, say).
  if (sceneToast !== undefined) dismissToast(sceneToast)
  sceneToast = undefined
}

/**
 * Starts a scene from the Lectern with Undo, which takes it all back: the last scene, the fighters
 * and pages it added, the pages it revealed and what was on players' screens.
 */
export async function goToScene(world: World, session: Session, scene: PrepScene, ask: (r: Review) => Promise<string | null>) {
  // The session as it is saved now, not as the screen last drew it: text typed a moment ago must be in what Undo puts back.
  const before = sceneSnapshot((await db.sessions.get(session.id)) ?? session)
  const undoShown = await startScene(world, session, scene, ask)
  if (!undoShown) return
  const n = (session.prep?.scenes ?? []).findIndex((x) => x.id === scene.id) + 1
  const waits = (scene.show || scene.revealIds?.length) && (await curtainDown(world.id)) ? ' What it shows and reveals waits behind the curtain.' : ''
  const fight = undoShown.fightAlready ? ' Its fight is already in the turn order, so it wasn’t added again.' : ''
  sceneToast = toast(`Scene ${n}: ${scene.text.length > 48 ? `${scene.text.slice(0, 48).trimEnd()}…` : scene.text}${fight}${waits}`, async () => {
    await restoreScene(session.id, before)
    await undoShown()
  })
}

/**
 * Inside a change of the session: the party is now at `placeId`. What was planned for that place
 * comes with it (its read-aloud text and who's there); otherwise both are cleared. Used by the Scene
 * picker and by arriving at the end of a journey.
 */
export function moveScene(s: Session, placeId: string | undefined) {
  const planned = placeId ? (s.prep?.scenes.find((x) => x.placeId === placeId && !x.done) ?? s.prep?.scenes.find((x) => x.placeId === placeId)) : undefined
  s.lectern = { ...blankLectern(), ...s.lectern }
  const l = s.lectern
  l.sceneId = placeId
  l.sceneText = planned?.readAloud?.trim() ? planned.readAloud : ''
  l.presentIds = [...new Set(planned?.presentIds ?? [])]
  l.planSceneId = planned?.id ?? l.planSceneId
  l.speaking = undefined
  const fresh = l.presentIds.filter((id) => !s.entityIds.includes(id))
  if (fresh.length) s.entityIds = [...s.entityIds, ...fresh]
}

/**
 * The party moves to another place by hand (the Scene picker): a new scene. What was planned for
 * that place, if anything, comes with it; otherwise the read-aloud text and who's here are cleared,
 * so last scene's text can't be read out by mistake. Undo puts it back.
 */
export async function changePlace(session: Session, placeId: string | undefined, placeName?: string) {
  // The session as it is saved now, not as the screen last drew it: text typed a moment ago must be in what Undo puts back.
  const before = sceneSnapshot((await db.sessions.get(session.id)) ?? session)
  await db.sessions
    .where('id')
    .equals(session.id)
    .modify((s) => moveScene(s, placeId))
  sceneToast = toast(placeId ? `The scene is now ${placeName ?? 'somewhere new'}.` : 'The scene is cleared.', () => restoreScene(session.id, before))
}

/** The extra parts of a scene, on the session's Prep tab. */
export function SceneCardEditor({ scene, session, entities, onChange }: { scene: PrepScene; session: Session; entities: Entity[]; onChange: (fn: (s: PrepScene) => void) => void }) {
  const sounds = useLiveQuery(() => db.sounds.where({ worldId: session.worldId }).toArray(), [session.worldId]) ?? []
  // Music for the scene: a looping sound or a Syrinscape mood.
  const music = sounds.filter((x) => x.loop || x.syrinscape?.kind === 'mood')
  const pictures = useLiveQuery(() => db.assets.where({ worldId: session.worldId }).filter((a) => a.mime.startsWith('image/') && !isLiftPicture(a)).toArray(), [session.worldId]) ?? []
  // Pins, by map, for "On the map": the pin's popup then offers to start this scene.
  const mapPins =
    useLiveQuery(async () => {
      const maps = await db.maps.where({ worldId: session.worldId }).toArray().then(byName)
      // (a token isn't a place a scene happens: src/mapTokens.ts)
      const pins = (await db.pins.where({ worldId: session.worldId }).toArray()).filter((p) => !p.token && !p.picture)
      return maps.map((m) => ({ map: m, pins: pins.filter((p) => p.mapId === m.id).sort((a, b) => (a.number ?? 0) - (b.number ?? 0) || a.label.localeCompare(b.label)) })).filter((g) => g.pins.length)
    }, [session.worldId]) ?? []
  // What players see the picture called if the GM leaves it blank: as at Start, after this scene's reveals.
  const picture = scene.show?.kind === 'image' ? scene.show : undefined
  const reveals = (scene.revealIds ?? []).join(',')
  const pictureTitle = useLiveQuery(async () => {
    if (!picture) return undefined
    const [asset, pages, maps] = await Promise.all([
      db.assets.get(picture.assetId),
      // Every page: a file named after one players can't see doesn't go by that name either.
      db.entities.where({ worldId: session.worldId }).toArray(),
      db.maps.where({ worldId: session.worldId }).toArray(),
    ])
    const revealed = new Set(reveals.split(','))
    return pictureTitles(pages.map((e) => (revealed.has(e.id) ? { ...e, visibility: 'players' as const } : e)), maps)(asset ?? { id: picture.assetId, name: '' })
  }, [picture?.assetId, session.worldId, reveals])
  const layouts = layoutsOf(useLiveQuery(() => db.worlds.get(session.worldId), [session.worldId]))
  const byId = new Map(entities.map((e) => [e.id, e]))
  const places = entities.filter((e) => e.type === 'location' || e.type === 'shop')
  const people = entities.filter((e) => ['npc', 'pc', 'faction', 'deity'].includes(e.type))
  // The name opens the page; only the ✕ takes it off the scene, with Undo putting it back.
  const chips = (ids: string[] | undefined, remove: (id: string) => void, add: (id: string) => void) =>
    (ids ?? []).map((id) => {
      const e = byId.get(id)
      return (
        <span key={id} className="tag">
          {e ? (
            <Link to={pagePath(session.worldId, e.id)}>
              <TypeIcon type={e.type} /> {e.name}
            </Link>
          ) : (
            'Deleted page'
          )}
          <button
            type="button"
            aria-label={`Take ${e?.name ?? 'this page'} off this scene`}
            title="Take off this scene"
            onClick={() => {
              remove(id)
              toast(`${e?.name ?? 'That page'} taken off this scene.`, () => add(id))
            }}
          >
            ✕
          </button>
        </span>
      )
    })
  return (
    <div className="scene-card-editor">
      <label>
        <span>Where</span>
        <PagePicker entities={places} value={scene.placeId} placeholder="The place (it becomes the Lectern’s scene)" onPick={(id) => onChange((s) => void (s.placeId = id || undefined))} />
      </label>
      {scene.placeId && (
        <button className="link small" onClick={() => onChange((s) => void delete s.placeId)}>
          Clear the place
        </button>
      )}
      <label>
        <span>Read aloud</span>
        <DraftText multiline rows={3} value={scene.readAloud ?? ''} placeholder="Text for the scene box at the Lectern: what they see, hear and smell." onCommit={(v) => onChange((s) => void (s.readAloud = v || undefined))} />
      </label>
      <div>
        <span className="small muted">Who’s there</span>
        <span className="tags">{chips(
            scene.presentIds,
            (id) => onChange((s) => void (s.presentIds = s.presentIds?.filter((x) => x !== id))),
            (id) => onChange((s) => void (s.presentIds?.includes(id) || (s.presentIds = [...(s.presentIds ?? []), id]))),
          )}</span>
        <PagePicker entities={people.filter((e) => !scene.presentIds?.includes(e.id))} placeholder="+ Someone in this scene" onPick={(id) => id && onChange((s) => void (s.presentIds = [...(s.presentIds ?? []), id]))} />
      </div>
      {music.length === 0 && !scene.moodId ? (
        // Said before there is any music, or a GM never learns that a scene can start its own (SESSION-33).
        <div>
          <span className="small muted">
            Music <Help topic="sceneMusic" />
          </span>
          <p className="small">
            This scene can start its own music. <Link to={`${worldPath(session.worldId)}/sounds`}>Add a looping sound first</Link>
          </p>
        </div>
      ) : (
        <label>
          <span>
            Music <Help topic="sceneMusic" />
          </span>
          <select
            value={scene.moodId ?? ''}
            onChange={(e) => {
              const v = e.target.value || undefined
              onChange((s) => void (s.moodId = v))
            }}
          >
            <option value="">Leave the music as it is</option>
            {music.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
                {m.syrinscape ? ' (Syrinscape mood)' : ''}
              </option>
            ))}
            {scene.moodId && !music.some((m) => m.id === scene.moodId) && <option value={scene.moodId}>A sound since deleted</option>}
          </select>
        </label>
      )}
      {sounds.length > 0 && (
        <div>
          <span className="small muted">Sounds to play</span>
          <div className="row wrap small">
            {sounds.map((snd) => (
              <label key={snd.id} className="row">
                <input
                  type="checkbox"
                  checked={!!scene.soundIds?.includes(snd.id)}
                  onChange={(e) => {
                    const on = e.target.checked
                    onChange((s) => void (s.soundIds = on ? [...(s.soundIds ?? []), snd.id] : s.soundIds?.filter((x) => x !== snd.id)))
                  }}
                />
                {snd.name}
              </label>
            ))}
          </div>
        </div>
      )}
      {mapPins.length > 0 && (
        <label>
          <span>
            On the map <Help topic="scenePin" />
          </span>
          <select
            value={scene.pinId ?? ''}
            onChange={(e) => {
              const v = e.target.value || undefined
              onChange((s) => void (s.pinId = v))
            }}
          >
            <option value="">No pin</option>
            {mapPins.map((g) => {
              const label = (p: (typeof g.pins)[number]) => `${p.number ? `${p.number}. ` : ''}${p.label || byId.get(p.entityId ?? '')?.name || 'Pin'}`
              // Pins with the same name on one map (eight wards on one page) are counted, so they can be told apart.
              const same = (p: (typeof g.pins)[number]) => g.pins.filter((q) => label(q) === label(p))
              return (
                <optgroup key={g.map.id} label={g.map.name}>
                  {g.pins.map((p) => {
                    const twins = same(p)
                    return (
                      <option key={p.id} value={p.id}>
                        {label(p)}
                        {twins.length > 1 ? ` (${twins.indexOf(p) + 1} of ${twins.length})` : ''}
                      </option>
                    )
                  })}
                </optgroup>
              )
            })}
          </select>
        </label>
      )}
      {(session.prep?.encounters.length ?? 0) > 0 && (
        <label>
          <span>Fight</span>
          <select value={scene.encounterId ?? ''} onChange={(e) => {
            const v = e.target.value || undefined
            onChange((s) => void (s.encounterId = v))
          }}>
            <option value="">No fight</option>
            {session.prep!.encounters.map((enc) => (
              <option key={enc.id} value={enc.id}>
                {enc.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div>
        <span className="small muted">Show players</span>
        <div className="row wrap">
          <select
            value={scene.show?.kind === 'image' ? scene.show.assetId : ''}
            onChange={(e) => {
              const v = e.target.value
              onChange((s) => void (s.show = v ? { kind: 'image', assetId: v } : s.show?.kind === 'image' ? undefined : s.show))
            }}
            aria-label="A picture to show"
          >
            <option value="">{pictures.length ? 'A picture…' : 'No pictures in this world yet'}</option>
            {pictures.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <span className="muted small">or</span>
          <PagePicker
            entities={entities.filter((e) => !e.template)}
            value={scene.show?.kind === 'page' ? scene.show.entityId : undefined}
            placeholder="a page (a letter, an NPC)…"
            onPick={(id) => onChange((s) => void (s.show = id ? { kind: 'page', entityId: id } : undefined))}
          />
          {scene.show && (
            <button className="link small" onClick={() => onChange((s) => void delete s.show)}>
              Show nothing
            </button>
          )}
        </div>
        {picture && (
          <label className="small">
            <span>
              Players see it called <Help topic="pictureTitle" />
            </span>
            <DraftText
              value={picture.title ?? ''}
              maxLength={120}
              placeholder={pictureTitle?.title ?? A_PICTURE}
              onCommit={(v) => onChange((s) => void (s.show?.kind === 'image' && (s.show.title = v.trim() || undefined)))}
            />
          </label>
        )}
      </div>
      <label>
        <span>
          Scene art <Help topic="sceneArt" />
        </span>
        <select
          value={scene.art ?? ''}
          onChange={(e) => {
            const v = e.target.value || undefined
            onChange((s) => void (s.art = v))
          }}
          aria-label="Scene art"
        >
          <option value="">{pictures.length ? 'No scene art (leave what’s up)' : 'No pictures in this world yet'}</option>
          {pictures.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
          {scene.art && !pictures.some((a) => a.id === scene.art) && <option value={scene.art}>A picture since deleted</option>}
        </select>
      </label>
      <div>
        <span className="small muted">Reveal to everyone</span>
        <span className="tags">{chips(
            scene.revealIds,
            (id) => onChange((s) => void (s.revealIds = s.revealIds?.filter((x) => x !== id))),
            (id) => onChange((s) => void (s.revealIds?.includes(id) || (s.revealIds = [...(s.revealIds ?? []), id]))),
          )}</span>
        <PagePicker
          entities={entities.filter((e) => e.visibility === 'gm' && !e.template && !scene.revealIds?.includes(e.id))}
          placeholder="+ A GM-only page players learn about here"
          onPick={(id) => id && onChange((s) => void (s.revealIds = [...(s.revealIds ?? []), id]))}
        />
      </div>
      {(layouts.length > 0 || scene.layoutId) && (
        <label>
          <span>Table screen layout</span>
          <select
            value={scene.layoutId ?? ''}
            onChange={(e) => {
              const v = e.target.value || undefined
              onChange((s) => void (s.layoutId = v))
            }}
          >
            <option value="">Leave it as it is</option>
            {layouts.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
            {scene.layoutId && !layouts.some((l) => l.id === scene.layoutId) && <option value={scene.layoutId}>A layout since deleted</option>}
          </select>
        </label>
      )}
      <p className="muted small">
        At the Lectern, starting this scene (<b>First scene</b>, <b>Next scene</b>, or its line in the scene list) does all of this at once. <Help topic="sceneCards" />
      </p>
    </div>
  )
}

