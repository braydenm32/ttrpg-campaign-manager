import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { appRoutes } from './lib/app-routes'

/**
 * What the website answers to an address, before the app draws anything (LAUNCH-15): the rules in
 * public/_redirects and public/_headers, which Cloudflare Pages reads and `vite preview` follows here
 * (vite.config.ts). The app's own addresses answer; a file or an address that isn't there says so
 * (404) while a person still gets the app; search engines get robots.txt and a sitemap, and are kept
 * off shared worlds.
 */

const say = (path: string) => path.replace(/:\w+/g, 'some-name').replace(/\*$/, 'no/such')

test('every kind of address the app has answers, and every one beside the front page has its line in public/_redirects', async ({ request }) => {
  const rules = readFileSync('public/_redirects', 'utf8')
    .split(/\r?\n/)
    .filter((l) => l.startsWith('/'))
    .map((l) => l.split(/\s+/))
  // "/index.html" would send Cloudflare round in circles.
  for (const [from, to, status] of rules) expect([to, status], from).toEqual(['/', '200'])
  const routes = appRoutes().filter((r) => r !== '*' && r !== '/')
  expect(routes.length).toBeGreaterThan(30)
  for (const route of routes) {
    expect(rules.some(([from]) => say(route).startsWith(from.replace('*', ''))), `${route} has no line in public/_redirects: on the website it would answer "not found"`).toBe(true)
    const res = await request.get(say(route))
    expect(res.status(), route).toBe(200)
    expect(await res.text(), route).toContain('<div id="root">')
  }
  expect((await request.get('/')).status()).toBe(200)
})

test('a file or an address that isn’t there answers “not found”, never the front page as if it were there', async ({ request, page }) => {
  for (const path of ['/assets/MapBuilder-gone1234.js', '/nothing/here', '/logo-old.png', '/privacy.htm']) {
    const res = await request.get(path)
    expect(res.status(), path).toBe(404)
    expect(await res.text(), path).toContain('<meta name="robots" content="noindex" />')
  }
  // The short addresses Cloudflare gives the plain pages, and every file the site is made of.
  for (const path of ['/support', '/privacy', ...readdirSync('dist').filter((f) => f.includes('.') && f !== '404.html').map((f) => `/${f}`)]) expect((await request.get(path)).status(), path).toBe(200)
  // A person with a wrong address still gets the app.
  await page.goto('/nothing/here')
  await expect(page.getByRole('button', { name: /New world/ })).toBeVisible()
})

test('search engines are told what to list, and are kept off shared worlds and invites', async ({ request }) => {
  const robots = await request.get('/robots.txt')
  expect(robots.headers()['content-type']).toContain('text/plain')
  expect(await robots.text()).toContain('Sitemap: https://wardedatlas.com/sitemap.xml')
  // Not blocked: a search engine that may not open a page never reads that it should leave it out.
  expect((await robots.text()).split('\n').filter((l) => /^disallow/i.test(l))).toEqual([])
  const map = await (await request.get('/sitemap.xml')).text()
  const listed = [...map.matchAll(/<loc>https:\/\/wardedatlas\.com(\/[^<]*)<\/loc>/g)].map((m) => m[1])
  expect(listed).toContain('/support')
  for (const path of listed) {
    const res = await request.get(path)
    expect(res.status(), path).toBe(200)
    expect(res.headers()['x-robots-tag'], path).toBeUndefined()
  }
  for (const path of ['/shared/abc123', '/shared/abc123?p=x', '/join/abc', '/w/my-world/p/a-page', '/screen/w', '/master/w']) expect((await request.get(path)).headers()['x-robots-tag'], path).toBe('noindex')
})
