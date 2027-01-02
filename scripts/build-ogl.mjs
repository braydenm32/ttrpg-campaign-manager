#!/usr/bin/env node
/**
 * Writes public/rules/OGL.txt: the Open Game License 1.0a that ships beside the Pathfinder first edition
 * and Starfinder first edition rules (public/rules/pf1e.json and sf1e.json), which the license asks for
 * with every copy (its section 10), with the copyright notice of everything the two files are made from
 * (section 6), and what is Open Game Content and what is not (section 8).
 *
 * Every line of the notice is taken word for word from the two sources, never typed here. The Licences
 * page prints the whole file (scripts/licences.ts, which stops the build when it is missing). To update
 * it, with the same two checkouts as build-pathfinder1.mjs and build-starfinder1.mjs:
 *
 *   node scripts/build-ogl.mjs /tmp/psrd /tmp/sfrpg
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { plain } from './open-text.mjs'

const [psrd, sfrpg] = process.argv.slice(2)
if (!psrd || !sfrpg || !existsSync(join(psrd, 'book-ogl.db')) || !existsSync(join(sfrpg, 'OGL'))) {
  console.error('Usage: node scripts/build-ogl.mjs <checkout of devonjones/PSRD-Data> <checkout of foundryvtt-starfinder>')
  process.exit(1)
}

// The license's own words and Starfinder's notice.
const [license, theirs] = readFileSync(join(sfrpg, 'OGL'), 'utf8').replace(/\r\n/g, '\n').split(/^15\. COPYRIGHT NOTICE$/m)
const starfinder = theirs.split('\n').map((l) => l.trim()).filter(Boolean)

// Pathfinder's notice: one section of the document for each work, its name and then the rest of its line.
const rows = new DatabaseSync(join(psrd, 'book-ogl.db'), { readOnly: true }).prepare('select name, body from sections order by section_id').all()
const from = rows.findIndex((r) => r.name === 'System Reference Document')
const to = rows.findIndex((r) => r.name === 'Community Use License')
const pathfinder = rows.slice(from, to).map((r) => {
  const rest = plain(r.body)
  return plain(`${r.name}${/^[.,]/.test(rest) || !rest ? '' : ' '}${rest}`).replace(/\.\. ?/, '. ')
})

const text = `This file goes with two files of game rules in The Warded Atlas: pf1e.json (Pathfinder first
edition) and sf1e.json (Starfinder first edition), in the same folder. It holds the license they are
under and its copyright notice. If you share any of that text, share this with it.

WHAT IS OPEN GAME CONTENT

All of the rules text in pf1e.json and sf1e.json is Open Game Content: the entries' names, numbers and
words, as cut into entries, trimmed and reordered for the app. Nothing else in The Warded Atlas is Open
Game Content.

WHAT IS PRODUCT IDENTITY

Paizo Inc. names as Product Identity, as defined in the Open Game License version 1.0a, section 1(e),
all trademarks, registered trademarks, proper names (characters, deities, etc.), dialogue, plots,
storylines, locations, characters, artworks and trade dress. None of it is licensed here, and none is
meant to be in the two files: the sentences that named any were left out. If you find some, it is a
mistake and not Open Game Content; please tell us. Pathfinder and Starfinder are trademarks of Paizo
Inc., used here only to say which rules the text comes from. The Warded Atlas is not published,
endorsed or approved by Paizo.

------------------------------------------------------------------------

${license.trim().replace(/^Open Game License\n/, '')}

15. COPYRIGHT NOTICE

Open Game License v 1.0a Copyright 2000, Wizards of the Coast, Inc.

For pf1e.json (Pathfinder first edition):

${pathfinder.join('\n')}

For sf1e.json (Starfinder first edition):

${starfinder.join('\n')}

For both files, as arranged for the app:

The Warded Atlas rules files (pf1e.json and sf1e.json). Copyright 2026, The Warded Atlas.
`
writeFileSync('public/rules/OGL.txt', text)
console.log(`public/rules/OGL.txt: ${pathfinder.length} works for Pathfinder, ${starfinder.length} lines for Starfinder`)
