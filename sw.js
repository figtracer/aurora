// Minimal service worker for aurora alerts. It shows notifications and focuses the page on click. It caches nothing.
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const scope = self.registration.scope;
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (w.url.startsWith(scope) && 'focus' in w) return w.focus();
    }
    if (self.clients.openWindow) return self.clients.openWindow(scope);
  })());
});
