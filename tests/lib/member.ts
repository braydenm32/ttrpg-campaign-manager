import type { Page } from '@playwright/test'

/**
 * A joined player's app talking to a pretend server, for tests of what a player sends and gets back.
 * Every request to the cloud is answered here, in the test's own tab: `answers` says what a server
 * function gives (a value, or a function of what was asked), and `asked` lists what the app asked for.
 */
export const CLOUD_ID = 'abcdef12-0000-4000-8000-000000000001'
/** The local world a joined player's copy of CLOUD_ID is kept as, and the ending of its pages' ids. */
export const MEMBER_WORLD = `member-${CLOUD_ID}`
export const ME = '00000000-0000-4000-8000-0000000000b2'

type Answer = { status?: number; body?: unknown } | 'offline'

/** `quiet`: no live rooms at all (false when the test brings a pretend realtime server of its own). */
export async function memberServer(page: Page, quiet = true) {
  const sam = { id: ME, aud: 'authenticated', role: 'authenticated', email: 'sam@example.com', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const exp = Math.floor(Date.now() / 1000) + 24 * 3600
  const session = { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: ME, role: 'authenticated', aud: 'authenticated', exp })}.c2ln`, token_type: 'bearer', expires_in: 86400, expires_at: exp, refresh_token: 'refresh', user: sam }
  await page.addInitScript((value) => localStorage.setItem('sb-ysrxumagiiaoihlhofqt-auth-token', value), JSON.stringify(session))
  const asked: { what: string; body: unknown }[] = []
  const answers: Record<string, (body: unknown) => Answer> = {}
  if (quiet) await page.routeWebSocket(/supabase\.co/, (ws) => ws.close())
  await page.route('https://ysrxumagiiaoihlhofqt.supabase.co/**', async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    if (path.startsWith('/auth/v1/user')) return route.fulfill({ json: sam })
    if (path.startsWith('/auth/v1/')) return route.fulfill({ json: session })
    const what = path.startsWith('/rest/v1/rpc/') ? path.slice('/rest/v1/rpc/'.length) : `${req.method()} ${path.replace(/^\/rest\/v1\//, '')}`
    // A picture on its way up is no JSON: only that it was sent is noted.
    let body: unknown = null
    try {
      body = req.postData() ? req.postDataJSON() : null
    } catch {
      body = 'a file'
    }
    asked.push({ what, body })
    const a = answers[what]?.(body)
    if (a === 'offline') return route.abort()
    if (a) return route.fulfill({ status: a.status ?? 200, json: a.body ?? null })
    return route.fulfill({ json: req.method() === 'GET' ? [] : null })
  })
  return { asked, answers }
}

/** What `member_world` sends: a small world with these pages (the server's own ids). `mine` is the character Sam plays. */
export function memberPayload(pages: Record<string, unknown>[], mine?: string, world: Record<string, unknown> = {}) {
  const now = 1_700_000_000_000
  return {
    worldId: CLOUD_ID,
    world: { id: CLOUD_ID, name: 'The Test Marches', description: '', system: 'D&D 5e (2024)', createdAt: now, updatedAt: now, ...world },
    campaigns: [{ id: 'c1', worldId: CLOUD_ID, name: 'Test campaign', system: 'D&D 5e (2024)', description: '', status: 'active', visibility: 'players', createdAt: now }],
    entities: pages.map((p) => ({ worldId: CLOUD_ID, summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [], createdAt: now, updatedAt: now, ...p })),
    maps: [],
    pins: [],
    sessions: [],
    assets: [],
    me: ME,
    members: [{ userId: ME, name: 'Sam', role: 'player' }],
    claims: mine ? [{ entityId: mine, userId: ME, notes: '', approved: true }] : [],
    notes: [],
    availability: [],
    questions: [],
  }
}
