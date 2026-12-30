// Sets the desktop and phone apps' version for a build (.github/workflows/desktop.yml):
//   node scripts/app-version.mjs <version> <signed: true|false>
// With the key that signs updates, the build also makes the update files installed apps fetch.
// Without it (a pull request's check, or a build on a computer) there are none, since the build
// would stop for want of the key; the apps still build.
//
// It also stops the build when a setting that would strand everyone's worlds has changed (app-identity.mjs).
import { readFileSync, writeFileSync } from 'node:fs'
import { identityProblems } from './app-identity.mjs'

const [version, signed] = process.argv.slice(2)
if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) {
  console.error(`Not a version: ${version}`)
  process.exit(1)
}
const problems = identityProblems()
if (problems.length) {
  for (const p of problems) console.error(`::error::${p}`)
  process.exit(1)
}
const file = new URL('../src-tauri/tauri.conf.json', import.meta.url)
const conf = JSON.parse(readFileSync(file, 'utf8'))
conf.version = version
conf.bundle.createUpdaterArtifacts = signed === 'true'
writeFileSync(file, `${JSON.stringify(conf, null, 2)}\n`)
console.log(`Apps version ${version}${signed === 'true' ? '' : ' (no update files: no signing key)'}`)
