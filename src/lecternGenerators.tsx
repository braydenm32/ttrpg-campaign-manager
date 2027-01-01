import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BeerStein, Coins, DiceFive, IdentificationCard, Storefront, Table, User, type Icon as PhosphorIcon } from '@phosphor-icons/react'
import { db, type Entity, type LecternState, type World } from './db'
import { useGameSystem } from './gameSystem'
import { menuCoinsOf } from './menu/menuSave'
import { personWithLook } from './saying'
import { generateNpc, generateShop, generateTavern, npcGreeting, npcToEntity, placeToEntities, SHOP_PICK, stockText, townOf, type GeneratedNpc, type GeneratedPlace, type ShopPick } from './generators'
import { ShopChoices } from './shopStock'
import { Help } from './help'
import { Ico } from './icons'
import { LecternPanel } from './lecternPanel'
import { NameGenerator, TreasureGenerator } from './moreGenerators'
import { typePath } from './paths'
import { ResultCard, TableRoller } from './tableRoller'
import { WrittenForDnd } from './writtenForDnd'

type Edit = (fn: (l: LecternState) => void) => unknown
type Kind = 'tables' | 'npc' | 'tavern' | 'shop' | 'name' | 'loot'

const KIND_LABEL: Record<Kind, string> = { tables: 'Your tables', npc: 'NPC', tavern: 'Tavern', shop: 'Shop', name: 'Names', loot: 'Treasure' }
const KIND_ICON: Record<Kind, PhosphorIcon> = { tables: Table, npc: User, tavern: BeerStein, shop: Storefront, name: IdentificationCard, loot: Coins }

/**
 * The Lectern's "Generators and tables" (it was two panels, Random tables and Improvise): your own
 * tables first, then a person, a tavern, a shop, names or treasure on the spot. Every result has the
 * same buttons (src/tables.tsx ResultCard). A saved person joins the scene; a saved place becomes it.
 */
export function GeneratorsPanel({ edit, world, entities, parentId, sessionId }: { edit: Edit; world: World; entities: Entity[]; parentId?: string; sessionId: string }) {
  const worldId = world.id
  const tables = entities.filter((e) => e.type === 'table')
  const [kind, setKind] = useState<Kind>(tables.length ? 'tables' : 'npc')
  // A shop rolled here suits the scene's place (a village, a city) when its page says which.
  const [shopPick, setShopPick] = useState<ShopPick>(() => ({ ...SHOP_PICK, town: townOf(entities.find((e) => e.id === parentId)) ?? SHOP_PICK.town }))
  const [npc, setNpc] = useState<GeneratedNpc>(() => generateNpc())
  // A tavern's menu is priced beside what a mug of ale costs in this world.
  const system = useGameSystem(world)
  const coins = menuCoinsOf(world, system)
  const [place, setPlace] = useState<GeneratedPlace>(() => generateTavern(coins))
  const [greeting, setGreeting] = useState(() => npcGreeting(npc))
  const [round, setRound] = useState(0)
  const reroll = (k: Kind, sk = shopPick) => {
    setRound((n) => n + 1)
    if (k === 'npc') {
      const n = generateNpc()
      setNpc(n)
      setGreeting(npcGreeting(n))
    } else if (k === 'tavern' || k === 'shop') {
      const p = k === 'tavern' ? generateTavern(coins) : generateShop(sk, entities)
      setPlace(p)
      setGreeting(npcGreeting(p.keeper))
    }
  }
  const save = async () => {
    const created = kind === 'npc' ? [npcToEntity(worldId, npc, parentId)] : placeToEntities(worldId, place, parentId)
    await db.entities.bulkAdd(created)
    // A new NPC joins the scene; a new place becomes where the party is.
    edit((l) => {
      if (kind === 'npc') l.presentIds.push(created[0].id)
      else l.sceneId = created[0].id
    })
  }
  const text =
    kind === 'npc'
      ? `**${npc.name}**, ${personWithLook(npc)}. Wants: ${npc.wants}. > ${greeting}`
      : `**${place.name}**: ${place.summary}. Run by ${place.keeper.name}, ${place.keeper.manner}.${place.items?.length ? `\n\n${stockText(place.items)}\n\n` : ' '}> ${greeting}`
  return (
    <LecternPanel
      id="tables"
      name="Generators and tables"
      keywords="random tables roll rumours encounters improvise generate npc tavern shop names treasure loot"
      title={<><Ico as={DiceFive} /> Generators and tables <Help topic="improvise" /></>}
      extra={
        <Link className="small" to={`${typePath(worldId, 'table')}`}>
          All tables
        </Link>
      }
    >
      <div className="row wrap">
        <div className="segmented gen-kinds">
          {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
            <button
              key={k}
              className={kind === k ? 'on' : ''}
              aria-pressed={kind === k}
              onClick={() => {
                setKind(k)
                reroll(k)
              }}
            >
              <Ico as={KIND_ICON[k]} /> {KIND_LABEL[k]}
            </button>
          ))}
        </div>
        {kind === 'shop' && (
          <ShopChoices
            pick={shopPick}
            tables={entities}
            onChange={(sk) => {
              setShopPick(sk)
              reroll('shop', sk)
            }}
          />
        )}
      </div>
      {(kind === 'tavern' || kind === 'shop' || kind === 'loot') && <WrittenForDnd what={kind === 'loot' ? 'Treasure is' : 'Prices are'} system={system} />}
      {kind === 'tables' ? (
        tables.length ? (
          <TableRoller tables={tables} worldId={worldId} entities={entities} showSecrets sessionId={sessionId} />
        ) : (
          <p className="muted small">
            No tables yet. <Link to={`${typePath(worldId, 'table')}`}>Make one</Link>, like “What’s in the sewer?” or “Tavern rumours”.
          </p>
        )
      ) : kind === 'name' ? (
        <NameGenerator world={world} entities={entities} compact />
      ) : kind === 'loot' ? (
        <TreasureGenerator world={world} compact />
      ) : (
        <>
          {kind === 'npc' ? (
            <div className="small">
              <strong>{npc.name}</strong>, {personWithLook(npc)}.
              <div>
                <b>Wants:</b> {npc.wants}.
              </div>
              <div className="secret">
                <b>Secret:</b> {npc.secret}.
              </div>
            </div>
          ) : (
            <div className="small">
              <strong>{place.name}</strong>: {place.summary}. Run by {place.keeper.name}, {place.keeper.manner}.
              {place.items?.length ? (
                <ul className="shop-stock-preview">
                  {place.items.map((i) => (
                    <li key={i.name}>
                      {i.name}
                      {i.quantity ? ` × ${i.quantity}` : ''}: {i.price || 'no price'}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          )}
          <blockquote className="small">{greeting}</blockquote>
          <div className="row wrap">
            <button onClick={() => reroll(kind)}>
              <Ico as={DiceFive} /> Reroll
            </button>
          </div>
          {/* A person's secret is in their page, so they aren't shown to players from here: save, then show the page. */}
          <ResultCard
            key={round}
            worldId={worldId}
            title={kind === 'npc' ? 'A new person' : kind === 'tavern' ? 'A tavern' : 'A shop'}
            text={text}
            gm
            noShow
            sessionId={sessionId}
            entities={entities}
            onSave={save}
          />
          <p className="muted small">Save as page {kind === 'npc' ? 'adds them to the scene' : 'makes it where the party is'}, GM only until you reveal it.</p>
        </>
      )}
    </LecternPanel>
  )
}
