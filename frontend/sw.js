/* SwipeHelp service worker: makes the app installable and lets it open without a connection.
   Network first: online, every file comes fresh from the site, so a new deploy shows straight
   away; the copy kept here is used only when the network fails. Requests to Supabase and other
   sites are left alone, so data is never served from this cache. */
const CACHE = 'swipehelp-v2';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/style.css',
  'js/vendor/supabase-js-2.119.0.js', 'js/config.js', 'js/api.js', 'js/swipe.js', 'js/app.js', 'js/pages.js',
  'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  /* Only this site's own files; videos stream in ranges, so they are left to the browser */
  if (request.method !== 'GET' || url.origin !== self.location.origin || /\.mp4$/i.test(url.pathname)) return;

  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response.ok && response.type === 'basic') {
        const copy = response.clone();
        caches.open(CACHE).then(cache => cache.put(request, copy));
      }
      return response;
    } catch (err) {
      /* Offline: the kept copy, ignoring ?need= links and the like; any page opens the app */
      const cached = await caches.match(request, { ignoreSearch: true })
        || (request.mode === 'navigate' ? await caches.match('index.html') : null);
      if (cached) return cached;
      throw err;
    }
  })());
});

/* Phone notifications, sent by the send-push function (supabase/functions/send-push) */
self.addEventListener('push', event => {
  let note = {};
  try { note = event.data ? event.data.json() : {}; } catch { note = { title: event.data?.text() }; }
  event.waitUntil(self.registration.showNotification(note.title || 'SwipeHelp', {
    body: note.body || '',
    tag: note.tag,
    data: { url: note.url || './' },
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
  }));
});

/* Tapping one opens the app at that notification, reusing an open window if there is one */
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || './', self.registration.scope).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = windows.find(w => new URL(w.url).origin === self.location.origin);
    if (open) {
      await open.focus();
      return open.navigate(url);
    }
    return self.clients.openWindow(url);
  })());
});
