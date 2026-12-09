import type { ExampleContent } from '../types'
import { describeProblems, parseExampleFiles } from '../parse'
import { MERIDEW_MAPS } from './maps'

/**
 * Meridew, the small setting with no campaign, read from the Markdown files in worlds/meridew (one
 * file per page; see docs/EDITING.md). The build checks the same files first, so a mistake stops
 * the build rather than reaching anyone's copy.
 */
const files = import.meta.glob<string>('/worlds/meridew/**/*.md', { query: '?raw', import: 'default', eager: true })
const read = parseExampleFiles(Object.fromEntries(Object.entries(files).map(([path, text]) => [path.replace('/worlds/meridew/', ''), text])), MERIDEW_MAPS)
const errors = read.problems.filter((p) => p.level === 'error')
if (errors.length) throw new Error(`The Meridew example has mistakes:\n${describeProblems(errors)}`)

export const MERIDEW: ExampleContent = { ...read.content, maps: MERIDEW_MAPS }
