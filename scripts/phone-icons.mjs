/*
 * Draws the pictures that phones trim to their own shape, from docs/brand/warded-atlas-icon.svg:
 * the logo on one flat dark colour to the edge, small enough that no phone's circle cuts the ring
 * of runes (PAINT-7, PAINT-12). `npx tauri icon` draws these too, but fills the square with the
 * logo, so run this after it:  node scripts/phone-icons.mjs
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from '@playwright/test'

const root = join(import.meta.dirname, '..')
const svg = readFileSync(join(root, 'docs/brand/warded-atlas-icon.svg'), 'utf8')
const tile = /<rect width="512" height="512" rx="112" fill="(#\w+)"\/>/
const dark = svg.match(tile)[1]
/** The logo at `scale` of its size in the middle, on `back` (or see-through). */
const art = (scale, back) =>
  svg.replace(tile, `${back ? `<rect width="512" height="512" fill="${back}"/>` : ''}<g transform="translate(256 256) scale(${scale}) translate(-256 -256)">`).replace('</svg>', '</g></svg>')

const browser = await chromium.launch(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {})
const page = await browser.newPage()
async function draw(file, size, scale, back) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${art(scale, back)}`)
  writeFileSync(join(root, file), await page.screenshot({ omitBackground: !back }))
  console.log(file, size)
}

// An iPhone rounds the corners itself, so the dark goes to the edge.
await draw('public/apple-touch-icon.png', 180, 1, dark)
for (const f of readdirSync(join(root, 'src-tauri/icons/ios'))) {
  const [, points, times] = f.match(/AppIcon-([\d.]+)(?:x[\d.]+)?@(\d)x/) ?? []
  if (points) await draw(`src-tauri/icons/ios/${f}`, Number(points) * Number(times), 1, dark)
}
// Android shows the middle two thirds of its picture, and an installed web app four fifths.
await draw('public/icon-maskable-512.png', 512, 0.72, dark)
for (const [name, size] of [['mdpi', 108], ['hdpi', 162], ['xhdpi', 216], ['xxhdpi', 324], ['xxxhdpi', 432]])
  for (const at of ['src-tauri/icons/android', 'src-tauri/gen/android/app/src/main/res'])
    await draw(`${at}/mipmap-${name}/ic_launcher_foreground.png`, size, 0.72, '')
await browser.close()
