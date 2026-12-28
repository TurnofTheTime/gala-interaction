// Scope is /screen. Cache the projection shell only. Never cache API responses.
const name = "yh-screen-v19";
const shell = ["/screen", "/ui/core.js", "/ui/stage.js", "/ui/photo-wall.js", "/ui/photo-wall.css", "/ui/rain-curtain.js", "/ui/rain-needle.js", "/ui/rain-awards.js", "/ui/rain-awards.css", "/ui/guest.js", "/ui/host.js", "/ui/style.css", "/ui/projection.js", "/ui/projection.css", "/ui/rain-admin.js", "/ui/rain-admin.css", "/ui/moderation.js", "/ui/moderation.css", "/ui/rundown.js", "/ui/rundown.css",
  "/ui/cinema.css", "/ui/cinema-stage.css", "/ui/cinema-guest.css", "/ui/cinema-host.css",
  "/ui/wish-stream.css", "/ui/wish-stream.js", "/ui/scan.css", "/ui/scan-controls.js",
  "/ui/presets.css", "/ui/presets.js",
  "/ui/orbit-stage.css", "/ui/three.min.js", "/ui/ticket.js", "/ui/orbit.js",
  "/ui/souvenir.js", "/ui/happy-dad.webp", "/ui/film.png", "/ui/lamp.png", "/ui/record.png", "/ui/pocket.png", "/ui/allura.woff2"];
self.addEventListener("install", (e) =>
  e.waitUntil(
    caches
      .open(name)
      .then((c) => c.addAll(shell.map((url) => new Request(url, {cache:"no-cache"}))))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(Promise.all([
    caches.keys().then(keys => Promise.all(
      keys.filter(key => /^yh-screen-v\d+$/.test(key) && key !== name).map(key => caches.delete(key))
    )),
    self.clients.claim(),
  ])),
);
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || !shell.includes(u.pathname) || e.request.method !== "GET") return;
  e.respondWith(
    (async () => {
      // A reverse proxy can return a temporary 502/503 during a release even
      // while the venue still has internet. Only fall back for the static shell.
      let response;
      try {
        response = await fetch(e.request);
      } catch {}
      if (!response || response.status >= 500) {
        const saved = await caches.match(u.pathname, { cacheName:name }).catch(() => null);
        return saved || response || Response.error();
      }
      if (response.ok && !response.redirected && response.status !== 206) {
        // A full or unavailable cache must never break a successful request.
        try {
          const cache = await caches.open(name);
          await cache.put(u.pathname, response.clone());
        } catch {}
      }
      return response;
    })(),
  );
});
