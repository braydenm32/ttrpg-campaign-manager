import { BowlSteam, DiceFive } from '@phosphor-icons/react'
import { useKept } from '../ai/kept'
import { useWords } from '../building'
import { DraftText } from '../components'
import type { Entity, SeasonFeel, World } from '../db'
import { Help } from '../help'
import { Ico } from '../icons'
import { toast } from '../undo'
import { seasonOn } from '../weather'
import { COURSES } from './dishes'
import { coinsFor, COURSE_NAMES, DEARNESS, HOUSES, KITCHENS, lodging, MENU_CHOICES, menuLines, rollMenu, type Dearness, type House, type Kitchen, type Menu, type MenuChoices } from './menu'
import { menuAsShop, menuCoinsOf, menuOntoPage, setMenuCoins } from './menuSave'

/** The season box: the world's own (from its date), any, or one picked. */
type SeasonPick = 'world' | '' | SeasonFeel
type Picked = Omit<MenuChoices, 'season'> & { season: SeasonPick }
const SEASON_NAMES: Record<SeasonFeel, string> = { winter: 'Winter', spring: 'Spring', summer: 'Summer', autumn: 'Autumn' }

/** Whether a shop reads as a house that serves food and drink: from its tags, its name or its line, or a menu it has already. */
const isTavern = (e: Pick<Entity, 'name' | 'summary' | 'tags' | 'body'>) =>
  /\b(taverns?|inns?|innkeeper|alehouse|ale-?house|pub|taproom|beerhall|beer hall|mead ?hall|wine ?shop|coaching house|cookshop|eating house|coffee ?house|cantina|public house|brewery)\b/i.test(`${e.name} ${e.summary} ${e.tags.join(' ')}`) || /^#{1,6} Menu\s*$/m.test(e.body)

/**
 * “A tavern's menu” on the Generators page: what an inn serves today, by the kind of house, its
 * kitchen, the season and whether it is a fish day, priced beside what a mug of ale costs in this
 * world. Tick a line to keep it through the next roll. The two buttons put it on an inn you already
 * have as its Menu, or make each line a thing to buy there (the page's Stock). A new tavern is the
 * page's one tavern maker's (“Roll something new”, which opens with a menu of its own: the owner's 9a);
 * `rollTavern` takes you there.
 */
export function TavernMenu({ world, entities, system, rollTavern }: { world: World; entities: Entity[]; system: string; rollTavern: () => void }) {
  const words = useWords()
  const kept = `menu:${world.id}`
  const cal = world.calendar
  const now = cal?.today ? seasonOn(cal, cal.today)?.feel : undefined
  const [picked, setPicked] = useKept<Picked>(`${kept}:choices`, { ...MENU_CHOICES, season: 'world' })
  const choices = (p: Picked): MenuChoices => ({ ...p, season: p.season === 'world' ? (now ?? '') : p.season })
  const [menu, setMenu] = useKept<Menu>(`${kept}:menu`, () => rollMenu(choices(picked)))
  const [locked, setLocked] = useKept<string[]>(`${kept}:locked`, [])
  const [forId, setForId] = useKept(`${kept}:for`, '')
  const coins = menuCoinsOf(world, system)
  const inns = entities.filter((e) => e.type === 'shop' && !e.template).sort((a, b) => a.name.localeCompare(b.name))
  const inn = inns.find((e) => e.id === forId)

  const roll = (p = picked) => {
    const next = rollMenu(choices(p), { keep: menu.picks.filter((x) => locked.includes(x.id)) })
    setMenu(next)
    setLocked(locked.filter((id) => next.picks.some((x) => x.id === id)))
  }
  const choose = (patch: Partial<Picked>) => {
    const p = { ...picked, ...patch }
    setPicked(p)
    roll(p)
  }

  const onto = async () => {
    if (!inn) return
    const undo = await menuOntoPage(inn.id, menu, coins)
    if (undo) toast(`The menu is on ${inn.name}’s page${inn.visibility === 'players' ? `, where ${words.them} can read it` : ''}.`, undo)
  }
  const shop = async () => {
    if (!inn) return
    const done = await menuAsShop(inn.id, menu, coins)
    if (!done) return
    toast(
      `${done.count} things to buy at ${inn.name}${done.replaced ? ` (in place of the ${done.replaced} from its last menu)` : ''}, ${done.shown ? `shown like the inn itself` : `${words.hidden} like the inn itself`}.`,
      done.undo,
    )
  }

  const lines = menuLines(menu, coins)
  const beds = lodging(menu, coins)
  return (
    <section className="gen-section" id="menu">
      <h2>
        <Ico as={BowlSteam} /> A tavern’s menu <Help topic="tavernMenu" />
      </h2>
      <p className="muted small">A new menu for an inn or an alehouse you already have: bread, ale and the pot always, and more the grander the house. Tick a line to keep it when you roll again.</p>
      <div className="row wrap menu-choices">
        <select value={picked.house} aria-label="Kind of house" onChange={(e) => choose({ house: Number(e.target.value) as House })}>
          {([0, 1, 2, 3] as House[]).map((h) => (
            <option key={h} value={h}>
              {HOUSES[h]}
            </option>
          ))}
        </select>
        <select value={picked.kitchen} aria-label="Kitchen" onChange={(e) => choose({ kitchen: e.target.value as Kitchen })}>
          {(Object.keys(KITCHENS) as Kitchen[]).map((k) => (
            <option key={k} value={k}>
              {KITCHENS[k]}
            </option>
          ))}
        </select>
        <select value={picked.season} aria-label="Season" onChange={(e) => choose({ season: e.target.value as SeasonPick })}>
          <option value="world">{now ? `World’s season: ${SEASON_NAMES[now].toLowerCase()}` : 'World’s season (none)'}</option>
          <option value="">Any season</option>
          {(Object.keys(SEASON_NAMES) as SeasonFeel[]).map((s) => (
            <option key={s} value={s}>
              {SEASON_NAMES[s]}
            </option>
          ))}
        </select>
        <select value={picked.prices} aria-label="How dear the menu is" onChange={(e) => choose({ prices: e.target.value as Dearness })}>
          {(Object.keys(DEARNESS) as Dearness[]).map((k) => (
            <option key={k} value={k}>
              {DEARNESS[k]}
            </option>
          ))}
        </select>
        <label className="check">
          <input type="checkbox" checked={picked.fishDay} onChange={(e) => choose({ fishDay: e.target.checked })} /> A fish day (no meat)
        </label>
        <button onClick={() => roll()}>
          <Ico as={DiceFive} /> Roll again
        </button>
      </div>
      <p className="row wrap small menu-ale">
        <span>A mug of ale costs</span>
        <DraftText
          value={String(coins.ale)}
          inputMode="decimal"
          className="menu-ale-number"
          aria-label="What a mug of ale costs"
          saveOn="leave"
          onCommit={(v) => {
            const ale = Number(v.replace(',', '.'))
            if (ale > 0) return setMenuCoins(world.id, { ale }, coinsFor(system))
          }}
        />
        <DraftText
          value={coins.coin}
          className="menu-ale-coin"
          aria-label="The coin ale is paid in"
          saveOn="leave"
          maxLength={20}
          onCommit={(v) => {
            if (v.trim()) return setMenuCoins(world.id, { coin: v }, coinsFor(system))
          }}
        />
        <span>here</span>
        <Help topic="aleCosts" />
      </p>
      <div className="card menu-card">
        {COURSES.map((course) => {
          const mine = lines.filter((l) => l.course === course)
          if (!mine.length) return null
          return (
            <div key={course} className="menu-course">
              <h3>{COURSE_NAMES[course]}</h3>
              <ul>
                {mine.map((l) => (
                  <li key={l.id} className={l.out ? 'menu-out' : ''}>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={locked.includes(l.id)}
                        aria-label={`Keep ${l.name}`}
                        onChange={(e) => setLocked(e.target.checked ? [...locked, l.id] : locked.filter((id) => id !== l.id))}
                      />
                      <span>
                        <strong>{l.name}</strong>
                        {l.unit ? `, ${l.unit}` : ''}: {l.says}.{l.special && !l.out && <em className="menu-proud"> The cook is proud of it today.</em>}
                      </span>
                    </label>
                    <span className="menu-price">{l.out ? `none today (${l.out})` : l.price}</span>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
        {beds.length > 0 && (
          <div className="menu-course">
            <h3>A night here</h3>
            <ul>
              {beds.map((b) => (
                <li key={b.name}>
                  <span>{b.name}</span>
                  <span className="menu-price">{b.price}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <blockquote>“{menu.host}”</blockquote>
      </div>
      {inns.length > 0 ? (
        <>
          <div className="row wrap">
            <select value={inn ? inn.id : ''} aria-label="Whose menu it is" onChange={(e) => setForId(e.target.value)}>
              <option value="">Pick one of your taverns…</option>
              {/* Taverns first, and the forges and stores under a name of their own (WORLDBUILDING-12): any of them can still be given a menu. */}
              {[
                { label: 'Your taverns', list: inns.filter(isTavern) },
                { label: 'Your other shops', list: inns.filter((e) => !isTavern(e)) },
              ].map(
                (g) =>
                  g.list.length > 0 && (
                    <optgroup key={g.label} label={g.label}>
                      {g.list.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.name}
                        </option>
                      ))}
                    </optgroup>
                  ),
              )}
            </select>
            <button className="primary" disabled={!inn} onClick={() => void onto()}>
              Put it on the page
            </button>
            <button disabled={!inn} onClick={() => void shop()}>
              Make it a shop
            </button>
          </div>
          <p className="muted small">
            {inn
              ? `“Put it on the page” writes it under “Menu” on ${inn.name}’s page. “Make it a shop” makes each line a thing to buy there.`
              : 'Pick one of your taverns to give it this menu.'}{' '}
            <Help topic="menuButtons" />
          </p>
        </>
      ) : (
        <>
          <p className="muted small">
            This gives a menu to a tavern you already have, and you have none yet. Roll one under “Roll something new”: it opens with a menu of its own. <Help topic="menuButtons" />
          </p>
          <div className="row">
            <button type="button" onClick={rollTavern}>
              <Ico as={DiceFive} /> Roll a tavern
            </button>
          </div>
        </>
      )}
    </section>
  )
}
