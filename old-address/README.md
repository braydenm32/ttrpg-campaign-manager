# The old address

The app used to live at `https://braydenm32.github.io/ttrpg-campaign-manager/`. It moved to
`https://wardedatlas.com/` in October 2026, and the old copy was retired in December 2026.

GitHub Pages now publishes only this folder (see `.github/workflows/web.yml`):

- `index.html` sends people to wardedatlas.com, keeping the place an old link pointed at
  (`#/join/…`, `#/w/…`). The app there turns those into plain addresses.
- `404.html` does the same for any other old address (`privacy.html`, `terms.html`).
- `sw.js` takes away the copy of the app a browser kept for offline use at the old address, so it
  stops opening the old app and reaches `index.html`.

Nothing here touches what a browser saved at the old address. Worlds that were never moved are
still in that browser (under "site data" for braydenm32.github.io); to get one out, publish the
last full build of the old copy again for a day (the commit before this folder was added, built
with `npm run build -- --base ./`), open it there, and use "Move my worlds" or a backup.
