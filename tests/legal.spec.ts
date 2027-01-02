import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { PORT } from './lib/server'

/**
 * The legal pages (public/privacy.html, terms.html, data-deletion.html) and accessibility.html: plain pages, not screens of
 * the app. They fit a laptop and a phone in the light and the dark look, every link inside them lands,
 * they say who runs the Warded Atlas and where to write, and the privacy policy names every outside
 * service the security policy lets the app contact, so a new service can't go in without the policy
 * saying so. And nobody's own mail address is in the code or in what is published (WORDS-5).
 */

const PAGES = ['privacy', 'terms', 'data-deletion']
/** The accessibility page (question 25, A11Y-20) is a plain page like them, held to the same reading. */
const PLAIN = [...PAGES, 'accessibility']
/** Other plain pages of the site these link to (tests/site.spec.ts and licences.spec.ts have their own checks). */
const BESIDE = /^(support|licences|accessibility)\.html$/
const text = (file: string) => readFileSync(new URL(`../public/${file}.html`, import.meta.url), 'utf8')

for (const name of PLAIN)
  for (const colorScheme of ['light', 'dark'] as const)
    test(`${name}.html reads well in the ${colorScheme} look`, async ({ page }) => {
      const wrong: string[] = []
      page.on('pageerror', (e) => wrong.push(String(e)))
      page.on('console', (m) => m.type() === 'error' && wrong.push(m.text()))
      await page.emulateMedia({ colorScheme })
      await page.goto(`/${name}.html`)
      await expect(page.locator('h1')).toBeVisible()
      if (PAGES.includes(name)) await expect(page.getByText('The Warded Atlas is run by Brayden Moran, Australia.')).toBeVisible()
      await expect(page.locator('a[href^="mailto:support@wardedatlas.com"]').first()).toBeVisible()
      const found = await page.evaluate(() => {
        // Light of a colour, 0 to 1, for the contrast sum below.
        const light = (c: string) => {
          const [r, g, b] = c.match(/[\d.]+/g)!.map((v) => Number(v) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
          return 0.2126 * r + 0.7152 * g + 0.0722 * b
        }
        const paper = light(getComputedStyle(document.querySelector('article')!).backgroundColor)
        const out: string[] = []
        if (document.documentElement.scrollWidth > document.documentElement.clientWidth) out.push('scrolls sideways')
        for (const el of document.querySelectorAll<HTMLElement>('article *')) {
          const s = getComputedStyle(el)
          const ink = light(s.color)
          const says = `${el.tagName} “${el.textContent!.trim().slice(0, 40)}”`
          if (parseFloat(s.fontSize) < 12) out.push(`${says} is under 12 px`)
          if ((Math.max(ink, paper) + 0.05) / (Math.min(ink, paper) + 0.05) < 4.5) out.push(`${says} is too faint`)
          if (el.scrollWidth > el.clientWidth + 1 && s.display !== 'inline') out.push(`${says} is cut off`)
        }
        if (matchMedia('(pointer: coarse)').matches)
          for (const a of document.querySelectorAll('nav a, header a')) if (a.getBoundingClientRect().height < 44) out.push(`${a.textContent} is under 44 px`)
        return out
      })
      expect(found).toEqual([])
      expect(wrong).toEqual([])
    })

test('every link inside the legal pages lands', async () => {
  for (const name of PLAIN)
    for (const [, href] of text(name).matchAll(/href="([^"]+)"/g)) {
      const m = /^(?:(privacy|terms|data-deletion)\.html)?(?:#(.+))?$/.exec(href)
      if (BESIDE.test(href)) continue
      if (!m) {
        // The front page, the page of licences, the page's own picture, another website, or mail.
        expect(href, name).toMatch(/^(\.\/|\/licences|favicon\.svg|https:\/\/\S+|mailto:support@wardedatlas\.com(\?subject=\S+)?)$/)
        continue
      }
      if (m[2]) expect(text(m[1] ?? name), `${name} → ${href}`).toContain(`id="${m[2]}"`)
    }
})

test('the accessibility page names the switches as the app does, and Support and About lead to it', () => {
  const page = text('accessibility')
  const app = ['easierToUse.tsx', 'looks.ts', 'mapMove.tsx'].map((f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')).join('\n')
  for (const name of ['Text size', 'Keep notes until I close them', 'Single-letter keys at the Lectern', 'High contrast', 'Move']) {
    expect(page).toContain(`<strong>${name}</strong>`)
    expect(app, name).toContain(name)
  }
  expect(page).toContain('What doesn’t work well yet')
  expect(text('support')).toContain('href="accessibility.html"')
  expect(readFileSync(new URL('../src/settingsAccount.tsx', import.meta.url), 'utf8')).toContain('accessibility.html')
})

test('the privacy policy names every outside service the app may contact', async () => {
  /** What each address in the security policy is called on the page. */
  const NAMES: [RegExp, string][] = [
    [/\.supabase\.co$/, 'Supabase'],
    [/^api\.anthropic\.com$/, 'Anthropic'],
    [/^api\.assemblyai\.com$/, 'AssemblyAI'],
    [/(^|\.)(huggingface\.co|hf\.co)$/, 'Hugging Face'],
    [/^cdn\.jsdelivr\.net$/, 'jsDelivr'],
    // (the site itself, which the apps ask for the notice for everyone, and the map pieces: both come from Cloudflare)
    [/^(packs\.)?wardedatlas\.com$|(^|\.)cloudflare\.com$/, 'Cloudflare'],
    [/(^|\.)discord(app)?\.com$/, 'Discord'],
    [/^syrinscape\.com$/, 'Syrinscape'],
    [/(^|\.)dndbeyond\.com$|^media-waterdeep\.cursecdn\.com$/, 'D&amp;D Beyond'],
    [/(^|\.)forge-vtt\.com$/, 'The Forge'],
    [/^pathbuilder2e\.com$/, 'Pathbuilder'],
    [/^dicecloud\.com$/, 'DiceCloud'],
    [/^api\.open5e\.com$/, 'Open5e'],
    [/(^|\.)fandom\.com$/, 'Fandom'],
    [/^pathfinderwiki\.com$/, 'PathfinderWiki'],
    [/^starfinderwiki\.com$/, 'StarfinderWiki'],
    [/^en\.wikipedia\.org$/, 'Wikipedia'],
    [/^fashionhistory\.fitnyc\.edu$/, 'Fashion History Timeline'],
    [/^3d-api\.si\.edu$/, 'Smithsonian'],
    [/(^|\.)metmuseum\.org$/, 'The Metropolitan Museum of Art'],
    [/^(api\.)?github\.com$/, 'GitHub'],
  ]
  const policy = text('privacy')
  const web = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8').match(/^\s+Content-Security-Policy: (.+)$/m)![1]
  const app = readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8')
  const hosts = new Set([...`${web} ${app.slice(app.indexOf('"csp"'), app.indexOf('"bundle"'))}`.matchAll(/(?:https|wss):\/\/([\w.*-]+)/g)].map((m) => m[1].replace(/^\*\./, '')))
  expect(hosts.size).toBeGreaterThan(20)
  for (const host of hosts) {
    const name = NAMES.find(([re]) => re.test(host))?.[1]
    expect(name, `${host} is new: say in public/privacy.html when the app contacts it and what it gets, then add its name here`).toBeTruthy()
    expect(policy, host).toContain(name!)
  }
  // Reached only by a link the person presses, or by our server.
  for (const name of ['Resend', 'Google Calendar', 'OpenAI', 'DuckDuckGo', 'Turnstile']) expect(policy).toContain(name)
})

test('nobody’s own mail address is in the code, the docs or the published files', async () => {
  const own = /[\w.+-]+@(?:gmail|googlemail|outlook|hotmail|live|yahoo|icloud|proton(?:mail)?|me)\.(?:com|me|net|com\.au)\b/i
  const root = new URL('..', import.meta.url).pathname
  const files = ['src', 'public', 'docs', 'old-address', 'dist'].flatMap((dir) => {
    try {
      return readdirSync(join(root, dir), { recursive: true }).map((f) => join(root, dir, String(f)))
    } catch {
      return []
    }
  })
  // The page of licences is left out: a licence is shown word for word, with whatever address its author put in it.
  const read = [...files.filter((f) => !f.endsWith('dist/licences.html')), join(root, 'index.html'), join(root, 'README.md')].filter((f) => /\.(tsx?|jsx?|mjs|css|html|json|md|txt|webmanifest)$|_headers$/.test(f) && statSync(f).isFile())
  expect(read.length).toBeGreaterThan(300)
  // Only the file is named, never the address itself: these results are public.
  expect(read.filter((f) => own.test(readFileSync(f, 'utf8'))).map((f) => f.slice(root.length))).toEqual([])
})

test('the published copy of the legal pages is the one in the code', async ({ request }) => {
  for (const name of PLAIN) {
    const page = await request.get(`http://localhost:${PORT}/${name}.html`)
    expect(page.status()).toBe(200)
    expect(await page.text()).toBe(text(name))
  }
})
