import { useState } from 'react'
import { useAuthSession } from './cloud/auth'
import { Modal } from './components'
import { Help } from './help'
import { onePress } from './onePress'
import { SUPPORT, type ReportAbout } from './report'
import { deviceNow, pageRef, screenNow, sendReport, worldRef, type Sent } from './reportSend'
import { mailLink, reportLines, reportText, type Report } from './reportWords'
import { TextArea } from './stretch'
import { appVersion } from './version'

const TITLE: Record<ReportAbout['kind'], string> = {
  problem: 'Report a problem',
  world: 'Report this world',
  page: 'Report this page',
  player: 'Report a person',
  archivist: 'Report this answer',
}
const DANGER = 'A child may be in danger'
/** “What is wrong?”, to pick from. The Archivist's are about an answer; the rest fit a world, a page and a person. */
const REASONS = ['Hateful or hurtful', 'Threats or bullying', 'Sexual', DANGER, 'Someone’s private details', 'Copied work (copyright)', 'Something else']
const ANSWER_REASONS = ['Hateful or hurtful', 'Sexual', 'Dangerous advice', 'Wrong or made up', 'Something else']

/** Why it goes by email, in place of the app sending it. */
const BY_MAIL: Record<Exclude<Sent, 'sent'>, string> = {
  'signed-out': 'You aren’t signed in, so this goes from your own email.',
  offline: 'You’re offline, so this goes from your own email once you’re connected.',
  limit: 'You’ve sent 10 reports in a day, the most the app takes. Send this one from your own email.',
  'not-now': 'The app couldn’t send this itself just now, so it goes from your own email instead.',
}

/**
 * The Report form (the owner's 3a and 1a): what is wrong, in the person's own words, with what is sent
 * and to whom said before it goes. One form for a world, a page, a person, an Archivist answer, and for
 * something that doesn't work. See src/reportSend.ts for what it holds and where it goes.
 */
export default function ReportForm({ about, onClose }: { about: ReportAbout; onClose: () => void }) {
  const { user, loading } = useAuthSession()
  // Read once, as it opens: the screen the person was on.
  const [here] = useState(() => (about.kind === 'problem' ? { screen: screenNow(), device: deviceNow() } : {}))
  const [reason, setReason] = useState('')
  const [words, setWords] = useState('')
  const [who, setWho] = useState('')
  const quoted = about.kind === 'archivist' ? about.answer.trim() : about.kind === 'problem' ? (about.error ?? '').trim() : ''
  const quote = quoted.length > 1500 ? `${quoted.slice(0, 1499)}…` : quoted
  const [withQuote, setWithQuote] = useState(true)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<Sent>()
  const [copied, setCopied] = useState(false)

  const world = 'world' in about ? about.world : undefined
  const page = 'page' in about ? about.page : undefined
  const people = about.kind === 'player' ? about.people : undefined
  const person = about.kind === 'player' ? (about.person ?? people?.find((p) => p.userId === who) ?? (who === 'gm' ? { userId: '', name: 'the GM' } : undefined)) : undefined
  const theirs = !!world?.shared
  const report: Report = {
    kind: about.kind,
    reason,
    words: words.trim(),
    ...worldRef(world),
    ...(page ? { page: pageRef(world, page.id), pageName: page.name } : {}),
    ...(person ? { ...(person.userId ? { about: person.userId } : {}), aboutName: person.name } : {}),
    ...(quote && withQuote ? { quote } : {}),
    ...here,
    version: appVersion(),
  }
  const subject = page ? `“${page.name}” in ${world!.name}` : about.kind === 'player' && about.person ? `${about.person.name}, in ${world!.name}` : world?.name

  if (done === 'sent')
    return (
      <Modal title="Your report is in" onClose={onClose}>
        <div role="status">
          <p>Thank you. It has gone to the person who runs the Warded Atlas{user?.email ? `, who can answer you at ${user.email}` : ''}.</p>
          {about.kind === 'player' && !theirs && <p>You don’t have to wait for an answer: “Remove and block” by their name keeps them out of this world now.</p>}
          {theirs && about.kind !== 'archivist' && <p>If you’d rather not see this world meanwhile, {world!.shared!.memberOf ? '“Leave this world” is at the foot of Me' : 'you can close it: nothing ties you to it'}.</p>}
          {reason === DANGER && <p><strong>If someone is in danger now, call the police or your emergency number.</strong></p>}
        </div>
        <div className="row end">
          <button className="primary" autoFocus onClick={onClose}>
            Done
          </button>
        </div>
      </Modal>
    )

  if (done) {
    const mail = mailLink(report)
    return (
      <Modal title="Send it by email" onClose={onClose}>
        <div className="report-mail">
          <p role="status">
            {BY_MAIL[done]} Read it over first; nothing goes until you press Send there.
          </p>
          <pre className="report-text">{reportText(report)}</pre>
          <p className="muted small">
            {mail.cut ? 'Your words are too long for a mail link, so the email has the start of them: copy the whole text and paste it in. ' : ''}If no mail app opens, copy the text and send it to <a href={`mailto:${SUPPORT}`}>{SUPPORT}</a>.
          </p>
          <div className="row end wrap">
            <button type="button" onClick={() => setDone(undefined)}>
              Change it
            </button>
            <button
              type="button"
              onClick={() =>
                navigator.clipboard?.writeText(reportText(report)).then(
                  () => setCopied(true),
                  () => setCopied(false),
                )
              }
            >
              {copied ? 'Copied' : 'Copy the text'}
            </button>
            <a className="button primary" href={mail.href}>
              Open the email
            </a>
          </div>
        </div>
      </Modal>
    )
  }

  const send = () =>
    onePress(`report ${JSON.stringify(report)}`, async () => {
      setBusy(true)
      setDone(await sendReport(report))
      setBusy(false)
    })
  const mailOnly = !loading && !user
  return (
    <Modal title={TITLE[about.kind]} onClose={onClose}>
      <form
        className="form report-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (words.trim() && !busy) void send()
        }}
      >
        <p>
          {subject && (
            <>
              About <strong className="report-about">{subject}</strong>.{' '}
            </>
          )}
          {about.kind === 'problem'
            ? 'This goes to the person who runs the Warded Atlas: what you write, the kind of screen you were on, the app’s version and your device. Nothing from your worlds.'
            : `This goes to the person who runs the Warded Atlas, ${!theirs ? 'not to anyone in your world' : world!.shared!.memberOf ? 'not to your GM or anyone in the world' : 'not to whoever made this world'}: what you write, what it is about and the app’s version.`}{' '}
          <Help topic="report" keep />
        </p>
        {about.kind === 'player' && !about.person && (
          <label>
            Who is it about?
            <select value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">Not sure, or more than one person</option>
              {people?.map((p) => (
                <option key={p.userId} value={p.userId}>
                  {p.name}
                </option>
              ))}
              {theirs && <option value="gm">The GM</option>}
            </select>
          </label>
        )}
        {about.kind !== 'problem' && (
          <label>
            What is wrong?
            <select required value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="">Pick one…</option>
              {(about.kind === 'archivist' ? ANSWER_REASONS : REASONS).map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
        )}
        {reason === DANGER && (
          <p className="notice small" role="status">
            If someone is in danger now, call the police or your emergency number first. A report here may not be read for a day or two.
          </p>
        )}
        <label>
          {about.kind === 'problem' ? 'What went wrong?' : 'In your own words'}
          <TextArea
            box="report"
            rows={4}
            required
            maxLength={4000}
            value={words}
            onChange={(e) => setWords(e.target.value)}
            placeholder={about.kind === 'problem' ? 'What you were doing, what you expected, and what happened instead.' : about.kind === 'archivist' ? 'What is wrong with this answer?' : 'What you saw, and where. Quote the words if you can.'}
          />
        </label>
        {quote && (
          <label className="check">
            <input type="checkbox" checked={withQuote} onChange={(e) => setWithQuote(e.target.checked)} />
            <span>{about.kind === 'archivist' ? `Send the answer too, so it can be looked at${theirs ? '' : '. It can hold secrets of your world: only whoever runs the app reads it'}` : 'Send the error’s own words too'}</span>
          </label>
        )}
        <details className="small">
          <summary>Everything that is sent</summary>
          <dl className="report-sent">
            <div>
              <dt>To</dt>
              <dd>The person who runs the Warded Atlas ({SUPPORT})</dd>
            </div>
            <div>
              <dt>From</dt>
              <dd>{user ? `Your account${user.email ? ` (${user.email})` : ''}, so they can answer` : 'Your own email address, so they can answer'}</dd>
            </div>
            {reportLines(report).map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </details>
        {mailOnly && <p className="muted small">You aren’t signed in, so it opens as an email you can read before you send it.</p>}
        <div className="row end wrap">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={busy || !words.trim()}>
            {busy ? 'Sending…' : mailOnly ? 'Write it as an email…' : 'Send the report'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
