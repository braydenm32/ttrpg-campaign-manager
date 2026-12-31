/**
 * The Licences page (licences.html), made with every build (vite.config.ts): the free code the app is
 * built from, each package with its version, its licence and the notice the licence asks to travel with
 * it; the fonts; and the notices of the game rules that come with the app (LAUNCH-13, CODE-5).
 *
 * What is listed is what is really in the built files: the bundler says which packages' code it put in
 * (the app and its workers), and three things it can't see are added by hand below. A plain page of its
 * own, linked from the Terms and World settings › About, so it weighs nothing until someone opens it.
 * A package with no licence of its own named stops the build: look at it before it ships.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { marked } from 'marked'
import type { Plugin } from 'vite'
import { SRD_CREDIT } from '../src/lookup/srdNotices.ts'

const ROOT = join(import.meta.dirname, '..')
const MODULES = join(ROOT, 'node_modules')

/** In the app without the bundler saying so: the offline helper (sw.js is made by Workbox after the bundle), and what transformers.js already carries inside its own file. */
const ALSO = ['workbox-core', 'workbox-precaching', 'workbox-routing', 'workbox-strategies', 'workbox-expiration', 'idb', '@huggingface/jinja', '@huggingface/tokenizers', 'onnxruntime-common', 'onnxruntime-web']

/** Whose notice it is, for a package whose own licence file was left out and whose author line isn't the owner. */
const OWNER: Record<string, string> = { 'onnxruntime-common': 'Microsoft Corporation', 'onnxruntime-web': 'Microsoft Corporation' }

export interface PackageNotice {
  name: string
  version: string
  licence: string
  /** Where its source is. */
  source: string
  /** Its own licence file (and NOTICE file), word for word. */
  text: string
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** The package a built file's part came from: the last node_modules folder in its path. */
export function packageOf(id: string): string | undefined {
  const path = id.replaceAll('\\', '/').replace(/^\0+/, '')
  const at = path.lastIndexOf('/node_modules/')
  if (at < 0) return undefined
  const [a, b] = path.slice(at + '/node_modules/'.length).split('/')
  return a.startsWith('@') ? `${a}/${b}` : a
}

/** The plain MIT words, for a package that names the licence and forgot the file. */
const mit = (who: string) => `MIT License

Copyright (c) ${who}

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`

/** One package's notice, read from node_modules. Throws, naming it, when it doesn't say what its licence is. */
export function readPackage(name: string): PackageNotice {
  const dir = join(MODULES, name)
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
    version?: string
    license?: string | { type?: string }
    licenses?: { type?: string }[]
    author?: string | { name?: string }
    homepage?: string
    repository?: string | { url?: string }
  }
  const licence = (typeof pkg.license === 'string' ? pkg.license : pkg.license?.type) ?? pkg.licenses?.map((l) => l.type).join(' or ') ?? ''
  const files = readdirSync(dir).filter((f) => /^(licen[cs]e|copying|notice)/i.test(f) && !/\.(js|ts|json)$/i.test(f)).sort()
  let text = files.map((f) => readFileSync(join(dir, f), 'utf8').replace(/\r\n/g, '\n').trim()).join('\n\n')
  if (!licence && !text) throw new Error(`Licences page: ${name} doesn’t say what its licence is. Look it up before it ships (scripts/licences.ts).`)
  const who = OWNER[name] || (typeof pkg.author === 'string' ? pkg.author.replace(/\s*[<(].*$/, '') : pkg.author?.name) || `the ${name} authors`
  if (!text && licence === 'MIT') text = mit(who)
  if (!text) text = `${name} is under the ${licence} licence. Copyright ${who}.`
  const repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url
  const source = (repo ?? pkg.homepage ?? '')
    .replace(/^git\+/, '')
    .replace(/^git:\/\//, 'https://')
    .replace(/^ssh:\/\/git@|^git@([^:]+):/, (_, host) => `https://${host ? `${host}/` : ''}`)
    .replace(/\.git$/, '')
  return {
    name,
    version: pkg.version ?? '',
    licence: /^SEE LICENSE/i.test(licence) || !licence ? 'Its own licence, below' : licence,
    source: /^https?:\/\//.test(source) ? source : /^[\w.-]+\/[\w.-]+$/.test(source) ? `https://github.com/${source}` : `https://www.npmjs.com/package/${name}`,
    text,
  }
}

/** A section of docs/RULES-LICENSES.md (the notices' one home), by its heading, as HTML. */
function rulesSection(heading: string) {
  // Git on Windows checks files out with \r\n line ends, which would hide the headings.
  const all = readFileSync(join(ROOT, 'docs/RULES-LICENSES.md'), 'utf8').replace(/\r\n/g, '\n')
  const at = all.indexOf(`\n## ${heading}\n`)
  if (at < 0) throw new Error(`Licences page: “${heading}” is gone from docs/RULES-LICENSES.md (scripts/licences.ts puts it on the page).`)
  const rest = all.slice(at + heading.length + 5)
  const end = rest.indexOf('\n## ')
  return marked.parse(end < 0 ? rest : rest.slice(0, end), { async: false })
}

/** The Open Game License and its copyright notice, which must travel with the first editions' rules: no file, no build. */
function openGameLicense() {
  const file = join(ROOT, 'public/rules/OGL.txt')
  const text = existsSync(file) ? readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : ''
  if (!/^10\. Copy of this License/m.test(text) || !/^15\. COPYRIGHT NOTICE$/m.test(text)) throw new Error('Licences page: public/rules/OGL.txt is gone or isn’t whole. The Pathfinder 1e and Starfinder 1e rules can’t ship without it (scripts/build-ogl.mjs).')
  return `<details><summary>The Open Game License 1.0a and its copyright notice, in full</summary><pre>${esc(text)}</pre></details>`
}

const linked = (s: string) => esc(s).replace(/https:\/\/[^\s<]+[^\s<.,)]/g, (u) => `<a href="${u}">${u}</a>`)

function fonts() {
  const dir = join(ROOT, 'public/fonts')
  // (the looks' own faces are in a folder of their own)
  return [...readdirSync(dir), ...readdirSync(join(dir, 'looks')).map((f) => `looks/${f}`)]
    .filter((f) => /(^|\/)OFL-.*\.txt$/.test(f))
    .sort((a, b) => a.replace('looks/', '').localeCompare(b.replace('looks/', '')))
    .map((f) => ({ file: f, name: f.replace(/^(looks\/)?OFL-|\.txt$/g, '').replaceAll('-', ' ') }))
}

export function licencesPage(names: Iterable<string>): string {
  const list = [...new Set([...names, ...ALSO.filter((n) => existsSync(join(MODULES, n)))])].sort((a, b) => a.replace('@', '').localeCompare(b.replace('@', ''))).map(readPackage)
  // The same words word for word are printed once, under everyone they belong to.
  const texts = new Map<string, PackageNotice[]>()
  for (const p of list) texts.set(p.text, [...(texts.get(p.text) ?? []), p])
  const id = (name: string) => `p-${name.replace(/[^\w-]+/g, '-')}`
  const css = readFileSync(join(ROOT, 'public/terms.html'), 'utf8').match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? ''
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Licences · The Warded Atlas</title>
<link rel="icon" href="favicon.svg">
<style>${css}
  nav a { display: inline-block; padding: 12px 0; }
  h3 { font-size: 16px; margin: 20px 0 4px; }
  article { overflow-wrap: anywhere; }
  .packages { list-style: none; padding: 0; margin: 12px 0; }
  .packages li { padding: 6px 0; border-top: 1px solid var(--line); }
  details { border-top: 1px solid var(--line); }
  summary { cursor: pointer; padding: 12px 0; line-height: 1.4; }
  pre { white-space: pre-wrap; overflow-wrap: anywhere; font: 14px/1.5 Georgia, 'Times New Roman', serif; margin: 0 0 16px; }
</style>
</head>
<body>
<main>
  <header><img src="icon-512.png" alt=""><a href="./">The Warded Atlas</a></header>
  <article>
    <h1>Licences</h1>
    <p>The Warded Atlas is built with other people’s free work: code, fonts and open game rules. This page names all of it, with the notice each licence asks us to pass on. It is made again with every version of the app.</p>
    <p>Names of other games and worlds belong to their owners. The Warded Atlas isn’t made or endorsed by them.</p>

    <h2 id="rules">Game rules</h2>
    <h3>Dungeons &amp; Dragons (SRD 5.1 and 5.2)</h3>
    ${Object.values(SRD_CREDIT)
      .map((c) => `<p>${linked(c)}</p>`)
      .join('\n    ')}
    <h3>Vael Ardith’s five characters (SRD 5.2.1)</h3>
    ${rulesSection('Vael Ardith’s five characters (SRD 5.2.1)')}
    <h3>Pathfinder and Starfinder (ORC)</h3>
    ${rulesSection('Pathfinder and Starfinder (ORC)')}
    <h3>Pathfinder 1e and Starfinder 1e (Open Game License)</h3>
    ${rulesSection('Pathfinder 1e and Starfinder 1e (Open Game License)')}
    ${openGameLicense()}
    <h3>Blades in the Dark (CC BY 3.0)</h3>
    ${rulesSection('Blades in the Dark (CC BY 3.0)')}
    <h3>Daggerheart (DPCGL)</h3>
    ${rulesSection('Daggerheart (DPCGL)')}

    <h2 id="fonts">Fonts</h2>
    <p>All under the SIL Open Font License 1.1.</p>
    <ul>
      ${fonts()
        .map((f) => `<li><a href="fonts/${f.file}">${esc(f.name)}</a></li>`)
        .join('\n      ')}
    </ul>

    <h2 id="code">Code</h2>
    <p>${list.length} packages. Each name leads to where its source is; its licence is printed under “The licences in full”.</p>
    <ul class="packages">
      ${list.map((p) => `<li id="${id(p.name)}"><a href="${esc(p.source)}">${esc(p.name)}</a> ${esc(p.version)} <span class="muted">· ${esc(p.licence)}</span></li>`).join('\n      ')}
    </ul>

    <h2 id="full">The licences in full</h2>
    ${[...texts]
      .map(([text, ps]) => `<details><summary>${ps.map((p) => esc(p.name)).join(', ')} <span class="muted">· ${esc(ps[0].licence)}</span></summary><pre>${esc(text)}</pre></details>`)
      .join('\n    ')}
  </article>
  <nav><a href="./">Open the app</a><a href="privacy.html">Privacy policy</a><a href="terms.html">Terms of service</a><a href="support.html">Support</a><a href="data-deletion.html">Delete your data</a></nav>
</main>
</body>
</html>
`
}

/** Watches what goes into the built files, and writes licences.html beside them. `worker` is the half that watches the workers, which are built by themselves. */
export function licences(): { app: Plugin; worker: () => Plugin } {
  const used = new Set<string>()
  const note = (bundle: Record<string, { type: string; modules?: Record<string, { renderedLength: number }> }>) => {
    for (const file of Object.values(bundle))
      for (const [id, m] of Object.entries(file.modules ?? {})) {
        const name = m.renderedLength > 0 ? packageOf(id) : undefined
        if (name) used.add(name)
      }
  }
  return {
    app: {
      name: 'licences-page',
      generateBundle(_, bundle) {
        note(bundle as never)
        this.emitFile({ type: 'asset', fileName: 'licences.html', source: licencesPage(used) })
      },
      // Under `npm run dev` nothing is bundled, so there is nothing to list yet.
      configureServer(server) {
        server.middlewares.use('/licences.html', (_req, res) => {
          res.setHeader('content-type', 'text/html; charset=utf-8')
          res.end(licencesPage([]))
        })
      },
    },
    worker: () => ({ name: 'licences-of-workers', generateBundle: (_, bundle) => note(bundle as never) }),
  }
}
