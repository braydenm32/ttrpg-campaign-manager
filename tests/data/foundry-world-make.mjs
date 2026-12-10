/**
 * Makes tests/data/foundry-world: a small Foundry VTT 12 world (LevelDB folders, a picture) for
 * tests/foundry-import.spec.ts. It needs classic-level (the LevelDB Foundry uses), which the app
 * doesn’t install: run it from a scratch folder with `npm i classic-level@1`, then
 * `node foundry-world-make.mjs <out folder>` and copy the folder here.
 */
import { ClassicLevel } from 'classic-level'
import { mkdirSync, writeFileSync, rmSync, readdirSync, copyFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
const out = process.argv[2]
rmSync(out, { recursive: true, force: true })
mkdirSync(`${out}/maps`, { recursive: true })
// A 200 x 100 PNG, all one colour.
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]) }
const w = 200, h = 100
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2
const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set([120, 160, 90], y * (w * 3 + 1) + 1 + x * 3)
writeFileSync(`${out}/maps/tavern.png`, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]))
writeFileSync(`${out}/world.json`, JSON.stringify({ id: 'foundry-test', title: 'Foundry Test', system: 'dnd5e', coreVersion: '12.331' }))
const stats = { coreVersion: '12.331', systemId: 'dnd5e' }
async function coll(name, entries, compact, after) {
  const db = new ClassicLevel(`${out}/data/${name}`, { valueEncoding: 'json' })
  for (const [k, v] of entries) await db.put(k, v)
  if (compact) await db.compactRange('!', '~')
  if (after) await after(db)
  await db.close()
  for (const f of readdirSync(`${out}/data/${name}`)) if (!/\.(ldb|log)$/.test(f)) rmSync(`${out}/data/${name}/${f}`)
}
await coll('folders', [
  ['!folders!fNpc0000000000001', { _id: 'fNpc0000000000001', name: 'NPCs', type: 'JournalEntry', folder: null, sorting: 'a', _stats: stats }],
  ['!folders!fPlc0000000000001', { _id: 'fPlc0000000000001', name: 'Places', type: 'JournalEntry', folder: null, sorting: 'a', _stats: stats }],
])
await coll('journal', [
  ['!journal!jInn00000000000001', { _id: 'jInn00000000000001', name: 'Foundry Test Inn', folder: 'fPlc0000000000001', pages: ['pInn00000000000001', 'pInn00000000000002', 'pInn00000000000003'], ownership: { default: 2 }, sort: 0, _stats: stats }],
  ['!journal.pages!jInn00000000000001.pInn00000000000001', { _id: 'pInn00000000000001', name: 'Foundry Test Inn', type: 'text', sort: 100, ownership: { default: -1 }, text: { format: 1, content: '<p>A warm room. The keeper is @UUID[JournalEntry.jKeep0000000000001]{Old Mara}. Roll [[/r 1d20+2]] to find a seat.</p><section class="secret" id="secret-1"><p>The cellar hides a smugglers’ tunnel.</p></section>' } }],
  ['!journal.pages!jInn00000000000001.pInn00000000000002', { _id: 'pInn00000000000002', name: 'Rumours', type: 'text', sort: 200, ownership: { default: 0 }, text: { format: 1, content: '<p>The mayor owes the smugglers.</p>' } }],
  ['!journal.pages!jInn00000000000001.pInn00000000000003', { _id: 'pInn00000000000003', name: 'Menu', type: 'text', sort: 300, ownership: { default: -1 }, text: { format: 1, content: '<ul><li>Stew</li><li>Ale</li></ul>' } }],
  ['!journal!jKeep0000000000001', { _id: 'jKeep0000000000001', name: 'Foundry Test Keeper', folder: 'fNpc0000000000001', pages: ['pKeep0000000000001'], ownership: { default: 0 }, sort: 0, _stats: stats }],
  ['!journal.pages!jKeep0000000000001.pKeep0000000000001', { _id: 'pKeep0000000000001', name: 'Foundry Test Keeper', type: 'text', sort: 0, text: { format: 1, content: '<p>Keeps the <strong>inn</strong>. DC @Check[type:will|dc:18]{Will DC 18} to lie to her.</p>' } }],
  ['!journal!jGone0000000000001', { _id: 'jGone0000000000001', name: 'Foundry Test Deleted', pages: [], _stats: stats }],
], true, (db) => db.del('!journal!jGone0000000000001'))
await coll('scenes', [
  ['!scenes!sTav00000000000001', { _id: 'sTav00000000000001', name: 'Foundry Test Tavern Map', navName: '', background: { src: 'worlds/foundry-test/maps/tavern.png', offsetX: 0, offsetY: 0 }, width: 2000, height: 1000, padding: 0.25, grid: { type: 1, size: 100, distance: 5, units: 'ft' }, notes: ['nA000000000000001', 'nB000000000000001'], walls: [], tokens: [], _stats: stats }],
  ['!scenes.notes!sTav00000000000001.nA000000000000001', { _id: 'nA000000000000001', entryId: 'jInn00000000000001', x: 1500, y: 550, text: '' }],
  ['!scenes.notes!sTav00000000000001.nB000000000000001', { _id: 'nB000000000000001', entryId: 'jKeep0000000000001', x: 700, y: 400, text: 'Mara’s room' }],
])
await coll('actors', [
  ['!actors!aGob00000000000001', { _id: 'aGob00000000000001', name: 'Foundry Test Goblin Boss', type: 'npc', img: 'icons/svg/mystery-man.svg', system: { abilities: { str: { value: 10 }, dex: { value: 14 }, con: { value: 10 }, int: { value: 10 }, wis: { value: 8 }, cha: { value: 10 } }, attributes: { hp: { value: 21, max: 21 }, ac: { flat: 17, calc: 'flat' } }, details: { cr: 1, type: { value: 'humanoid' }, biography: { value: '<p>Leads the goblins.</p>' } } }, items: ['iSci00000000000001'], _stats: stats }],
  ['!actors.items!aGob00000000000001.iSci00000000000001', { _id: 'iSci00000000000001', name: 'Scimitar', type: 'weapon', system: { quantity: 1, equipped: true } }],
])
await coll('tables', [
  ['!tables!tWea00000000000001', { _id: 'tWea00000000000001', name: 'Foundry Test Weather', formula: '1d6', results: ['r1', 'r2'], _stats: stats }],
  ['!tables.results!tWea00000000000001.r1', { _id: 'r1', type: 'text', text: 'Rain', range: [1, 4] }],
  ['!tables.results!tWea00000000000001.r2', { _id: 'r2', type: 'text', text: 'Sun', range: [5, 6] }],
])
