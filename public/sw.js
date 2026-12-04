// pervay service worker: /yakin sayfası internet yokken de açılsın diye
// o sayfayı ve gereken dosyaları önbellekte tutar. Mesaj ya da kişisel veri saklamaz.
const CACHE = "pervay-v1";
const OFFLINE_PAGE = "/yakin";
const STATIC = [
  "/logo.svg",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/apple-touch-icon.png",
];
const FILE_RE = /\.(?:js|mjs|css|svg|png|ico|woff2?)$/;

function sameOrigin(url) {
  return new URL(url, self.location.origin).origin === self.location.origin;
}

// /yakin sayfasını ve ona bağlı tüm dosyaları (JS içindeki import'lar dahil) önbelleğe alır.
async function refresh() {
  const cache = await caches.open(CACHE);
  let res;
  try {
    res = await fetch(OFFLINE_PAGE, { cache: "no-store" });
  } catch {
    return;
  }
  if (!res.ok) return;
  const html = await res.clone().text();
  await cache.put(OFFLINE_PAGE, res);

  const queue = [...STATIC];
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const u = new URL(m[1], self.location.origin);
    if (u.origin === self.location.origin && FILE_RE.test(u.pathname)) queue.push(u.pathname);
  }
  const seen = new Set();
  while (queue.length && seen.size < 400) {
    const path = queue.shift();
    if (seen.has(path)) continue;
    seen.add(path);
    try {
      let r = await cache.match(path);
      if (!r) {
        r = await fetch(path);
        if (!r.ok) continue;
        await cache.put(path, r.clone());
      }
      if (/\.m?js$/.test(path)) {
        const code = await r.text();
        const re = /(?:import|from)\s*\(?\s*["']([^"']+\.m?js)["']/g;
        for (const m of code.matchAll(re)) {
          const u = new URL(m[1], self.location.origin + path);
          if (u.origin === self.location.origin) queue.push(u.pathname);
        }
      }
    } catch {
      // ağ yoksa ya da dosya yoksa geç
    }
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(refresh().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "guncelle") event.waitUntil(refresh());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Sayfalar: önce ağ; ağ yoksa önbellek. İnternetsizken diğer sayfalar yakın sohbete yönlenir.
  if (req.mode === "navigate" && url.origin === self.location.origin) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && url.pathname === OFFLINE_PAGE) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(OFFLINE_PAGE, copy));
          }
          return res;
        })
        .catch(async () => {
          if (url.pathname === OFFLINE_PAGE) {
            const hit = await caches.match(OFFLINE_PAGE);
            if (hit) return hit;
            return new Response(
              "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'>" +
                "<p style='font:16px system-ui;padding:24px'>İnternet yok. pervay'ı bir kez internetle açınca bu sayfa internetsiz de çalışır.</p>",
              { status: 503, headers: { "content-type": "text/html; charset=utf-8" } },
            );
          }
          return Response.redirect(OFFLINE_PAGE, 302);
        }),
    );
    return;
  }

  // Derlenmiş dosyalar ve yazı tipleri: önce önbellek, yoksa ağdan alıp sakla.
  const isFile = sameOrigin(req.url) && FILE_RE.test(url.pathname);
  const isFont = url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
  if (!isFile && !isFont) return;
  event.respondWith(
    caches.match(isFile ? url.pathname : req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok || res.type === "opaque") {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(isFile ? url.pathname : req, copy));
          }
          return res;
        }),
    ),
  );
});
