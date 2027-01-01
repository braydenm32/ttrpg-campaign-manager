/*
 * Puts the look worn here on the page before anything is drawn, so opening the app never flashes another
 * one (PAINT-4). It is a file of its own because the security policy (public/_headers) allows no script
 * written into the page. Keep it in step with src/looks.ts (wornLook, lookInWorld) and src/theme.tsx, which
 * take over once the app has loaded: the same keys, the same names, the same answer. Each look's two colours
 * are for a phone's status bar: the page (the front page), and the top bar (inside a world); they are --bg
 * and --chrome in src/looks.css (tests/look-sweep.spec.ts checks them).
 */
;(function () {
  var looks = {
    candlelit: ['#16141a', '#1a171f'],
    parchment: ['#efe2c6', '#3b2619'],
    moonlit: ['#0c111c', '#0a0e18'],
    greenwood: ['#14211a', '#0f1a14'],
    illuminated: ['#f4efe1', '#ece5d1'],
    contrast: ['#000000', '#000000'],
    'contrast-light': ['#ffffff', '#ffffff'],
  }
  function has(o, k) {
    return !!o && Object.prototype.hasOwnProperty.call(o, k)
  }
  function asks(q) {
    return matchMedia(q).matches
  }
  function kept(key) {
    return JSON.parse(localStorage.getItem(key) || '{}')
  }
  var look = 'candlelit'
  try {
    // This device's own look.
    var choice = localStorage.getItem('theme')
    if (choice === 'light') look = 'parchment' // (as it was kept before looks had names)
    else if (choice === 'system') {
      var pale = asks('(prefers-color-scheme: light)')
      if (asks('(prefers-contrast: more)') || asks('(forced-colors: active)')) look = pale ? 'contrast-light' : 'contrast'
      else look = pale ? 'parchment' : 'candlelit'
    } else if (choice && has(looks, choice)) look = choice
    // Inside a world, the look its GM gave it: unless this device keeps its own everywhere, or wears High
    // contrast. The worlds can't be read this early, so the app writes down each one's look, by its id
    // (src/worldLooks.ts), and the names its addresses have had (src/paths.ts).
    var there = /^\/(?:w|screen|master)\/([^/?#]+)/.exec(location.pathname) || /^#\/(?:w|screen|master)\/([^/?#]+)/.exec(location.hash)
    if (there && !/^contrast/.test(look) && localStorage.getItem('theme.worlds') !== 'off') {
      var given = kept('atlas.worldLooks')
      var names = kept('atlas.worldAliases')
      // The world's name, else its id, else the other copy of it on this device (as resolveWorld in src/paths.ts).
      var ids = [has(names, there[1]) ? names[there[1]] : '', there[1], 'member-' + there[1], there[1].replace(/^member-/, '')]
      for (var i = 0; i < ids.length; i++) {
        if (!has(given, ids[i])) continue
        if (has(looks, given[ids[i]]) && !/^contrast/.test(given[ids[i]])) look = given[ids[i]]
        break
      }
    }
  } catch (e) {
    /* Storage refused (some private windows): the look found so far, the dark one to start, as the app decides too. */
  }
  document.documentElement.setAttribute('data-theme', look)
  // The text size picked on this device (src/deviceChoices.ts), or the words would jump as the app opens.
  try {
    var size = localStorage.getItem('text.size')
    if (size === 'large' || size === 'larger') document.documentElement.setAttribute('data-text', size)
  } catch (e) {
    /* Storage refused: the usual size. */
  }
  // The browser tab's icon in the look's inks; it is fetched after this, so it never changes under your eyes. Candlelit's is the one in the page.
  var icon = document.querySelector('link[rel="icon"]')
  if (icon && look !== 'candlelit') icon.setAttribute('href', '/tab-' + look + '.svg')
  var bar = document.querySelector('meta[name="theme-color"]')
  if (bar) bar.setAttribute('content', looks[look][/^\/w\//.test(location.pathname) || /^#\/w\//.test(location.hash) ? 1 : 0])
})()
