import type { ReactNode } from 'react'
import { sure } from '../review'
import { toast } from '../undo'
import { getAiSettings, setAiSettings, useAiSettings } from './settings'

/**
 * Asked once on each device, before anything goes to an AI service (LAUNCH-5, and Apple's rule
 * 5.1.2(i)): what is sent, to which company and where it is, OK or Cancel. The yes is kept with the
 * device's AI settings, one for each service, and World settings › This device › AI tools lists them and
 * takes them back (a player, who has no World settings, takes theirs back on the Archivist's own card).
 *
 * Every way out to a service asks here: `startJob` (every one-press Claude job), “Open in Claude” and
 * “Open in ChatGPT” (OpenInChat.tsx) and the players' Archivist (playersAsk.tsx). The recording sent to
 * AssemblyAI keeps its own question (TranscriptPanel.tsx: did everyone at the table agree?) and is
 * listed here with the rest. `askClaude` and `recapWithClaude` refuse to send without the yes, so a new
 * button that forgets to ask sends nothing.
 */
export type AiService = 'claude' | 'chatgpt' | 'archivist'

// (a part of its own, so the address is only asked for when it is drawn: the tests read this file with no page)
const PrivacyLink = () => (
  <a href={`${import.meta.env.BASE_URL}privacy.html`} target="_blank" rel="noreferrer">
    Privacy policy
  </a>
)

/** What each question says. Words that fit a game and a worldbuilding world alike: it is asked once for all of them. */
const QUESTIONS: Record<AiService, { title: string; note: ReactNode; confirm: string }> = {
  claude: {
    title: 'Send this to Claude?',
    note: (
      <>
        Claude’s buttons send what the job needs from your world (your pages, notes and transcripts, private ones too) to Anthropic, the company in the United States that makes Claude. It goes only when you press one of them. This is asked once on this device, and you can take your OK back in World settings › This device. <PrivacyLink />
      </>
    ),
    confirm: 'OK, send it',
  },
  chatgpt: {
    title: 'Send this to ChatGPT?',
    note: (
      <>
        “Open in ChatGPT” opens a new chat with what the job needs from your world filled in (your pages, notes and transcripts, private ones too). It goes to OpenAI, the company in the United States that makes ChatGPT, under your own account there. This is asked once on this device, and you can take your OK back in World settings › This device. <PrivacyLink />
      </>
    ),
    confirm: 'OK, open it',
  },
  archivist: {
    title: 'Send your question to Claude?',
    note: (
      <>
        Your question, the last few you asked here with their answers, and everything you can read in this world go through the Warded Atlas’s server to Anthropic, the company in the United States that makes Claude, which writes the answer. It runs on your GM’s account there. This is asked once on this device, and you can take your OK back here. <PrivacyLink />
      </>
    ),
    confirm: 'OK, ask it',
  },
}

/** Whether this device has said OK to that service. */
export const agreedTo = (service: AiService) => !!getAiSettings().agreed?.[service]

const waiting = new Map<AiService, Promise<boolean>>()

/**
 * True when this device has said OK, now or before; asks when it hasn't. A second press while the
 * question is up waits for the same answer.
 */
export function agree(service: AiService): Promise<boolean> {
  if (agreedTo(service)) return Promise.resolve(true)
  const asked = waiting.get(service)
  if (asked) return asked
  const answer = sure(QUESTIONS[service])
    .then((ok) => {
      if (ok) setAiSettings({ agreed: { ...getAiSettings().agreed, [service]: Date.now() } })
      return ok
    })
    .finally(() => waiting.delete(service))
  waiting.set(service, answer)
  return answer
}

/** Takes a yes back, with an Undo; the next press asks again. */
export function takeBack(service: AiService, name: string) {
  const was = getAiSettings().agreed?.[service]
  const without = { ...getAiSettings().agreed }
  delete without[service]
  setAiSettings({ agreed: without })
  toast(`Taken back. ${name} asks again before anything is sent from this device.`, () => setAiSettings({ agreed: { ...getAiSettings().agreed, [service]: was } }))
}

/** Said when something tried to send without the yes (a tab where it was taken back meanwhile, say). */
export const NOT_AGREED = 'Nothing was sent: this device hasn’t said OK to sending to Claude. Press the button again to be asked.'

/** World settings › This device › AI tools: what this device said OK to, each with a way to take it back. */
export function AgreedSettings() {
  const s = useAiSettings()
  const day = (at?: number) => (at ? ` on ${new Date(at).toLocaleDateString()}` : '')
  const rows: { id: string; name: string; where: string; at?: number; back: () => void }[] = []
  if (s.agreed?.claude) rows.push({ id: 'claude', name: 'Claude', where: 'Anthropic, United States', at: s.agreed.claude, back: () => takeBack('claude', 'Claude') })
  if (s.agreed?.chatgpt) rows.push({ id: 'chatgpt', name: 'ChatGPT', where: 'OpenAI, United States', at: s.agreed.chatgpt, back: () => takeBack('chatgpt', 'ChatGPT') })
  if (s.assemblyAgreed)
    rows.push({
      id: 'assembly',
      name: 'Recordings turned into text in the cloud',
      where: 'AssemblyAI, United States',
      back: () => {
        setAiSettings({ assemblyAgreed: undefined })
        toast('Taken back. “Transcribe in the cloud” asks again before a recording is sent from this device.', () => setAiSettings({ assemblyAgreed: true }))
      },
    })
  if (s.agreed?.archivist)
    rows.push({ id: 'archivist', name: 'Asking the Archivist in someone else’s world', where: 'Anthropic, United States, on that GM’s account', at: s.agreed.archivist, back: () => takeBack('archivist', 'The Archivist') })
  return (
    <div className="ai-agreed" id="settings-ai-agreed">
      <h3>What this device may send to</h3>
      {rows.length ? (
        <ul className="ai-agreed-list">
          {rows.map((r) => (
            <li key={r.id}>
              <span>
                <strong>{r.name}</strong> <span className="muted small">· {r.where}. You said OK{day(r.at)}.</span>
              </span>
              <button type="button" className="ghost small" onClick={r.back} aria-label={`Take back your OK to ${r.name}`}>
                Take it back
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">Nothing yet. The first time you press a button that sends to Claude, ChatGPT or AssemblyAI, you are told what goes and to whom, and nothing is sent until you say OK.</p>
      )}
    </div>
  )
}
