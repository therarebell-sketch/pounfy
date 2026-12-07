// pounfy'nin sunucu gerektirmeyen araçları (yakın + mühür) için ayrı, statik derleme.
// Çıktı düz dosyalardır: herhangi bir statik barındırmaya konur ya da tek dosya olarak açılır.
// Veritabanı, sunucu kodu ya da ağ çağrısı içermez.
//
//   npm run sunucusuz        → dist-sunucusuz/  (klasör; https üzerinden yayınlanır, internetsiz açılır)
//   npm run sunucusuz:tek    → dist-sunucusuz/tek/pounfy.html (iki araç tek dosyada, ağa kapalı)
//                              dist-sunucusuz/tek/pounfy-aktarici.html (aktarıcılı Mühür)
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const here = __dirname;
const out = path.resolve(here, "../dist-sunucusuz");
const ICONS = [
  "icon-192.png",
  "icon-512.png",
  "icon-maskable-512.png",
  "apple-touch-icon.png",
  "favicon.ico",
];

function walk(dir: string, base = dir): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory()
      ? walk(full, base)
      : [path.relative(base, full).split(path.sep).join("/")];
  });
}

/** Simgeleri kopyalar ve derlenen dosyaların listesiyle internetsiz çalışma betiğini (sw.js) yazar. */
function offline(): Plugin {
  return {
    name: "pounfy-sunucusuz-offline",
    apply: "build",
    closeBundle() {
      mkdirSync(out, { recursive: true });
      for (const f of ICONS) copyFileSync(path.resolve(here, "../public", f), path.join(out, f));
      copyFileSync(
        path.join(here, "statik/manifest.webmanifest"),
        path.join(out, "manifest.webmanifest"),
      );
      const files = walk(out).filter((f) => f !== "sw.js" && !f.startsWith("tek/"));
      const hash = createHash("sha256");
      for (const f of files) hash.update(f).update(String(statSync(path.join(out, f)).size));
      const sw = `// pounfy sunucusuz araçlar: dosyaları cihazda saklar, böylece sayfalar internetsiz açılır.
// Mesaj ya da kişisel veri saklamaz. Otomatik üretilir (sunucusuz/vite.config.ts).
const CACHE = "pounfy-sunucusuz-${hash.digest("hex").slice(0, 12)}";
const FILES = ${JSON.stringify(files)};
const abs = (f) => new URL(f, self.registration.scope).href;
self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(FILES.map(abs))).then(() => self.skipWaiting()),
  );
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith("pounfy-sunucusuz-") && k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  const key = url.pathname.endsWith("/") ? url.origin + url.pathname + "index.html" : url.origin + url.pathname;
  e.respondWith(caches.match(key).then((hit) => hit || fetch(e.request)));
});
`;
      writeFileSync(path.join(out, "sw.js"), sw);
    },
  };
}

// POUNFY_TEK=1: ağa kapalı tek dosya. POUNFY_TEK=aktarici: aktarıcılı Mühür tek dosyası.
const single = process.env.POUNFY_TEK;
const relaySingle = single === "aktarici";

export default defineConfig({
  root: here,
  base: "./",
  publicDir: false,
  plugins: [react(), tailwindcss(), ...(single ? [] : [offline()])],
  resolve: {
    // Gizli oda (Supabase) sayfası sitedeki oda koduyla aynıdır; yönlendirici, Supabase istemcisi
    // ve oda adresi burada sunucusuz pakete uygun küçük karşılıklarıyla değiştirilir.
    alias: [
      { find: /^@tanstack\/react-router$/, replacement: path.resolve(here, "shim/router.tsx") },
      {
        find: /^@\/integrations\/supabase\/client$/,
        replacement: path.resolve(here, "shim/supabase.ts"),
      },
      { find: /^@\/lib\/oda-adres$/, replacement: path.resolve(here, "shim/oda-adres.ts") },
      { find: /^@\//, replacement: path.resolve(here, "../src") + "/" },
    ],
  },
  // Aktarıcıyla konuşan kod, ağa kapalı tek dosyaya derleme sırasında hiç girmez.
  define: {
    __AKTARICI__: JSON.stringify(!single || relaySingle),
    __SUPABASE__: JSON.stringify(!single),
  },
  build: single
    ? {
        outDir: path.join(out, "tek"),
        emptyOutDir: !relaySingle,
        assetsInlineLimit: 100_000_000,
        cssCodeSplit: false,
        modulePreload: false,
        rollupOptions: {
          input: path.resolve(here, relaySingle ? "tek/aktarici.html" : "tek/index.html"),
          output: { inlineDynamicImports: true },
        },
      }
    : {
        outDir: out,
        emptyOutDir: true,
        rollupOptions: {
          input: {
            index: path.resolve(here, "index.html"),
            yakin: path.resolve(here, "yakin/index.html"),
            muhur: path.resolve(here, "muhur/index.html"),
            aktarici: path.resolve(here, "aktarici/index.html"),
            oda: path.resolve(here, "oda/index.html"),
            "oda-cihaz": path.resolve(here, "oda/cihaz/index.html"),
            "oda-aktarici": path.resolve(here, "oda/aktarici/index.html"),
            "oda-supabase": path.resolve(here, "oda/supabase/index.html"),
            nasil: path.resolve(here, "nasil/index.html"),
          },
        },
      },
});
