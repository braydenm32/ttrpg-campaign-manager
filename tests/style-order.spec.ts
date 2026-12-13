import { expect, test } from '@playwright/test'

/**
 * The order the app's styles load in, checked on the built app's first page.
 *
 * Many rules count on coming after src/index.css (a dialog's own width over .modal's, say). The builder
 * decides which file each stylesheet ends up in, and a file split off from the first one loads BEFORE
 * index.css. That happens without a word when a screen loaded with lazy() shares a lot with the first
 * screens: everything they share is cut out into files of their own, their styles with them, and rules
 * that used to win quietly lose (the master screen did it to “Show several at once”).
 *
 * If this fails, look at what the change did to the list. A new name before `index` means styles moved
 * ahead of index.css: load the new screen with the app instead of lazy() (see the note in src/App.tsx),
 * or make sure no rule in the moved styles counts on its place, and only then change the list here.
 */
const BEFORE_INDEX = ['Sidebar', 'more']

test('the app’s styles load in the order its rules count on', async ({ request }) => {
  const html = await (await request.get('/')).text()
  const sheets = [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]*>/g)]
    .map((m) => /href="\/assets\/([^"]+?)-[\w-]{8}\.css"/.exec(m[0])?.[1])
    .filter((name): name is string => !!name)
  expect(sheets.length, 'found no stylesheets on the first page: has the build changed how it names them?').toBeGreaterThan(0)
  expect(sheets, 'The stylesheets the first page loads, in order, have changed: see the note at the top of tests/style-order.spec.ts').toEqual([...BEFORE_INDEX, 'index'])
})
