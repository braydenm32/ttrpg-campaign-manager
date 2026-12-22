import type { ExampleContent } from '../example/types'
import { describeProblems, parseExampleFiles } from '../example/parse'
import type { KitKey } from './kits'

/**
 * The starter kits' pages, read from the Markdown in worlds/kit-* as the examples are (the build has
 * checked them already). Loaded only when a kit is picked.
 */
const files = import.meta.glob<string>(['/worlds/kit-*/**/*.md', '!**/README.md'], { query: '?raw', import: 'default', eager: true })

export function kitContent(key: KitKey): ExampleContent {
  const folder = `/worlds/kit-${key}/`
  const mine = Object.fromEntries(Object.entries(files).flatMap(([path, text]) => (path.startsWith(folder) ? [[path.slice(folder.length), text]] : [])))
  const read = parseExampleFiles(mine)
  const errors = read.problems.filter((p) => p.level === 'error')
  if (errors.length) throw new Error(`The starter world has mistakes:\n${describeProblems(errors)}`)
  return { ...read.content, maps: [] }
}
