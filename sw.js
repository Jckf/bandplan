// Service worker: makes the site installable and usable without a connection.
//
// Everything is served from the cache first and refreshed from the network in
// the background, so a visit always starts fast and the next visit has the
// newest files. There is no version number to bump when the site changes.

const CACHE = "bandplan";

// Fetched at install so the first offline visit works. tools/check.py verifies
// that this list matches the files in the repository.
const SHELL = [
  "./",
  "regler.html",
  "manifest.webmanifest",
  "assets/style.css",
  "assets/favicon.svg",
  "assets/icons/icon-192.png",
  "assets/js/theme.js",
  "assets/js/main.js",
  "assets/js/format.js",
  "assets/js/model.js",
  "assets/js/palette.js",
  "assets/js/strip.js",
  "assets/js/strip-draw.js",
  "assets/js/strip-input.js",
  "assets/js/verdict.js",
  "assets/js/detail.js",
  "assets/fonts/barlow-400.woff2",
  "assets/fonts/barlow-500.woff2",
  "assets/fonts/barlow-600.woff2",
  "assets/fonts/barlow-condensed-500.woff2",
  "assets/fonts/barlow-condensed-600.woff2",
  "data/bandplan.json",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  // The page is the same document whatever the query string or hash says.
  const key = request.mode !== "navigate" ? request : url.pathname.endsWith("regler.html") ? "regler.html" : "./";
  event.respondWith(caches.open(CACHE).then(async (cache) => {
    const cached = await cache.match(key);
    const fresh = fetch(request).then((response) => {
      if (response.ok) cache.put(key, response.clone());
      return response;
    });
    if (!cached) return fresh;
    event.waitUntil(fresh.catch(() => {}));
    return cached;
  }));
});
