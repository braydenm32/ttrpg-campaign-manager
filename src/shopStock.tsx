import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Storefront } from '@phosphor-icons/react'
import { DraftText } from './components'
import { changeEntity, db, newId, saveEntity, type Entity, type World } from './db'
import { PRICE_LABELS, SHOP_KIND_NAMES, stockTables, STOCK_LABELS, TOWN_LABELS, type ShopPick } from './generators'
import { Help } from './help'
import { WantThis } from './atTheTable'
import { BuyThis } from './players/buyThis'
import { Ico } from './icons'
import { PagePicker } from './PagePicker'
import { pagePath } from './paths'
import { coinKey, editPurse, moneyWords, purseWords, readPrices, tidyPurse, type Money } from './purse'
import { toast } from './undo'
import { onePress } from './onePress'

/**
 * Stock: the items a shop (or any page that isn't a character) holds, with their prices, on the
 * holder's page. An item's price is an ordinary detail called "Price" (or "Value" when it has no
 * price), so players see it once the item is revealed, like any other detail. The GM's "Sold to the
 * party" moves one into the party stash and takes the price from the purse, with Undo.
 */

/** An item's price as written ("25 gp", "3 silver"), from its Price detail, or its Value. */
export function priceOf(item: Entity, showGm = true) {
  const f = item.fields.find((x) => /^price$/i.test(x.key.trim()) && (showGm || !x.gm)) ?? item.fields.find((x) => /^value$/i.test(x.key.trim()) && (showGm || !x.gm))
  return f?.value.trim() ?? ''
}

/** Sets an item's Price detail (adding it, or removing it when blank). */
const withPrice = (item: Entity, price: string): Entity => {
  const others = item.fields.filter((f) => !/^price$/i.test(f.key.trim()))
  const was = item.fields.find((f) => /^price$/i.test(f.key.trim()))
  return { ...item, fields: price.trim() ? [...others, { ...(was ?? {}), key: was?.key ?? 'Price', value: price.trim() }] : others, updatedAt: Date.now() }
}

/** Takes a price out of the purse, or with `back` puts it in again: every coin of it on its own line (made when it isn't there). */
const payPrice = (worldId: string, price: readonly Money[], back = false) =>
  editPurse(worldId, (purse) => {
    for (const p of price) {
      const have = purse.find((c) => coinKey(c.name) === coinKey(p.coin))
      const by = back ? p.amount : -p.amount
      if (have) have.amount += by
      else purse.push({ name: p.coin, amount: by })
    }
    return purse
  })

/** One of the item goes to the party stash and its price comes out of the purse; Undo puts both back. */
async function sellToParty(shown: Entity, shownWorld: World) {
  // Read again as it sells (CODE-1): the row and the purse on screen are a moment old after a sale,
  // and a second sale worked out from them gave the party an item from nothing. Gone already: nothing to sell.
  const item = await db.entities.get(shown.id)
  if (!item || item.heldBy !== shown.heldBy) return
  const world = (await db.worlds.get(shownWorld.id)) ?? shownWorld
  const price = readPrices(priceOf(item))
  // Short of coin: no question first, the note says so and its Undo puts the purse back.
  const purse = tidyPurse(world.partyCoin)
  const has = (p: Money) => purse.find((c) => coinKey(c.name) === coinKey(p.coin))?.amount ?? 0
  const short = (price ?? []).filter((p) => has(p) < p.amount)
  const many = (item.quantity ?? 1) > 1
  const sold: Entity = many
    ? { ...structuredClone(item), id: newId(), quantity: undefined, heldBy: 'party', visibility: 'players', createdAt: Date.now(), updatedAt: Date.now() }
    : { ...item, heldBy: 'party', visibility: 'players', updatedAt: Date.now() }
  if (many) {
    await db.entities.add(sold)
    await saveEntity({ ...item, quantity: (item.quantity ?? 1) - 1 === 1 ? undefined : (item.quantity ?? 1) - 1, updatedAt: Date.now() })
  } else await saveEntity(sold)
  if (price) await payPrice(world.id, price)
  const revealed = item.visibility !== 'players'
  toast(
    `“${item.name}” sold to the party${price ? ` for ${moneyWords(price)}` : priceOf(item) ? ` (its price, “${priceOf(item)}”, can’t be read for sure, so nothing was taken from the purse)` : ' (no price to take from the purse)'}${revealed ? '; players can see it now' : ''}.${short.length ? ` The purse had only ${short.map((p) => `${has(p)} ${p.coin}`).join(' and ')}, so it is below zero now.` : ''}`,
    async () => {
      if (many) {
        await db.entities.delete(sold.id)
        const now = await db.entities.get(item.id)
        if (now) await saveEntity({ ...now, quantity: (now.quantity ?? 1) + 1, updatedAt: Date.now() })
      } else {
        const now = await db.entities.get(item.id)
        if (now) await saveEntity({ ...now, heldBy: item.heldBy, visibility: item.visibility, updatedAt: Date.now() })
      }
      if (price) await payPrice(world.id, price, true)
    },
  )
}

/** “+ Add an item” under a shop's stock (PAGES-21): an item page of the world, or a new one made by its name. */
function AddStock({ holder, entities }: { holder: Entity; entities: Entity[] }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    box.current?.querySelector('input')?.focus()
    // Room for the list under the box, clear of a phone’s bottom bar.
    box.current?.scrollIntoView({ block: 'center' })
  }, [open])
  if (!open)
    return (
      <button className="small" onClick={() => setOpen(true)}>
        + Add an item
      </button>
    )
  const add = async (id: string, made?: Entity) => {
    const item = made ?? entities.find((x) => x.id === id)
    if (!item) return
    let was = item.heldBy
    await changeEntity(id, (now) => {
      was = now.heldBy
      return { ...now, heldBy: holder.id }
    })
    // A page just made says so in its own note; there is nowhere to put it back.
    if (made) return
    const from = was && was !== holder.id ? (was === 'party' ? 'the party' : entities.find((x) => x.id === was)?.name) : undefined
    toast(`“${item.name}” is for sale at ${holder.name} now${from ? `, taken from ${from}` : ''}.`, () => changeEntity(id, (now) => ({ ...now, heldBy: was })))
  }
  return (
    <div className="row wrap add-stock" ref={box}>
      <PagePicker entities={entities.filter((x) => x.type === 'item' && !x.template && x.heldBy !== holder.id)} onPick={(id, made) => void add(id, made)} placeholder="Find an item, or name a new one…" label="An item to sell here" make={[{ type: 'item' }]} recent />
      <button className="small" onClick={() => setOpen(false)}>
        Done
      </button>
    </div>
  )
}

/** The Stock table on a shop's (or any other holder's) page. An empty shop shows it to its GM, with a way to stock it; anywhere else it waits for something to be held there. */
export function StockTable({ holder, entities, world, isGM }: { holder: Entity; entities: Entity[]; world: World | null | undefined; isGM: boolean }) {
  const items = entities.filter((x) => x.type === 'item' && x.heldBy === holder.id && !x.template).sort((a, b) => a.name.localeCompare(b.name))
  const stocks = isGM && holder.type === 'shop' && !holder.template
  if (!items.length && !stocks) return null
  const purse = tidyPurse(world?.partyCoin).filter((c) => c.amount)
  // A player who joined the world can ask for what a shop sells, or buy it when the GM opened the shop for that.
  const wants = !isGM && holder.type === 'shop' && !!world?.shared?.memberOf
  const open = holder.type === 'shop' && !!holder.shopOpen
  return (
    <section className="stock" id="page-stock">
      <h2>
        <Ico as={Storefront} /> {holder.type === 'shop' ? 'Stock' : 'Kept here'} <Help topic={wants ? (open ? 'buyHere' : 'wantThis') : 'stock'} />
      </h2>
      {!items.length && <p className="muted">Nothing for sale yet.</p>}
      {isGM && holder.type === 'shop' && items.length > 0 && (
        <label className="check small">
          <input type="checkbox" checked={open} onChange={(ev) => {
            const shopOpen = ev.target.checked || undefined
            void changeEntity(holder.id, (now) => ({ ...now, shopOpen }))
          }} /> Players can buy here
          <Help topic="shopOpen" />
        </label>
      )}
      {items.length > 0 && ((isGM && purse.length > 0) || (wants && open)) && <p className="muted small">The party’s purse: {purse.length ? purseWords(purse) : 'nothing in it yet'}</p>}
      {items.length > 0 && (
        <div className="table-scroll">
          <table className={`stock-table ${isGM ? 'sells' : ''}`}>
            <thead>
              <tr>
                <th>Item</th>
                <th>How many</th>
                <th>Price</th>
                {isGM ? <th aria-label="Sell" /> : wants && <th aria-label={open ? 'Buy it' : 'Ask for it'} />}
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id}>
                  <td>
                    <Link to={pagePath(i.worldId, i.id)}>{i.name}</Link>
                    {isGM && i.visibility !== 'players' && <span className="muted small"> (GM only)</span>}
                    {i.summary && <div className="muted small">{i.summary}</div>}
                  </td>
                  <td>{i.quantity ?? 1}</td>
                  <td>{isGM ? <DraftText value={priceOf(i)} placeholder="e.g. 25 gp" aria-label={`Price of ${i.name}`} saveOn="leave" onCommit={(v) => changeEntity(i.id, (now) => withPrice(now, v))} /> : priceOf(i, false) || '—'}</td>
                  {!isGM && wants && world && (
                    <td>
                      {i.quantity === 0 ? <span className="muted small">None left</span> : open && readPrices(priceOf(i, false)) ? <BuyThis world={world} item={i} /> : <WantThis world={world} item={i} shop={holder} />}
                    </td>
                  )}
                  {isGM && (
                    <td>
                      {/* The last one has gone (CAMPAIGN-3): one more can't be sold until there is one. */}
                      {i.quantity === 0 && <span className="muted small">None left</span>}
                      {world && i.quantity !== 0 && (
                        <button className="small" onClick={() => void onePress(`sell:${i.id}`, () => sellToParty(i, world))} title="Into the party stash, and the price out of the purse">
                          Sold to the party
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {stocks && <AddStock holder={holder} entities={entities} />}
    </section>
  )
}

/**
 * The choices for rolling a shop (Generators, and the Lectern's Generators and tables): what kind
 * (the ready-made ones and your own "Stock: …" tables), prices, the size of the place and how full
 * the shelves are. Any change rolls the shop again.
 */
export function ShopChoices({ pick, tables, onChange }: { pick: ShopPick; tables: Pick<Entity, 'id' | 'name' | 'type' | 'entries'>[]; onChange: (p: ShopPick) => void }) {
  const own = stockTables(tables)
  const set = <K extends keyof ShopPick>(k: K, v: ShopPick[K]) => onChange({ ...pick, [k]: v })
  const kind = SHOP_KIND_NAMES.includes(pick.kind) || own.some((o) => o.kind === pick.kind) ? pick.kind : SHOP_KIND_NAMES[0]
  return (
    <span className="row wrap shop-choices">
      <select value={kind} aria-label="Kind of shop" onChange={(e) => set('kind', e.target.value)}>
        {SHOP_KIND_NAMES.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
        {own.length > 0 && (
          <optgroup label="Your stock tables">
            {own.map((o) => (
              <option key={o.kind} value={o.kind}>
                {o.label}
              </option>
            ))}
          </optgroup>
        )}
      </select>
      <select value={pick.prices} aria-label="Prices" onChange={(e) => set('prices', e.target.value as ShopPick['prices'])}>
        {(Object.keys(PRICE_LABELS) as ShopPick['prices'][]).map((k) => (
          <option key={k} value={k}>
            {PRICE_LABELS[k]}
          </option>
        ))}
      </select>
      <select value={pick.town} aria-label="Town" onChange={(e) => set('town', e.target.value as ShopPick['town'])}>
        {(Object.keys(TOWN_LABELS) as ShopPick['town'][]).map((k) => (
          <option key={k} value={k}>
            {TOWN_LABELS[k]}
          </option>
        ))}
      </select>
      <select value={pick.stock} aria-label="Stock" onChange={(e) => set('stock', e.target.value as ShopPick['stock'])}>
        {(Object.keys(STOCK_LABELS) as ShopPick['stock'][]).map((k) => (
          <option key={k} value={k}>
            {STOCK_LABELS[k]}
          </option>
        ))}
      </select>
      <Help topic="shopChoices" />
    </span>
  )
}
