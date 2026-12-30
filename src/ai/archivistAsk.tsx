import { useState } from 'react'
import { Modal } from '../components'
import { PrivacyLink } from './agreed'
import { getAiSettings, setAiSettings, useAiSettings } from './settings'

/**
 * What a player answers before the Archivist opens (the owner's choice, 30 December 2026: adults only,
 * since Claude may be put in front of people under 18 only with safeguards this app hasn't got): are you
 * 18 or over, and is it OK to send what it sends (LAUNCH-5). Asked in one box, once for each player on
 * each device. Nothing leaves the device until both answers are yes; `mayAsk` is asked again right
 * before a question is sent, for the account that sends it.
 *
 * Kept with the device's AI settings (`codex.ai`), told to nobody: a yes or a no for each person who
 * signs in here (a family may share a device), never a birth date. A box closed, or a no to the sending,
 * keeps nothing, so the Archivist only waits to be opened again. Neither answer is chosen beforehand,
 * and the box opens only when the player presses for it.
 */

/** 'yes' to both, 'under18', or not answered. */
export function archivistAnswer(who: string, s = getAiSettings()): 'yes' | 'under18' | undefined {
  const over = s.over18?.[who]
  if (over === false) return 'under18'
  return over && s.agreed?.archivist ? 'yes' : undefined
}

export const useArchivistAnswer = (who: string) => archivistAnswer(who, useAiSettings())

/** Whether this person, on this device, has said yes to both. */
export const mayAsk = (who: string) => archivistAnswer(who) === 'yes'

/** The box itself. `onDone` hears what came of it: 'closed' is any way out but the two that keep an answer. */
export function ArchivistQuestions({ who, onDone }: { who: string; onDone: (how: 'yes' | 'under18' | 'closed') => void }) {
  const [adult, setAdult] = useState<boolean>()
  const [send, setSend] = useState<boolean>()
  const ready = adult === false || (adult && send !== undefined)
  const save = () => {
    const s = getAiSettings()
    if (adult === false) {
      setAiSettings({ over18: { ...s.over18, [who]: false } })
      return onDone('under18')
    }
    if (!adult || !send) return onDone('closed')
    setAiSettings({ over18: { ...s.over18, [who]: true }, agreed: { ...s.agreed, archivist: Date.now() } })
    onDone('yes')
  }
  return (
    <Modal title="Before you ask the Archivist" onClose={() => onDone('closed')}>
      <form
        className="form archivist-ask"
        data-no-ask
        onSubmit={(e) => {
          e.preventDefault()
          if (ready) save()
        }}
      >
        <p>The Archivist is Claude, an AI, and it is only for people 18 and over. Your answers stay on this device. Nobody is told, not even your GM.</p>
        <fieldset>
          <legend>Are you 18 or over?</legend>
          <label className="check">
            <input type="radio" name="archivist-adult" checked={adult === true} onChange={() => setAdult(true)} /> Yes, I’m 18 or over
          </label>
          <label className="check">
            <input type="radio" name="archivist-adult" checked={adult === false} onChange={() => setAdult(false)} /> No, I’m under 18
          </label>
        </fieldset>
        {adult !== false && (
          <fieldset>
            <legend>Is it OK to send what you ask?</legend>
            <p className="small">
              Each time you press Ask, your question, the last few you asked here with their answers, and everything you can read in this world go through the Warded Atlas’s server to Anthropic, the company in the United States that makes Claude, which writes the answer. It runs on your GM’s account there. <PrivacyLink />
            </p>
            <label className="check">
              <input type="radio" name="archivist-send" checked={send === true} onChange={() => setSend(true)} /> Yes, that’s OK
            </label>
            <label className="check">
              <input type="radio" name="archivist-send" checked={send === false} onChange={() => setSend(false)} /> No, don’t send anything
            </label>
          </fieldset>
        )}
        <div className="row end wrap">
          <button type="button" onClick={() => onDone('closed')}>
            Not now
          </button>
          <button className="primary" disabled={!ready}>
            Done
          </button>
        </div>
      </form>
    </Modal>
  )
}
