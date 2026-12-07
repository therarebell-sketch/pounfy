// pounfy service worker: /yakin (sunucusuz konuş) ve /m (mühürlü mesaj) internet yokken de
// açılsın diye bu sayfaları ve gereken dosyaları önbellekte tutar. Mesaj ya da kişisel veri saklamaz.
const CACHE = "pervay-v5"; // değişince eski önbellek silinir
const OFFLINE_PAGE = "/yakin";
const OFFLINE_PAGES = ["/yakin", "/m", "/muhur"];
const STATIC = [
  "/logo.svg",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/apple-touch-icon.png",
];
const FILE_RE = /\.(?:js|mjs|css|svg|png|ico|woff2?)$/;

const hashed = (path) => path.startsWith("/assets/");

function sameOrigin(url) {
  return new URL(url, self.location.origin).origin === self.location.origin;
}

// İnternetsiz sayfaları ve onlara bağlı tüm dosyaları (JS içindeki import'lar dahil) önbelleğe alır.
async function refresh() {
  const cache = await caches.open(CACHE);
  const queue = [...STATIC];
  for (const page of OFFLINE_PAGES) {
    let res;
    try {
      res = await fetch(page, { cache: "no-store" });
    } catch {
      return;
    }
    if (!res.ok) continue;
    const html = await res.clone().text();
    await cache.put(page, res);
    for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      const u = new URL(m[1], self.location.origin);
      if (u.origin === self.location.origin && FILE_RE.test(u.pathname)) queue.push(u.pathname);
    }
  }
  const seen = new Set();
  while (queue.length && seen.size < 400) {
    const path = queue.shift();
    if (seen.has(path)) continue;
    seen.add(path);
    try {
      // Adı içeriğe göre değişen derleme dosyaları (/assets/) hiç değişmez; önbellekteyse yeniden
      // indirilmez. Logo, simgeler gibi sabit adlı dosyalar ise her seferinde tazelenir.
      let r = hashed(path) ? await cache.match(path) : undefined;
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
          if (res.ok && OFFLINE_PAGES.includes(url.pathname)) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(url.pathname, copy));
          }
          return res;
        })
        .catch(async () => {
          if (OFFLINE_PAGES.includes(url.pathname)) {
            const hit = await caches.match(url.pathname);
            if (hit) return hit;
            return new Response(
              "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'>" +
                "<p style='font:16px system-ui;padding:24px'>İnternet yok. Siteyi bir kez internetle açınca bu sayfa internetsiz de çalışır.</p>",
              { status: 503, headers: { "content-type": "text/html; charset=utf-8" } },
            );
          }
          return Response.redirect(OFFLINE_PAGE, 302);
        }),
    );
    return;
  }

  if (!sameOrigin(req.url) || !FILE_RE.test(url.pathname)) return;
  const key = url.pathname;
  const save = (res) => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(key, copy));
    }
    return res;
  };

  // Derleme dosyaları: önce önbellek (adları içerikle değiştiği için hep günceldir).
  if (hashed(key)) {
    event.respondWith(caches.match(key).then((hit) => hit || fetch(req).then(save)));
    return;
  }
  // Logo, simgeler, manifest: önce ağ (güncel olan gelsin), ağ yoksa önbellek.
  event.respondWith(
    fetch(req)
      .then(save)
      .catch(() => caches.match(key).then((hit) => hit || Response.error())),
  );
});

