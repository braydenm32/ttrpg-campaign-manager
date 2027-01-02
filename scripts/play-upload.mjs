// Sends an Android app bundle to Google Play's internal testing track, through Google's own publishing
// API (.github/workflows/desktop.yml, only on "Run workflow"; the setup is in docs/APPS.md, Google Play).
//   PLAY_SERVICE_ACCOUNT_JSON=… node scripts/play-upload.mjs <file.aab> <version>
// Written here with nothing but Node, so Google's key is handed to nobody else's code.
//
// It works as an "edit": Google opens one, takes the bundle into it, is told which testers get it, and
// nothing changes in Play until the edit is committed. So an upload that fails half way leaves Play as it was.
import { createSign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { APP_ID } from './app-identity.mjs'

const GOOGLE = { token: 'https://oauth2.googleapis.com/token', play: 'https://androidpublisher.googleapis.com' }
export const TRACK = 'internal'

/** What went wrong, in words the owner can act on, with Google's own after it. */
function inWords(status, text) {
  if (/package not found/i.test(text) || status === 404)
    return `Google Play has no app ${APP_ID} yet. Make the app in the Play Console and upload the first bundle there by hand; after that this works by itself.`
  if (status === 401 || status === 403)
    return 'Google Play says this service account may not publish the app. In the Play Console, open Users and permissions, invite the account’s email address, and give it “Release apps to testing tracks” for The Warded Atlas (a new permission can take a day to count). The Google Play Android Developer API must be switched on in its Google Cloud project too.'
  if (/version code .*already been used/i.test(text)) return 'Google Play already has this version. Press Run workflow again: every run has a new number.'
  return 'Google Play didn’t take the bundle.'
}

/** The service account's key, read from the secret's text; it says what is wrong with it and never prints it. */
export function readKey(text) {
  let key
  try {
    key = JSON.parse(text)
  } catch {
    throw new Error('PLAY_SERVICE_ACCOUNT_JSON isn’t the whole .json key file: paste all of its text, from the first { to the last }.')
  }
  if (key?.type !== 'service_account' || typeof key.client_email !== 'string' || typeof key.private_key !== 'string')
    throw new Error('PLAY_SERVICE_ACCOUNT_JSON is some other .json file: it has to be the key file of a service account.')
  return key
}

/** Uploads the bundle and gives it to the internal testers. Answers the version code, and whether it had to stay a draft. */
export async function sendToPlay({ key, bundle, version, google = GOOGLE }) {
  const now = Math.floor(Date.now() / 1000)
  const part = (x) => Buffer.from(JSON.stringify(x)).toString('base64url')
  const claim = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iss: key.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher', aud: GOOGLE.token, iat: now, exp: now + 3600 })}`
  const assertion = `${claim}.${createSign('RSA-SHA256').update(claim).sign(key.private_key, 'base64url')}`
  const signIn = await fetch(google.token, { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) })
  if (!signIn.ok) throw new Error(`Google didn’t accept the service account’s key (was it deleted in Google Cloud?): ${signIn.status} ${await signIn.text()}`)
  const { access_token: token } = await signIn.json()

  const app = `androidpublisher/v3/applications/${APP_ID}/edits`
  const ask = async (method, path, body, type = 'application/json') => {
    const res = await fetch(`${google.play}/${path}`, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': type } : {}) }, body })
    const text = await res.text()
    if (!res.ok) throw Object.assign(new Error(`${inWords(res.status, text)}\n${method} ${path}: ${res.status} ${text}`), { said: text })
    return text ? JSON.parse(text) : {}
  }
  const { id: edit } = await ask('POST', app, '{}')
  const { versionCode } = await ask('POST', `upload/${app}/${edit}/bundles?uploadType=media`, bundle, 'application/octet-stream')
  const release = async (status) => {
    await ask('PUT', `${app}/${edit}/tracks/${TRACK}`, JSON.stringify({ track: TRACK, releases: [{ name: version, versionCodes: [String(versionCode)], status }] }))
    await ask('POST', `${app}/${edit}:commit`)
  }
  try {
    await release('completed')
    return { versionCode, draft: false }
  } catch (err) {
    // Until the app's first release has gone through Google, Play only takes drafts: it is up, and one press in the Play Console sends it to testers.
    if (!/draft app/i.test(err.said ?? '')) throw err
    await release('draft')
    return { versionCode, draft: true }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, version] = process.argv.slice(2)
  try {
    if (!file || !version) throw new Error('Needs <file.aab> and <version>.')
    const { versionCode, draft } = await sendToPlay({ key: readKey(process.env.PLAY_SERVICE_ACCOUNT_JSON ?? ''), bundle: readFileSync(file), version })
    if (draft) console.log(`::warning::Version ${version} (${versionCode}) is in Google Play as a draft, because the app isn’t set up fully there yet. In the Play Console, open Internal testing, then the draft, and press Save and publish.`)
    else console.log(`Version ${version} (${versionCode}) is with Google Play’s internal testers.`)
  } catch (err) {
    // (one line: a GitHub note ends at the first line break unless it is written as %0A)
    console.log(`::error::${String(err.message ?? err).replace(/%/g, '%25').replace(/\r?\n/g, '%0A')}`)
    process.exit(1)
  }
}
