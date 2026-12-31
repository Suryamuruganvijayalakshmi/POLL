// Minimal pass-through Service Worker so browsers install LostPoll as a full PWA
// with the real app icon and short_name ("LostPoll").
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  // Always go straight to network so live polls, auth, and API stay fresh.
  return;
});
