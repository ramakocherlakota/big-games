// Offline support for the home page (index.html) and the Donate page. Each game has its own sw.js, which takes
// care of everything in the game's folder.
const CACHE = "big-games-home-v9";
const GAMES = ["gin", "cribbage", "poker", "hearts", "spades", "reversi", "mancala", "tigers", "code"];
const FILES = [
  "./", "index.html", "donate/", "manifest.webmanifest",
  "icons/icon.svg", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png",
  "shared/fonts/atkinson-hyperlegible-latin-700-normal.woff2",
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
        .then((res) => {
          // The games have moved to another address: send the page there (a browser refuses a page
          // that was redirected behind its back), and keep nothing from there under this address.
          if (res.redirected) {
            if (e.request.mode !== "navigate") return res;
            const to = new URL(res.url);
            to.search = new URL(e.request.url).search;
            return Response.redirect(to.href);
          }
          if (res.ok) cache.put(e.request, res.clone());
          return res;
        })
        .catch(() => cache.match(e.request, { ignoreSearch: true }))
    )
  );
});
