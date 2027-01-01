import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { expect, open, setView, test, type Page } from './fixtures'
import { expectations, ROUTES } from './routes'
import { SHORT_WORDS, tipParts } from '../src/help'
import { BUILDING_HELP, HELP, PLAYER_HELP } from '../src/helpText'

/**
 * Help tips ("?"), on a laptop. A "?" shows only beside a title (src/help.tsx, TITLE), so a tip put
 * beside a button never shows. This opens every screen, as the GM and as a player, and the page
 * editor, and fails when a tip can't show on any of them, unless it's listed in QUIET below (one
 * kept off on purpose, or one that needs a state these screens don't reach, with the reason). Also:
 * every tip in HELP is used somewhere. And a long tip (the owner's 19a) opens on its first two
 * sentences with “More”, which shows the rest in a wider box; nothing in a tip is rewritten.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

/** Tips that may stay hidden on the screens opened here, each with the reason. */
const QUIET: Record<string, string> = {}

const SRC = 'src'
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : /\.tsx?$/.test(f) ? [join(dir, f)] : []))

test('every help tip is used somewhere in the app', () => {
  const code = files(SRC)
    .filter((f) => !f.endsWith('helpText.ts'))
    .map((f) => readFileSync(f, 'utf8'))
    .join('\n')
  // The keys of HELP, read from its source (one "  key:" per line between "export const HELP" and the next "}").
  const help = readFileSync(join(SRC, 'helpText.ts'), 'utf8')
  const block = help.slice(help.indexOf('export const HELP'), help.indexOf('\n}\n', help.indexOf('export const HELP')))
  const keys = [...block.matchAll(/^ {2}([a-zA-Z0-9]+):/gm)].map((m) => m[1])
  expect(keys.length).toBeGreaterThan(100)
  // Used as a topic ("<Help topic=…"), or as a button's hover text (HELP.key).
  const unused = keys.filter((k) => !new RegExp(`['"\`]${k}['"\`]|HELP\\.${k}\\b`).test(code))
  expect(unused).toEqual([])
})

test('a tip that names “Players and sharing” has a worldbuilding wording that says Readers and sharing, the section’s name there (6a)', () => {
  const naming = Object.entries(HELP).filter(([, text]) => text.includes('Players and sharing'))
  expect(naming.length).toBeGreaterThan(0)
  for (const [topic] of naming) {
    const there = BUILDING_HELP[topic as keyof typeof HELP]
    expect(there, topic).toContain('Readers and sharing')
    expect(there, topic).not.toContain('Players and sharing')
  }
})

test('a worldbuilding wording speaks of readers, not of the GM, players, sessions or the party (WORDS-2)', () => {
  // These few say what starting a campaign would bring, so they name it (and one stands by the heading Co-GMs).
  const aboutTheGame = new Set(['coGM', 'liveMap', 'gameSystem', 'readAloud', 'discord'])
  for (const [topic, text] of Object.entries(BUILDING_HELP)) {
    if (aboutTheGame.has(topic)) continue
    expect(text, topic).not.toMatch(/\b(GM|GMs|co-GMs?|players?|player’s|players’|sessions?|party|campaigns?|NPCs?)\b/)
  }
  expect(Object.keys(BUILDING_HELP).length).toBeGreaterThan(80)
})

test('a tip is cut after its second sentence (its first alone when the two pass 40 words), word for word, and a short one is whole (WORDS-3)', () => {
  const all = [...Object.values(HELP), ...Object.values(BUILDING_HELP), ...Object.values(PLAYER_HELP)] as string[]
  let cut = 0
  for (const text of all) {
    const [first, rest] = tipParts(text)
    // Nothing lost or changed: the two parts are the tip, with only the space between them dropped.
    expect(text.startsWith(first) && text.endsWith(rest), text).toBe(true)
    expect(text.slice(first.length, text.length - rest.length).trim(), text).toBe('')
    expect(first.trim(), text).not.toBe('')
    if (rest) {
      cut++
      // The first part ends a sentence, and the rest starts one.
      expect(first, text).toMatch(/[.!?…][”’"')\]]*$/u)
      expect(rest, text).toMatch(/^[A-Z0-9“‘"'(🔒]/u)
    }
  }
  expect(cut).toBeGreaterThan(50)
  expect(tipParts('One. Two.')).toEqual(['One. Two.', ''])
  expect(tipParts('One sentence only.')).toEqual(['One sentence only.', ''])
  // Short tips show whole; a long one opens on two sentences, or one when two would be long.
  expect(tipParts('One (e.g. this). Two! Three? Four.')).toEqual(['One (e.g. this). Two! Three? Four.', ''])
  const pad = (n: number) => Array(n).fill('word').join(' ')
  expect(tipParts(`One ${pad(5)}. Two ${pad(5)}! Three ${pad(50)}.`)).toEqual([`One ${pad(5)}. Two ${pad(5)}!`, `Three ${pad(50)}.`])
  expect(tipParts(`One… Two. 3 ${pad(60)}.`)).toEqual(['One… Two.', `3 ${pad(60)}.`])
  expect(tipParts(`One ${pad(30)}. Two ${pad(30)}. Three.`)).toEqual([`One ${pad(30)}.`, `Two ${pad(30)}. Three.`])
  // Every tip's opening stays within the budget: a first sentence longer than that is split in the tip.
  for (const text of all) {
    const [first, rest] = tipParts(text)
    if (rest) expect(first.split(/\s+/).length, first).toBeLessThanOrEqual(SHORT_WORDS)
  }
})

test('a long tip shows two sentences and More; More shows the whole tip in the same box, taller, and closing it starts short again', async ({ page, world }) => {
  await setView(page, world, 'gm')
  await open(page, `/w/${world.slug}/p/${world.pageSlug('Ford Street')}?edit=1`)
  const tip = page.locator('.arms-edit .help')
  const bubble = tip.getByRole('tooltip')
  const [first, rest] = tipParts(HELP[(await tip.getAttribute('data-topic')) as keyof typeof HELP])
  expect(rest).not.toBe('')
  await tip.getByRole('button', { name: 'What’s this?' }).click()
  await expect(bubble).toContainText(first)
  await expect(bubble).not.toContainText(rest.slice(0, 40))
  // Short really is short (WORDS-3): More and Hide all tips share a line, and the whole tip is as wide.
  const short = (await bubble.boundingBox())!
  const more = (await bubble.getByRole('button', { name: 'More of this tip' }).boundingBox())!
  const off = (await bubble.getByRole('button', { name: 'Hide all tips' }).boundingBox())!
  expect(Math.abs(more.y - off.y)).toBeLessThan(4)
  await bubble.getByRole('button', { name: 'More of this tip' }).click()
  await expect(bubble).toContainText(rest.slice(0, 40))
  await expect(bubble.getByRole('button', { name: 'More of this tip' })).toHaveCount(0)
  const whole = (await bubble.boundingBox())!
  expect(Math.abs(whole.width - short.width)).toBeLessThan(2)
  expect(whole.height).toBeGreaterThan(short.height)
  await page.keyboard.press('Escape')
  await expect(bubble).toHaveCount(0)
  await tip.getByRole('button', { name: 'What’s this?' }).click()
  await expect(bubble.getByRole('button', { name: 'More of this tip' })).toBeVisible()
})

test('from the keyboard: a “?” is one Tab stop that opens on Enter, Tab then reaches More, and Escape closes it back on the “?” (19a, POLISH-2)', async ({ page, world }) => {
  await setView(page, world, 'gm')
  await open(page, `/w/${world.slug}/p/${world.pageSlug('Ford Street')}?edit=1`)
  const tip = page.locator('.arms-edit .help')
  const bubble = tip.getByRole('tooltip')
  const [, rest] = tipParts(HELP[(await tip.getAttribute('data-topic')) as keyof typeof HELP])
  const button = tip.getByRole('button', { name: 'What’s this?' })
  // Focus alone doesn't open it, so passing through costs one stop and covers nothing.
  await button.focus()
  await page.waitForTimeout(300)
  await expect(bubble).toHaveCount(0)
  await page.keyboard.press('Tab')
  await expect(button).not.toBeFocused()
  await expect(bubble).toHaveCount(0)
  // Enter opens it; Tab reaches More inside it, and it stays open.
  await button.focus()
  await page.keyboard.press('Enter')
  await expect(bubble).toBeVisible()
  await page.keyboard.press('Tab')
  const more = bubble.getByRole('button', { name: 'More of this tip' })
  await expect(more).toBeFocused()
  await page.waitForTimeout(500)
  await expect(more).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(bubble).toContainText(rest.slice(0, 40))
  // Hide all tips is inside the open tip too.
  await page.keyboard.press('Tab')
  await expect(bubble.getByRole('button', { name: 'Hide all tips' })).toBeFocused()
  // Escape closes it and gives the focus back to its “?”.
  await page.keyboard.press('Escape')
  await expect(bubble).toHaveCount(0)
  await expect(button).toBeFocused()
  // Space opens it as well, and Tab out of it closes it.
  await page.keyboard.press(' ')
  await expect(bubble).toBeVisible()
  await page.keyboard.press('Shift+Tab')
  await expect(bubble).toHaveCount(0)
  // Hover still opens it.
  await button.hover()
  await expect(bubble).toBeVisible()
})

async function tips(page: Page) {
  // Tips find their place a moment after the screen draws.
  await page.waitForTimeout(150)
  return page.locator('span.help[data-topic]').evaluateAll((els) => els.map((e) => [e.getAttribute('data-topic')!, !(e as HTMLElement).hidden] as const))
}

test('every help tip shows beside a title on at least one screen', async ({ page, world }) => {
  test.setTimeout(600_000)
  const shown = new Set<string>()
  const hidden = new Map<string, string>()
  const look = async (url: string) => {
    await open(page, url)
    for (const [topic, on] of await tips(page)) {
      if (on) shown.add(topic)
      else if (!hidden.has(topic)) hidden.set(topic, url)
    }
  }
  for (const view of ['gm', 'player'] as const) {
    await setView(page, world, view)
    for (const route of ROUTES)
      for (const sample of route.samples) {
        if (expectations(route, sample)[view] !== 'ok') continue
        await look(world.resolve(sample.url))
      }
  }
  // The page editor, and a map with its tools.
  await setView(page, world, 'gm')
  await look(`/w/${world.slug}/p/${world.pageSlug('Sabe Hallows')}?edit=1`)
  const never = [...hidden].filter(([t]) => !shown.has(t) && !(t in QUIET)).map(([t, url]) => `${t} (${url})`)
  expect(never, 'These tips sit beside a button or box, not a title, so they never show. Move each beside its heading (or into a <summary>, <legend> or label), or list it in QUIET with the reason.').toEqual([])
})
