import { supabase } from './client'

/**
 * Cloud space per account (supabase/migrations/20261215000000_storage_limits.sql): each account may keep
 * 300 MB of files in the cloud (the files of the worlds it owns and its own map-piece packs) unless the
 * owner of the project gave it another limit or none. Once it has that much, the cloud refuses its new
 * files: sync keeps them on the device and says so (src/cloud/sync.ts), and everything else syncs.
 */
export interface Space {
  /** Bytes kept in the cloud. */
  used: number
  /** The most it may keep, in bytes; null for no limit. */
  limit: number | null
  /** For a world's space: whether it is the signed-in person's own (a co-GM's uploads count against the owner's). */
  mine?: boolean
}

const bytes = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : typeof x === 'string' && /^\d+$/.test(x) ? Number(x) : undefined)

/** The server's answer, or undefined if it isn't one (a cloud without the update, say). */
export function readSpace(v: unknown): Space | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined
  const { used, limit, mine } = v as Record<string, unknown>
  const u = bytes(used)
  const l = limit === null ? null : bytes(limit)
  if (u === undefined || l === undefined) return undefined
  return typeof mine === 'boolean' ? { used: u, limit: l, mine } : { used: u, limit: l }
}

/** The signed-in person's own space, or undefined when it can't be told. */
export async function myStorage(): Promise<Space | undefined> {
  try {
    const { data, error } = await supabase.rpc('my_storage')
    return error ? undefined : readSpace(data)
  } catch {
    return undefined
  }
}

/** The space of a world's owner, for one of its GMs; undefined when it can't be told (then uploads just go ahead). */
export async function worldStorage(worldId: string): Promise<Space | undefined> {
  try {
    const { data, error } = await supabase.rpc('world_storage', { wid: worldId })
    return error ? undefined : readSpace(data)
  } catch {
    return undefined
  }
}

/** The cloud's rules refused an upload (not a dropped connection or a file too big): the space may be full. */
export function refusedUpload(error: unknown) {
  const e = (error ?? {}) as { message?: unknown; status?: unknown; statusCode?: unknown }
  return e.status === 403 || String(e.statusCode ?? '') === '403' || /row[- ]level security|unauthori[sz]ed/i.test(String(e.message ?? ''))
}

/** Whether no more files fit, as the server decides it: what is kept already has reached the limit. */
export const isFull = (s: Space | undefined) => !!s && s.limit !== null && s.used >= s.limit

/** "12 MB", "1.5 MB", "300 MB", "1.2 GB". */
export function megabytes(n: number) {
  const mb = n / (1024 * 1024)
  if (mb >= 1024) return `${(mb / 1024).toFixed(1).replace(/\.0$/, '')} GB`
  if (mb > 0 && mb < 0.1) return 'under 0.1 MB'
  return `${mb < 10 ? mb.toFixed(1).replace(/\.0$/, '') : Math.round(mb)} MB`
}

/** Why a file is still on this device, as its sync note says it. */
export const fullWhy = (s: Space) => `${s.mine === false ? 'the world owner’s' : 'your'} ${s.limit === null ? '' : `${megabytes(s.limit)} of `}cloud space is full`
/** Whether a file's sync note says it is waiting for room. */
export const waitsForRoom = (why: string) => /cloud space is full/.test(why)
