// Flowtavle launcher service worker.
// - app.html is answered with the Flowtavle file the user picked, kept in IndexedDB on the device.
//   Nothing of the app or its data is ever on the server.
// - The launcher's own files are cached, so the home-screen app starts without network.
// - Google Fonts are cached the first time they load, so the app looks right offline in the hall.
const SHELL_CACHE = "ft-launcher-v1";
const FONT_CACHE = "ft-fonts-v1";
const SHELL = ["./", "./manifest.webmanifest", "./icons/icon-180.png", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/icon-maskable-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(SHELL_CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== SHELL_CACHE && k !== FONT_CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

function idbGet(key) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("flowtavle-launcher", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("kv");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const rq = db.transaction("kv").objectStore("kv").get(key);
      rq.onsuccess = () => { resolve(rq.result); db.close(); };
      rq.onerror = () => { reject(rq.error); db.close(); };
    };
  });
}

async function serveApp() {
  try {
    const app = await idbGet("app");
    if (app && app.html) return new Response(app.html, {headers: {"Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store"}});
  } catch (e) { /* fall through to the launcher */ }
  return Response.redirect(new URL("./", self.registration.scope).href, 302);
}

async function fromCacheThenRefresh(cacheName, req, match = {}) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req, match);
  const refresh = fetch(req).then(res => {
    if (res && (res.ok || res.type === "opaque")) cache.put(req, res.clone());
    return res;
  }).catch(() => null);
  if (hit) return hit;
  const res = await refresh;
  return res || new Response("", {status: 504, statusText: "Offline"});
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url), scope = new URL(self.registration.scope);
  if (url.origin === scope.origin && url.pathname === scope.pathname + "app.html") { e.respondWith(serveApp()); return; }
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") { e.respondWith(fromCacheThenRefresh(FONT_CACHE, req)); return; }
  if (url.origin === scope.origin && url.pathname.startsWith(scope.pathname)) {
    // the launcher page answers with or without ?opdater / ?direkte
    const isPage = req.mode === "navigate" || url.pathname === scope.pathname || url.pathname === scope.pathname + "index.html";
    e.respondWith(isPage ? fromCacheThenRefresh(SHELL_CACHE, new Request(scope.href), {ignoreSearch: true}) : fromCacheThenRefresh(SHELL_CACHE, req));
  }
});
