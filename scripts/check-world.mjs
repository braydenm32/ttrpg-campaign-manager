// Checks the example worlds' Markdown files for mistakes: `npm run check`.
// The build runs the same check (see vite.config.ts), so this is for checking before you commit.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runnerImport } from 'vite'
import { describeProblems, parseExampleFiles } from '../src/example/parse.ts'

// Each example world: its folder of pages, and the code file that holds its maps (which point at pages by key).
const WORLDS = [
  { folder: 'worlds/vael-ardith', maps: '../src/example/maps/index.ts', list: 'MAPS' },
  { folder: 'worlds/meridew', maps: '../src/example/meridew/maps/index.ts', list: 'MERIDEW_MAPS' },
  // The starter kits (src/kit/): the same format, with a "kit:" block in world.md and no maps.
  { folder: 'worlds/kit-town' },
  { folder: 'worlds/kit-dungeon' },
  { folder: 'worlds/kit-ship' },
]
let errors = 0
let warnings = 0
for (const world of WORLDS) {
  const root = join(import.meta.dirname, '..', world.folder)
  const files = Object.fromEntries(
    readdirSync(root, { recursive: true })
      .map((p) => String(p).replaceAll('\\', '/'))
      .filter((p) => p.endsWith('.md'))
      .map((p) => [p, readFileSync(join(root, p), 'utf8')]),
  )
  // The maps are code, so Vite loads them, as the app does.
  const maps = world.maps ? (await runnerImport(join(import.meta.dirname, world.maps), { configFile: false, logLevel: 'silent' })).module[world.list] : []
  const { content, problems } = parseExampleFiles(files, maps)
  if (world.folder.includes('/kit-') && !content.world.kit) {
    console.log(`ERROR  ${world.folder}/world.md: a starter kit needs a "kit:" block (see docs/EDITING.md).`)
    errors++
  }
  const bad = problems.filter((p) => p.level === 'error').length
  errors += bad
  warnings += problems.length - bad
  if (problems.length) console.log(describeProblems(problems, `${world.folder}/`) + '\n')
  console.log(`${content.world.name}: ${content.pages.length} pages, ${content.sessions.length} sessions.`)
}
console.log(errors ? `✗ ${errors} mistake${errors === 1 ? '' : 's'} to fix${warnings ? `, and ${warnings} warning${warnings === 1 ? '' : 's'}` : ''}.` : warnings ? `✓ No mistakes. ${warnings} warning${warnings === 1 ? '' : 's'} worth a look.` : '✓ All good.')
process.exit(errors ? 1 : 0)
