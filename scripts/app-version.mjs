// Sets the desktop and phone apps' version for a build (.github/workflows/desktop.yml):
//   node scripts/app-version.mjs <version> <signed: true|false>
// Without the key that signs updates, the build makes no update files (it would stop otherwise),
// so the apps still build to be checked; installed apps just can't update themselves to that one.
import { readFileSync, writeFileSync } from 'node:fs'

const [version, signed] = process.argv.slice(2)
if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) {
  console.error(`Not a version: ${version}`)
  process.exit(1)
}
const file = new URL('../src-tauri/tauri.conf.json', import.meta.url)
const conf = JSON.parse(readFileSync(file, 'utf8'))
conf.version = version
if (signed !== 'true') conf.bundle.createUpdaterArtifacts = false
writeFileSync(file, `${JSON.stringify(conf, null, 2)}\n`)
console.log(`Apps version ${version}${signed === 'true' ? '' : ' (no update files: no signing key)'}`)
