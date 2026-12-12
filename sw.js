// Mudar a versão sempre que se publicar ficheiros novos.
const CACHE = "arca-61";
const LIB = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js";
const FICHEIROS = ["./", "estilo.css", "app.js", "vidro.js", "lente.js", "logica.js", "config.js", "manifest.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png", LIB];
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FICHEIROS.map(f => new Request(f, { cache: "reload" }))))); });
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("arca-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || (!u.href.startsWith(self.registration.scope) && u.href !== LIB)) return;
  // Rede primeiro; sem rede, usa a cópia. O no-cache evita misturar ficheiros novos com antigos (o GitHub Pages deixa guardá-los 10 min).
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    if (u.href === LIB) return (await c.match(LIB)) ?? fetch(e.request);
    try { const r = await fetch(e.request, { cache: "no-cache" }); if (r.ok) c.put(e.request, r.clone()); return r; }
    catch (erro) { const r = await c.match(e.request.mode === "navigate" ? "./" : e.request, { ignoreSearch: true }); if (r) return r; throw erro; }
  })());
});
