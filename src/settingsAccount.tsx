import { useState } from 'react'
import { Link } from 'react-router-dom'
import { AccountModal, AccountPanel, useAuthSession } from './cloud/auth'
import { useAiSettings } from './ai/settings'
import { useAiHidden } from './ai/hidden'
import { Help } from './help'
import { worldPath } from './paths'
import { ReportButton, SUPPORT } from './report'
import { appVersion } from './version'

/**
 * World settings › Account: the account box (src/cloud/auth.tsx) laid out on the page: who is signed
 * in, the cloud space used, signing out and Delete my account; signed out, the way to sign in.
 */
export function AccountSettings({ worldId }: { worldId: string }) {
  const { user, loading } = useAuthSession()
  const ai = useAiSettings()
  const noAi = useAiHidden()
  const [signingIn, setSigningIn] = useState(false)
  if (loading) return <p className="muted">Loading…</p>
  return (
    <section id="settings-account">
      {user ? (
        <>
          <AccountPanel user={user} onDone={() => {}} />
          {!noAi && (
            <p className="muted small">
              AI keys: {ai.keysInAccount ? 'saved to your account, so every device you sign in on gets them' : 'kept on this device only'}.{' '}
              <Link to={`${worldPath(worldId)}/settings?tab=device&at=ai-keys`}>Change in This device › AI tools</Link> <Help topic="keysInAccount" />
            </p>
          )}
        </>
      ) : (
        <>
          <p>You’re not signed in. An account lets you sync worlds between devices, invite players and join worlds you play in. It’s free.</p>
          <button className="primary" onClick={() => setSigningIn(true)}>
            Sign in or create an account
          </button>
        </>
      )}
      {signingIn && <AccountModal onClose={() => setSigningIn(false)} />}
    </section>
  )
}

/** World settings › About: the app, and its privacy policy, terms and guide. */
export function AboutSettings({ worldId }: { worldId: string }) {
  const base = import.meta.env.BASE_URL
  return (
    <section id="settings-about" className="settings-about">
      <p>
        <strong>The Warded Atlas</strong> keeps your worlds on this device first, and in the cloud only when you switch sync on.
      </p>
      <p className="muted small">Version: {appVersion()}</p>
      <h3 id="settings-report">
        Something not working? <Help topic="report" />
      </h3>
      <p className="row wrap">
        <ReportButton className="" about={{ kind: 'problem' }}>
          Report a problem
        </ReportButton>
        <span className="muted small write-to">
          or write to <a href={`mailto:${SUPPORT}`}>{SUPPORT}</a>
        </span>
      </p>
      <ul className="settings-about-links">
        <li>
          <Link to={`${worldPath(worldId)}?start=1`}>Getting started</Link> <span className="muted small">· the first steps for a world, on the Desk</span>
        </li>
        <li>
          <a href={`${base}support.html`} target="_blank" rel="noreferrer">
            Support
          </a>{' '}
          <span className="muted small">· common questions, and how to reach us</span>
        </li>
        <li>
          <a href={`${base}accessibility.html`} target="_blank" rel="noreferrer">
            Accessibility
          </a>{' '}
          <span className="muted small">· what works by keyboard, screen reader and bigger words, and what doesn’t yet</span>
        </li>
        <li>
          <a href={`${base}privacy.html`} target="_blank" rel="noreferrer">
            Privacy policy
          </a>
        </li>
        <li>
          <a href={`${base}terms.html`} target="_blank" rel="noreferrer">
            Terms of service
          </a>
        </li>
        <li>
          <a href={`${base}licences.html`} target="_blank" rel="noreferrer">
            Licences
          </a>{' '}
          <span className="muted small">· the free code, fonts and game rules the app is made with</span>
        </li>
        <li>
          <a href={`${base}data-deletion.html`} target="_blank" rel="noreferrer">
            Delete your data
          </a>
        </li>
      </ul>
    </section>
  )
}
