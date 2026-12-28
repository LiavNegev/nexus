// Nexus service worker: makes the panel installable and keeps it usable when the server cannot
// be reached.
//
//   - The app's own code, styles and fonts (/_next/static/, content-hashed so a file never
//     changes) are kept on first use and served from here afterwards.
//   - Pages: always asked from the server first. A signed-in app page that arrives whole is saved
//     (cache SAVED_PAGES), but only if it carries the app-shell marker (data-nx-shell), so a
//     sign-in page, a Cloudflare Access page, a redirect or an error page is never saved as app
//     content. When the server cannot be reached (offline, or a 5xx from a proxy in front of it),
//     the saved copy of that page is shown; the page itself then says it is offline and when the
//     data was saved. Without a saved copy, the plain offline page.
//   - Sign-out (and every signed-out page) asks this worker to forget the saved pages.
//
// SAVED_PAGES must match apps/web/src/lib/saved-data.ts.
const SHELL = "panel-shell-v2";
const STATIC = "nx-static-v1";
const SAVED_PAGES = "nx-pages-v1";
const OFFLINE_URL = "/offline.html";
const MARKER = "data-nx-shell";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.add(OFFLINE_URL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  const keep = new Set([SHELL, STATIC, SAVED_PAGES]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => !keep.has(key)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "clear-saved-data") event.waitUntil(caches.delete(SAVED_PAGES));
});

/** The saved copy's key: the page address without the router's own ?_rsc parameter. */
function pageKey(url) {
  const u = new URL(url);
  u.searchParams.delete("_rsc");
  u.hash = "";
  return u.origin + u.pathname + u.search;
}

async function savePage(key, response) {
  const html = await response.text();
  if (!html.includes(MARKER)) return;
  const cache = await caches.open(SAVED_PAGES);
  // Keep the original headers: the saved HTML's script nonces match its Content-Security-Policy.
  await cache.put(key, new Response(html, { status: 200, headers: response.headers }));
}

async function page(event) {
  const key = pageKey(event.request.url);
  let response;
  try {
    response = await fetch(event.request);
  } catch {
    return (await caches.match(key, { cacheName: SAVED_PAGES, ignoreVary: true })) || (await caches.match(OFFLINE_URL));
  }
  if (response.status >= 500) {
    const saved = await caches.match(key, { cacheName: SAVED_PAGES, ignoreVary: true });
    if (saved) return saved;
  }
  const type = response.headers.get("content-type") || "";
  if (response.ok && !response.redirected && response.type === "basic" && type.includes("text/html")) {
    event.waitUntil(savePage(key, response.clone()).catch(() => {}));
  }
  return response;
}

async function staticFile(request) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone()).catch(() => {});
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(staticFile(request));
    return;
  }
  if (request.mode === "navigate" && !url.pathname.startsWith("/api/")) event.respondWith(page(event));
});

// --- Push (Settings > Notifications, "on this browser") ---------------------------------------
// The message is made and encrypted by our own server (packages/core/src/push-outbox.ts). Browsers
// require every push to show something, so a message that cannot be read still shows a plain line.

/** Only a path inside the panel; anything else opens the notification center. */
function pathInside(link) {
  try {
    const url = new URL(link, self.location.origin);
    if (typeof link === "string" && link.startsWith("/") && url.origin === self.location.origin) return url.pathname + url.search + url.hash;
  } catch {
    // not an address
  }
  return "/notifications";
}

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data.json() || {};
  } catch {
    // empty or not ours
  }
  event.waitUntil(
    self.registration.showNotification(message.title || "Nexus", {
      body: message.body || "",
      dir: message.dir || "auto",
      lang: message.lang || "",
      icon: "/icons/icon-192.png",
      // The same thing told again takes the place of the older notice, with sound.
      ...(message.tag ? { tag: message.tag, renotify: true } : {}),
      data: { link: pathInside(message.link) },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const link = pathInside(event.notification.data && event.notification.data.link);
  event.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const there = tabs.find((tab) => new URL(tab.url).pathname === new URL(link, self.location.origin).pathname);
      const tab = there || tabs[0];
      if (!tab) return self.clients.openWindow(link);
      await tab.focus().catch(() => {});
      // A tab this worker does not control yet cannot be moved: open the page beside it.
      if (!there) await tab.navigate(link).catch(() => self.clients.openWindow(link));
    })(),
  );
});
