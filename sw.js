// KyuConnect service worker: lets the app open (and show a friendly message) without a connection.
// It always tries the network first, so updates you push to GitHub show up straight away.
const CACHE = "kyuconnect-shell-v10";
const SHELL = ["./", "index.html", "style.css", "app.js", "qr.js", "config.js", "manifest.webmanifest", "icon-192.png", "icon-512.png", "icon-maskable-512.png"];
// The Supabase library from the CDN never changes for a given version, so keep a copy: the app opens faster and works on a weak connection.
const CDN = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js";

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method === "GET" && e.request.url === CDN) {
    e.respondWith(caches.open(CACHE).then(c => c.match(CDN).then(hit => hit || fetch(e.request).then(res => { if (res.ok) c.put(CDN, res.clone()); return res; }))));
    return;
  }
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return; // Supabase and Stripe calls go straight to the network
  e.respondWith(
    fetch(e.request)
      .then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return res; })
      .catch(() => caches.match(e.request).then(r => r || caches.match("index.html")))
  );
});
