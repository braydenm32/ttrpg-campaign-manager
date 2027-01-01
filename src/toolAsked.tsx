import { useSearchParams } from 'react-router-dom'
import { forDevice } from './onPhone'
import { useViewMode } from './viewMode'

/**
 * A tool that lives on a page, picked in the Toolbox, search or a star (FRAME-33): its link opens a plain
 * list with ?for=<its id in TOOLS, src/nav.ts>, and this line over the list says what to do next. The maps'
 * own tools have the same line on Maps (`mapToolAsked` in src/pages/MapList.tsx).
 */
const NEXT: Record<string, string> = {
  pagehistory: 'Page history: open a page, then click More and pick History.',
  mergepages: 'Merge two pages: open the page you want to put into another, then click More and pick “Merge into another page…”.',
  happened: 'Something happened: open the page of who or what it happened to, then click More and pick “Something happened…”.',
  printpage: 'Print a page: open it, then click More and pick Print.',
  pinpage: 'Put a page on a map: open the page, then click More and pick “Pin on a map…”.',
  wants: 'Wants and hooks: open a player character. They are on that page, under Wants.',
  dress: 'Dress: open a page and click Edit, then “+ Dress” under Details.',
  arms: 'Coats of arms: open a page, then click More and pick “Coat of arms…”.',
  tags: 'Tags: click “Manage tags” on this page to rename, join or delete them.',
  copyworld: 'Copy pages to another world: tick the pages in this table, then pick “Copy to another world…”.',
  margin: 'Margin comments: open a chapter of a story, pick some words, then click the comment button.',
}

export function ToolAsked() {
  const [params] = useSearchParams()
  const { isGM } = useViewMode()
  const line = isGM ? NEXT[params.get('for') ?? ''] : undefined
  if (!line) return null
  return (
    <p className="calm-note card map-tool-asked" role="status">
      {forDevice(line)}
    </p>
  )
}
