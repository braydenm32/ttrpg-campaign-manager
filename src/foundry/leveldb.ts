/**
 * Reading a LevelDB folder in the browser, enough for Foundry VTT: since version 11 Foundry keeps each
 * world's journals, scenes and actors (and every compendium) in a LevelDB folder of its own
 * (data/journal/, packs/<name>/). A folder holds sorted tables (.ldb, older .sst) and a log of the
 * latest writes (.log); the newest write of a key wins and a deletion takes the key away.
 *
 * Only reading, and only what Foundry writes: tables compressed with Snappy or not at all. The files
 * are someone else's, so every length is checked against what is there, and anything that doesn't
 * add up stops that one file (the rest still count) instead of reading past its end.
 */

export class LevelDbError extends Error {}

const LOG_BLOCK = 32768
/** The most a single value may unpack to (a scene with its walls is big, but not this big). */
const MAX_VALUE = 64 * 1024 * 1024

/** A little-endian number of up to 64 bits, kept exact enough for sequence numbers (below 2^53). */
const u32 = (b: Uint8Array, at: number) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16)) + b[at + 3] * 0x1000000
const u64 = (b: Uint8Array, at: number) => u32(b, at) + u32(b, at + 4) * 0x100000000

/** A varint: returns the number and where the next thing starts. */
function varint(b: Uint8Array, at: number, end = b.length): [number, number] {
  let n = 0
  let mul = 1
  for (let i = 0; i < 10; i++) {
    if (at >= end) throw new LevelDbError('A number runs past the end of the file.')
    const x = b[at++]
    n += (x & 0x7f) * mul
    if (!(x & 0x80)) return [n, at]
    mul *= 128
  }
  throw new LevelDbError('A number is too long.')
}

/** Snappy, the compression LevelDB uses for its tables. */
export function unsnappy(src: Uint8Array): Uint8Array {
  const [size, start] = varint(src, 0)
  if (size > MAX_VALUE) throw new LevelDbError('A block says it is bigger than it can be.')
  const out = new Uint8Array(size)
  let o = 0
  let i = start
  while (i < src.length) {
    const tag = src[i++]
    const kind = tag & 3
    if (kind === 0) {
      let len = tag >>> 2
      if (len >= 60) {
        const bytes = len - 59
        if (i + bytes > src.length) throw new LevelDbError('Bad Snappy block.')
        len = 0
        for (let k = 0; k < bytes; k++) len += src[i + k] * 2 ** (8 * k)
        i += bytes
      }
      len += 1
      if (i + len > src.length || o + len > size) throw new LevelDbError('Bad Snappy block.')
      out.set(src.subarray(i, i + len), o)
      i += len
      o += len
      continue
    }
    let len: number
    let offset: number
    if (kind === 1) {
      if (i >= src.length) throw new LevelDbError('Bad Snappy block.')
      len = 4 + ((tag >>> 2) & 7)
      offset = ((tag >>> 5) << 8) | src[i++]
    } else if (kind === 2) {
      if (i + 2 > src.length) throw new LevelDbError('Bad Snappy block.')
      len = 1 + (tag >>> 2)
      offset = src[i] | (src[i + 1] << 8)
      i += 2
    } else {
      if (i + 4 > src.length) throw new LevelDbError('Bad Snappy block.')
      len = 1 + (tag >>> 2)
      offset = u32(src, i)
      i += 4
    }
    if (!offset || offset > o || o + len > size) throw new LevelDbError('Bad Snappy block.')
    // A copy may overlap what it is writing (a run of the same bytes), so byte by byte.
    for (let k = 0; k < len; k++, o++) out[o] = out[o - offset]
  }
  if (o !== size) throw new LevelDbError('A Snappy block came out the wrong size.')
  return out
}

/** One write found in a file: a key's value (or its deletion) at a sequence number. */
interface Write {
  key: string
  value?: Uint8Array
  seq: number
}

const text = new TextDecoder()

/** The writes in a log file: blocks of records, each a batch of puts and deletes. */
function readLog(b: Uint8Array, writes: Write[]) {
  let at = 0
  let pending: Uint8Array[] = []
  const batch = (rec: Uint8Array) => {
    if (rec.length < 12) return
    let seq = u64(rec, 0)
    const count = u32(rec, 8)
    let p = 12
    for (let n = 0; n < count && p < rec.length; n++) {
      const type = rec[p++]
      let len: number
      ;[len, p] = varint(rec, p)
      if (p + len > rec.length) throw new LevelDbError('A key runs past the end of its batch.')
      const key = text.decode(rec.subarray(p, p + len))
      p += len
      if (type === 1) {
        ;[len, p] = varint(rec, p)
        if (p + len > rec.length) throw new LevelDbError('A value runs past the end of its batch.')
        writes.push({ key, value: rec.subarray(p, p + len), seq })
        p += len
      } else if (type === 0) writes.push({ key, seq })
      else throw new LevelDbError('A batch has a write of a kind LevelDB doesn’t make.')
      seq++
    }
  }
  while (at + 7 <= b.length) {
    const left = LOG_BLOCK - (at % LOG_BLOCK)
    // Fewer than 7 bytes left in a block are padding.
    if (left < 7) {
      at += left
      continue
    }
    const len = b[at + 4] | (b[at + 5] << 8)
    const type = b[at + 6]
    const start = at + 7
    if (type === 0 && len === 0) {
      // Zeroes: the rest of the block (a file written ahead of time) is empty.
      at += left
      continue
    }
    if (start + len > b.length || len > left - 7) break
    const part = b.subarray(start, start + len)
    at = start + len
    if (type === 1) {
      pending = []
      batch(part)
    } else if (type === 2) pending = [part]
    else if (type === 3) pending.push(part)
    else if (type === 4) {
      pending.push(part)
      const whole = new Uint8Array(pending.reduce((n, x) => n + x.length, 0))
      let o = 0
      for (const x of pending) whole.set(x, (o += x.length) - x.length)
      pending = []
      batch(whole)
    }
  }
}

/** A table's block at a handle, unpacked. */
function block(b: Uint8Array, offset: number, size: number) {
  if (offset + size + 5 > b.length) throw new LevelDbError('A block runs past the end of its table.')
  const raw = b.subarray(offset, offset + size)
  const kind = b[offset + size]
  if (kind === 0) return raw
  if (kind === 1) return unsnappy(raw)
  throw new LevelDbError('A table is packed in a way this app can’t open.')
}

/** The entries of a block: keys share their start with the one before. */
function* entries(blk: Uint8Array): Generator<[Uint8Array, Uint8Array]> {
  if (blk.length < 4) return
  const restarts = u32(blk, blk.length - 4)
  const end = blk.length - 4 - restarts * 4
  if (end < 0) throw new LevelDbError('A block has a broken index.')
  let at = 0
  let key = new Uint8Array(0)
  while (at < end) {
    let shared: number
    let own: number
    let vlen: number
    ;[shared, at] = varint(blk, at, end)
    ;[own, at] = varint(blk, at, end)
    ;[vlen, at] = varint(blk, at, end)
    if (shared > key.length || at + own + vlen > end) throw new LevelDbError('A block entry runs past its end.')
    const next = new Uint8Array(shared + own)
    next.set(key.subarray(0, shared))
    next.set(blk.subarray(at, at + own), shared)
    key = next
    at += own
    yield [key, blk.subarray(at, at + vlen)]
    at += vlen
  }
}

/** The writes in a table file (.ldb or .sst). */
function readTable(b: Uint8Array, writes: Write[]) {
  if (b.length < 48) throw new LevelDbError('A table is too short.')
  const foot = b.length - 48
  // The magic number LevelDB ends every table with.
  if (u32(b, b.length - 8) !== 0x8b80fb57 || u32(b, b.length - 4) !== 0xdb477524) throw new LevelDbError('That isn’t a LevelDB table.')
  let at = foot
  ;[, at] = varint(b, at)
  ;[, at] = varint(b, at)
  let indexOffset: number
  let indexSize: number
  ;[indexOffset, at] = varint(b, at)
  ;[indexSize] = varint(b, at)
  for (const [, handle] of entries(block(b, indexOffset, indexSize))) {
    const [offset, next] = varint(handle, 0)
    const [size] = varint(handle, next)
    for (const [ikey, value] of entries(block(b, offset, size))) {
      if (ikey.length < 8) continue
      // An internal key: the key, then 8 bytes of (sequence << 8 | kind).
      const tail = ikey.length - 8
      const kind = ikey[tail]
      const seq = Math.floor(u64(ikey, tail) / 256)
      const key = text.decode(ikey.subarray(0, tail))
      writes.push(kind === 1 ? { key, value, seq } : { key, seq })
    }
  }
}

/** Whether a file name is one of a LevelDB folder's tables or logs. */
export const isLevelDbFile = (name: string) => /(^|\/)\d{6}\.(ldb|sst|log)$/i.test(name)

/**
 * Every key in a LevelDB folder with its newest value, from its .ldb/.sst and .log files (in any
 * order). A file that can't be read is counted in `broken` and left out.
 */
export function readLevelDb(files: Uint8Array[], names: string[]) {
  const writes: Write[] = []
  let broken = 0
  files.forEach((b, i) => {
    const got: Write[] = []
    try {
      if (/\.log$/i.test(names[i])) readLog(b, got)
      else readTable(b, got)
      writes.push(...got)
    } catch (err) {
      if (!(err instanceof LevelDbError)) throw err
      broken++
    }
  })
  const newest = new Map<string, Write>()
  for (const w of writes) {
    const had = newest.get(w.key)
    if (!had || w.seq >= had.seq) newest.set(w.key, w)
  }
  const out = new Map<string, Uint8Array>()
  for (const [k, w] of newest) if (w.value) out.set(k, w.value)
  return { values: out, broken }
}
