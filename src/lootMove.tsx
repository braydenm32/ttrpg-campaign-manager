import { useState } from 'react'
import { DraftText } from './components'
import { changeEntity, db, newId, type Entity } from './db'
import { onePress } from './onePress'
import { readAmount } from './purse'
import { sameItem } from './sameItem'
import { toast } from './undo'

type Holder = { id: string; name: string }

const withMany = (item: Entity, n: number): Entity => ({ ...item, quantity: n === 1 ? undefined : n, updatedAt: Date.now() })

/**
 * Part of a stack to someone else (CAMPAIGN-19): that many come off this page, and go onto the same thing
 * the new holder already carries, or onto a page of their own, a copy with the same secrets and seen by the
 * same people. Counted from what is saved now, with an Undo that puts them back.
 */
async function giveSome(id: string, heldBy: string | undefined, n: number, to: string) {
  const done = await db.transaction('rw', db.entities, async () => {
    const item = await db.entities.get(id)
    const have = item?.quantity ?? 1
    if (!item || item.heldBy === heldBy || n < 1) return
    if (n >= have) {
      await db.entities.put({ ...item, heldBy, updatedAt: Date.now() })
      return { name: item.name, all: true, from: item.heldBy, into: item.id, joined: false }
    }
    const same = heldBy ? await db.entities.where({ worldId: item.worldId }).filter((e) => e.heldBy === heldBy && sameItem(e, item)).first() : undefined
    const into: Entity = same ? withMany(same, (same.quantity ?? 1) + n) : { ...withMany(structuredClone(item), n), id: newId(), heldBy, createdAt: Date.now() }
    await db.entities.put(withMany(item, have - n))
    await db.entities.put(into)
    return { name: item.name, all: false, from: item.heldBy, into: into.id, joined: !!same }
  })
  if (!done) return
  toast(done.all ? `“${done.name}” is with ${to} now.` : `${n} of “${done.name}” ${n === 1 ? 'is' : 'are'} with ${to} now.`, async () => {
    if (done.all) return void (await changeEntity(id, (e) => ({ ...e, heldBy: done.from })))
    const said = await db.transaction('rw', db.entities, async () => {
      const [item, into] = [await db.entities.get(id), await db.entities.get(done.into)]
      // Whatever was deleted since, the ones that moved are never lost without a word: they go back on the page they
      // came off, and when it is that one that has gone they stay where they are.
      if (!item) return into ? `The page they came from was deleted since, so what was moved of “${done.name}” stays with ${to}.` : `“${done.name}” was deleted since. It may be in Recently deleted (World settings › Data and backups).`
      await db.entities.put(withMany(item, (item.quantity ?? 1) + n))
      if (!into) return `${n} of “${done.name}” ${n === 1 ? 'is' : 'are'} back where ${n === 1 ? 'it' : 'they'} came from. The page ${n === 1 ? 'it' : 'they'} had gone onto was deleted since.`
      const left = Math.max(0, (into.quantity ?? 1) - n)
      if (left > 0 || done.joined) await db.entities.put(withMany(into, left))
      else await db.entities.delete(into.id)
    })
    if (said) toast(said)
  })
}

/** Who carries it. More than one of it, and it asks how many go. */
export function Carrier({ item, holders }: { item: Entity; holders: Holder[] }) {
  const [to, setTo] = useState<string>()
  const [many, setMany] = useState('')
  const [opened, setOpened] = useState(0)
  const have = item.quantity ?? 1
  const toWords = to === undefined ? '' : to === 'party' ? 'the party stash' : (holders.find((h) => h.id === to)?.name ?? 'nobody')
  const n = readAmount(many)
  const good = n !== undefined && Number.isInteger(n) && n >= 1 && n <= have
  return (
    <>
      <select
        aria-label={`Who carries ${item.name}`}
        value={to ?? item.heldBy ?? ''}
        onChange={(e) => {
          const heldBy = e.target.value || undefined
          if (have > 1 && e.target.value !== (item.heldBy ?? '')) {
            setTo(e.target.value)
            setOpened((n) => n + 1)
            setMany(String(have))
          } else {
            setTo(undefined)
            if (heldBy !== item.heldBy) void changeEntity(item.id, (now) => ({ ...now, heldBy }))
          }
        }}
      >
        <option value="">Nobody</option>
        {holders.map((h) => (
          <option key={h.id} value={h.id}>
            {h.name}
          </option>
        ))}
      </select>
      {to !== undefined && (
        <form
          className="row wrap loot-how-many"
          onSubmit={(e) => {
            e.preventDefault()
            if (!good) return
            // (one press for each time the box is opened: a second move is meant, however soon it comes)
            void onePress(`loot-move:${item.id}:${opened}`, () => giveSome(item.id, to || undefined, n, toWords))
            setTo(undefined)
          }}
          onKeyDown={(e) => e.key === 'Escape' && setTo(undefined)}
        >
          <label className="row">
            How many?
            <input className="qty" autoFocus inputMode="numeric" value={many} onFocus={(e) => e.target.select()} onChange={(e) => setMany(e.target.value)} aria-label={`How many ${item.name} to move`} />
          </label>
          <span className="muted">
            of {have}, to {toWords}
          </span>
          <button className="small primary" disabled={!good}>
            Move
          </button>
          <button type="button" className="small" onClick={() => setTo(undefined)}>
            Cancel
          </button>
        </form>
      )}
    </>
  )
}

/** How many there are, and at 0 a way to take it off the list: its page is kept. */
export function HowMany({ item }: { item: Entity }) {
  return (
    <DraftText
      className="qty"
      inputMode="numeric"
      aria-label={`How many ${item.name}`}
      value={String(item.quantity ?? 1)}
      saveOn="leave"
      onCommit={(v) => {
        // Emptied, or not a number: it stays as it was, as the purse does.
        const n = readAmount(v)
        if (n !== undefined && n >= 0) return changeEntity(item.id, (now) => ({ ...now, quantity: n === 1 ? undefined : n }))
      }}
    />
  )
}

export function UsedUp({ item }: { item: Entity }) {
  if (item.quantity !== 0 || !item.heldBy) return null
  return (
    <button
      type="button"
      className="small"
      onClick={() =>
        onePress(`used-up:${item.id}`, async () => {
          const heldBy = item.heldBy
          await changeEntity(item.id, (now) => ({ ...now, heldBy: undefined }))
          toast(`“${item.name}” is used up and off the list. Its page is kept.`, () => changeEntity(item.id, (now) => ({ ...now, heldBy })))
        })
      }
    >
      Used up
    </button>
  )
}
