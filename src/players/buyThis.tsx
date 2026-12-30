import { useState } from 'react'
import { ShoppingBag } from '@phosphor-icons/react'
import { useMe } from '../atTheTable'
import { buyItem, type Bought } from '../cloud/players'
import { gmIdOf, sendSignal } from '../cloud/table'
import { db, type Entity, type World } from '../db'
import { errorText } from '../errorWords'
import { Ico } from '../icons'
import { coinKey, purseWords, readPrice, tidyPurse } from '../purse'
import { priceOf } from '../shopStock'
import { toast } from '../undo'

/**
 * Buy, in a shop the GM opened for buying: asks once ("Buy for 2 gp?", or with a stack how many),
 * then the server takes the price from the party's purse and puts the item in the party's stash, and
 * the GM gets a word of it. The server's `buy_item` buys one: several is that call made once for each,
 * stopping at the first refusal and saying how many were bought (PLAYERS-4, the owner's 18c).
 */
export function BuyThis({ world, item }: { world: World; item: Entity }) {
  const { who } = useMe(world)
  const cloudId = world.shared?.memberOf
  const [state, setState] = useState<'' | 'asking' | 'buying'>('')
  const [count, setCount] = useState(1)
  const [error, setError] = useState('')
  const price = priceOf(item, false)
  const each = readPrice(price)
  if (!cloudId || !price) return null
  const most = Math.max(1, Math.min(20, item.quantity ?? 1))
  const n = Math.max(1, Math.min(most, Math.floor(count) || 1))
  const go = async () => {
    setState('buying')
    setError('')
    const got: Bought[] = []
    let failed: unknown
    for (let i = 0; i < n; i++) {
      try {
        got.push(await buyItem(cloudId, item.id, price))
      } catch (e) {
        failed = e
        break
      }
    }
    const last = got[got.length - 1]
    if (last) {
      // Named by the shop's own item: the one just bought may not have reached the GM's device yet, and the note then couldn't say what it was.
      void sendSignal(cloudId, 'bought', who, gmIdOf(item.id))
      // The whole purse, not only the coin it was paid in (JOURNEYS-16): what this copy has, with that coin as the server left it.
      const has = tidyPurse((await db.worlds.get(world.id))?.partyCoin ?? world.partyCoin)
      const paid = has.find((c) => coinKey(c.name) === coinKey(last.coin))
      if (paid) paid.amount = last.left
      else has.push({ name: last.coin, amount: last.left })
      const left = purseWords(has)
      const spent = got.reduce((t, b) => t + b.amount, 0)
      toast(
        got.length === 1
          ? `You bought “${last.name}” for ${last.amount} ${last.coin}. It’s in the party’s stash; the purse has ${left} left.`
          : `You bought ${got.length} of “${last.name}” for ${spent} ${last.coin}. They’re in the party’s stash; the purse has ${left} left.`,
      )
    }
    if (failed) {
      const why = errorText('Couldn’t buy it. Try again in a moment.', failed, 'No connection, so nothing more was bought. Try again in a moment.')
      setError(got.length ? `Bought ${got.length} of ${n}, then: ${why}` : why)
    }
    setState('')
    setCount(1)
  }
  const total = each ? `${Math.round(each.amount * n * 100) / 100} ${each.coin}` : price
  return (
    <>
      {state === 'asking' ? (
        <span className="row wrap buy-ask">
          {most > 1 && (
            <label className="buy-count small">
              How many
              <input type="number" min={1} max={most} value={count} onChange={(e) => setCount(Number(e.target.value))} />
            </label>
          )}
          <button className="small primary" onClick={() => void go()}>
            {n > 1 ? `Buy ${n} for ${total}` : `Buy for ${price}`}
          </button>
          <button className="small" onClick={() => setState('')}>
            Not now
          </button>
        </span>
      ) : (
        <button className="small" disabled={state === 'buying'} onClick={() => setState('asking')} aria-label={`Buy ${item.name}`} title="From the party’s purse, into the party’s stash">
          <Ico as={ShoppingBag} /> {state === 'buying' ? 'Buying…' : 'Buy'}
        </button>
      )}
      {error && <div className="error small" role="alert">{error}</div>}
    </>
  )
}
