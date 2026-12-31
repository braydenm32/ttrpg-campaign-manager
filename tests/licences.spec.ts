import { readFileSync } from 'node:fs'
import { expect, open, test } from './fixtures'
import { packageOf } from '../scripts/licences'

/**
 * The Licences page (licences.html, made with every build by scripts/licences.ts): every package the app
 * is built from with its version, licence and notice, the fonts and the game rules' notices; linked from
 * the Terms and World settings › About, and weighing nothing until it is opened.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

test('a built file’s part is traced to its package', () => {
  expect(packageOf('/x/node_modules/@react-leaflet/core/lib/a.js')).toBe('@react-leaflet/core')
  expect(packageOf('C:\\x\\node_modules\\a\\node_modules\\pako\\index.js?v=1')).toBe('pako')
  expect(packageOf('/x/src/App.tsx')).toBeUndefined()
})

test('the Licences page names every package in the app with its notice, the game rules and whose the names are', async ({ page }) => {
  await page.goto('/licences.html')
  const list = page.locator('.packages li')
  const { dependencies } = JSON.parse(readFileSync('package.json', 'utf8')) as { dependencies: Record<string, string> }
  const named = (await list.locator('a').allTextContents()).join('\n')
  // react-router-dom only passes react-router on: none of its own code is in the app.
  for (const name of Object.keys(dependencies)) expect.soft(named.split('\n'), name).toContain(name === 'react-router-dom' ? 'react-router' : name)
  // Parts only the workers and the offline helper use, and parts of parts.
  for (const name of ['onnxruntime-web', 'workbox-precaching', '@react-leaflet/core', 'scheduler', 'idb']) expect.soft(named.split('\n'), name).toContain(name)
  await expect(list.filter({ hasText: /^react-leaflet / })).toContainText('Hippocratic-2.1')
  // The licence that must reach everyone, whole; and where the MPL part's source is.
  const full = page.locator('details').filter({ has: page.locator('summary', { hasText: /^react-leaflet / }) })
  await full.locator('summary').click()
  await expect(full.locator('pre')).toContainText('react-leaflet Copyright 2020 Paul Le Cam and contributors')
  await expect(full.locator('pre')).toContainText('Human Rights Principles')
  await expect(list.getByRole('link', { name: 'mediabunny' })).toHaveAttribute('href', /^https:\/\/github\.com\//)
  const text = page.locator('article')
  await expect(text).toContainText('Names of other games and worlds belong to their owners. The Warded Atlas isn’t made or endorsed by them.')
  await expect(text).toContainText('System Reference Document 5.2 ')
  // The example world's five characters are written from the newer edition of the same document.
  await expect(text).toContainText('This work includes material from the System Reference Document 5.2.1')
  await expect(text).toContainText('This product is licensed under the ORC License')
  await expect(text).toContainText('Darrington Press Community Gaming')
  // Blades in the Dark's credit, word for word, and the whole Open Game License with the notice it must carry.
  await expect(text).toContainText('product of One Seven Design, developed and authored by John Harper, and licensed for our use under the Creative Commons Attribution 3.0 Unported license')
  const ogl = page.locator('details').filter({ has: page.locator('summary', { hasText: 'The Open Game License 1.0a' }) }).locator('pre')
  expect((await ogl.textContent())!.trim()).toBe(readFileSync('public/rules/OGL.txt', 'utf8').trim())
  for (const words of ['15. COPYRIGHT NOTICE', 'System Reference Document. Copyright 2000, Wizards of the Coast', 'Pathfinder Roleplaying Game Bestiary 4', 'Starfinder Alien Archive 4', 'Tome of Horrors', 'WHAT IS PRODUCT IDENTITY']) await expect(ogl).toContainText(words)
  expect((await page.request.get('/rules/OGL.txt')).ok()).toBe(true)
  expect((await page.request.get('/fonts/OFL-Inter.txt')).ok()).toBe(true)
})

test('it is one press away, and nobody downloads it who doesn’t', async ({ page, world }) => {
  const asked: string[] = []
  page.on('request', (r) => asked.push(r.url()))
  await open(page, `/w/${world.slug}/settings?tab=about`)
  await expect(page.locator('#settings-about').getByRole('link', { name: 'Licences' })).toHaveAttribute('href', '/licences.html')
  expect(asked.filter((u) => u.includes('licences'))).toEqual([])
  // Not fetched ahead for offline either.
  expect(await (await page.request.get('/sw.js')).text()).not.toContain('licences.html')
  await page.goto('/terms.html')
  await page.getByRole('link', { name: 'Licences', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Licences', exact: true })).toBeVisible()
})
