import type { World } from './db'
import { supabase } from './cloud/client'
import { hashRouting } from './paths'
import { inApp } from './saveFile'
import { deviceOf, screenOf, type Report } from './reportWords'

/**
 * What a report holds and how it travels (src/reportForm.tsx draws the form). It goes to the server's
 * send_report (supabase/migrations/20261230000000_reports.sql), which keeps it where only the owner of
 * the project can read it; when that can't be (signed out, offline, or a server without it yet) it is
 * written out as an email the person reads and sends themselves. Kept small on purpose: what it is
 * about, where, the person's own words, the app's version, and for a fault the kind of screen and
 * device. Never a page's text, never the names in an address.
 */

/** The world a report is about, as the server knows it: its cloud id, or for a wiki reader the link they hold. */
export function worldRef(world: World | undefined): Pick<Report, 'world' | 'token' | 'worldName'> {
  if (!world) return {}
  const s = world.shared
  return { ...(s?.token ? { token: s.token } : { world: s?.memberOf ?? world.id }), worldName: world.name }
}

/** A page's id as the GM's own copy has it (a player's copy adds an ending to every id). */
export const pageRef = (world: World | undefined, id: string) => (world?.shared ? id.replace(/@[\w-]+$/, '') : id)

export function screenNow() {
  const [path, search] = hashRouting ? location.hash.replace(/^#/, '').split('?') : [location.pathname, location.search]
  return screenOf(path || '/', search)
}

export const deviceNow = () => deviceOf(navigator.userAgent, window.innerWidth, window.innerHeight, navigator.maxTouchPoints > 0, inApp())

/** How sending went: in, or by email instead and why. */
export type Sent = 'sent' | 'limit' | 'signed-out' | 'offline' | 'not-now'

/** Set once the server has said it has no place for reports, so the next one goes straight to the email. */
let noPlace = false

export async function sendReport(r: Report): Promise<Sent> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return 'offline'
  if (noPlace) return 'not-now'
  try {
    const { data: auth } = await supabase.auth.getSession()
    if (!auth.session) return 'signed-out'
    const { data, error } = await supabase.rpc('send_report', { report: r }).abortSignal(AbortSignal.timeout(15_000))
    if (error?.code === 'PGRST202') noPlace = true
    const said = data as { ok?: boolean; why?: string } | null
    if (!error && said?.ok === true) return 'sent'
    return said?.why === 'limit' ? 'limit' : said?.why === 'signed-out' ? 'signed-out' : 'not-now'
  } catch {
    return 'not-now'
  }
}
