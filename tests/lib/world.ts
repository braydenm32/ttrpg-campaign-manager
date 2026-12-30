import type { Page } from '@playwright/test'

/**
 * The example world as the app stored it in the browser (IndexedDB), read straight from the
 * database so the tests know the real ids, names and secrets without hard-coding them.
 */

export interface Field {
  key: string
  value: string
  gm?: boolean
}
export interface Entity {
  id: string
  type: string
  customType?: string | null
  parentId?: string
  imageId?: string
  template?: boolean
  name: string
  summary: string
  body: string
  gmNotes: string
  visibility: 'gm' | 'players'
  tags: string[]
  gmTags?: string[]
  aliases?: string[]
  fields: Field[]
  playerBody?: string
  clocks?: { name: string; known?: boolean }[]
  relations?: { kind: string; note?: string; known?: boolean }[]
  objectives?: { text: string; known?: boolean }[]
  rewards?: { text: string; known?: boolean }[]
  entries?: string[]
  createdAt: number
}
export interface Dump {
  worlds: (Record<string, unknown> & { id: string; name: string; createdAt: number; customTypes?: { id: string; one: string; many: string }[] })[]
  entities: Entity[]
  maps: { id: string; name: string; visibility: string; imageId: string }[]
  pins: { id: string; mapId: string; label: string; note: string; visibility: string }[]
  sessions: { id: string; number: number; title: string; notes?: string; happened?: string; recap?: string; visibility: string; campaignId: string }[]
  campaigns: { id: string; name: string; description: string; visibility?: string | null }[]
  boards: { id: string; name: string }[]
}

/** Every table of the app's database, minus pictures and drawings. Runs in the page. */
export async function readDatabase(page: Page): Promise<Dump> {
  return page.evaluate(
    () =>
      new Promise<Dump>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const want = ['worlds', 'entities', 'maps', 'pins', 'sessions', 'campaigns', 'boards']
          const tx = idb.transaction(want, 'readonly')
          const out: Record<string, unknown[]> = {}
          let left = want.length
          for (const s of want) {
            const r = tx.objectStore(s).getAll()
            r.onsuccess = () => {
              out[s] = r.result.map((x: Record<string, unknown>) => {
                const y = { ...x }
                delete y.blob
                delete y.drawing
                return y
              })
              if (!--left) {
                idb.close()
                resolve(out as unknown as Dump)
              }
            }
          }
        }
      }),
  )
}

/** A custom page type the tests add to the example (it has none), so /other/<kind> has something to show. */
export const TEST_CUSTOM_TYPE = { id: 'test-custom-type', one: 'Ward Note', many: 'Ward Notes', icon: '📜' }

/** Adds the test's custom page type to the world, straight into the database. Runs in the page. */
export async function addCustomType(page: Page, worldId: string) {
  await page.evaluate(
    ({ worldId, custom }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const store = idb.transaction('worlds', 'readwrite').objectStore('worlds')
          const get = store.get(worldId)
          get.onsuccess = () => {
            const w = get.result
            w.customTypes = [...(w.customTypes ?? []).filter((c: { id: string }) => c.id !== custom.id), custom]
            const put = store.put(w)
            put.onsuccess = () => {
              idb.close()
              resolve()
            }
            put.onerror = () => reject(put.error)
          }
        }
      }),
    { worldId, custom: TEST_CUSTOM_TYPE },
  )
}

/**
 * An old corkboard the tests add to the example. Corkboards are retired and the example has none
 * any more, but a world made before keeps its boards, so the screens for them are still tested.
 */
export const TEST_BOARD = { id: 'test-old-corkboard', name: 'An old corkboard from before' }

/** Adds the test's old corkboard to the world (a page card, a note card and a string), straight into the database. Runs in the page. */
export async function addOldBoard(page: Page, worldId: string, pageId: string) {
  await page.evaluate(
    ({ worldId, pageId, board }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const now = Date.now()
          const put = idb
            .transaction('boards', 'readwrite')
            .objectStore('boards')
            .put({
              ...board,
              worldId,
              cards: [
                { id: 'card-page', x: 40, y: 40, entityId: pageId },
                { id: 'card-note', x: 300, y: 40, text: 'Who paid for the round?', color: '#f6e27a' },
              ],
              strings: [{ id: 'string-1', from: 'card-note', to: 'card-page', label: 'paid by?' }],
              createdAt: now,
              updatedAt: now,
            })
          put.onsuccess = () => {
            idb.close()
            resolve()
          }
          put.onerror = () => reject(put.error)
        }
      }),
    { worldId, pageId, board: TEST_BOARD },
  )
}

/**
 * A story the tests add to the example (it has none): open to players, who may send chapters. Its
 * first chapter is Public with a private passage in it, its second is still GM only, and a third,
 * written by a player, is kept beside the story. The leak tests pick its secrets up like any page's.
 */
export const TEST_STORY = {
  id: 'test-story',
  name: 'The Ninth Lantern Tale',
  chapters: [
    { id: 'test-chapter-1', name: 'A Wagon Short', visibility: 'players', body: 'The pay wagon was a day late, and then it was a week late.\n\n:::gm\nThe narrator never learns that the paymaster sold the strongbox keys in Harrowmere.\n:::\n\nNobody on the hill said the word out loud.' },
    { id: 'test-chapter-2', name: 'The Unwritten Ledger Chapter', visibility: 'gm', body: 'The quartermaster burns the second ledger behind the chandlery before anyone counts it.' },
    { id: 'test-chapter-3', name: 'What the Cook Saw', visibility: 'players', body: 'From the kitchen door the whole yard looked smaller than it was.', storyBy: 'Sam', storyAside: true },
  ],
} as const

/** Adds the test's story and its chapters to the world, straight into the database. Runs in the page. */
export async function addStory(page: Page, worldId: string) {
  await page.evaluate(
    ({ worldId, story }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const tx = idb.transaction('entities', 'readwrite')
          const store = tx.objectStore('entities')
          const now = Date.now()
          const blank = { worldId, type: 'custom', summary: '', body: '', gmNotes: '', tags: [], fields: [], createdAt: now, updatedAt: now }
          store.put({ ...blank, id: story.id, customType: 'story', name: story.name, summary: 'How the Ninth went unpaid, as the company tells it.', visibility: 'players', storyOpen: true })
          story.chapters.forEach((c, i) => store.put({ ...blank, ...c, customType: 'chapter', parentId: story.id, storyOrder: i + 1, createdAt: now + i + 1 }))
          tx.oncomplete = () => {
            idb.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      }),
    { worldId, story: TEST_STORY },
  )
}

/** The app's own address names (src/paths.ts slugify), so tests can build the same short addresses. */
export function slugify(name: string) {
  const latin: Record<string, string> = { æ: 'ae', ø: 'o', œ: 'oe', ß: 'ss', đ: 'd', ð: 'd', þ: 'th', ł: 'l', ı: 'i', ħ: 'h', ŧ: 't' }
  const s = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[æøœßđðþłıħŧ]/g, (c) => latin[c])
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '')
  return s || 'untitled'
}

/** Page slugs the way src/paths.ts hands them out: oldest first plain, repeats and "untitled" end in a bit of the id. */
function assignPages<T extends { id: string; createdAt: number; name: string }>(items: T[]) {
  const short = (id: string) => id.replace(/[^0-9a-z]/gi, '').toLowerCase().slice(0, 6)
  const used = new Set<string>()
  const out = new Map<string, string>()
  for (const x of [...items].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))) {
    const base = slugify(x.name)
    let slug = base === 'untitled' || used.has(base) ? `${base}-${short(x.id)}` : base
    for (let n = 2; used.has(slug); n++) slug = `${base}-${short(x.id)}-${n}`
    used.add(slug)
    out.set(x.id, slug)
  }
  return out
}

/** World slugs the way src/paths.ts hands them out: oldest first, repeats get -2, -3… */
function assign<T extends { id: string; createdAt: number }>(items: T[], name: (x: T) => string) {
  const used = new Set<string>()
  const out = new Map<string, string>()
  for (const x of [...items].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))) {
    const base = slugify(name(x))
    let slug = base
    for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`
    used.add(slug)
    out.set(x.id, slug)
  }
  return out
}

/** A story or one of its chapters (src/db.ts isStoryPage). */
export const isStoryKind = (e: { type: string; customType?: string | null }) => e.type === 'custom' && (e.customType === 'story' || e.customType === 'chapter')

/** The example world, with what the tests need to know about it. */
export class World {
  readonly id: string
  readonly slug: string
  readonly pageSlugs: Map<string, string>
  constructor(readonly dump: Dump) {
    const w = dump.worlds.find((x) => x.example) ?? dump.worlds[0]
    this.id = w.id
    this.slug = assign(dump.worlds, (x) => x.name).get(w.id)!
    this.pageSlugs = assignPages(dump.entities as { id: string; createdAt: number; name: string }[])
  }
  get world() {
    return this.dump.worlds.find((w) => w.id === this.id)!
  }
  page(name: string) {
    const e = this.dump.entities.find((x) => x.name === name)
    if (!e) throw new Error(`The example world has no page called “${name}”`)
    return e
  }
  pageSlug(name: string) {
    return this.pageSlugs.get(this.page(name).id)!
  }
  /**
   * Pages a player sees in the example (revealed to everyone, not templates), by name. Ids differ in
   * each worker's copy of the world, so anything split between tests must go by name.
   */
  get playerPages() {
    // A story and its chapters open on the Stories screen, not as pages (tests/stories.spec.ts reads them there).
    return this.dump.entities.filter((e) => e.visibility === 'players' && !e.template && !isStoryKind(e)).sort((a, b) => a.name.localeCompare(b.name))
  }
  map(name: string) {
    const m = this.dump.maps.find((x) => x.name === name)
    if (!m) throw new Error(`The example world has no map called “${name}”`)
    return m
  }
  session(n: number) {
    const s = this.dump.sessions.find((x) => x.number === n)
    if (!s) throw new Error(`The example world has no session #${n}`)
    return s
  }

  /**
   * Fills in a sample address from tests/routes.ts:
   * {world} {worldId} {page:Name} {pageId:Name} {map:Name} {session:N} {campaign} {board} {custom} {customId} {story}
   */
  resolve(sample: string) {
    return sample.replace(/\{(\w+)(?::([^}]+))?\}/g, (_, key: string, arg?: string) => {
      switch (key) {
        case 'world':
          return this.slug
        case 'worldId':
          return this.id
        case 'page':
          return this.pageSlug(arg!)
        case 'pageId':
          return this.page(arg!).id
        case 'map':
          return this.map(arg!).id
        case 'session':
          return this.session(Number(arg)).id
        case 'campaign':
          return this.dump.campaigns[0].id
        case 'board':
          return this.dump.boards[0].id
        case 'custom':
          return slugify(TEST_CUSTOM_TYPE.many)
        case 'customId':
          return TEST_CUSTOM_TYPE.id
        case 'story':
          return TEST_STORY.id
        default:
          throw new Error(`Unknown placeholder {${key}} in ${sample}`)
      }
    })
  }
}
