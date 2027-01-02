import { useState } from 'react'
import { useWordsHere } from './building'
import { GmMark } from './gmMark'
import { Link } from 'react-router-dom'
import { CaretDown, CaretUp, CheckSquare, DotsThreeOutline, Eye, EyeSlash, Gift, PencilSimple, X } from '@phosphor-icons/react'
import { db, newId, type Entity, type QuestObjective, type QuestReward } from './db'
import { isOpenQuest } from './counts'
import { Help } from './help'
import { QuestStageRow } from './questMoves'
import { Ico } from './icons'
import { stripSecrets } from './Markdown'
import { PagePicker } from './PagePicker'
import { pagePath } from './paths'
import { coinKey, coinsIn, editPurse } from './purse'
import { secretNamesInPlain } from './links'
import { pagesReveal, useReview } from './reveal'
import { sureOnPage } from './SecretNamesWarning'
import { toast } from './undo'
import { forDevice } from './onPhone'

/**
 * Quest objectives and rewards. Each step can be known to players or kept back until they find it
 * (a hidden goal, a twist), and so can each reward. Handing out a reward puts its coins in the
 * party's purse and its item in the party stash.
 */

async function changeQuest(id: string, fn: (q: Entity) => void) {
  await db.entities
    .where('id')
    .equals(id)
    .modify((q) => {
      fn(q)
      q.updatedAt = Date.now()
    })
}

/** Takes one objective or reward off a quest at once, with Undo (it goes back where it was). */
async function removeOne(quest: Entity, key: 'objectives' | 'rewards', id: string, text: string) {
  const at = (quest[key] ?? []).findIndex((x) => x.id === id)
  const was = (quest[key] ?? [])[at]
  if (!was) return
  // Puts `item` back into `list` where it was, unless it's already there again.
  const putBack = <T extends { id: string }>(list: T[] | undefined, item: T) => {
    const now = [...(list ?? [])]
    if (!now.some((x) => x.id === id)) now.splice(Math.min(at, now.length), 0, item)
    return now
  }
  await changeQuest(quest.id, (q) => {
    if (key === 'objectives') q.objectives = q.objectives?.filter((x) => x.id !== id)
    else q.rewards = q.rewards?.filter((x) => x.id !== id)
  })
  toast(text, () =>
    changeQuest(quest.id, (q) => {
      if (key === 'objectives') q.objectives = putBack(q.objectives, was as QuestObjective)
      else q.rewards = putBack(q.rewards, was as QuestReward)
    }),
  )
}

/**
 * "2 of 4 done", from the steps this viewer has. Players are given only the steps they know, so with all of
 * those ticked it says nothing: “1 of 1 done” would read as a finished quest (PLAYERS-17).
 */
export function questProgress(q: Entity, isGM: boolean) {
  const list = q.objectives ?? []
  if (!list.length || (!isGM && isOpenQuest(q) && list.every((o) => o.done))) return ''
  return `${list.filter((o) => o.done).length} of ${list.length} done`
}

export function QuestBox({ quest, entities, isGM, worldId }: { quest: Entity; entities: Entity[]; isGM: boolean; worldId: string }) {
  const objectives = quest.objectives ?? []
  const rewards = quest.rewards ?? []
  if (!isGM && !objectives.length && !rewards.length) return null
  return (
    <section className="quest-box">
      {isGM && <QuestStageRow quest={quest} />}
      <Objectives quest={quest} list={objectives} isGM={isGM} />
      <Rewards quest={quest} list={rewards} isGM={isGM} entities={entities} worldId={worldId} />
    </section>
  )
}

function KnownToggle({ known, onChange }: { known?: boolean; onChange: (v: boolean) => void }) {
  const words = useWordsHere()
  return (
    <button
      className={`ghost small known-toggle ${known ? 'on' : ''}`}
      title={forDevice(known ? `Players know this. Click to make it ${words.hidden}` : `${words.hidden}. Click to reveal it to the players`)}
      aria-label={known ? 'Players know' : words.hidden}
      onClick={() => onChange(!known)}
    >
      <Ico as={known ? Eye : EyeSlash} />
    </button>
  )
}

/** The words of a step or a reward, changed in place: Enter keeps them, Escape leaves them as they were. */
function Reword({ what, text, onKeep, onClose, onMove, empty }: { what: string; text: string; onKeep: (text: string) => Promise<boolean>; onClose: () => void; onMove?: { up?: () => void; down?: () => void }; empty?: boolean }) {
  const [now, setNow] = useState(text)
  return (
    <form
      className="row wrap quest-reword"
      onSubmit={async (e) => {
        e.preventDefault()
        const next = now.trim()
        if (!next && !empty) return
        if (next === text || (await onKeep(next))) onClose()
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.stopPropagation()
        onClose()
      }}
    >
      <input autoFocus value={now} onChange={(e) => setNow(e.target.value)} aria-label={`Words of this ${what}`} />
      <button className="small primary" disabled={!now.trim() && !empty}>
        Save
      </button>
      <button type="button" className="small" onClick={onClose}>
        Cancel
      </button>
      {onMove && (
        <>
          <button type="button" className="ghost small" disabled={!onMove.up} onClick={onMove.up} aria-label={`Move this ${what} up`} title="Move up">
            <Ico as={CaretUp} />
          </button>
          <button type="button" className="ghost small" disabled={!onMove.down} onClick={onMove.down} aria-label={`Move this ${what} down`} title="Move down">
            <Ico as={CaretDown} />
          </button>
        </>
      )}
    </form>
  )
}

/** One step or reward to a new place, counted from its neighbour as saved now. */
const moveOne = (questId: string, key: 'objectives' | 'rewards', id: string, by: 1 | -1) =>
  changeQuest(questId, (q) => {
    const list = [...(q[key] ?? [])] as { id: string }[]
    const at = list.findIndex((x) => x.id === id)
    if (at < 0 || !list[at + by]) return
    ;[list[at], list[at + by]] = [list[at + by], list[at]]
    q[key] = list as never
  })

/** Keeps new words on a step or reward, with Undo. Players who know it are asked about first when a hidden name is in it. */
async function reword(quest: Entity, key: 'objectives' | 'rewards', id: string, known: boolean | undefined, text: string) {
  if (known && !(await sureOnPage(quest, text))) return false
  let was: string | undefined
  const put = (words: string) =>
    changeQuest(quest.id, (q) => {
      const one = (q[key] as { id: string; text: string }[] | undefined)?.find((x) => x.id === id)
      if (!one) return
      was ??= one.text
      one.text = words
    })
  await put(text)
  toast(key === 'objectives' ? 'Objective changed.' : 'Reward changed.', () => put(was ?? text))
  return true
}

function EditWords({ what, onClick }: { what: string; onClick: () => void }) {
  return (
    <button type="button" className="ghost small" aria-label={`Change this ${what}`} title="Change the words, or move it" onClick={onClick}>
      <Ico as={PencilSimple} />
    </button>
  )
}

/**
 * The “…” beside a step or a reward on a phone: its small buttons wait behind it there, so they take no row
 * of their own (`.step-tools` in src/index.css). On a wider screen the buttons are simply there and this isn't drawn.
 */
function MoreTools({ what, open, onClick }: { what: string; open: boolean; onClick: () => void }) {
  return (
    <button type="button" className="ghost small step-more" aria-expanded={open} aria-label={open ? `Hide the buttons for this ${what}` : `Show the buttons for this ${what}`} title={open ? 'Hide these buttons' : 'Reveal, change or remove'} onClick={onClick}>
      <Ico as={DotsThreeOutline} />
    </button>
  )
}

function Objectives({ quest, list, isGM }: { quest: Entity; list: QuestObjective[]; isGM: boolean }) {
  const [text, setText] = useState('')
  const [hidden, setHidden] = useState(false)
  const [editing, setEditing] = useState('')
  /** The step whose buttons are out, on a phone. */
  const [tools, setTools] = useState('')
  const change = (id: string, fn: (o: QuestObjective) => void) =>
    changeQuest(quest.id, (q) => {
      const o = q.objectives?.find((x) => x.id === id)
      if (o) fn(o)
    })
  if (!isGM && !list.length) return null
  return (
    <div className="quest-objectives">
      <h2>
        <Ico as={CheckSquare} /> Objectives {list.length > 0 && <span className="muted small">{questProgress(quest, isGM)}</span>} <Help topic="objectives" />
      </h2>
      <ul className="objective-list">
        {list.map((o, i) => editing === o.id && isGM ? (
          <li key={o.id} className={o.known ? '' : 'gm-only'}>
            <Reword
              what="step"
              text={o.text}
              onClose={() => setEditing('')}
              onKeep={(words) => reword(quest, 'objectives', o.id, o.known, words)}
              onMove={{ up: i > 0 ? () => void moveOne(quest.id, 'objectives', o.id, -1) : undefined, down: i < list.length - 1 ? () => void moveOne(quest.id, 'objectives', o.id, 1) : undefined }}
            />
          </li>
        ) : (
          <li key={o.id} className={`${o.done ? 'done' : ''} ${o.known ? '' : 'gm-only'}`}>
            <label className="row">
              <input
                type="checkbox"
                checked={o.done}
                disabled={!isGM}
                onChange={(e) => {
                  // Read now: the save runs later, when the box has gone back to how it was (CAMPAIGN-1).
                  const done = e.target.checked
                  void change(o.id, (x) => void (x.done = done))
                }}
              />
              <span>{o.text}</span>
            </label>
            {isGM && (
              <span className={`row step-tools ${tools === o.id ? 'open' : ''}`}>
                {!o.known && <GmMark />}
                <KnownToggle known={o.known} onChange={async (v) => {
                    // A quest still GM only is reviewed whole when it is revealed (sureOnPage knows).
                    if (v && !(await sureOnPage(quest, o.text))) return
                    await change(o.id, (x) => void (x.known = v || undefined))
                  }} />
                <EditWords what="step" onClick={() => setEditing(o.id)} />
                <button className="ghost small" aria-label="Remove" title="Remove" onClick={() => removeOne(quest, 'objectives', o.id, `Objective “${o.text}” removed.`)}>
                  <Ico as={X} />
                </button>
                <MoreTools what="step" open={tools === o.id} onClick={() => setTools(tools === o.id ? '' : o.id)} />
              </span>
            )}
          </li>
        ))}
      </ul>
      {isGM && (
        <form
          className="row wrap"
          onSubmit={async (e) => {
            e.preventDefault()
            const step = text.trim()
            if (!step) return
            setText('')
            // On a quest a player can see, a step that names a GM-only page asks first (kept GM only on a no).
            const known = !hidden && (await sureOnPage(quest, step))
            await changeQuest(quest.id, (q) => void (q.objectives = [...(q.objectives ?? []), { id: newId(), text: step, done: false, ...(known ? { known: true } : {}) }]))
          }}
        >
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="A step, e.g. Find the missing caravan" aria-label="New objective" />
          <label className="row small" title={forDevice('A GM-only step stays yours until you click its eye to reveal it')}>
            <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} /> GM only
          </label>
          <button disabled={!text.trim()}>Add</button>
        </form>
      )}
    </div>
  )
}

function Rewards({ quest, list, isGM, entities, worldId }: { quest: Entity; list: QuestReward[]; isGM: boolean; entities: Entity[]; worldId: string }) {
  const [text, setText] = useState('')
  const [itemId, setItemId] = useState('')
  const [editing, setEditing] = useState('')
  /** The reward whose buttons are out, on a phone. */
  const [tools, setTools] = useState('')
  const change = (id: string, fn: (r: QuestReward) => void) =>
    changeQuest(quest.id, (q) => {
      const r = q.rewards?.find((x) => x.id === id)
      if (r) fn(r)
    })
  const { ask, dialog } = useReview()
  const give = async (r: QuestReward) => {
    const coins = r.coins ?? coinsIn(r.text)
    const item = r.itemId ? entities.find((e) => e.id === r.itemId) : undefined
    // A GM-only item's page is revealed with it: the same review as on the page itself.
    const page = item && item.visibility !== 'players' ? await pagesReveal([item], await db.entities.where({ worldId }).filter((e) => !e.template).toArray(), { named: true }) : undefined
    // Its own words go to players too, once the quest is one they can see.
    // (by every player, or by the ones it was revealed to: review-secrets N1). The page given out with it is no secret any more.
    const known = entities.map((e) => (e.id === quest.id || e.id === item?.id || (quest.revealedTo?.length && quest.revealedTo.every((id) => e.revealedTo?.includes(id))) ? { ...e, visibility: 'players' as const } : e))
    const named = quest.visibility === 'players' || quest.revealedTo?.length ? secretNamesInPlain(stripSecrets(r.text), known) : []
    const ok = await ask({
      title: 'Give this to the party?',
      see: [
        `The reward: “${r.text || item?.name || 'reward'}”`,
        ...(coins.length ? [`${coins.map((c) => `${c.amount} ${c.name}`).join(', ')} added to the party’s purse`] : []),
        ...(item ? [`“${item.name}” in the party stash${page ? ', and its page, revealed now:' : ''}`] : []),
        ...(page?.see ?? []),
      ],
      kept: page?.kept,
      warn: [named.length ? `The reward’s words have ${named.length === 1 ? 'a GM-only name' : 'GM-only names'} in them, so players will read ${named.length === 1 ? 'it' : 'them'}: ${named.join(', ')}.` : '', page?.warn].filter(Boolean).join('\n\n') || undefined,
      confirm: 'Give to the party',
    })
    if (!ok) return
    const itemWas = item ? { heldBy: item.heldBy, visibility: item.visibility, updatedAt: item.updatedAt } : undefined
    const rewardWas = { given: r.given, known: r.known }
    if (coins.length)
      await editPurse(worldId, (purse) => {
        for (const c of coins) {
          const have = purse.find((p) => coinKey(p.name) === coinKey(c.name))
          if (have) have.amount += c.amount
          else purse.push({ ...c })
        }
        return purse
      })
    if (r.itemId) await db.entities.update(r.itemId, { heldBy: 'party', visibility: 'players', updatedAt: Date.now() })
    await change(r.id, (x) => {
      x.given = true
      x.known = true
    })
    toast('Given to the party.', async () => {
      if (coins.length)
        await editPurse(worldId, (purse) => {
          for (const c of coins) {
            const have = purse.find((p) => coinKey(p.name) === coinKey(c.name))
            if (have) have.amount = Math.max(0, have.amount - c.amount)
          }
          return purse
        })
      if (r.itemId && itemWas) await db.entities.update(r.itemId, itemWas)
      await change(r.id, (x) => {
        x.given = rewardWas.given
        x.known = rewardWas.known
      })
    })
  }
  const items = entities.filter((e) => e.type === 'item')
  if (!isGM && !list.length) return null
  return (
    <div className="quest-rewards">
      {dialog}
      <h2>
        <Ico as={Gift} /> Rewards <Help topic="rewards" />
      </h2>
      <ul className="objective-list">
        {list.map((r, i) => {
          const item = r.itemId ? entities.find((e) => e.id === r.itemId) : undefined
          if (isGM && editing === r.id)
            return (
              <li key={r.id} className={r.known ? '' : 'gm-only'}>
                <Reword
                  what="reward"
                  text={r.text}
                  empty={!!item}
                  onClose={() => setEditing('')}
                  onKeep={(words) => reword(quest, 'rewards', r.id, r.known, words)}
                  onMove={{ up: i > 0 ? () => void moveOne(quest.id, 'rewards', r.id, -1) : undefined, down: i < list.length - 1 ? () => void moveOne(quest.id, 'rewards', r.id, 1) : undefined }}
                />
              </li>
            )
          return (
            <li key={r.id} className={`${r.given ? 'done' : ''} ${r.known ? '' : 'gm-only'}`}>
              <span>
                {r.text}
                {item && (
                  <>
                    {' '}
                    <Link to={pagePath(worldId, item.id)}>{item.name}</Link>
                  </>
                )}
                {r.given && <span className="muted small"> · given</span>}
              </span>
              {isGM && (
                <span className={`row step-tools ${tools === r.id ? 'open' : ''}`}>
                  {!r.known && <GmMark />}
                  {!r.given && (
                    <button className="ghost small" title="Coins go into the party’s purse, the item into the party stash" onClick={() => give(r)}>
                      Give to the party
                    </button>
                  )}
                  <KnownToggle known={r.known} onChange={async (v) => {
                      if (v && !(await sureOnPage(quest, r.text))) return
                      await change(r.id, (x) => void (x.known = v || undefined))
                    }} />
                  {!r.given && <EditWords what="reward" onClick={() => setEditing(r.id)} />}
                  <button className="ghost small" aria-label="Remove" title="Remove" onClick={() => removeOne(quest, 'rewards', r.id, `Reward “${r.text || item?.name || 'reward'}” removed.`)}>
                    <Ico as={X} />
                  </button>
                  <MoreTools what="reward" open={tools === r.id} onClick={() => setTools(tools === r.id ? '' : r.id)} />
                </span>
              )}
            </li>
          )
        })}
      </ul>
      {isGM && (
        <form
          className="row wrap"
          onSubmit={(e) => {
            e.preventDefault()
            if (!text.trim() && !itemId) return
            void changeQuest(quest.id, (q) => void (q.rewards = [...(q.rewards ?? []), { id: newId(), text: text.trim(), ...(itemId ? { itemId } : {}) }]))
            setText('')
            setItemId('')
          }}
        >
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. 200 gp and the mayor’s favour" aria-label="New reward" />
          {items.length > 0 && (
            <PagePicker
              entities={items}
              value={itemId}
              onPick={setItemId}
              placeholder="+ an item (optional)"
            />
          )}
          <button disabled={!text.trim() && !itemId}>Add</button>
        </form>
      )}
      {isGM && list.length > 0 && <p className="muted small">New rewards start GM only. Coins written like “200 gp” go into the party’s purse when you give it.</p>}
    </div>
  )
}
