import { VoiceSettings } from './ReadAloud'
import { useId, useState } from 'react'
import { Help } from '../help'
import { DEVICE_MODELS, setAiSettings, useAiSettings } from './settings'
import { Ico } from '../icons'
import { Sparkle } from '@phosphor-icons/react'
import { useAuthSession } from '../cloud/auth'
import { saveKeysToAccount, useAccountKeys } from './accountKeys'
import { toast } from '../undo'
import { sure } from '../review'
import { AgreedSettings } from './agreed'

/** Keys and choices for transcription and recaps. Stored on this device, and the keys in the account if the GM ticks it. */
export function AiSettingsSection() {
  const s = useAiSettings()
  const { user } = useAuthSession()
  const account = useAccountKeys()
  return (
    <section id="settings-ai-keys">
      <h2>
        <Ico as={Sparkle} /> AI tools (this device) <Help topic="aiTools" />
      </h2>
      <p className="muted">
        Used by the Archivist, imports and the other Claude tools, and to turn session recordings into transcripts and recaps. These settings stay on this device and apply to all your
        worlds. Keys are never put in worlds or backups. Tick “Save my keys to my account” to have them on every device you
        sign in on; otherwise add them again on each device you use.
      </p>
      <p className="muted">You use these with your own accounts at those companies. Claude is for people 18 and over; AssemblyAI and ChatGPT have age limits of their own.</p>
      <div className="form">
        <KeyField
          label="Anthropic API key (for one-click recaps, the Archivist and other Claude tools)"
          value={s.anthropicKey}
          // Noted as the signed-in person's key ('' for no one), so it never lands in someone else's account.
          onChange={(v) => setAiSettings({ anthropicKey: v, anthropicBy: user?.id ?? '' })}
          stops="one-click recaps, the Archivist and the other Claude tools stop until you add it again"
          placeholder="sk-ant-…"
          // (a slip in pasting is said at once, not by a recap that fails: FRAME-44)
          odd={!s.anthropicKey.trim() || s.anthropicKey.trim().startsWith('sk-ant-') ? undefined : 'That doesn’t look like an Anthropic key. Theirs start with sk-ant-.'}
          help={
            <>
              Separate from a Claude subscription: create one at{' '}
              <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">
                console.anthropic.com
              </a>{' '}
              and add a little prepaid credit. A three-hour session’s recap costs roughly 20 to 50 US cents. Without a key you can still use “Open in Claude” or “Open in ChatGPT”, free with your own account there.
            </>
          }
        />
        <KeyField
          label="AssemblyAI API key (for cloud transcription)"
          value={s.assemblyKey}
          onChange={(v) => setAiSettings({ assemblyKey: v, assemblyBy: user?.id ?? '' })}
          stops="cloud transcription stops (on-device transcription still works)"
          placeholder="Paste your key"
          help={
            <>
              Faster than on-device and tells speakers apart. Get a key at{' '}
              <a href="https://www.assemblyai.com/dashboard/signup" target="_blank" rel="noreferrer">
                assemblyai.com
              </a>
              . Recordings you send are processed by AssemblyAI, and each transcript is deleted from AssemblyAI once it’s saved here.
            </>
          }
        />
        <label className="check">
          <input
            type="checkbox"
            checked={s.keysInAccount}
            disabled={!user || account.status === 'loading' || account.status === 'saving'}
            onChange={async (e) => {
              const on = e.target.checked
              if (
                on ||
                (await sure({
                  title: 'Take your keys out of your account?',
                  note: 'They are deleted from your account. This device keeps its copy; other devices keep theirs too until you remove them there.',
                  confirm: 'Take them out',
                  danger: true,
                }))
              )
                saveKeysToAccount(on)
            }}
          />
          <span>
            Save my keys to my account <Help topic="keysInAccount" />
            <br />
            <span className="muted small">
              {!user
                ? 'Sign in (World settings › Account) to use this.'
                : account.status === 'error'
                  ? account.error
                  : account.status === 'saving'
                    ? 'Saving…'
                    : account.status === 'saved' && s.keysInAccount
                      ? 'Saved. Any device you sign in on gets them, and signing out takes them off that device again (putting back any keys it had of its own).'
                      : 'No other user can read them, and they never go into worlds, backups or anything players see. They’re stored as plain text in the app’s database, which only the person who runs the app looks after, so set a spending limit with Anthropic.'}
            </span>
          </span>
        </label>
        <label className="check">
          <input type="checkbox" checked={s.keepAtAssembly} onChange={(e) => setAiSettings({ keepAtAssembly: e.target.checked })} />
          <span>
            Keep a copy at AssemblyAI <Help topic="keepAtAssembly" />
          </span>
        </label>
        <label>
          On-device speech model
          <select value={s.deviceModel} onChange={(e) => setAiSettings({ deviceModel: e.target.value as 'base' | 'small' })}>
            {Object.entries(DEVICE_MODELS).map(([k, m]) => (
              <option key={k} value={k}>
                {m.label}
              </option>
            ))}
          </select>
          <span className="muted small">Downloaded once the first time you transcribe on this device, then works offline.</span>
        </label>
        <label>
          Language spoken at the table
          <select value={s.language} onChange={(e) => setAiSettings({ language: e.target.value as 'en' | 'auto' })}>
            <option value="en">English</option>
            <option value="auto">Something else (detect it)</option>
          </select>
        </label>
        <VoiceSettings />
      </div>
      <AgreedSettings />
    </section>
  )
}

function KeyField({
  label,
  value,
  onChange,
  stops,
  placeholder,
  odd,
  help,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  /** What stops working without it, for the note that offers Undo. */
  stops: string
  placeholder: string
  /** What is wrong with the key as it stands, if it doesn't look like one. It is kept all the same. */
  odd?: string
  help: React.ReactNode
}) {
  const [show, setShow] = useState(false)
  // The box by its name alone, with the paragraph under it as its description, not all of it as the name (A11Y-19).
  const about = useId()
  return (
    <label>
      {label}
      <div className="row">
        <input
          type={show ? 'text' : 'password'}
          aria-label={label}
          aria-describedby={about}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
        />
        <button type="button" className="ghost small" onClick={() => setShow(!show)} aria-label={`${show ? 'Hide' : 'Show'} the ${label.replace(/ \(.*$/, '')}`}>
          {show ? 'Hide' : 'Show'}
        </button>
        {value && (
          <button
            type="button"
            className="ghost small"
            onClick={() => {
              const was = value
              onChange('')
              toast(`Key removed from this device: ${stops}.`, () => onChange(was))
            }}
          >
            Remove
          </button>
        )}
      </div>
      {odd && (
        <span className="error" role="alert">
          {odd}
        </span>
      )}
      <span className="muted small" id={about}>{help}</span>
    </label>
  )
}
