/**
 * The starter kits that come with the app (the owner's 25b): each a small world written in Markdown
 * like the examples (worlds/kit-*, read by src/example/parse.ts, guide in docs/EDITING.md), but made
 * into a world of the GM's own, never an example. Only each kit's world.md is read here, for the
 * chooser's cards; its pages come with `kitContent` the first time someone picks it, so nothing of
 * them lands on the first page.
 */
import town from '../../worlds/kit-town/world.md?raw'
import dungeon from '../../worlds/kit-dungeon/world.md?raw'
import ship from '../../worlds/kit-ship/world.md?raw'

export type KitKey = 'town' | 'dungeon' | 'ship'

/** One setting of a world.md's own words, without its quotes. */
const said = (file: string, key: string, indent = '') =>
  file
    .match(new RegExp(`^${indent}${key}:\\s*(.+)$`, 'm'))?.[1]
    .replace(/\s+#.*$/, '')
    .replace(/^["']|["']$/g, '')
    .trim() ?? ''

const card = (key: KitKey, file: string) => ({ key, name: said(file, 'name'), line: said(file, 'line', '\\s+'), holds: said(file, 'holds', '\\s+') })

/** The kits in the chooser's order: the town, the dungeon, the ship. */
export const KITS = [card('town', town), card('dungeon', dungeon), card('ship', ship)]
