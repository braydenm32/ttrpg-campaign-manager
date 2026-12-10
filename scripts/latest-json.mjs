// Writes latest.json into a release once every desktop app is in it (.github/workflows/desktop.yml).
// Installed desktop apps read it from the Latest release (plugins.updater.endpoints in
// src-tauri/tauri.conf.json) to learn there's a newer version, where it is and its signature.
//   GH_TOKEN=… GITHUB_REPOSITORY=owner/repo RELEASE_ID=123 node scripts/latest-json.mjs <version>
// Written here, once, rather than by each build as it finishes: three builds rewriting one file at
// the same time can lose one computer's entry.

const version = process.argv[2]
const { GH_TOKEN: token, GITHUB_REPOSITORY: repo, RELEASE_ID: id } = process.env
if (!version || !token || !repo || !id) {
  console.error('Needs <version>, GH_TOKEN, GITHUB_REPOSITORY and RELEASE_ID.')
  process.exit(1)
}

const headers = { Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' }
async function api(path, init = {}) {
  const res = await fetch(path.startsWith('https:') ? path : `https://api.github.com/${path}`, { ...init, headers: { ...headers, Accept: 'application/vnd.github+json', ...init.headers } })
  if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${path}: ${res.status} ${await res.text()}`)
  return res
}

const assets = await (await api(`repos/${repo}/releases/${id}/assets?per_page=100`)).json()
const byName = new Map(assets.map((a) => [a.name, a]))
/** The first file (with its signature beside it) whose name passes the test. */
const pick = (test) => assets.find((a) => !a.name.endsWith('.sig') && test(a.name) && byName.has(`${a.name}.sig`))
async function entry(file) {
  // The signature's own text: GitHub sends the file itself for this Accept.
  const sig = await api(`repos/${repo}/releases/assets/${byName.get(`${file.name}.sig`).id}`, { headers: { Accept: 'application/octet-stream' } })
  return { signature: (await sig.text()).trim(), url: `https://github.com/${repo}/releases/download/v${version}/${encodeURIComponent(file.name)}` }
}

const platforms = {}
// One Mac app for both kinds of Mac.
const mac = pick((n) => n.endsWith('.app.tar.gz'))
if (mac) platforms['darwin-aarch64'] = platforms['darwin-x86_64'] = await entry(mac)
const linux = pick((n) => n.endsWith('.AppImage'))
if (linux) platforms['linux-x86_64'] = await entry(linux)
// The ordinary installer, which updates without asking for an administrator.
const windows = pick((n) => /-setup\.exe$/i.test(n)) ?? pick((n) => n.endsWith('.msi'))
if (windows) platforms['windows-x86_64'] = await entry(windows)

const missing = [!mac && 'macOS', !linux && 'Linux', !windows && 'Windows'].filter(Boolean)
if (missing.length) {
  console.error(
    `No signed update for ${missing.join(', ')} in this release. Without the TAURI_SIGNING_PRIVATE_KEY secrets the builds make no update files (docs/APPS.md). Files: ${assets.map((a) => a.name).join(', ')}`,
  )
  process.exit(1)
}

const latest = { version, notes: `The Warded Atlas ${version}`, pub_date: new Date().toISOString(), platforms }
// A re-run replaces the one already there.
const old = byName.get('latest.json')
if (old) await api(`repos/${repo}/releases/assets/${old.id}`, { method: 'DELETE' })
await api(`https://uploads.github.com/repos/${repo}/releases/${id}/assets?name=latest.json`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(latest, null, 2),
})
console.log(`latest.json: ${Object.keys(platforms).join(', ')}`)
