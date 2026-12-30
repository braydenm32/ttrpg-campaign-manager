/*
 * Puts the look chosen on this device on the page before anything is drawn, so opening the app never
 * flashes the other one (PAINT-4). It is a file of its own because the security policy (public/_headers)
 * allows no script written into the page. Keep it in step with src/looks.ts and src/theme.tsx, which take
 * over once the app has loaded: the same key, the same names. Each look's two colours are for a phone's
 * status bar: the page (the front page), and the top bar (inside a world); they are --bg and --chrome in
 * src/looks.css (tests/look-sweep.spec.ts checks them).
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
  var choice = 'candlelit'
  try {
    var kept = localStorage.getItem('theme')
    if (kept === 'light') choice = 'parchment' // (as it was kept before looks had names)
    else if (kept === 'system') choice = matchMedia('(prefers-color-scheme: light)').matches ? 'parchment' : 'candlelit'
    else if (kept && looks.hasOwnProperty(kept)) choice = kept
  } catch (e) {
    /* Storage refused (some private windows): the dark look, as the app decides too. */
  }
  document.documentElement.setAttribute('data-theme', choice)
  // The browser tab's icon in the look's inks; it is fetched after this, so it never changes under your eyes. Candlelit's is the one in the page.
  var icon = document.querySelector('link[rel="icon"]')
  if (icon && choice !== 'candlelit') icon.setAttribute('href', '/tab-' + choice + '.svg')
  var bar = document.querySelector('meta[name="theme-color"]')
  if (bar) bar.setAttribute('content', looks[choice][/^\/w\//.test(location.pathname) || /^#\/w\//.test(location.hash) ? 1 : 0])
})()
