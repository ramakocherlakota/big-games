// Offline support: the app's files are saved so it works without internet.
const CACHE = "hearts-v10";
const FILES = [
  "./", "../icons/icon.svg", "index.html", "manifest.webmanifest", "icon.svg", "icon-180.png", "icon-192.png", "icon-512.png",
  "../shared/cards.css", "../shared/cards.js", "../shared/ui.js", "../shared/hold.js", "../shared/table-remote.js", "../shared/online-config.js",
  "../shared/tricks/style.css", "../shared/tricks/engine.js", "../shared/tricks/ai.js", "../shared/tricks/view.js",
  "../shared/tricks/table-local.js", "../shared/tricks/app.js",
  "../shared/fonts/atkinson-hyperlegible-latin-400-normal.woff2",
  "../shared/fonts/atkinson-hyperlegible-latin-700-normal.woff2",
];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("hearts-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network first: always load the newest version when online (asking the server to
// revalidate rather than trusting the browser's own cache), and fall back to the
// saved copy when offline.
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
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
