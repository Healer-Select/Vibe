// Vibe service worker: offline shell + background push (Firebase Cloud Messaging).
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js');

const CACHE_NAME = 'vibe-v19';
const SHELL = ['./', './index.html', './manifest.json', './icons/icon-192.png', './icons/icon-512.png'];
const ICON = './icons/icon-192.png';

const firebaseConfig = {
  apiKey: 'AIzaSyC6w89q55MtGeZannvWbN0q7kyHyFC2Gz4',
  authDomain: 'vibe-281a7.firebaseapp.com',
  projectId: 'vibe-281a7',
  storageBucket: 'vibe-281a7.firebasestorage.app',
  messagingSenderId: '1061556019702',
  appId: '1:1061556019702:web:b90be7cb4a9f91f08627d7',
  measurementId: 'G-9TRH7G6SYL'
};

try {
  firebase.initializeApp(firebaseConfig);
  const messaging = firebase.messaging();

  // Messages that carry a `notification` block are shown by Firebase automatically.
  // Data-only messages are shown here, with a vibration pattern on Android.
  messaging.onBackgroundMessage((payload) => {
    if (payload.notification) return;
    const data = payload.data || {};
    let vibrate = [200, 100, 200];
    try { if (data.vibrate) vibrate = JSON.parse(data.vibrate); } catch (e) { /* keep default */ }
    self.registration.showNotification(data.title || 'Vibe', {
      body: data.body || 'A soft touch from them...',
      icon: ICON,
      badge: ICON,
      vibrate,
      tag: data.tag || 'vibe-msg',
      data: { url: './' }
    });
  });
} catch (e) {
  console.log('Firebase SW init failed', e);
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  // Cache each file on its own so one missing file never breaks installation.
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => Promise.all(SHELL.map((url) => cache.add(url).catch(() => null))))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Only handle our own files; never cache API calls, Ably or Firebase traffic.
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  // Pages: network first, so a new deploy shows up right away; fall back to cache offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          return res;
        })
        .catch(() => caches.match('./index.html').then((r) => r || caches.match('./')))
    );
    return;
  }

  // Static files (hashed by Vite): cache first.
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      });
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url && 'focus' in client) return client.focus();
      }
      if (clients.openWindow) return clients.openWindow('./');
    })
  );
});
