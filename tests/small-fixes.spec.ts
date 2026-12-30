import { strToU8, zipSync } from 'fflate'
import { modifierFrom, roll } from '../src/dice'
import { renameInText } from '../src/links'
import { bonusFor } from '../src/rollCall'
import { onePress, PRESS_GAP, pressesUndone } from '../src/onePress'
import { fillFromUsual, stillAhead } from '../src/players/datePlanner'
import { outOfRoom } from '../src/undo'
import { partNotFetched } from '../src/appUpdate'
import { BACKUP_ZIP, openZip, ZipError } from '../src/zipSafe'
import type { Entity } from '../src/db'
import { expect, test } from './fixtures'

/**
 * Small fixes from the December review, checked without a browser: a "−" typed or pasted from a
 * sheet counts as a minus, a new name with a "$" in it lands in links as typed, and a backup's
 * pictures can't be a ZIP bomb.
 */

test.describe('small fixes (no browser)', () => {
  test.skip(({ device }) => device !== 'laptop', 'the same on every device')

  test('a “−1” pasted from a character sheet is a minus, in a modifier, a roll call bonus and a roll', () => {
    expect(modifierFrom('−1')).toBe(-1)
    expect(modifierFrom('–2')).toBe(-2)
    const wren = { fields: [{ key: 'Initiative', value: '−1' }, { key: 'Stealth', value: '14 (−2)' }] } as unknown as Entity
    expect(bonusFor(wren, 'initiative')).toBe(-1)
    expect(bonusFor(wren, 'stealth')).toBe(-2)
    const r = roll('1d2−5')
    expect(r.total).toBeLessThan(0)
  })

  test('a call for Intimidation never takes the bonus from “INT”; a short ability name still answers for its ability (CODE-9)', () => {
    const sheet = { fields: [{ key: 'INT', value: '+5' }, { key: 'CHA', value: '-1' }, { key: 'Dex', value: '+3' }, { key: 'Stealth', value: '+7' }, { key: 'Perception (Wis)', value: '+4' }] } as unknown as Entity
    expect(bonusFor(sheet, 'intimidation')).toBe(0)
    expect(bonusFor(sheet, 'int')).toBe(5)
    expect(bonusFor(sheet, 'intelligence')).toBe(5)
    expect(bonusFor(sheet, 'dexterity')).toBe(3)
    // A whole word still counts, and so does the roll's word shortened.
    expect(bonusFor(sheet, 'stealth check')).toBe(7)
    expect(bonusFor(sheet, 'perc')).toBe(4)
    expect(bonusFor({ fields: [{ key: 'Intimidation', value: '+2' }, { key: 'INT', value: '+5' }] } as unknown as Entity, 'intimidation')).toBe(2)
  })

  test('one press, one job: a second press while the first is at work, or within half a second, does nothing more; a later one is a new press (CODE-1)', async () => {
    let done = 0
    const job = async () => {
      await new Promise((r) => setTimeout(r, 30))
      return ++done
    }
    const [a, b] = await Promise.all([onePress('test:one', job), onePress('test:one', job)])
    expect([a, b, done]).toEqual([1, 1, 1])
    // Finished, but still the same double click.
    expect(await onePress('test:one', job)).toBe(1)
    // Another thing is its own press.
    expect(await onePress('test:other', job)).toBe(2)
    await new Promise((r) => setTimeout(r, PRESS_GAP + 60))
    expect(await onePress('test:one', job)).toBe(3)
    // A job that fails lets go too.
    await expect(onePress('test:fails', () => Promise.reject(new Error('no')))).rejects.toThrow('no')
    await new Promise((r) => setTimeout(r, PRESS_GAP + 60))
    expect(await onePress('test:fails', async () => 'again')).toBe('again')
  })

  test('once Undo has run, the same press is a new one straight away; one still at work is not let go (CODE-1)', async () => {
    let done = 0
    const job = async () => {
      await new Promise((r) => setTimeout(r, 30))
      return ++done
    }
    expect(await onePress('test:undone', job)).toBe(1)
    expect(await onePress('test:undone', job)).toBe(1)
    pressesUndone()
    const going = onePress('test:undone', job)
    pressesUndone()
    expect(await onePress('test:undone', job)).toBe(2)
    expect(await going).toBe(2)
    // The first press's own half second running out doesn't let the second one go early.
    expect(done).toBe(2)
  })

  test('a save refused for want of room is known as that however it is wrapped; a part of the app that couldn’t be fetched is told from a crash (DATASAFE-6, CODE-4)', () => {
    const quota = Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError' })
    expect(outOfRoom(quota)).toBe(true)
    expect(outOfRoom(Object.assign(new Error('Transaction aborted'), { name: 'AbortError', inner: quota }))).toBe(true)
    expect(outOfRoom(Object.assign(new Error('Error modifying one or more objects'), { name: 'ModifyError', failures: [quota] }))).toBe(true)
    expect(outOfRoom(new Error('Something else'))).toBe(false)
    expect(outOfRoom(undefined)).toBe(false)
    expect(partNotFetched(new TypeError('Failed to fetch dynamically imported module: https://wardedatlas.com/assets/MapBuilder-abc123.js'))).toBe(true)
    expect(partNotFetched(new TypeError('error loading dynamically imported module'))).toBe(true)
    expect(partNotFetched(new TypeError('Importing a module script failed.'))).toBe(true)
    expect(partNotFetched(new Error('Unable to preload CSS for /assets/x.css'))).toBe(true)
    expect(partNotFetched(new TypeError("Cannot read properties of undefined (reading 'name')"))).toBe(false)
  })

  test('“I’m usually free on” goes by the player’s own weekday, not the GM’s: Friday evening in New York is Saturday in Sydney (CODE-2)', () => {
    // Friday 8 January 2027, 7 pm in New York.
    const friday = { id: 'd1', at: '2027-01-08T19:00', utc: '2027-01-09T00:00:00.000Z' }
    const was = process.env.TZ
    try {
      process.env.TZ = 'Australia/Sydney'
      // The player sees Saturday 11 am: usually free on Saturdays (6) is a yes, on Fridays (5) a no.
      expect(fillFromUsual([friday], [6], () => undefined, Date.parse('2027-01-01T00:00:00Z'))[0].answer).toBe('yes')
      expect(fillFromUsual([friday], [5], () => undefined, Date.parse('2027-01-01T00:00:00Z'))[0].answer).toBe('no')
      // On the player's Saturday morning, an hour before the game, the date is still ahead.
      expect(stillAhead(friday, Date.parse('2027-01-08T23:00:00Z'))).toBe(true)
      process.env.TZ = 'America/New_York'
      expect(fillFromUsual([friday], [5], () => undefined, Date.parse('2027-01-01T00:00:00Z'))[0].answer).toBe('yes')
      // A date with no moment kept goes by its plain day, as before.
      expect(fillFromUsual([{ id: 'd2', at: '2027-01-08T19:00' }], [5], () => undefined, Date.parse('2027-01-01T00:00:00Z'))[0].answer).toBe('yes')
    } finally {
      if (was === undefined) delete process.env.TZ
      else process.env.TZ = was
    }
  })

  test('renaming a page to a name with a “$” in it writes the name as typed into every link', () => {
    const text = 'See [[Old Inn]] and [[Old Inn|the inn]].'
    expect(renameInText(text, 'Old Inn', 'The $1 Inn')).toBe('See [[The $1 Inn]] and [[The $1 Inn|the inn]].')
    expect(renameInText(text, 'Old Inn', "Bob's $& Co")).toBe("See [[Bob's $& Co]] and [[Bob's $& Co|the inn]].")
  })

  test('a backup whose picture is packed far smaller than a picture can be won’t open; its world.json still may', () => {
    // About 150 times smaller packed: fine for the world's text, a trick for a picture.
    const json = strToU8(JSON.stringify(Array.from({ length: 60_000 }, (_, i) => ({ id: `p${i % 200}`, name: `Page ${i % 200}`, tags: [] }))))
    const zip = openZip(zipSync({ 'world.json': json, 'files/a': json }, { level: 9 }) as Uint8Array<ArrayBuffer>, BACKUP_ZIP)
    expect(zip.file('world.json')?.length).toBe(json.length)
    expect(() => zip.file('files/a')).toThrow(ZipError)
    // A picture stored as it is (how the app writes backups) opens whatever its size.
    const big = new Uint8Array(4 * 1024 * 1024)
    const stored = zipSync({ 'files/a': [big, { level: 0 }] })
    expect(openZip(stored as Uint8Array<ArrayBuffer>, BACKUP_ZIP).file('files/a')?.length).toBe(big.length)
  })
})
