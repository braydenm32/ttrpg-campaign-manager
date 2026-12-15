/**
 * Where a tavern's menu is kept (the sums are src/menu/menu.ts): what a mug of ale costs (the GM's
 * own setting), a menu put onto an inn's page, and a menu made into things to buy there.
 */
import { blankEntity, db, deleteEntity, restoreDeletedPage, saveEntity, type Entity, type GmScreen, type PageVersion, type World } from '../db'
import { generateTavern, placeToEntities } from '../generators'
import { cleanCoins, coinsFor, menuItems, menuMarkdown, withMenu, type Menu, type MenuCoins } from './menu'

/** The tag on an item page a menu made, so the next menu can take its place. */
export const MENU_TAG = 'menu'

/** What a mug of ale costs in this world: the GM's own number, else the game's usual one. */
export const menuCoinsOf = (world: Pick<World, 'gmScreen'> | null | undefined, system = ''): MenuCoins => cleanCoins(world?.gmScreen?.menuCoins, coinsFor(system))

/**
 * Keeps what a mug of ale costs (gmScreen.menuCoins: the GM's own, never sent to players). A change
 * to the number or the coin alone is laid over what is kept now (`start`: the game's usual price,
 * while nothing is kept), so two quick changes never undo each other.
 */
export function setMenuCoins(worldId: string, patch: Partial<MenuCoins>, start: MenuCoins) {
  return db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      const screen: GmScreen = { pages: [], rolls: [], ...w.gmScreen }
      screen.menuCoins = cleanCoins({ ...cleanCoins(screen.menuCoins, start), ...patch }, start)
      w.gmScreen = screen
      w.updatedAt = Date.now()
    })
}

/**
 * Puts the menu on a page: its "### Menu" section is swapped for this one, or the menu is added at
 * the end. The page's earlier text stays in its History. Gives back an Undo, which puts the old text
 * back only if nobody has changed the page since.
 */
export async function menuOntoPage(pageId: string, menu: Menu, coins: MenuCoins) {
  const was = await db.entities.get(pageId)
  if (!was) return undefined
  const body = withMenu(was.body, menuMarkdown(menu, coins))
  await saveEntity({ ...was, body, updatedAt: Date.now() })
  return async () => {
    const now = await db.entities.get(pageId)
    if (now && now.body === body) await saveEntity({ ...now, body: was.body, updatedAt: Date.now() })
  }
}

/** A menu's lines as item pages held by the inn, each with its price. They are shown to whoever the inn is shown to. */
function itemsFor(inn: Entity, menu: Menu, coins: MenuCoins): Entity[] {
  return menuItems(menu, coins).map((i) => {
    const e = blankEntity(inn.worldId, 'item', i.name)
    e.heldBy = inn.id
    e.summary = i.summary
    e.fields = [{ key: 'Price', value: i.price }]
    e.quantity = i.quantity
    e.tags = ['generated', MENU_TAG]
    e.visibility = inn.visibility
    if (inn.campaignId) e.campaignId = inn.campaignId
    return e
  })
}

/** The item pages an earlier menu made at this inn that are still on its shelf. */
const menuItemsAt = (inn: Entity, all: Entity[]) => all.filter((e) => e.type === 'item' && e.heldBy === inn.id && e.tags.includes(MENU_TAG) && e.tags.includes('generated') && !e.template)

/**
 * Makes the menu things to buy at the inn: an item page for each line that is on today, held by the
 * inn, so its Stock table, "Sold to the party" and "Players can buy here" work on them. The items an
 * earlier menu made there (still on the shelf, by their tags) are deleted the way any page is
 * (`deleteEntity`: pins and links let go of them, and they wait in Recently deleted). Undo takes the
 * new ones away and brings those back.
 */
export async function menuAsShop(pageId: string, menu: Menu, coins: MenuCoins) {
  const tables = [db.entities, db.pins, db.maps, db.history]
  return db.transaction('rw', tables, async () => {
    const inn = await db.entities.get(pageId)
    if (!inn) return undefined
    const old = menuItemsAt(inn, await db.entities.where({ worldId: inn.worldId }).toArray())
    const made = itemsFor(inn, menu, coins)
    const gone: PageVersion[] = []
    for (const e of old) {
      const v = await deleteEntity(e.id)
      if (v) gone.push(v)
    }
    await db.entities.bulkAdd(made)
    return {
      count: made.length,
      replaced: old.length,
      shown: inn.visibility === 'players',
      undo: () =>
        db.transaction('rw', tables, async () => {
          // Only what is still on the shelf goes: one sold to the party since stays sold.
          const still = (await db.entities.bulkGet(made.map((e) => e.id))).filter((e): e is Entity => !!e && e.heldBy === inn.id)
          await db.entities.bulkDelete(still.map((e) => e.id))
          for (const v of gone) {
            await restoreDeletedPage(v)
            await db.history.delete(v.id)
          }
        }),
    }
  })
}

/** A new tavern that opens with this menu on its page (and, when asked, as things to buy). All GM only. */
export async function tavernWithMenu(worldId: string, menu: Menu, coins: MenuCoins, opts: { parentId?: string; shop?: boolean } = {}) {
  const pages = placeToEntities(worldId, generateTavern(coins, menu), opts.parentId)
  const made = opts.shop ? [...pages, ...itemsFor(pages[0], menu, coins)] : pages
  await db.entities.bulkAdd(made)
  return { inn: pages[0], pages: made.length, undo: () => db.entities.bulkDelete(made.map((e) => e.id)) }
}
