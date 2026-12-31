import { useState } from 'react'
import { Link } from 'react-router-dom'
import { NotePencil } from '@phosphor-icons/react'
import { db, type Session } from './db'
import { Help } from './help'
import { Ico } from './icons'
import { onePress } from './onePress'
import { worldPath } from './paths'
import { atTheTop, offTheTop } from './planTop'
import { toast } from './undo'

/**
 * “For next time…” on the Desk between sessions (JOURNEYS-37): a thought the morning after goes to the top of
 * the next session's Plan, which only the GM reads. Written straight into what is saved, with Undo; words not
 * sent yet wait in this tab.
 */
export function ForNextTime({ session }: { session: Session }) {
  const key = `forNextTime:${session.id}`
  const [text, setTextState] = useState(() => {
    try {
      return sessionStorage.getItem(key) ?? ''
    } catch {
      return ''
    }
  })
  const setText = (v: string) => {
    setTextState(v)
    try {
      if (v) sessionStorage.setItem(key, v)
      else sessionStorage.removeItem(key)
    } catch {
      // Not kept this time.
    }
  }
  const add = async () => {
    const said = text.trim().replace(/\s+/g, ' ')
    if (!said) return
    const line = `- ${said}`
    await db.sessions.where('id').equals(session.id).modify((s) => void (s.notes = atTheTop(s.notes ?? '', line)))
    setText('')
    toast(`At the top of #${session.number}’s Plan.`, () => db.sessions.where('id').equals(session.id).modify((s) => void (s.notes = offTheTop(s.notes ?? '', line))))
  }
  return (
    <form
      className="for-next-time"
      onSubmit={(e) => {
        e.preventDefault()
        void onePress(key, add)
      }}
    >
      <Ico as={NotePencil} />
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder="For next time…" aria-label="For next time" title={`Goes to the top of the Plan of #${session.number}. Only you read it.`} />
      <button disabled={!text.trim()}>Add</button>
      <Link className="small" to={`${worldPath(session.worldId)}/s/${session.id}?tab=prep&at=gm-notes`}>
        #{session.number}’s Plan
      </Link>
      <Help topic="forNextTime" />
    </form>
  )
}
