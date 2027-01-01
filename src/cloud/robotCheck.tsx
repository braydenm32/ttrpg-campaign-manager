import { useEffect, useRef, useState } from 'react'
import { LOOKS } from '../looks'

/**
 * The check against robots in the sign-in box (Cloudflare Turnstile, which Supabase asks for when its own
 * switch is on; LAUNCH-12). Off until a site key is written in index.html (`turnstile-site-key`): with
 * none, nothing is fetched and nothing shows. The key is public; its secret half lives in Supabase only.
 * docs/ACCOUNT_SETUP.md, section 8, has the steps and the order they must be done in.
 *
 * It never stops anyone by itself: if it can't load (an ad blocker, an app it doesn't know), the sign-in
 * goes without it and the server decides, with plain words from cloudErrorMessage when it says no.
 */

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
/** How long a press of Sign in waits for an answer, which may be waiting for a tick from the person. */
const WAIT = 30_000

interface Turnstile {
  render: (el: HTMLElement, options: Record<string, unknown>) => string
  reset: (id: string) => void
  remove: (id: string) => void
}
const turnstile = () => (window as unknown as { turnstile?: Turnstile }).turnstile

const siteKey = () => document.querySelector<HTMLMetaElement>('meta[name="turnstile-site-key"]')?.content.trim() ?? ''

let loading: Promise<void> | undefined
const load = () =>
  (loading ??= new Promise<void>((done, fail) => {
    const s = document.createElement('script')
    s.src = SCRIPT
    s.onload = () => done()
    s.onerror = () => {
      // Tried again the next time the box is opened.
      loading = undefined
      s.remove()
      fail(new Error('The robot check could not load'))
    }
    document.head.append(s)
  }))

/**
 * For a form that signs in: `ref` goes on an empty box where the check shows, `answer()` gives its one-use
 * answer (undefined without a check), and `again()` asks for a fresh one after a try. `on` while the form shows.
 */
export function useRobotCheck(on: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  const state = useRef<{ id?: string; token?: string; failed?: boolean; used?: boolean; waiting?: () => void }>({})
  const [key] = useState(siteKey)
  useEffect(() => {
    if (!on || !key) return
    let live = true
    const now = (state.current = {} as typeof state.current)
    const heard = (token?: string, failed = false) => {
      now.token = token
      now.failed = failed
      // Nothing to show: no empty gap in the form.
      if (ref.current) ref.current.hidden = failed && !now.id
      if (token || failed) now.waiting?.()
    }
    load()
      .then(() => {
        const box = ref.current
        const check = turnstile()
        if (!live || !box || !check) return heard(undefined, true)
        const look = LOOKS.find((l) => l.id === document.documentElement.dataset.theme)
        now.id = check.render(box, {
          sitekey: key,
          theme: !look ? 'auto' : look.light ? 'light' : 'dark',
          size: 'flexible',
          callback: (token: string) => heard(token),
          'expired-callback': () => heard(),
          'error-callback': () => heard(undefined, true),
          'unsupported-callback': () => heard(undefined, true),
        })
      })
      .catch(() => heard(undefined, true))
    return () => {
      live = false
      if (now.id) turnstile()?.remove(now.id)
      now.id = undefined
      now.waiting?.()
    }
  }, [on, key])

  return {
    ref,
    shown: !!key,
    async answer() {
      const now = state.current
      if (!key || now.failed) return undefined
      if (!now.token)
        await new Promise<void>((done) => {
          const late = setTimeout(done, WAIT)
          now.waiting = () => {
            clearTimeout(late)
            done()
          }
        })
      now.used = true
      return now.token
    },
    again() {
      const now = state.current
      if (!now.used || !now.id) return
      now.token = undefined
      now.used = now.failed = false
      turnstile()?.reset(now.id)
    },
  }
}
