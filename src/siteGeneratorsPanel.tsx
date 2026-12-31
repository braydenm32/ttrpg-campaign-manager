import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate } from 'react-router-dom'
import { CastleTurret, House, MapTrifold } from '@phosphor-icons/react'
import { blankEntity, db, isStoryPage, newId, type Entity, type Pin, type World } from './db'
import { saveFileAsAsset } from './hooks'
import { Ico } from './icons'
import { rulesFor } from './lookup/fetch'
import { SOURCES } from './lookup/sources'
import { hasSecrets } from './mapDrawing'
import { PIN_COLOURS } from './mapLineKinds'
import { menuCoinsOf } from './menu/menuSave'
import { worldPath } from './paths'
import { TALE_CREATURES, type Telling } from './generatorWords'
import { gameOf } from './sheetSetup'
import { generateDungeon, generateVillage, type Foe, type Site, type SiteSize } from './siteGenerators'
import { toast } from './undo'
import { useWords } from './building'

/**
 * "A dungeon" and "A village" on the Generators screen: one click makes the map (drawn, so it can be
 * changed in the map builder) and the pages for what's in it, pinned on the map. Everything starts
 * GM only. The sums are in src/siteGenerators.ts.
 */

/** Monsters for a dungeon: low-level ones from the game's own open rules where the app has them, else a short list from the D&D SRD. */
export async function foesFor(system: string | undefined): Promise<Foe[]> {
  const game = gameOf(system)
  const s = (system ?? '').toLowerCase()
  const fromRules = async (id: string, keep: (f: Record<string, string>, book: string, body: string) => boolean) => {
    try {
      const rules = await rulesFor(SOURCES[id])
      return rules.entries
        .filter((e) => /^(creature|adversary)$/i.test(e.k))
        .filter((e) => keep(Object.fromEntries(e.f.map((f) => [f.key.toLowerCase(), f.value])), e.s ?? '', e.b))
        .map((e) => {
          const f = Object.fromEntries(e.f.map((x) => [x.key.toLowerCase(), x.value]))
          return { name: e.t, ac: f.ac || (f.eac && f.kac ? `EAC ${f.eac}, KAC ${f.kac}` : undefined), difficulty: f.difficulty, hp: f.hp, from: e.s ?? `the ${rules.name}` }
        })
    } catch {
      return []
    }
  }
  const low = (f: Record<string, string>) => Number(f.level) >= -1 && Number(f.level) <= 2
  // The first editions rate a foe by its CR, which starts in fractions ("1/3").
  const lowCr = (f: Record<string, string>) => !!f.hp && (/^1\/\d$/.test(f.cr ?? '') || Number(f.cr) === 1 || Number(f.cr) === 2)
  if (/starfinder\s*2|sf2/.test(s)) {
    const got = await fromRules('sf2e', (f, book) => low(f) && /Alien Core/.test(book))
    if (got.length) return got
  } else if (game === 'pf2') {
    const got = await fromRules('pf2e', (f, book) => low(f) && /Monster Core/.test(book))
    if (got.length) return got
  } else if (game === 'pf1') {
    const got = await fromRules('pf1e', (f) => lowCr(f))
    if (got.length) return got
  } else if (game === 'sf1') {
    const got = await fromRules('sf1e', (f) => lowCr(f))
    if (got.length) return got
  } else if (game === 'daggerheart') {
    const got = await fromRules('daggerheart', (_f, _b, body) => /Tier 1/.test(body))
    if (got.length) return got
  }
  if (game === 'coc') return CULT
  if (game === 'cyberpunk' || game === 'vampire' || game === 'blades') return STREET
  return SRD
}

/** A few classic monsters from the D&D 5e SRD (CC-BY-4.0), with their AC and HP. */
const SRD: Foe[] = [
  ['Goblin', '15', '7'], ['Kobold', '12', '5'], ['Giant Rat', '12', '7'], ['Skeleton', '13', '13'], ['Zombie', '8', '22'], ['Orc', '13', '15'],
  ['Bandit', '12', '11'], ['Wolf', '13', '11'], ['Ghoul', '12', '22'], ['Hobgoblin', '18', '11'], ['Gnoll', '15', '22'], ['Giant Spider', '14', '26'],
  ['Shadow', '12', '16'], ['Bugbear', '16', '27'], ['Specter', '12', '22'], ['Ogre', '11', '59'], ['Gelatinous Cube', '6', '84'], ['Cultist', '12', '9'],
].map(([name, ac, hp]) => ({ name, ac, hp, from: 'the D&D SRD' }))
const CULT: Foe[] = ['Cultist', 'Cult leader', 'Ghoul', 'Deep One hybrid', 'Feral dog', 'Mi-Go', 'Rat-thing'].map((name) => ({ name }))
const STREET: Foe[] = ['Thug', 'Guard', 'Gang boss', 'Feral dog', 'Hired killer', 'Watchman'].map((name) => ({ name }))

/**
 * Saves a site: its picture (and players' picture without the secret parts), the map, the pages and
 * their pins. Placed `inside` a place (WORLDBUILDING-14), its page is filed under that place and, when
 * the place has a map of its own, a Private pin in the middle of that map opens the new one.
 */
export async function saveSite(world: World, site: Site, as: 'dungeon' | 'village', inside?: Entity) {
  const worldId = world.id
  const { renderClassic, classicBlob, loadMapFonts, playersCopy } = await import('./mapArt/classic')
  await loadMapFonts()
  const W = site.width
  const H = site.height
  const blob = await classicBlob(renderClassic(site.drawing, W, H))
  const forThem = hasSecrets(site.drawing) ? await classicBlob(renderClassic(playersCopy(site.drawing, W, H), W, H)) : undefined
  const ext = (b: Blob) => (b.type === 'image/webp' ? 'webp' : b.type === 'image/png' ? 'png' : 'jpg')
  const imageId = await saveFileAsAsset(worldId, blob, `${site.name}.${ext(blob)}`, ['map', 'drawn'])
  // Only reaches players through the map; never listed for them on its own.
  const playerImageId = forThem ? await saveFileAsAsset(worldId, forThem, `${site.name} (players’ copy).${ext(forThem)}`, ['map', 'drawn', 'players']) : undefined

  const home = blankEntity(worldId, 'location', site.name)
  home.summary = site.summary
  home.body = site.body
  home.tags = [as]
  // (“generated” is for the GM: players would read how the page was made, FIRSTRUN-26)
  home.gmTags = ['generated']
  if (inside) home.parentId = inside.id
  const made = new Map<string, Entity>()
  const pages = site.pages.map((p) => {
    const e = blankEntity(worldId, p.type, p.name)
    e.summary = p.summary
    e.body = p.body
    e.gmTags = ['generated']
    if (p.tags?.length) e.tags = [...p.tags]
    if (p.fields) e.fields = p.fields
    if (p.price) e.fields = [{ key: 'Price', value: p.price }]
    made.set(p.key, e)
    return e
  })
  site.pages.forEach((p, i) => {
    const e = pages[i]
    if (p.heldBy) e.heldBy = made.get(p.heldBy)?.id
    else e.parentId = (p.parent && made.get(p.parent)?.id) || home.id
  })
  const mapId = newId()
  const now = Date.now()
  // Pins stand in map points: [up from the bottom, across from the left].
  const pins: Pin[] = site.pages.flatMap((p, i) =>
    p.at
      ? [{ id: newId(), worldId, mapId, label: p.number ? p.name.replace(/^.* (\d+): /, '') : p.name, kind: 'point' as const, position: [Math.round(H - p.at[1]), Math.round(p.at[0])] as [number, number], color: PIN_COLOURS[as === 'dungeon' ? 1 : 0], visibility: 'gm' as const, note: '', entityId: pages[i].id, ...(p.number ? { number: p.number } : {}) }]
      : [],
  )
  // The place's own map, if it has one: the new site gets a pin in its middle, to be dragged where it belongs.
  const outer = inside ? (await db.maps.where({ worldId }).toArray()).find((m) => m.locationId === inside.id) : undefined
  const outerPin: Pin | undefined = outer
    ? { id: newId(), worldId, mapId: outer.id, label: site.name, kind: 'point', position: [Math.round(outer.height / 2), Math.round(outer.width / 2)], color: PIN_COLOURS[as === 'dungeon' ? 1 : 0], visibility: 'gm', note: '', entityId: home.id, childMapId: mapId }
    : undefined
  if (outerPin) pins.push(outerPin)
  await db.transaction('rw', [db.entities, db.maps, db.pins], async () => {
    await db.entities.bulkAdd([home, ...pages])
    await db.maps.add({ id: mapId, worldId, name: site.name, imageId, width: W, height: H, visibility: 'gm', locationId: home.id, drawing: site.drawing, createdAt: now, ...(playerImageId ? { playerImageId } : {}), ...(as === 'dungeon' ? { numbers: true } : {}) })
    await db.pins.bulkAdd(pins)
  })
  const undo = async () => {
    await db.transaction('rw', [db.entities, db.maps, db.pins, db.assets], async () => {
      await db.pins.bulkDelete(pins.map((p) => p.id))
      await db.maps.delete(mapId)
      await db.entities.bulkDelete([home.id, ...pages.map((p) => p.id)])
      await db.assets.bulkDelete([imageId, ...(playerImageId ? [playerImageId] : [])])
    })
  }
  return { mapId, pageId: home.id, pages: pages.length + 1, undo, outer }
}

/** The two buttons and their choices. */
export function SiteGenerators({ world, system, telling }: { world: World; system: string; telling: Telling }) {
  const navigate = useNavigate()
  const words = useWords()
  const [size, setSize] = useState<SiteSize>('medium')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState<'dungeon' | 'village' | ''>('')
  const [error, setError] = useState('')
  const [insideId, setInsideId] = useState('')
  const places = useLiveQuery(() => db.entities.where({ worldId: world.id }).filter((e) => e.type === 'location' && !e.template && !isStoryPage(e)).toArray(), [world.id]) ?? []
  const make = async (as: 'dungeon' | 'village') => {
    setBusy(as)
    setError('')
    // let the button say it's working before the drawing ties the page up
    await new Promise((r) => setTimeout(r, 30))
    try {
      const site = as === 'dungeon' ? generateDungeon(size, telling.building ? TALE_CREATURES : await foesFor(system), undefined, name, telling) : generateVillage(size, undefined, name, menuCoinsOf(world, system), telling)
      const inside = places.find((p) => p.id === insideId)
      const { mapId, pages, undo, outer } = await saveSite(world, site, as, inside)
      setName('')
      const where = inside ? (outer ? ` It is filed inside ${inside.name}, with a pin in the middle of the map “${outer.name}” to drag where it belongs.` : ` It is filed inside ${inside.name}, which has no map of its own to pin it on.`) : ''
      toast(`Made ${site.name}: a map and ${pages} pages, all ${words.hidden}.${where}`, async () => {
        await undo()
        // Still on the map that has just gone: back to the button that made it, not “This map isn’t here” (WORLDBUILDING-15).
        if (window.location.href.includes(`/maps/${mapId}`)) navigate(`${worldPath(world.id)}/generators?at=sites`, { replace: true })
      })
      navigate(`${worldPath(world.id)}/maps/${mapId}`)
    } catch (err) {
      console.warn('Could not make it', err)
      setError(err instanceof Error && /quota/i.test(err.name + err.message) ? 'This device has run out of room for a new map.' : 'Couldn’t make it. Try a smaller size, or try again.')
    } finally {
      setBusy('')
    }
  }
  return (
    <div className="site-generators">
      <p className="muted small">
        <Ico as={MapTrifold} /> One press makes a drawn map you can change in the map builder, with a page for each room or building pinned on it. Everything starts {words.hidden}.
      </p>
      <div className="row wrap">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name (or leave it to chance)" aria-label="Name of the dungeon or village" />
        <select value={insideId} onChange={(e) => setInsideId(e.target.value)} aria-label="Place the dungeon or village in">
          <option value="">Place it in… (optional)</option>
          {[...places]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </select>
        <div className="segmented" role="group" aria-label="Size">
          {(['small', 'medium', 'large'] as const).map((s) => (
            <button key={s} type="button" className={size === s ? 'on' : ''} aria-pressed={size === s} onClick={() => setSize(s)}>
              {s[0].toUpperCase() + s.slice(1)}
            </button>
          ))}
        </div>
      </div>
      <div className="row wrap">
        <button className="primary" disabled={!!busy} onClick={() => void make('dungeon')}>
          <Ico as={CastleTurret} /> {busy === 'dungeon' ? 'Digging the dungeon…' : 'Make a dungeon'}
        </button>
        <button className="primary" disabled={!!busy} onClick={() => void make('village')}>
          <Ico as={House} /> {busy === 'village' ? 'Building the village…' : 'Make a village'}
        </button>
      </div>
      {error && <p className="error small" role="alert">{error}</p>}
    </div>
  )
}
