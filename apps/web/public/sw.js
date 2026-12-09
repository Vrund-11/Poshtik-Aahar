const PAGES = "foodmart-pos-pages-v2";
const STATIC = "foodmart-pos-static-v2";
const CORE_SHELL_URLS = ["/pos", "/manager", "/kitchen", "/offline"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(PAGES)
      .then((cache) =>
        Promise.allSettled(
          CORE_SHELL_URLS.map((path) =>
            fetch(path, { credentials: "include" })
              .then((res) => {
                if (res.ok) {
                  return cache.put(`${self.location.origin}${path}`, res.clone());
                }
              })
              .catch(() => {})
          )
        )
      )
      .finally(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("foodmart-pos-") && k !== PAGES && k !== STATIC)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("push", (event) => {
  let payload = { title: "PostiKK Aaharr POS", body: "New update on your floor", url: "/manager" };
  try {
    if (event.data) payload = { ...payload, ...event.data.json() };
  } catch {}

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      data: { url: payload.url || "/manager" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/manager";
  event.waitUntil(self.clients.openWindow(targetUrl));
});

function pageKey(request, url) {
  const isRsc =
    request.headers.get("RSC") === "1" ||
    request.headers.get("Next-Router-State-Tree") !== null ||
    url.searchParams.has("_rsc");
  return `${url.origin}${url.pathname}${isRsc ? "?__rsc=1" : ""}`;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/sse/")) return;

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.open(STATIC).then((cache) =>
        cache.match(request).then(
          (cached) =>
            cached ||
            fetch(request).then((res) => {
              if (res.ok) cache.put(request, res.clone());
              return res;
            })
        )
      )
    );
    return;
  }

  const key = pageKey(request, url);
  event.respondWith(
    fetch(request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(PAGES).then((cache) => cache.put(key, copy));
        }
        return res;
      })
      .catch(async () => {
        const cache = await caches.open(PAGES);
        const exact = await cache.match(key);
        if (exact) return exact;
        const htmlFallback = await cache.match(`${url.origin}${url.pathname}`);
        if (htmlFallback) return htmlFallback;
        const offlinePage = await cache.match(`${url.origin}/offline`);
        if (offlinePage) return offlinePage;
        return new Response("Offline", { status: 503, statusText: "Offline" });
      })
  );
});
