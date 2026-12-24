// Offline support for the home page (index.html). Each game has its own sw.js, which takes
// care of everything in the game's folder.
const CACHE = "big-games-home-v2";
const GAMES = ["word-guess", "word-flower", "word-board", "reversi", "mancala", "gin", "cribbage", "poker", "hearts", "spades"];
const FILES = [
  "./", "index.html", "manifest.webmanifest",
  "icons/icon.svg", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png",
  "word-guess/fonts/atkinson-hyperlegible-latin-700-normal.woff2",
  ...GAMES.map((g) => g + "/icon-512.png"),
];
const MINE = new Set(FILES.map((f) => new URL(f, self.registration.scope).pathname));

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("big-games-home-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network first, as in the games: the newest version when online, the saved copy when not.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || !MINE.has(url.pathname)) return;
  e.respondWith(
    caches.open(CACHE).then((cache) =>
      fetch(e.request.url, { cache: "no-cache" })
        .then((res) => { if (res.ok) cache.put(e.request, res.clone()); return res; })
        .catch(() => cache.match(e.request, { ignoreSearch: true }))
    )
  );
});
