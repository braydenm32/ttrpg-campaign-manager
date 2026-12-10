/**
 * Which synced rows changed on this device since sync last looked (src/cloud/sync.ts), so an
 * ordinary sync reads and compares only those, not every row of every synced world.
 *
 * The database says what each save touched (Dexie's "storagemutated", which every tab of the app
 * hears, the one that saved and the others). A save that names its rows one by one is noted by row;
 * anything it can't name exactly (a table cleared, fifty rows or more put at once, a tab woken from
 * the browser's back-forward memory) counts as "anything may have changed", and the next sync reads
 * everything, as it always used to. Sync also reads everything the first time it syncs a world after
 * the app opens, after anything went wrong, every few minutes, and when asked to by a button: a save
 * this tab never heard about (one made while it slept) is found then.
 */

/** A part of the database a save touched, and the keys it touched there (Dexie's IntervalTree). */
type Tree = { from?: unknown; to?: unknown; l?: Tree | null; r?: Tree | null; d?: number }

/** What changed since sync last looked: rows by table, or `all` when it can't be told exactly. */
export interface Changes {
  all: boolean
  rows: Map<string, Set<string>>
}

/** More rows than this at once and reading everything is simpler than reading them one by one. */
const MOST = 400

export function changeCollector(dbName: string, tables: readonly string[]) {
  const synced = new Set(tables)
  let all = false
  let rows = new Map<string, Set<string>>()
  let count = 0
  const prefix = `idb://${dbName}/`

  /** Adds the keys of one part, or says it can't (a range of keys rather than single ones). */
  const addKeys = (table: string, tree: Tree | null | undefined): boolean => {
    if (!tree || !tree.d) return true
    let ids = rows.get(table)
    const walk = (n: Tree | null | undefined): boolean => {
      if (!n) return true
      if (typeof n.from !== 'string' || n.from !== n.to) return false
      if (!ids) rows.set(table, (ids = new Set()))
      if (!ids.has(n.from)) {
        ids.add(n.from)
        count++
      }
      return walk(n.l) && walk(n.r)
    }
    return walk(tree)
  }

  return {
    /** Notes what a save touched (the argument Dexie's storagemutated listeners get). */
    note(parts: Record<string, unknown> | null | undefined) {
      if (all) return
      if (!parts || typeof parts !== 'object') return void (all = true)
      for (const [part, tree] of Object.entries(parts)) {
        // Not one of this database's parts (a tab back from the back-forward memory says "all").
        if (!part.startsWith(prefix)) {
          if (!part.startsWith('idb://')) all = true
          continue
        }
        const [table, index] = part.slice(prefix.length).split('/')
        // Only the rows themselves: the other parts are indexes, and deleted rows are in this part too.
        if (index !== '' || !synced.has(table)) continue
        if (!addKeys(table, tree as Tree)) all = true
      }
      if (count > MOST) all = true
      if (all) {
        rows = new Map()
        count = 0
      }
    },
    /** Hands over what changed and starts again from nothing. */
    take(): Changes {
      const out = { all, rows }
      all = false
      rows = new Map()
      count = 0
      return out
    },
    /** A row to look at again next time (held back this time: a reveal waiting for its Undo note to go). */
    again(table: string, id: string) {
      if (all) return
      let ids = rows.get(table)
      if (!ids) rows.set(table, (ids = new Set()))
      if (!ids.has(id)) {
        ids.add(id)
        count++
      }
    },
    /** The next sync reads everything. */
    everything() {
      all = true
      rows = new Map()
      count = 0
    },
  }
}
