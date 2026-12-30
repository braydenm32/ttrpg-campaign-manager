import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Megaphone, X } from '@phosphor-icons/react'
import { PUBLIC_APP_URL } from './cloud/client'
import { Ico } from './icons'
import { readNotice, type SiteNotice } from './readNotice'
import { inApp } from './saveFile'

/**
 * A notice Brayden can put in front of everyone, in the browser and the apps ("Sync is down. Your work is
 * safe on this device"): one small file on the website, public/notice.json, which the app reads soon after
 * it opens and now and then after (LAUNCH-11). docs/NOTICE.md says how to write one. It is plain words, an
 * optional link and an optional last day; nothing is sent, and nothing in it can run. Closing it hides
 * those words for good on this device; new words show again. Never on the table screens, which players
 * watch. The website stands apart from the cloud, so the notice arrives when the cloud is what is down.
 */

const CLOSED = 'atlas.notice.closed'
const closedHere = () => {
  try {
    return localStorage.getItem(CLOSED)
  } catch {
    return null
  }
}

const FIRST = 4_000
const EVERY = 30 * 60_000

export function SiteNoticeBanner() {
  const [notice, setNotice] = useState<SiteNotice>()
  const { pathname } = useLocation()
  const [closed, setClosed] = useState(closedHere)
  useEffect(() => {
    let live = true
    let looked = 0
    const look = async () => {
      if (!navigator.onLine) return
      looked = Date.now()
      try {
        const res = await fetch(inApp() ? new URL('notice.json', PUBLIC_APP_URL) : `${import.meta.env.BASE_URL}notice.json`, { cache: 'no-store', credentials: 'omit' })
        const raw: unknown = res.ok ? await res.json() : undefined
        if (live) setNotice(readNotice(raw))
      } catch {
        // Offline, or the website can't be reached: whatever was said stays said.
      }
    }
    // The first screen comes first.
    const first = setTimeout(look, FIRST)
    const again = setInterval(look, EVERY)
    const back = () => !document.hidden && looked > 0 && Date.now() - looked > EVERY && void look()
    document.addEventListener('visibilitychange', back)
    return () => {
      live = false
      clearTimeout(first)
      clearInterval(again)
      document.removeEventListener('visibilitychange', back)
    }
  }, [])
  if (!notice || notice.text === closed || /^\/(screen|master)\//.test(pathname)) return null
  return (
    <div className="update-banner site-notice" role="status">
      <span className="site-notice-words">
        <Ico as={Megaphone} /> {notice.text}{' '}
        {notice.link && (
          <a href={notice.link} target="_blank" rel="noreferrer">
            Read more
          </a>
        )}
      </span>
      <button
        type="button"
        className="ghost small icon-only"
        aria-label="Close this notice"
        onClick={() => {
          setClosed(notice.text)
          try {
            localStorage.setItem(CLOSED, notice.text)
          } catch {
            // Storage blocked: it stays closed until the app is opened again.
          }
        }}
      >
        <Ico as={X} />
      </button>
    </div>
  )
}
