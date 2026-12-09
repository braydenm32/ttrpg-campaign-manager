// The old address used to hold the whole app, kept for offline use by a service worker of this
// name. A browser that still has that copy asks for this file again sooner or later; this one
// takes the old copy away (its saved files, never the worlds) and reloads the page, which then
// sends the person on to wardedatlas.com.
self.addEventListener('install', function () {
  self.skipWaiting()
})
self.addEventListener('activate', function (event) {
  event.waitUntil(
    (async function () {
      await self.registration.unregister()
      var names = await caches.keys()
      await Promise.all(names.map(function (name) { return caches.delete(name) }))
      var pages = await self.clients.matchAll({ type: 'window' })
      pages.forEach(function (page) { page.navigate(page.url) })
    })(),
  )
})
