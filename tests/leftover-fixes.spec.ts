import { addUsage, costNote, costRange, dollarRange, noUsage } from '../src/ai/claude'
import { CALENDAR_PRESETS, monthDays, moonPhase, toDays, weekday } from '../src/calendar'
import { isDeviceFull } from '../src/cloud/deviceFull'
import { inlineRolls } from '../src/inlineRolls'
import { findLinkPages } from '../src/linkPages'
import { resolvePage, pagePath, setPages, slugify } from '../src/paths'
import { byName, fold } from '../src/text'
import type { Entity } from '../src/db'
import { expect, test } from './fixtures'

/**
 * The last fourteen findings from the December review, checked without a browser: what Claude
 * really costs, dice in page text, the real-world calendar, page addresses that stay put, accents in
 * search and a device that's full.
 */

test.describe('leftover review fixes (no browser)', () => {
  test.skip(({ device }) => device !== 'laptop', 'the same on every device')

  test('Claude’s cost counts each part at the price of the model that did it, and a price before a job allows for thinking', () => {
    // Claude Sonnet 5.5 reads from its cache at US$0.10 per million tokens.
    const quick = addUsage(noUsage(), 'claude-sonnet-5-5', { model: 'claude-sonnet-5-5', usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1_000_000 } })
    expect(quick.usd).toBeCloseTo(0.1, 5)
    // Opus 5.5 declined partway and Opus 4.8 answered: both attempts bill, each at its own price.
    const u = addUsage(noUsage(), 'claude-opus-5-5', {
      model: 'claude-opus-4-8',
      usage: {
        input_tokens: 1000,
        output_tokens: 1000,
        iterations: [
          { type: 'message', model: 'claude-opus-5-5', input_tokens: 1_000_000, output_tokens: 100_000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
          { type: 'fallback_message', model: 'claude-opus-4-8', input_tokens: 1_000_000, output_tokens: 100_000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
        ],
      },
    })
    expect(u.usd).toBeCloseTo(4 + 2 + 5 + 2.5, 5)
    expect(costNote('claude-opus-5-5', u)).toBe('That cost about US$13.50 with Claude Opus 4.8 (standing in for Claude Opus 5.5).')
    // Before a job: from the answer alone up to the answer plus thinking.
    const range = costRange('claude-opus-5-5', 10_000, 1_000)
    expect(range.high).toBeGreaterThan(range.low)
    expect(dollarRange(range)).toBe('US$0.06 to US$0.10')
  })

  test('dice in page text roll what the dice roller reads: pools, exploding dice, skill rolls, Fate dice and a typed minus', () => {
    const made: string[] = []
    inlineRolls('Resist: roll:5d10>=6. Boom: roll:3d6! Spot: `roll:d100<=45` Fate: roll:4dF Hit: roll:d20−1', [], false, (el) => {
      const button = el.children?.find((c) => typeof c === 'object' && c.tag === 'button')
      made.push(String((button as { attrs?: Record<string, string> } | undefined)?.attrs?.['data-roll']))
      return `@${made.length}@`
    })
    expect(made).toEqual(['5d10>=6', '3d6!', 'd100<=45', '4dF', 'd20−1'])
  })

  test('“Real-world months” has the real weekdays, leap years and moon', () => {
    const c = CALENDAR_PRESETS.earth.calendar
    const day = (year: number, month: number, d: number) => ({ year, month: month - 1, day: d })
    expect(weekday(c, day(1890, 1, 1))).toBe('Wednesday')
    expect(weekday(c, day(1925, 1, 1))).toBe('Thursday')
    expect(weekday(c, day(2026, 12, 2))).toBe('Wednesday')
    expect(monthDays(c, 1, 1900)).toBe(28)
    expect(monthDays(c, 1, 2000)).toBe(29)
    expect(moonPhase(c.moons[0], toDays(c, day(1890, 1, 6)), c)).toContain('Full')
    expect(moonPhase(c.moons[0], toDays(c, day(2026, 12, 24)), c)).toContain('Full')
  })

  test('a page’s address stays with it when a page of the same name is deleted or added', () => {
    const w = 'world-addresses'
    const page = (id: string, name: string, createdAt: number) => ({ id, name, createdAt, worldId: w }) as Entity
    const guards = [page('aaaaaa11-0000', 'Gate Guard', 1), page('bbbbbb22-0000', 'Gate Guard', 2), page('cccccc33-0000', 'Gate Guard', 3), page('dddddd44-0000', 'Σπάρτη', 4)]
    setPages(w, guards)
    const third = pagePath(w, 'cccccc33-0000')
    const sparta = pagePath(w, 'dddddd44-0000')
    expect(third).toMatch(/\/p\/gate-guard-cccccc$/)
    expect(sparta).toMatch(/\/p\/untitled-dddddd$/)
    // The second guard goes and a fourth comes: the third keeps its address, and it opens the third.
    setPages(w, [guards[0], guards[2], guards[3], page('eeeeee55-0000', 'Gate Guard', 5)])
    expect(pagePath(w, 'cccccc33-0000')).toBe(third)
    expect(resolvePage(w, 'gate-guard-cccccc')).toBe('cccccc33-0000')
    expect(resolvePage(w, 'untitled-dddddd')).toBe('dddddd44-0000')
    // An address from before ("gate-guard-3") still opens the page it meant.
    expect(resolvePage(w, 'gate-guard-3')).toBe('cccccc33-0000')
    // A player's copy, without the GM-only first guard, finds the GM's link to the third.
    expect(resolvePage('another-copy', 'gate-guard-cccccc')).toBe('gate-guard-cccccc')
    setPages('players-copy', [page('cccccc33-0000@mabc12345', 'Gate Guard', 3)])
    expect(resolvePage('players-copy', 'gate-guard-cccccc')).toBe('cccccc33-0000@mabc12345')
    // Letters that don't come apart from an accent are written out.
    expect(slugify('Æthelred of Øresund, Straße')).toBe('aethelred-of-oresund-strasse')
  })

  test('accents don’t matter in search or link suggestions, and names sort the way people expect', () => {
    expect(fold('Élodie Marchand')).toBe('elodie marchand')
    expect(fold('Ñandú')).toHaveLength('Ñandú'.length)
    const pages = [
      { id: '1', name: 'Élodie Marchand', type: 'npc', aliases: [], gm: false },
      { id: '2', name: 'Bram', type: 'npc', aliases: [], gm: false },
    ] as Parameters<typeof findLinkPages>[0]
    expect(findLinkPages(pages, 'elod').map((h) => h.name)).toEqual(['Élodie Marchand'])
    const sorted = byName([{ name: 'Zed' }, { name: 'de Vries' }, { name: 'Élodie' }, { name: 'Anna' }, { name: 'Room 10' }, { name: 'Room 2' }]).map((x) => x.name)
    expect(sorted).toEqual(['Anna', 'de Vries', 'Élodie', 'Room 2', 'Room 10', 'Zed'])
  })

  test('a full device is told apart from other errors', () => {
    expect(isDeviceFull({ name: 'QuotaExceededError', message: 'The quota has been exceeded.' })).toBe(true)
    expect(isDeviceFull({ name: 'AbortError', message: 'x', inner: { name: 'QuotaExceededError' } })).toBe(true)
    expect(isDeviceFull(new Error('Failed to fetch'))).toBe(false)
  })
})
