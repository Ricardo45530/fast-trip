// Network-only service worker: never cache private trip or account data.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  const appResource = url.origin === self.location.origin && url.pathname.startsWith("/fast-trip/")
    && /\.(?:html|js|css|webmanifest)$/.test(url.pathname);
  if (request.mode === "navigate" || appResource) {
    event.respondWith(fetch(request, { cache: "no-cache" }));
  }
});
