/*
 * Puts the look chosen on this device on the page before anything is drawn, so opening the app never
 * flashes the other one (PAINT-4). It is a file of its own because the security policy (public/_headers)
 * allows no script written into the page. Keep it in step with applyTheme in src/theme.tsx, which takes
 * over once the app has loaded: the same key, the same answers, the same two status bar colours.
 */
;(function () {
  var choice = 'dark'
  try {
    var kept = localStorage.getItem('theme')
    if (kept === 'system' || kept === 'light') choice = kept
  } catch (e) {
    /* Storage refused (some private windows): the dark look, as the app decides too. */
  }
  if (choice !== 'system') document.documentElement.setAttribute('data-theme', choice)
  var light = choice === 'light' || (choice === 'system' && matchMedia('(prefers-color-scheme: light)').matches)
  var bar = document.querySelector('meta[name="theme-color"]')
  if (bar) bar.setAttribute('content', light ? '#f3ecdd' : '#16141a')
})()
