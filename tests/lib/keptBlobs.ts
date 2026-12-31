import type { BrowserContext, Page } from '@playwright/test'

/**
 * Makes Chromium as strict as Safari's engine about pictures kept on the device: a Blob that was read from the
 * database can't be put in it again. There (WebKit, tests/smoke.spec.ts) the save is refused or the picture is
 * lost; here it is always refused, with Safari's own words. A row is saved again with its picture made afresh
 * from its bytes (src/keptFiles.ts). A Blob cut from, or made of, one that was read counts as read.
 *
 * tests/fixtures.ts switches it on for every test in Chromium, so any screen that saves a picture the wrong way fails
 * where it is tested. Each refusal is also said in the console, starting with KEPT.
 */
export const KEPT = 'A picture read from the device was put back as it was'

export const refuseKeptBlobs = (where: Page | BrowserContext) =>
  where.addInitScript((KEPT) => {
    // The tables that hold files, by themselves or inside a row.
    const HOLD = new Set(['assets', 'bin', 'startingPoints', 'packFiles', 'recordingChunks'])
    const read = new WeakSet<Blob>()
    const looked = new WeakSet<object>()
    const each = (v: unknown, fn: (b: Blob) => void, depth = 0): void => {
      if (!v || typeof v !== 'object' || depth > 7) return
      if (v instanceof Blob) return fn(v)
      for (const x of Array.isArray(v) ? v : Object.values(v)) each(x, fn, depth + 1)
    }
    const mark = (v: unknown) => {
      if (!v || typeof v !== 'object' || looked.has(v)) return
      looked.add(v)
      each(v, (b) => read.add(b))
    }
    const nameOf = (source: unknown) => (source instanceof IDBIndex ? source.objectStore.name : source instanceof IDBObjectStore ? source.name : '')
    const onRead = (proto: object, prop: string, holds: (self: never) => boolean) => {
      const d = Object.getOwnPropertyDescriptor(proto, prop)!
      Object.defineProperty(proto, prop, {
        ...d,
        get() {
          const v: unknown = d.get!.call(this)
          if (!(v instanceof IDBCursor) && holds(this as never)) mark(v)
          return v
        },
      })
    }
    onRead(IDBRequest.prototype, 'result', (r: IDBRequest) => !(r instanceof IDBOpenDBRequest) && HOLD.has(nameOf(r.source)))
    onRead(IDBCursorWithValue.prototype, 'value', (c: IDBCursorWithValue) => HOLD.has(nameOf(c.source)))
    const Rec = (window as unknown as { IDBRecord?: { prototype: object } }).IDBRecord
    if (Rec) onRead(Rec.prototype, 'value', () => true)

    const { slice } = Blob.prototype
    Blob.prototype.slice = function (...a) {
      const out = slice.apply(this, a)
      if (read.has(this)) read.add(out)
      return out
    }
    window.Blob = new Proxy(Blob, {
      construct(target, args, self) {
        const out = Reflect.construct(target, args, self) as Blob
        const parts: unknown = args[0]
        if (Array.isArray(parts) && parts.some((p) => p instanceof Blob && read.has(p))) read.add(out)
        return out
      },
    })

    // (the database library knows a Blob by its constructor)
    Object.defineProperty(Blob.prototype, 'constructor', { value: window.Blob, writable: true, configurable: true })

    const store = IDBObjectStore.prototype
    for (const how of ['put', 'add'] as const) {
      const was = store[how]
      store[how] = function (value, ...key) {
        let kept = false
        if (HOLD.has(this.name)) each(value, (b) => (kept ||= read.has(b)))
        if (kept) {
          console.error(`${KEPT} (${this.name})`, new Error().stack)
          throw new DOMException('Error preparing Blob/File data to be stored in object store', 'UnknownError')
        }
        return was.call(this, value, ...key)
      }
    }
  }, KEPT)
