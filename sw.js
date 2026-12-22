"use strict";
/* Fair Sudoku service worker: cache-first for the app shell,
   network-first for the NYT feed (it changes daily). */
const CACHE = "fair-sudoku-v16";
const SHELL = [
  "./", "./index.html", "./play.html", "./checker.html", "./css/styles.css",
  "./js/engine.js", "./js/async-engine.js", "./js/worker.js",
  "./js/play.js", "./js/home.js", "./js/checker.js", "./js/premium.js", "./js/theme.js", "./js/onboarding.js", "./js/demos.js",
  "./puzzles/bank.json", "./puzzles/dailies.json", "./puzzles/demos.json",
  "./manifest.webmanifest",
  "./icons/icon-192.png", "./icons/icon-512.png", "./icons/icon-maskable-512.png",
  "./icons/onboard-1.png", "./icons/onboard-2.png", "./icons/onboard-3.png", "./icons/record-empty.png",
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
  ).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.endsWith("/data/nyt-today.json")) {
    e.respondWith(
      fetch(e.request).then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
        return res;
      }).catch(() => caches.match(e.request))
    );
    return;
  }
  e.respondWith(
    caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
      return res;
    }))
  );
});
