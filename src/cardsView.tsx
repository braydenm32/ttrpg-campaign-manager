import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Showing, type World } from './db'
import { Help } from './help'
import { Ico } from './icons'
import { Cards, DiceFive, Plus, X } from '@phosphor-icons/react'
import { cardsShowing, cardsUp, keepFaces, MAX_CARDS, playerFace, turnCard, type CardFace } from './cards'
import { rollOnTable } from './tables'
import { secretNamesInPlain } from './links'
import { useReview } from './reveal'
import { toast } from './undo'
import { TextArea } from './stretch'
import './cards.css'

/**
 * The cards themselves, as players see them (their phones, the TV, Handouts): face down until the
 * GM turns them over, each turning with a flip.
 */
export function CardsView({ showing, big }: { showing: Showing; big?: boolean }) {
  const cards = showing.cards ?? []
  return (
    <ol className={`cards-spread deck-${showing.deck ?? 'cards'}${big ? ' big' : ''}`} aria-label={`${cards.length} card${cards.length === 1 ? '' : 's'}, ${cardsUp(showing)} turned over`}>
      {cards.map((c, i) => {
        return (
          <li key={c.id} className={`shown-card${c.up ? ' up' : ''}`}>
            <div className="shown-card-inner">
              <div className="shown-card-back" aria-hidden={c.up}>
                <span className="sr-only">Card {i + 1}, face down</span>
                <span className="shown-card-sigil" aria-hidden="true" />
              </div>
              <div className="shown-card-face" aria-hidden={!c.up}>
                {c.title && <strong>{c.title}</strong>}
                {c.text && <p>{c.text}</p>}
              </div>
            </div>
          </li>
        )
      })}
    </ol>
  )
}

/** The GM's cards on screen now, each with a button to turn it over (in Now showing at the Lectern). */
export function TurnCards({ world, showing }: { world: World; showing: Showing }) {
  const faces = world.gmScreen?.cardFaces ?? {}
  const cards = showing.cards ?? []
  const down = cards.filter((c) => !c.up && faces[c.id])
  const turn = async (id: string, up: boolean) => {
    if (!(await turnCard(world.id, id, up))) toast(up ? 'That card was already turned over.' : 'That card is already face down.')
  }
  return (
    <div className="turn-cards">
      <ol aria-label="The cards on players’ screens">
        {cards.map((c, i) => {
          const face = c.up ? c : faces[c.id]
          const words = [face?.title, face?.text].filter(Boolean).join(': ')
          return (
            <li key={c.id} className={c.up ? 'up' : ''}>
              <span className="turn-card-words">
                <span className="muted small">{c.up ? 'Turned over' : `Card ${i + 1}, face down`}</span>
                <span className="turn-card-face" title={words}>
                  {words || <span className="muted">Not on this device yet</span>}
                </span>
              </span>
              {c.up ? (
                <button type="button" className="ghost" onClick={() => void turn(c.id, false)}>
                  Turn back
                </button>
              ) : (
                <button type="button" disabled={!faces[c.id]} onClick={() => void turn(c.id, true)}>
                  Turn over
                </button>
              )}
            </li>
          )
        })}
      </ol>
      {down.length > 1 && (
        <button
          type="button"
          onClick={async () => {
            for (const c of down) await turnCard(world.id, c.id, true)
          }}
        >
          Turn them all over
        </button>
      )}
    </div>
  )
}

const blank = (): CardFace => ({ title: '', text: '' })

/**
 * Show players › Cards: lay one to seven cards face down on players' screens, typed in or drawn
 * from one of the world's random tables, then turn each over when the moment comes.
 */
export function CardsPicker({ world, show }: { world: World; /** Puts the cards up (showWithUndo, from src/showing.tsx, which imports this file). */ show: (what: Omit<Showing, 'id' | 'at'>) => Promise<unknown> }) {
  const tables = useLiveQuery(() => db.entities.where({ worldId: world.id, type: 'table' }).filter((t) => !t.template).toArray(), [world.id]) ?? []
  const [deck, setDeck] = useState<'cards' | 'omen'>('cards')
  const [title, setTitle] = useState('')
  const [faces, setFaces] = useState<CardFace[]>([blank(), blank(), blank()])
  const [tableId, setTableId] = useState('')
  const { ask, dialog } = useReview()
  const table = tables.find((t) => t.id === tableId)
  const set = (i: number, f: Partial<CardFace>) => setFaces((all) => all.map((x, j) => (j === i ? { ...x, ...f } : x)))
  // A line that's all GM-only draws again, and so does one already on another card, a few times.
  const draw = (others: string[]) => {
    if (!table) return ''
    let text = ''
    for (let tries = 0; tries < 8; tries++) {
      text = playerFace({ text: rollOnTable(table, tables) }).text
      if (text && !others.includes(text)) break
    }
    return text
  }
  const drawOne = (i: number) => set(i, { text: draw(faces.filter((_, j) => j !== i).map((f) => f.text.trim())) })
  const drawAll = () => {
    const out: CardFace[] = []
    for (const f of faces) out.push({ ...f, text: draw(out.map((x) => x.text)) })
    setFaces(out)
  }
  const ready = faces.map(playerFace).filter((f) => f.title || f.text)
  const lay = async () => {
    if (!ready.length) return
    const pages = await db.entities.where({ worldId: world.id }).toArray()
    const words = ready.map((f) => [f.title, f.text].filter(Boolean).join(': '))
    const named = secretNamesInPlain(`${title}\n${words.join('\n')}`, pages)
    if (named.length) {
      const answer = await ask({
        title: 'Lay these cards for players?',
        note: 'Each card goes to players’ screens face down, and they read it when you turn it over.',
        see: words.map((w) => w.slice(0, 120)),
        warn: `${named.length === 1 ? 'A GM-only name is' : 'GM-only names are'} on a card: ${named.join(', ')}.`,
        confirm: 'Lay them anyway',
      })
      if (answer !== 'ok') return
    }
    const { what, faces: kept } = cardsShowing(ready, deck, title)
    await keepFaces(world.id, kept)
    await show(what)
    setFaces([blank(), blank(), blank()])
    setTitle('')
  }
  return (
    <form
      className="form cards-picker"
      onSubmit={(e) => {
        e.preventDefault()
        void lay()
      }}
    >
      <p className="muted small">
        Lay cards face down on players’ screens, then turn each one over when the moment comes: a fortune reading, a draw from a deck, an omen. <Help topic="showCards" />
      </p>
      <div className="segmented" role="radiogroup" aria-label="How the cards look">
        <button type="button" role="radio" aria-checked={deck === 'cards'} className={deck === 'cards' ? 'on' : ''} onClick={() => setDeck('cards')}>
          Cards
        </button>
        <button type="button" role="radio" aria-checked={deck === 'omen'} className={deck === 'omen' ? 'on' : ''} onClick={() => setDeck('omen')}>
          Omens
        </button>
      </div>
      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={deck === 'omen' ? 'Heading, e.g. The crows gather' : 'Heading, e.g. Gammer Teal reads the cards'} aria-label="Heading players see" />
      {tables.length > 0 && (
        <div className="row wrap cards-draw">
          <select value={tableId} onChange={(e) => setTableId(e.target.value)} aria-label="Draw faces from a table">
            <option value="">Type each face, or draw from a table…</option>
            {tables.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          {table && (
            <button type="button" className="small" onClick={drawAll}>
              <Ico as={DiceFive} /> Draw every card
            </button>
          )}
        </div>
      )}
      <ol className="cards-faces">
        {faces.map((f, i) => (
          <li key={i}>
            <div className="row">
              <span className="muted small">Card {i + 1}</span>
              <input value={f.title ?? ''} onChange={(e) => set(i, { title: e.target.value })} placeholder="Name on the card (optional), e.g. The Tower" aria-label={`Card ${i + 1}: name`} />
              {table && (
                <button type="button" className="ghost small" title={`Draw this card from ${table.name}`} aria-label={`Draw card ${i + 1} from ${table.name}`} onClick={() => drawOne(i)}>
                  <Ico as={DiceFive} />
                </button>
              )}
              {faces.length > 1 && (
                <button type="button" className="ghost small" aria-label={`Remove card ${i + 1}`} onClick={() => setFaces((all) => all.filter((_, j) => j !== i))}>
                  <Ico as={X} />
                </button>
              )}
            </div>
            <TextArea rows={2} value={f.text} onChange={(e) => set(i, { text: e.target.value })} placeholder="What players read when it turns over" aria-label={`Card ${i + 1}: face`} />
          </li>
        ))}
      </ol>
      <div className="row wrap">
        {faces.length < MAX_CARDS && (
          <button type="button" className="small" onClick={() => setFaces((all) => [...all, blank()])}>
            <Ico as={Plus} /> Another card
          </button>
        )}
        <button className="primary" disabled={!ready.length}>
          <Ico as={Cards} /> Lay {ready.length === 1 ? 'it' : ready.length ? `the ${ready.length}` : 'them'} face down
        </button>
      </div>
      {dialog}
    </form>
  )
}
