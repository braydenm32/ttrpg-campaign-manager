// The two settings of the desktop and phone apps that can never change (docs/notes/apps.md, DATASAFE-12).
//
// The apps keep every world under an address made from them, so a version with either one changed
// would open to an empty app on every device, with everyone's worlds left behind where it can't see them:
//   1. the store id, com.wardedatlas.atlas (`identifier` in src-tauri/tauri.conf.json, and Android's applicationId);
//   2. the scheme setting, `useHttpsScheme`: off, on every window (Windows and Android keep the pages,
//      and so the worlds, at http://tauri.localhost; switched on that would be https://tauri.localhost).
// Settings that would put a window's data somewhere else (`dataDirectory`, `dataStoreIdentifier`,
// `incognito`) do the same harm, so they are looked for too.
//
// Every build of the apps runs this (scripts/app-version.mjs) and stops when it finds something, and so
// does a browser test (tests/apps.spec.ts). By hand: node scripts/app-identity.mjs
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const APP_ID = 'com.wardedatlas.atlas'
const MOVES_THE_WORLDS = ['useHttpsScheme', 'incognito', 'dataDirectory', 'dataStoreIdentifier']

/** What is wrong with a tauri.conf.json (or one computer's own additions to it). `whole`: it must name the store id. */
export function configProblems(conf, name = 'tauri.conf.json', whole = true) {
  const out = []
  if ((whole || 'identifier' in conf) && conf.identifier !== APP_ID) out.push(`${name}: the identifier is ${JSON.stringify(conf.identifier)}. It must stay ${APP_ID}: the apps keep everyone's worlds under it.`)
  for (const w of conf.app?.windows ?? [])
    for (const key of MOVES_THE_WORLDS) if (w[key]) out.push(`${name}: a window has ${key} on. That moves where the apps keep worlds, so everyone's would seem to vanish. Take it out.`)
  return out
}

/** Everything wrong in this copy of the project. Empty when all is well. */
export function identityProblems(root = fileURLToPath(new URL('..', import.meta.url))) {
  const read = (file) => readFileSync(`${root}/${file}`, 'utf8')
  const out = []
  // The config, and a computer's own (tauri.windows.conf.json…), which would win over it.
  for (const file of readdirSync(`${root}/src-tauri`).filter((f) => /^tauri\..*conf\.json$/.test(f)))
    out.push(...configProblems(JSON.parse(read(`src-tauri/${file}`)), file, file === 'tauri.conf.json'))
  for (const file of ['Tauri.toml', 'tauri.conf.json5']) if (existsSync(`${root}/src-tauri/${file}`)) out.push(`src-tauri/${file} would win over tauri.conf.json, and isn't checked. Use tauri.conf.json.`)
  const gradle = read('src-tauri/gen/android/app/build.gradle.kts')
  const android = /applicationId = "([^"]*)"/.exec(gradle)?.[1]
  if (android !== APP_ID) out.push(`build.gradle.kts: Android's applicationId is ${JSON.stringify(android)}. It must stay ${APP_ID}.`)
  // Windows made while the app runs: in Rust, or from the page (the table screen's, src/appShell.ts).
  if (/use_https_scheme|incognito|data_directory|data_store_identifier/.test(read('src-tauri/src/lib.rs'))) out.push('lib.rs: a window is made with a setting that moves where the apps keep worlds. Take it out.')
  if (/\b(useHttpsScheme|incognito|dataDirectory|dataStoreIdentifier)\s*:/.test(read('src/appShell.ts'))) out.push('appShell.ts: the table screen’s window is made with a setting that gives it worlds of its own. Take it out.')
  return out
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = identityProblems()
  for (const p of problems) console.error(p)
  if (problems.length) process.exit(1)
  console.log(`The apps are still ${APP_ID}, with their worlds where they have always been.`)
}
