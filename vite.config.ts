import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Connect, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { MAPS } from './src/example/maps/index.ts'
import { MERIDEW_MAPS } from './src/example/meridew/maps/index.ts'
import { licences } from './scripts/licences.ts'
import { describeProblems, parseExampleFiles } from './src/example/parse.ts'

/**
 * Checks the example worlds' Markdown files (worlds/vael-ardith, worlds/meridew) before every build,
 * so a mistake stops the build, and the live site keeps its last good version, instead of breaking
 * an example. While running the app locally (npm run dev) it prints the same report each time a
 * file is saved.
 */
function checkExampleWorld(): Plugin {
  const worlds = [
    { folder: 'worlds/vael-ardith', maps: MAPS },
    { folder: 'worlds/meridew', maps: MERIDEW_MAPS },
    // The starter kits (src/kit/) have no maps.
    { folder: 'worlds/kit-town', maps: [] },
    { folder: 'worlds/kit-dungeon', maps: [] },
    { folder: 'worlds/kit-ship', maps: [] },
  ]
  const check = () => {
    const found = worlds.map(({ folder, maps }) => {
      const root = join(import.meta.dirname, folder)
      const files = Object.fromEntries(
        readdirSync(root, { recursive: true })
          .map((p) => String(p).replaceAll('\\', '/'))
          .filter((p) => p.endsWith('.md'))
          .map((p) => [p, readFileSync(join(root, p), 'utf8')]),
      )
      const { problems } = parseExampleFiles(files, maps)
      return { problems, report: describeProblems(problems, `${folder}/`) }
    })
    return { problems: found.flatMap((f) => f.problems), report: found.map((f) => f.report).filter(Boolean).join('\n') }
  }
  return {
    name: 'check-example-world',
    buildStart() {
      const { problems, report } = check()
      if (problems.some((p) => p.level === 'error')) this.error(`The example worlds have mistakes to fix:\n${report}`)
      if (problems.length) this.warn(`The example worlds have warnings worth a look:\n${report}`)
    },
    configureServer(server) {
      const show = () => {
        const { problems, report } = check()
        server.config.logger.info(problems.length ? `\nExample worlds:\n${report}\n` : 'Example worlds: ✓ all good', { timestamp: true })
      }
      server.watcher.on('change', (file) => {
        if (worlds.some(({ folder }) => file.replaceAll('\\', '/').includes(`/${folder}/`))) show()
      })
    },
  }
}

/** The notice for everyone is written by hand on GitHub (docs/NOTICE.md): a slip in it stops the build, so it is seen there instead of showing nobody anything. */
function checkNotice(): Plugin {
  return {
    name: 'check-notice',
    buildStart() {
      const how = 'Copy one of the examples in docs/NOTICE.md and change only the words between the quotes.'
      let n: Record<string, unknown>
      try {
        n = JSON.parse(readFileSync(join(import.meta.dirname, 'public/notice.json'), 'utf8'))
      } catch (err) {
        return this.error(`public/notice.json can’t be read (${(err as Error).message}). ${how}`)
      }
      if (typeof n.text !== 'string' || n.text.length > 300) this.error(`public/notice.json: "text" must be words between quotes, 300 letters at most. ${how}`)
      if (n.link && !/^https:\/\/\S+$/.test(String(n.link))) this.error(`public/notice.json: "link" must be empty or start with https://. ${how}`)
      if (n.until && !/^\d{4}-\d\d-\d\d$/.test(String(n.until))) this.error(`public/notice.json: "until" must be empty or a day like 2027-01-31. ${how}`)
    },
  }
}

/** The path of an address asked for, without its ?… */
const pathOf = (url = '/') => url.split(/[?#]/)[0]
/** Whether a rule of public/_headers or public/_redirects ("/w/*", "/notice.json") is about this path. */
const ruleFits = (rule: string, path: string) => (rule.endsWith('*') ? path.startsWith(rule.slice(0, -1)) : rule === path)

/**
 * "Not found", as Cloudflare Pages answers it (LAUNCH-15). The build makes 404.html out of the app's own
 * first page: with that file there, Cloudflare answers 404 for an address that is neither a file nor a
 * screen named in public/_redirects, instead of the front page as if all were well. A person still gets
 * the app's own first page, never a bare error. `vite preview` (and so the browser tests) answers
 * by the same rules, read from the same files.
 */
function notFoundPage(): Plugin {
  let dist = join(import.meta.dirname, 'dist')
  return {
    name: 'not-found-page',
    enforce: 'post',
    configResolved: (config) => void (dist = join(config.root, config.build.outDir)),
    writeBundle() {
      const page = readFileSync(join(dist, 'index.html'), 'utf8')
      writeFileSync(join(dist, '404.html'), page.replace('<head>', '<head>\n    <meta name="robots" content="noindex" />'))
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = decodeURIComponent(pathOf(req.url))
        const screens = readFileSync(join(import.meta.dirname, 'public/_redirects'), 'utf8')
          .split(/\r?\n/)
          .filter((l) => l.startsWith('/'))
          .map((l) => l.split(/\s+/)[0])
        const isFile = (p: string) => join(dist, p).startsWith(dist) && existsSync(join(dist, p)) && statSync(join(dist, p)).isFile()
        if (path === '/' || screens.some((rule) => ruleFits(rule, path)) || isFile(path)) return next()
        // /support is support.html, as on the website.
        if (isFile(`${path}.html`)) {
          req.url = `${path}.html`
          return next()
        }
        res.statusCode = 404
        res.setHeader('content-type', 'text/html; charset=utf-8')
        res.end(readFileSync(join(dist, '404.html')))
      })
    },
  }
}

/**
 * The security headers in public/_headers, which Cloudflare Pages sends with every file of the live
 * site, are sent by `npm run dev` and `vite preview` too. So the app, and the browser tests, run
 * under the same Content-Security-Policy as wardedatlas.com, and anything it would block shows up
 * here first. Under the desktop app (`npm run desktop`) the dev server sends the desktop app's
 * policy (src-tauri/tauri.conf.json) instead. The dev server adds one thing: a nonce, so the small
 * script it puts in the page for instant reloads may run (the built app has no scripts in its pages).
 */
function securityHeaders(): Plugin {
  const headers = (path: string, devNonce?: string) => {
    const out: [string, string][] = []
    let rule = ''
    for (const line of readFileSync(join(import.meta.dirname, 'public/_headers'), 'utf8').split(/\r?\n/)) {
      if (!line.trim() || line.trim().startsWith('#')) continue
      if (!/^\s/.test(line)) rule = line.trim()
      else if (ruleFits(rule, path)) out.push([line.slice(0, line.indexOf(':')).trim(), line.slice(line.indexOf(':') + 1).trim()])
    }
    if (process.env.TAURI_ENV_PLATFORM) {
      const csp = JSON.parse(readFileSync(join(import.meta.dirname, 'src-tauri/tauri.conf.json'), 'utf8')).app.security.csp as Record<string, string | string[]>
      const policy = Object.entries(csp).map(([name, sources]) => [name, ...[sources].flat()].join(' ')).join('; ')
      for (const h of out) if (h[0] === 'Content-Security-Policy') h[1] = policy
    }
    if (devNonce) for (const h of out) if (h[0] === 'Content-Security-Policy') h[1] = h[1].replace(/script-src [^;]*/, (s) => `${s} 'nonce-${devNonce}'`)
    return out
  }
  const send =
    (devNonce?: string): Connect.NextHandleFunction =>
    (req, res, next) => {
      for (const [name, value] of headers(pathOf(req.url), devNonce)) res.setHeader(name, value)
      next()
    }
  const nonce = randomBytes(16).toString('base64')
  return {
    name: 'security-headers',
    // Vite then marks the dev server's own scripts with the nonce.
    config: (_, { command, isPreview }) => (command === 'serve' && !isPreview ? { html: { cspNonce: nonce } } : undefined),
    configureServer: (server) => void server.middlewares.use(send(nonce)),
    configurePreviewServer: (server) => void server.middlewares.use(send()),
  }
}

/**
 * Each Phosphor icon comes as six drawings (thin, light, regular, bold, fill, duotone) and the app
 * draws only three: regular everywhere, fill for a few that are "on", bold for the editor's B.
 * The other three are cut out of every icon as it is built, which halves what the icons weigh on a
 * first visit. `Ico` (src/icons.tsx) only takes the three kept, so nothing can ask for one that is
 * gone; and if a new version of the icons is packed another way, the build stops instead of
 * shipping empty icons. Not done under `npm run dev`, where the icons are bundled ahead of time.
 */
const ICON_WEIGHTS_CUT = ['thin', 'light', 'duotone']
function trimIconWeights(): Plugin {
  const entry = new RegExp(`  \\[\\n    "(?:${ICON_WEIGHTS_CUT.join('|')})",\\n[\\s\\S]*?\\n  \\],?\\n`, 'g')
  return {
    name: 'trim-icon-weights',
    apply: 'build',
    transform(code, id) {
      if (!/@phosphor-icons[\\/]react[\\/]dist[\\/]defs[\\/][^\\/]+\.es\.js$/.test(id.split('?')[0])) return
      let cut = 0
      const out = code.replace(entry, () => (cut++, ''))
      if (cut !== ICON_WEIGHTS_CUT.length || !out.includes('"regular"') || !out.includes('"fill"') || !out.includes('"bold"'))
        this.error(`The icon in ${id} isn't packed as six weights any more: look at trimIconWeights in vite.config.ts.`)
      return { code: out, map: null }
    },
  }
}

/**
 * Which copy of the app this is, for World settings › About and for a report (src/version.ts): the
 * apps' own number (the release writes it into tauri.conf.json first), and the day and short name of
 * the newest change that is in the app. Only changes to what the app is built from count, so a change
 * to a guide or a test makes no new version for people to reload.
 */
function built() {
  const conf = JSON.parse(readFileSync(join(import.meta.dirname, 'src-tauri/tauri.conf.json'), 'utf8')) as { version?: string }
  let date = new Date().toISOString().slice(0, 10)
  let change = ''
  try {
    const [day, name] = execFileSync('git', ['log', '-1', '--format=%cs %h', '--', 'src', 'public', 'worlds', 'index.html', 'package.json', 'package-lock.json', 'vite.config.ts'], { cwd: import.meta.dirname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split(' ')
    if (day && name) [date, change] = [day, name]
  } catch {
    // Built from a plain folder, with no history: the day it was built.
  }
  return { version: conf.version ?? '', date, change }
}
const licencesPage = licences()

// Addresses like wardedatlas.com/w/eldoria/locations need files loaded from the site's root, so the base is "/".
export default defineConfig({
  build: {
    rolldownOptions: {
      // A part meant to load only when needed ("lazy", or import()) that another file also imports
      // the normal way ends up in the first load anyway. That fails the build, so it can't go unseen.
      onwarn(warning, warn) {
        if (warning.code === 'INEFFECTIVE_DYNAMIC_IMPORT') throw new Error(`Loaded at start after all: ${warning.message}`)
        warn(warning)
      },
    },
  },
  base: '/',
  define: { __BUILT__: JSON.stringify(built()) },
  worker: { plugins: () => [licencesPage.worker()] },
  plugins: [
    react(),
    trimIconWeights(),
    checkExampleWorld(),
    checkNotice(),
    securityHeaders(),
    // licences.html: the packages in this very build, with their notices (scripts/licences.ts).
    licencesPage.app,
    notFoundPage(),
    // The speech engine's own copy of its 26 MB runtime is never loaded: transformers.js fetches the
    // runtime from jsDelivr at run time. Leaving it out keeps every file under Cloudflare Pages' 25 MB limit.
    {
      name: 'drop-unused-onnx-wasm',
      generateBundle(_, bundle) {
        for (const name of Object.keys(bundle)) if (/ort-wasm-simd-threaded.*\.wasm$/.test(name)) delete bundle[name]
      },
    },
    // Makes the web version installable and usable offline. Registered from main.tsx (skipped inside the desktop app).
    VitePWA({
      injectRegister: null,
      // A new version waits for the GM to reload (see src/appUpdate.tsx), so it never interrupts a session.
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'tab.svg', 'apple-touch-icon.png'],
      manifest: {
        id: '/',
        name: 'The Warded Atlas',
        short_name: 'Warded Atlas',
        description: 'GM-focused campaign and world manager for tabletop RPGs',
        start_url: '/',
        scope: '/',
        theme_color: '#16141a',
        background_color: '#16141a',
        display: 'standalone',
        icons: [
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          // Android crops icons to its own shape; this one leaves room for that instead of shrinking into a white circle.
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
        // Long-press the home-screen icon: straight to the world used last (see src/install.tsx).
        shortcuts: [
          { name: 'Common Room', short_name: 'Common Room', description: 'Your table: next session, last time and your character', url: '/?open=room', icons: [{ src: 'icon-512.png', sizes: '512x512', type: 'image/png' }] },
          { name: 'Play: the Lectern', short_name: 'Play', description: 'The GM’s session in hand', url: '/?open=session', icons: [{ src: 'icon-512.png', sizes: '512x512', type: 'image/png' }] },
        ],
        // Chrome's fuller install sheet shows these.
        screenshots: [
          { src: 'screenshot-room-phone.png', sizes: '390x844', type: 'image/png', form_factor: 'narrow', label: 'The Common Room on a player’s phone' },
          { src: 'screenshot-lectern-laptop.png', sizes: '1366x860', type: 'image/png', form_factor: 'wide', label: 'The Lectern on the GM’s laptop' },
        ],
      },
      // The legal pages are their own pages, not routes inside the app, so the offline cache must not swap them for the app.
      // The on-device transcription engine is big and needs the internet for its model anyway, so it isn't kept for offline.
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webp,woff2}'],
        // Pictures only for link previews and the install sheet aren't needed offline. Big parts most
        // people never open (the example world, the rules for Look it up, Claude and recording tools, the
        // PDF maker, the map builder and its art) aren't fetched up front, on a player's mobile data
        // too: each is kept for offline the first time it's used (runtimeCaching below).
        globIgnores: [
          '**/whisper.worker-*.js',
          // "Tell voices apart" needs the internet for its model too, so it isn't kept for offline either (SPEED-5).
          '**/voices.worker-*.js',
          'social.png',
          // Long, and read once if ever: opened from the website (or the app's own files).
          'licences.html',
          // Only ever sent by the website; the kept copy of the first page answers offline.
          '404.html',
          'screenshot-*.png',
          'assets/content-*.js',
          'assets/sdk-*.js',
          'assets/device-*.js',
          'assets/es-*.js',
          'assets/MapBuilder-*.js',
          'assets/art-*.js',
          // The help tips' words: fetched when a world or a tip is first opened, then kept (src/help.tsx, SPEED-10).
          'assets/helpText-*.js',
          // Vael Ardith's painted portraits: fetched once when the example loads, then kept in the world itself.
          'assets/portrait-*.webp',
          // The fonts' letters with bars and hooks (ō, ł, š): fetched the first time a page has one, then kept (below).
          'fonts/*-latin-ext.woff2',
          // A look's own fonts: fetched only on a device that wears that look, then kept (below; docs/notes/looks.md).
          'fonts/looks/**',
        ],
        runtimeCaching: [
          {
            // Their names change with every version, so a kept copy is always the right one.
            urlPattern: /\/assets\/(?:content|sdk|device|es|MapBuilder|art|helpText)-[\w-]+\.js$/,
            handler: 'CacheFirst',
            options: { cacheName: 'later-parts', expiration: { maxEntries: 30, purgeOnQuotaError: true } },
          },
          {
            urlPattern: /\/fonts\/[\w-]+-latin-ext\.woff2$/,
            handler: 'CacheFirst',
            options: { cacheName: 'more-letters', expiration: { maxEntries: 10, purgeOnQuotaError: true } },
          },
          {
            urlPattern: /\/fonts\/looks\/[\w-]+\.woff2$/,
            handler: 'CacheFirst',
            options: { cacheName: 'look-letters', expiration: { maxEntries: 20, purgeOnQuotaError: true } },
          },
          {
            // The rules that come with the app: the kept copy at once, and a fresh one fetched for next time.
            urlPattern: /\/rules\/[\w-]+\.json$/,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'rules', expiration: { maxEntries: 20, purgeOnQuotaError: true } },
          },
        ],
        // Cloudflare sends /licences.html on to /licences, so the short addresses are left alone too.
        navigateFallbackDenylist: [/\.html$/, /^\/(?:privacy|terms|data-deletion|support|accessibility|licences)$/],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
    }),
  ],
  server: { port: 5173, strictPort: true },
})
