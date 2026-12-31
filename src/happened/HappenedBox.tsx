/**
 * “Something happened…” (the owner's 16a and 17c): the page's More menu line and the short box.
 * The GM says once what happened, when and where; the box marks the page, puts the event on the
 * timeline and leaves the lines that still say otherwise to a “Still says…” card on the pages
 * (src/happened/StillSays.tsx). One Undo puts it all back.
 */
import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { CheckCircle, Lightning, Lock } from '@phosphor-icons/react'
import { Modal } from '../components'
import { db, isStoryPage, LIFE_STATUS, type CalDate, type Entity, type World } from '../db'
import { Ico } from '../icons'
import { PagePicker } from '../PagePicker'
import { CalDateInput, formatDate } from '../calendar'
import { TextArea } from '../stretch'
import { useReview } from '../review'
import { whoByName } from '../reveal'
import { useWorldPlayers } from '../players/Secrets'
import { toast } from '../undo'
import { placeAbove, isPlace } from '../nesting'
import { addNoteLine } from '../playing'
import { usePlayingSession } from '../playingSession'
import { useBuilding, wordsFor } from '../building'
import { Help } from '../help'
import { holdersFor, KIND_LABEL, kindsFor, needOf, eventName, pageOpen, placesFor, statusOf, type HappenedKind } from './sums'
import { eventOf, eventWords, recordHappened, secretsForReaders, type Plan } from './keep'
import { countWords, sortLines, useWorldRows } from './useLines'

const them = (e: Entity) => (e.type === 'npc' || e.type === 'pc' ? 'them' : 'it')

/** The More menu's line, on the kinds of page something can happen to. */
export function HappenedButton({ entity, world, onOpen }: { entity: Entity; world: World; onOpen?: () => void }) {
  const [open, setOpen] = useState(false)
  if (!kindsFor(entity).length) return null
  return (
    <>
      <button
        type="button"
        className="ghost happened-menu"
        onClick={() => {
          onOpen?.()
          setOpen(true)
        }}
      >
        <Ico as={Lightning} /> Something happened…
      </button>
      {open && <HappenedBox page={entity} world={world} onClose={() => setOpen(false)} />}
    </>
  )
}

/** From a quick note: its words, the session it goes into, whether it is in already, and the kind read from it. */
export interface FromNote {
  note: string
  sessionId: string
  campaignId?: string
  added?: boolean
  kind?: HappenedKind
  done: () => void
}

export function HappenedBox(props: { page: Entity; world: World; onClose: () => void; from?: FromNote }) {
  return createPortal(<Box {...props} />, document.body)
}

function Box({ page, world, onClose, from }: { page: Entity; world: World; onClose: () => void; from?: FromNote }) {
  const building = useBuilding(world)
  // While a game runs it is a line in What happened too. From a quick note, the note is that line; a page of another campaign has no part in tonight.
  const playing = usePlayingSession(world.id)
  const tonight = playing && !from && (!page.campaignId || page.campaignId === playing.campaignId) ? playing : undefined
  const words = wordsFor(building)
  const { ask, dialog } = useReview()
  const rows = useWorldRows(world.id)
  const pages = rows.pages
  const byId = useMemo(() => new Map(pages.map((e) => [e.id, e])), [pages])
  const kinds = kindsFor(page)
  const [kind, setKind] = useState<HappenedKind>(from?.kind && kinds.includes(from.kind) ? from.kind : kinds[0])
  const [when, setWhen] = useState<CalDate | undefined>(world.calendar?.today)
  const [written, setWritten] = useState('')
  const holder = page.heldBy && page.heldBy !== 'party' ? byId.get(page.heldBy) : undefined
  const startPlace = placeAbove(page, byId) ?? (holder ? (isPlace(holder) ? holder : placeAbove(holder, byId)) : undefined)
  const [where, setWhere] = useState<string>()
  const whereId = where ?? startPlace?.id
  const [to, setTo] = useState('')
  const [newName, setNewName] = useState('')
  const [note, setNote] = useState(from?.note ?? '')
  const [tell, setTell] = useState(false)
  const [busy, setBusy] = useState(false)
  const [why, setWhy] = useState('')
  const need = needOf(kind)
  const toName = need === 'name' ? newName.trim() || undefined : to === 'party' ? 'the party' : byId.get(to)?.name
  const date = when && world.calendar ? formatDate(world.calendar, when, false) : written.trim()
  const open = pageOpen(page)
  // Every player, or the players it was shown to by name: telling goes to whoever reads the page.
  const canTell = open
  const players = useWorldPlayers(page.visibility !== 'players' && page.revealedTo?.length ? world : undefined, pages)
  const shownTo = page.visibility === 'players' ? '' : whoByName(page, players.filter((p) => page.revealedTo?.includes(p.userId)).map((p) => p.name))
  // A page players read keeps what they read until they are told.
  const hold = open && !(tell && canTell)
  const ready = !need || (need === 'name' ? !!newName.trim() && newName.trim() !== page.name : !!to)
  const name = eventName(kind, page.name, toName)
  const place = whereId ? byId.get(whereId) : undefined
  const status = statusOf(kind)
  const statusWord = status ? LIFE_STATUS[status].label : undefined
  // The lines that name them now, for the count (the card works them out again when it is drawn).
  const lines = useMemo(() => sortLines(page, { kind, at: 0, ...(kind === 'renamed' ? { from: page.name, name: newName.trim() } : {}) }, pages, world, date), [page, kind, newName, pages, world, date])
  const places = placesFor(page, pages)
  const movesTo = placesFor(page, pages, true)
  const holders = holdersFor(page, pages)
  const tellWord = words.building ? 'Make it public' : shownTo ? `Tell ${shownTo}` : 'Tell players'
  const tellLower = words.building ? 'make it public' : shownTo ? `tell ${shownTo}` : 'tell players'

  const what = () => {
    switch (kind) {
      case 'died':
      case 'captured':
        return `${page.name}’s page shows ${statusWord}`
      case 'destroyed':
        return `${page.name}’s page has the detail Destroyed${date ? `: ${date}` : ''}`
      case 'hands':
        return `${page.name} is with ${toName}`
      case 'moved':
        return `${page.name} is filed under ${toName}`
      case 'renamed':
        return `${page.name} is called ${toName}, and links to the old name follow`
    }
  }

  const go = async () => {
    if (!ready || busy) return
    setWhy('')
    const plan: Plan = {
      worldId: world.id,
      pageId: page.id,
      kind,
      when: world.calendar ? when : undefined,
      written: world.calendar ? undefined : written,
      dateWords: date,
      where: whereId,
      to: need === 'name' ? undefined : to || undefined,
      toName,
      newName: need === 'name' ? newName : undefined,
      note,
      tell: false,
      campaignId: page.campaignId ?? from?.campaignId,
      building,
      sessionId: tonight?.id,
    }
    let told = false
    if (tell && canTell) {
      // The event exactly as it will be saved, its name included (“Ring passes to Lord Vex”), and the detail Destroyed.
      const draft = eventOf({ ...plan, tell: true }, page, world, kind === 'renamed')
      const names = secretsForReaders(eventWords(draft, kind === 'destroyed' ? date : ''), page, pages)
      const answer = await ask({
        title: `${tellWord}: ${name}?`,
        note: shownTo ? `Only ${shownTo} read ${page.name}’s page, so only they are told.` : undefined,
        see: [what(), `On the timeline: “${name}”${date ? `, ${date}` : ''}${place && place.visibility === 'players' ? `, at ${place.name}` : ''}${note.trim() ? `, with your line “${note.trim()}”` : ''}`],
        kept: [`${words.notes} and every line marked ${words.hidden}, on ${page.name}’s page and on the event`, `The lines elsewhere that still name ${them(page)}: they wait on a “Still says…” card`],
        warn: names.length ? `These ${words.hidden} pages are named in it, so ${words.them} will read their names: ${names.join(', ')}.` : undefined,
        confirm: tellWord,
        others: [{ label: words.building ? 'Keep it private' : 'Keep it GM only', value: 'gm' }],
        cancel: 'Back',
      })
      if (answer === null) return
      told = answer === 'ok'
      if (!told) setTell(false)
    }
    setBusy(true)
    try {
      // The quick note goes into What happened as usual, before (and apart from) what is recorded.
      if (from && !from.added) await addNoteLine(from.sessionId, from.note)
      const done = await recordHappened({ ...plan, tell: told })
      from?.done()
      onClose()
      // Counted again from the pages as they are now that it is recorded.
      const all = await db.entities.where({ worldId: world.id }).filter((e) => !e.template && !isStoryPage(e)).toArray()
      const now = all.find((e) => e.id === page.id)
      const left = now ? sortLines(now, { kind, at: 0, event: done.event.id, ...(kind === 'renamed' ? { from: page.name, name: newName.trim() } : {}) }, all, world).named : []
      toast(
        [
          `${name}: ${[!(done.waits && status) && statusWord, 'on the timeline', done.told && (words.building ? 'public' : 'players told'), done.waits && `${words.them} still read ${them(page) === 'them' ? 'their' : 'its'} page as before`].filter(Boolean).join(', ')}.`,
          left.length ? `${countWords(left)} wait on a “Still says…” card.` : '',
          done.note,
        ]
          .filter(Boolean)
          .join(' '),
        done.undo,
      )
    } catch (e) {
      setWhy(e instanceof Error ? e.message : 'That couldn’t be recorded.')
      setBusy(false)
    }
  }

  const others = lines.other.length
  return (
    <Modal title={`Something happened to ${page.name}`} onClose={onClose}>
      <div className="happened-box">
        {from && (
          <p className="hap-from small muted">
            From your quick note: “{from.note}”. {from.added ? 'It is in What happened already.' : 'It goes into What happened too.'}
          </p>
        )}
        <section>
          <div className="hap-kinds segmented" role="radiogroup" aria-label="What happened">
            {kinds.map((k) => (
              <button key={k} type="button" role="radio" className={kind === k ? 'on' : ''} aria-checked={kind === k} onClick={() => {
                  setKind(k)
                  setTo('')
                }}>
                {KIND_LABEL[k]}
              </button>
            ))}
          </div>
          <div className="hap-fields">
            {need === 'holder' && (
              <div className="hap-field">
                <span>Now with</span>
                <div className="row">
                  <PagePicker entities={holders} value={to === 'party' ? undefined : to} onPick={setTo} placeholder="Who has it now…" label="Who has it now" make={false} />
                  {!building && (
                    <button type="button" className={to === 'party' ? 'primary' : ''} aria-pressed={to === 'party'} onClick={() => setTo('party')}>
                      The party
                    </button>
                  )}
                </div>
              </div>
            )}
            {need === 'name' && (
              <label className="hap-field">
                <span>New name</span>
                <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={page.name} />
              </label>
            )}
            {need === 'place' && (
              <div className="hap-field">
                <span>Now at</span>
                <PagePicker entities={movesTo} value={to} onPick={setTo} placeholder="Which place…" label="Now at" make={false} />
              </div>
            )}
            {kind === 'captured' && (
              <div className="hap-field">
                <span>Held at (optional)</span>
                <PagePicker entities={places} value={to} onPick={setTo} placeholder="Which place…" label="Held at" make={false} />
              </div>
            )}
            <div className="hap-field">
              <span>When</span>
              {world.calendar ? (
                <>
                  <CalDateInput calendar={world.calendar} value={when} onChange={setWhen} />
                  {world.calendar.today && when && JSON.stringify(when) === JSON.stringify(world.calendar.today) && <span className="muted small">Today in the world</span>}
                </>
              ) : (
                <input value={written} onChange={(e) => setWritten(e.target.value)} placeholder="When, in your words (optional)" aria-label="When" />
              )}
            </div>
            <div className="hap-field">
              <span>Where</span>
              <PagePicker entities={places} value={whereId} onPick={setWhere} placeholder="Which place…" label="Where it happened" make={false} />
            </div>
            <label className="hap-field hap-note">
              <span>In a line (optional)</span>
              <TextArea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="How it came about, in the timeline’s words" />
            </label>
          </div>
        </section>
        {(lines.named.length > 0 || others > 0) && (
          <p className="hap-later small">
            <Ico as={CheckCircle} />{' '}
            <span>
              {lines.named.length ? `${countWords(lines.named)} name ${them(page)}` : `Nothing else names ${them(page)} by name`}
              {others ? ` · ${others} more use another name` : ''}. They wait in a “Still says…” card on {page.name}’s page and on each of those pages, to go through when you have a moment.
            </span>
          </p>
        )}
        {canTell ? (
          <label className="hap-tell">
            <input type="checkbox" checked={tell} onChange={(e) => setTell(e.target.checked)} />
            <span>
              <strong>{tellWord}.</strong> {statusWord ? `${page.name}’s page shows ${statusWord} and the` : 'The'} timeline shows the event. You see what {words.them} get before it goes. Left unticked,
              nothing {words.them} read changes.
            </span>
          </label>
        ) : (
          <p className="hap-tell muted small">
            <Ico as={Lock} />{' '}
            {`${page.name}’s page is ${words.hidden}, so the event stays ${words.hidden} too.`}
          </p>
        )}
        <p className="hap-sum small">
          {[
            statusWord && (hold && page.statusKnown ? `${statusWord} waits until you ${tellLower}, since ${words.them} see the status` : `Sets ${statusWord}${hold ? `, ${words.hidden}` : ''}`),
            kind === 'destroyed' && `Adds the detail Destroyed${hold ? `, ${words.hidden}` : ''}`,
            (kind === 'hands' || kind === 'renamed' || kind === 'moved') && toName && hold && `The change to ${page.name}’s page waits until you ${tellLower}`,
            kind === 'hands' && toName && !hold && `Puts ${them(page)} with ${toName}`,
            kind === 'renamed' && toName && !hold && 'Renames it; links by name follow, and the old name stays one of its names',
            kind === 'moved' && toName && !hold && `Files ${them(page)} under ${toName}`,
            `Adds “${name}” to the timeline${date ? `, ${date}` : ''}${place ? `, at ${place.name}` : ''}`,
            tonight && `Adds a line to What happened in #${tonight.number}, for you alone`,
            'One Undo puts it all back',
          ]
            .filter(Boolean)
            .join(' · ')}{' '}
          <Help topic="somethingHappened" />
        </p>
        {why && <p className="error small" role="alert">{why}</p>}
        <div className="row end hap-go">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="primary" disabled={!ready || busy} onClick={() => void go()}>
            Record it
          </button>
        </div>
      </div>
      {dialog}
    </Modal>
  )
}
