// Naikkan VERSION setiap kali ada file yang diubah.
const VERSION = 'kas-v1.0.0';
const ASSETS = ['./', './index.html', './manifest.json', './css/styles.css', './js/app.js', './js/calc.js', './js/db.js', './js/ui.js', './js/views.js', './js/validate.js',
  './vendor/chart.umd.js', './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png'];

self.addEventListener('install', e => e.waitUntil(
  caches.open(VERSION).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('kas-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async c =>
    (await c.match(e.request, { ignoreSearch: true })) || (e.request.mode === 'navigate' && await c.match('./index.html')) || fetch(e.request)));
});
