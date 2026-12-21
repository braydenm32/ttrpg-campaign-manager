// The clock's and the Show players panel's code for two of search's acts, asked for only when one
// runs (src/answers/run.ts). Importing gameClock or showing from run.ts itself, statically or not,
// split them off the first page's script into a chunk whose styles loaded before the app's own
// (tests/style-order.spec.ts); through this file they stay where they were.
export { passTime } from '../gameClock'
export { showPageNow } from '../showing'
