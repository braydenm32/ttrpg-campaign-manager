import { useEffect, useState } from 'react'
import { ImageSquare, ShareNetwork, DownloadSimple, Copy } from '@phosphor-icons/react'
import { db, type Campaign, type Entity, type Session, type World } from './db'
import { Modal } from './components'
import { Help } from './help'
import { Ico } from './icons'
import { secretNamesInPlain } from './links'
import { cardFileName, cardWords, drawSessionCard, sessionCardData } from './sessionCard'
import { toast } from './undo'
import { saveOnClick } from './saveFile'
import './sessionCard.css'

/**
 * “Session card”: a picture of the session (the recap, highlights and who was there) to drop into
 * the group chat. For the GM in Wrap up, and for players on a session they can read. Made on the
 * device, never sent anywhere by the app: Share opens the phone's own share sheet.
 */
export function SessionCardButton({ world, campaign, session, entities, isGM }: { world: World; campaign: Campaign | null | undefined; session: Session; entities: Entity[]; isGM: boolean }) {
  const [open, setOpen] = useState(false)
  if (!session.recap.trim() && !session.highlights?.length) return null
  return (
    <>
      <button type="button" className="small" onClick={() => setOpen(true)} title="A picture of this session for the group chat">
        <Ico as={ImageSquare} /> Session card
      </button>
      {open && <SessionCardDialog world={world} campaign={campaign} session={session} entities={entities} isGM={isGM} close={() => setOpen(false)} />}
    </>
  )
}

function SessionCardDialog({ world, campaign, session, entities, isGM, close }: { world: World; campaign: Campaign | null | undefined; session: Session; entities: Entity[]; isGM: boolean; close: () => void }) {
  const [card, setCard] = useState<{ blob: Blob; url: string; name: string; named: string[] }>()
  const [error, setError] = useState('')
  useEffect(() => {
    let gone = false
    let url = ''
    void (async () => {
      try {
        const data = await sessionCardData(world, campaign, session, entities)
        const synced = !!world.cloud?.enabled || !!world.shared
        const canvas = await drawSessionCard(data, synced ? 'Read it all in the Common Room.' : undefined)
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'))
        if (!blob) throw new Error('This browser couldn’t make the picture.')
        // The GM is warned about a GM-only page's name in the words (the recap box warns the same way).
        const named = isGM ? secretNamesInPlain(cardWords(data), await db.entities.where({ worldId: world.id }).toArray()) : []
        if (gone) return
        url = URL.createObjectURL(blob)
        setCard({ blob, url, name: cardFileName(data), named })
      } catch (err) {
        if (!gone) setError((err as Error).message || 'Couldn’t make the card.')
      }
    })()
    return () => {
      gone = true
      if (url) URL.revokeObjectURL(url)
    }
    // Made once when opened: closing and opening again makes it afresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const file = card ? new File([card.blob], card.name, { type: 'image/png' }) : undefined
  const canShare = !!file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })
  const canCopy = typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write
  const share = async () => {
    try {
      await navigator.share({ files: [file!], title: `#${session.number} ${session.title}` })
    } catch (err) {
      if ((err as Error).name !== 'AbortError') toast('Sharing didn’t work here. Save the picture instead, then send it.')
    }
  }
  const copy = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': card!.blob })])
      toast('The card is copied. Paste it into the group chat.')
    } catch {
      toast('Couldn’t copy a picture here. Save it instead.')
    }
  }
  return (
    <Modal title={`Session card: #${session.number} ${session.title}`} onClose={close}>
      <div className="session-card-dialog">
        <p className="muted small">
          A picture of this session for the group chat: the recap, a few highlights and who was there. <Help topic="sessionCard" />
        </p>
        {isGM && session.visibility !== 'players' && <p className="notice small">This session is still GM only. The card has only what players would read, but they can’t open the session in the app yet.</p>}
        {!!card?.named.length && (
          <p className="notice small" role="alert">
            It names {card.named.length === 1 ? 'a GM-only page' : 'GM-only pages'}: {card.named.join(', ')}.
          </p>
        )}
        {error ? (
          <p className="error small" role="alert">{error}</p>
        ) : card ? (
          <img className="session-card-preview" src={card.url} alt={`The session card for #${session.number} ${session.title}`} />
        ) : (
          <p className="muted">Making the card…</p>
        )}
        <div className="row wrap">
          {canShare && (
            <button type="button" className="primary" onClick={() => void share()}>
              <Ico as={ShareNetwork} /> Share
            </button>
          )}
          <a className={`button${canShare ? '' : ' primary'}`} href={card?.url} download={card?.name} aria-disabled={!card} onClick={(e) => (!card ? e.preventDefault() : saveOnClick(() => card.blob, card.name)(e))}>
            <Ico as={DownloadSimple} /> Save the picture
          </a>
          {canCopy && card && (
            <button type="button" onClick={() => void copy()}>
              <Ico as={Copy} /> Copy
            </button>
          )}
        </div>
      </div>
    </Modal>
  )
}
