import { strToU8, zipSync } from 'fflate'
import { modifierFrom, roll } from '../src/dice'
import { renameInText } from '../src/links'
import { bonusFor } from '../src/rollCall'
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
