/* Keeps the guide on the device. Serves the saved copy first, always, and looks for updates in the background. */
const BUILD = "20261230150554", SHELL = "shell-" + BUILD, GUIDE = "guide";
const BASE = self.registration.scope;
const FILES = ["", "manifest.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png", "guide.bin", "version.json"];

self.addEventListener("install", e => e.waitUntil((async () => {
  const c = await caches.open(SHELL);
  await c.addAll(FILES.map(f => new Request(BASE + f, { cache: "reload" })));
  await self.skipWaiting();
})()));
self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("shell-") && k !== SHELL) await caches.delete(k);
  await self.clients.claim();
})()));

async function unlock(buf, pass) {
  const b = new Uint8Array(buf);
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: b.slice(0, 16), iterations: 600000 }, base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.slice(16, 28) }, key, b.slice(28)));
}
async function update() {
  try {
    const g = await caches.open(GUIDE), key = await g.match(BASE + "key"), cur = await g.match(BASE + "v");
    if (!key) return;
    const r = await fetch(BASE + "version.json", { cache: "no-store" });
    if (!r.ok) return;
    const v = (await r.json()).v;
    if (cur && await cur.text() === v) return;
    const b = await fetch(BASE + "guide.bin?v=" + encodeURIComponent(v), { cache: "no-store" });
    if (!b.ok) return;
    const html = await unlock(await b.arrayBuffer(), await key.text());
    if (!html.startsWith("<!DOCTYPE html>") || !html.includes("</html>")) return;
    await g.put(BASE + "guide.html", new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } }));
    await g.put(BASE + "v", new Response(v));
  } catch (err) { /* offline, or a bad download: the saved copy stays */ }
}

self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || !u.href.startsWith(BASE)) return;
  if (e.request.mode === "navigate") {
    e.respondWith((async () => {
      if (!u.searchParams.has("setup")) {
        const saved = await (await caches.open(GUIDE)).match(BASE + "guide.html");
        if (saved) return saved;
      }
      try { const r = await fetch(e.request); if (r.ok) return r; } catch (err) { /* offline */ }
      return (await caches.open(SHELL)).match(BASE);
    })());
    e.waitUntil(update());
    return;
  }
  e.respondWith((async () => {
    try { return await fetch(e.request); } catch (err) { return (await (await caches.open(SHELL)).match(e.request, { ignoreSearch: true })) || Response.error(); }
  })());
});
