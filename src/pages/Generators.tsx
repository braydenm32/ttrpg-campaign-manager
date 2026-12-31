import { Help } from '../help'
import '../more.css'
import { Link, useNavigate } from 'react-router-dom'
import { useMemo } from 'react'
import { db, kindLabel, type Entity, type World } from '../db'
import { useNoCampaign, useWords } from '../building'
import { peoplesOf, type Telling } from '../generatorWords'
import { onePress } from '../onePress'
import { toast } from '../undo'
import { Empty } from '../components'
import { useViewMode } from '../viewMode'
import {
  generateNpc,
  generateShop,
  generateTavern,
  npcGreeting,
  npcMarkdown,
  npcToEntity,
  placeToEntities,
  SHOP_PICK,
  stockText,
  townOf,
  type GeneratedNpc,
  type GeneratedPlace,
  type ShopPick,
} from '../generators'
import { ShopChoices } from '../shopStock'
import { stillReading, useVisibleEntities, useWorld } from '../hooks'
import { GeneratorFlavour, keepSecretsSecret } from '../ai/Flavour'
import { useKept } from '../ai/kept'
import { Markdown } from '../Markdown'
import { TableRoller } from '../tableRoller'
import { Ico } from '../icons'
import { BeerStein, Coins, DiceFive, DownloadSimple, IdentificationCard, MapTrifold, Storefront, Table, User } from '@phosphor-icons/react'
import { exportMarkdown } from '../importers'
import { NameGenerator, StarterTables, TreasureGenerator } from '../moreGenerators'
import { pagePath, worldPath } from '../paths'
import { NewPageButton } from '../NewPage'
import { SiteGenerators } from '../siteGeneratorsPanel'
import { useGameSystem } from '../gameSystem'
import { JumpRow, jumpTo, useKeepScroll } from '../jump'
import { TavernMenu } from '../menu/menuPanel'
import { menuCoinsOf } from '../menu/menuSave'
import { NotForPlayers } from '../NotForPlayers'
import { WrittenForDnd } from '../writtenForDnd'

type Kind = 'tavern' | 'shop' | 'npc'

export default function Generators() {
  const { worldId, world } = useWorld()
  const entities = useVisibleEntities(worldId)
  const { isGM } = useViewMode()
  // Whether there is a game is known before the first roll is made: a world with none is spoken of its own way (WORLDBUILDING-13).
  const noCampaign = useNoCampaign()
  const reading = stillReading(entities) || !world || noCampaign === undefined
  useKeepScroll(!!world && !reading)
  if (!isGM) return <NotForPlayers what="Generators are" />
  if (reading)
    return (
      <div className="page more-screen">
        <Head />
        <p className="muted">Reading your tables…</p>
      </div>
    )
  return <Makers key={worldId} worldId={worldId} world={world} entities={entities} />
}

/** (a world with no game at all is told nothing about D&D) */
const Head = ({ game }: { game?: string }) => (
  <header className="page-header">
    <div>
      <h1>
        <Ico as={DiceFive} /> Generators and tables <Help topic="generators" />
      </h1>
      <p className="lead">Your own tables first, then a place, a person, names or treasure on the spot.</p>
      {game !== undefined && <WrittenForDnd what="Prices, monsters and treasure are" system={game} />}
    </div>
  </header>
)

function Makers({ worldId, world, entities }: { worldId: string; world: World; entities: Entity[] }) {
  const navigate = useNavigate()
  const system = useGameSystem(world)
  // A world with no game says Private and Person (the owner's 6a).
  const words = useWords()
  // A tavern's menu is priced beside what a mug of ale costs in this world.
  const coins = menuCoinsOf(world, system)
  // The world's own peoples, for a world with no game: a rolled tiefling is no use in a valley of beekeepers (WORLDBUILDING-13).
  const own = useMemo(() => (words.building ? peoplesOf(world, entities) : undefined), [words.building, world, entities])
  const [whose, setWhose] = useKept<'own' | 'usual'>(`generators:${worldId}:peoples`, 'own')
  const told = (w = whose): Telling => ({ building: words.building, peoples: w === 'own' ? own : undefined })
  // What's rolled stays while you look at other pages, so Claude's flavour still has its tavern when you come back.
  const kept = `generators:${worldId}`
  const [kind, setKind] = useKept<Kind>(`${kept}:kind`, 'tavern')
  const [shopPick, setShopPick] = useKept<ShopPick>(`${kept}:shop`, SHOP_PICK)
  const [place, setPlace] = useKept<GeneratedPlace>(`${kept}:place`, () => generateTavern(coins, undefined, told()))
  const [npc, setNpc] = useKept<GeneratedNpc>(`${kept}:npc`, () => generateNpc(undefined, told()))
  const [parentId, setParentId] = useKept(`${kept}:parent`, '')
  const [flavour, setFlavour] = useKept(`${kept}:flavour`, '')

  const reroll = (k = kind, sk = shopPick, w = whose) => {
    setFlavour('')
    if (k === 'tavern') setPlace(generateTavern(coins, undefined, told(w)))
    else if (k === 'shop') setPlace(generateShop(sk, entities, told(w)))
    else setNpc(generateNpc(undefined, told(w)))
  }

  const save = async () => {
    const created = kind === 'npc' ? [npcToEntity(worldId, npc, parentId || undefined)] : placeToEntities(worldId, place, parentId || undefined)
    if (flavour) created[0].body = `${created[0].body.trim()}\n\n${keepSecretsSecret(flavour)}`
    await db.entities.bulkAdd(created)
    reroll()
    const [first, ...rest] = created
    // The same note a dungeon and a village have (WORLDBUILDING-16).
    const gone = created.map((e) => pagePath(worldId, e.id))
    toast(`Made ${first.name}${rest.length ? ` and ${rest.length} more page${rest.length === 1 ? '' : 's'}` : ''}, ${rest.length ? 'all ' : ''}${words.hidden}.`, async () => {
      await db.entities.bulkDelete(created.map((e) => e.id))
      if (gone.some((at) => window.location.href.includes(at))) navigate(`${worldPath(worldId)}/generators?at=roll`, { replace: true })
    })
    navigate(`${pagePath(worldId, first.id)}`)
  }

  const rolled =
    kind === 'npc'
      ? `## ${npc.name}\n\n${npcMarkdown(npc)}\n\n> ${npcGreeting(npc, told())}`
      : `## ${place.name}\n\n${place.body}${place.items?.length ? `\n\n### Stock\n${stockText(place.items)}\n\n*Saving makes each of these an item page in the shop, ${words.building ? 'Private until you make it Public' : 'GM only until you reveal it'}.*` : ''}\n\n> **${place.keeper.name}:** ${npcGreeting(place.keeper, told())}`
  const preview = flavour ? `${rolled}\n\n${keepSecretsSecret(flavour)}` : rolled

  // Whose peoples a rolled person is of; asked where people are made, and one answer for both.
  const peoples = own && (
    <div className="row wrap gen-peoples">
      <span className="label">
        Peoples <Help topic="generatorPeoples" />
      </span>
      <div className="segmented" role="group" aria-label="Peoples">
        {(['own', 'usual'] as const).map((w) => (
          <button
            key={w}
            type="button"
            className={whose === w ? 'on' : ''}
            aria-pressed={whose === w}
            onClick={() => {
              setWhose(w)
              reroll(kind, shopPick, w)
            }}
          >
            {w === 'own' ? 'This world’s own' : 'The usual'}
          </button>
        ))}
      </div>
      <span className="muted small">{whose === 'own' ? own.names.slice(0, 4).join(', ') + (own.names.length > 4 ? ` and ${own.names.length - 4} more` : '') : 'human, elf, dwarf and the like'}</span>
    </div>
  )

  // “NPC” in a game, “person” in a world with no game.
  const one = kindLabel('npc', worldId).one
  const person = /^[A-Z]{2}/.test(one) ? one : one.toLowerCase()

  const tables = entities.filter((e) => e.type === 'table')
  return (
    <div className="page more-screen">
      <Head game={words.building ? undefined : system} />
      {/* A long page (four screens on a laptop, eight on a phone): a row to jump to each maker (the owner's 9a). */}
      {(
        <JumpRow
          label="Parts of Generators"
          className="gen-jumps"
          targets={[
            { id: 'tables', label: 'Tables' },
            { id: 'sites', label: 'Dungeon or village' },
            { id: 'roll', label: `Tavern, shop, ${person}` },
            { id: 'menu', label: 'Tavern menu' },
            { id: 'names', label: 'Names' },
            { id: 'treasure', label: 'Treasure' },
          ]}
        />
      )}

      <section className="gen-section" id="tables">
        <div className="section-header">
          <h2>
            <Ico as={Table} /> Your tables <Help topic="randomTables" />
          </h2>
          {world && <NewPageButton world={world} type="table" className="small" />}
        </div>
        {tables.length ? (
          <>
            <TableRoller tables={tables} worldId={worldId} entities={entities} showSecrets />
            {/* The tables themselves, to open and edit (this was the separate Random tables list). */}
            <ul className="recent-list gen-table-list" aria-label="Your tables">
              {[...tables]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((t) => (
                  <li key={t.id}>
                    <Link to={pagePath(worldId, t.id)}>{t.name}</Link>
                    {t.summary && <span className="muted small">{t.summary}</span>}
                  </li>
                ))}
            </ul>
            <p className="row wrap small share-tables">
              <button className="ghost small" onClick={() => void exportMarkdown(worldId, { only: (e) => e.type === 'table', name: 'tables' })}>
                <Ico as={DownloadSimple} /> Download your tables (.zip)
              </button>
              <Help topic="shareTables" />
            </p>
          </>
        ) : (
          <Empty>No tables of your own yet. Make one, like “What’s in the sewer?” or “Tavern rumours”, or start from the ready-made ones below.</Empty>
        )}
        {world && <StarterTables world={world} tables={tables} />}
      </section>

      {world && (
        <section className="gen-section" id="sites">
          <h2>
            <Ico as={MapTrifold} /> A dungeon or a village <Help topic="siteGenerators" />
          </h2>
          {peoples}
          <SiteGenerators world={world} system={system} telling={told()} />
        </section>
      )}

      <section className="gen-section" id="roll">
        <h2>Roll something new</h2>
        <p className="muted small">
          {words.building
            ? 'A tavern, a shop or a person, ready to drop into the world. Saving makes a page in your world, Private until you make it Public.'
            : 'A tavern, a shop or a person, ready to drop into the game. Saving makes a page in your world, GM only until you reveal it.'}
        </p>
        <div className="row wrap">
          <div className="segmented">
            {(['tavern', 'shop', 'npc'] as const).map((k) => (
              <button
                key={k}
                className={kind === k ? 'on' : ''}
                aria-pressed={kind === k}
                onClick={() => {
                  setKind(k)
                  reroll(k)
                }}
              >
                {k === 'tavern' ? <><Ico as={BeerStein} /> Tavern</> : k === 'shop' ? <><Ico as={Storefront} /> Shop</> : <><Ico as={User} /> {kindLabel('npc', worldId).one}</>}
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
          <button onClick={() => reroll()}>
            <Ico as={DiceFive} /> Reroll
          </button>
        </div>
        {peoples}
        <div className="card generated">
          <Markdown text={preview} entities={entities} worldId={worldId} showSecrets />
        </div>
        <div className="row wrap">
          <select
            value={parentId}
            onChange={(e) => {
              setParentId(e.target.value)
              // A shop placed in a village or a city is rolled again to suit it.
              const town = kind === 'shop' ? townOf(entities.find((x) => x.id === e.target.value)) : undefined
              if (town && town !== shopPick.town) {
                const sk = { ...shopPick, town }
                setShopPick(sk)
                reroll('shop', sk)
              }
            }}
            aria-label="Place it in"
          >
            <option value="">Place it in… (optional)</option>
            {entities
              .filter((e) => e.type === 'location')
              .map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
          </select>
          <button className="primary" onClick={() => void onePress(`generators:${worldId}:save`, save)}>
            Save to world ({words.hidden})
          </button>
        </div>
        {world && !flavour && <GeneratorFlavour world={world} entities={entities} preview={rolled} parentId={parentId || undefined} onUse={setFlavour} />}
      </section>

      {/* Menus for the taverns you have; a new tavern is rolled above, with a menu of its own. */}
      {world && (
        <TavernMenu
          world={world}
          entities={entities}
          system={system}
          rollTavern={() => {
            if (kind !== 'tavern') {
              setKind('tavern')
              reroll('tavern')
            }
            jumpTo('roll')
          }}
        />
      )}

      {world && (
        <div className="home-grid gen-section">
          <section className="card" id="names">
            <h2>
              <Ico as={IdentificationCard} /> Names
            </h2>
            <NameGenerator world={world} entities={entities} />
          </section>
          <section className="card" id="treasure">
            <h2>
              <Ico as={Coins} /> Treasure
            </h2>
            <TreasureGenerator world={world} />
          </section>
        </div>
      )}
    </div>
  )
}
