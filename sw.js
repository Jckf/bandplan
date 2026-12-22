// Service worker: makes the site installable and usable without a connection.
//
// Everything is served from the cache first and refreshed from the network in
// the background, so a visit always starts fast and the next visit has the
// newest files. When a refreshed file differs from the saved one, open pages
// are told so they can offer a reload. There is no version number to bump.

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
  "assets/js/search.js",
  "assets/js/suggest.js",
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

// Tell open pages, once, that a newer copy of something has been fetched, so
// they can offer a reload. The pause lets the other files finish refreshing.
let announced = false;
async function announceUpdate() {
  if (announced) return;
  announced = true;
  await new Promise((resolve) => setTimeout(resolve, 1500));
  for (const client of await self.clients.matchAll()) client.postMessage({ type: "updated" });
}

const stamp = (response) => response.headers.get("etag") || response.headers.get("last-modified");

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  // The page is the same document whatever the query string or hash says.
  const key = request.mode !== "navigate" ? request : url.pathname.endsWith("regler.html") ? "regler.html" : "./";
  event.respondWith(caches.open(CACHE).then(async (cache) => {
    const cached = await cache.match(key);
    // no-cache: ask the server every time. Otherwise the browser's own cache can
    // answer, and a stale copy would be saved again as if it were fresh.
    const fresh = fetch(request, { cache: "no-cache" }).then((response) => {
      if (response.ok) {
        if (cached && stamp(cached) && stamp(response) && stamp(cached) !== stamp(response)) announceUpdate();
        cache.put(key, response.clone());
      }
      return response;
    });
    if (!cached) return fresh;
    event.waitUntil(fresh.catch(() => {}));
    return cached;
  }));
});
