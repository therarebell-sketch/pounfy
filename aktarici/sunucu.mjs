#!/usr/bin/env node
// pounfy aktarıcısı: Mühür'ün mühürlü paketlerini iki cihaz arasında taşıyan küçük sunucu.
//
//   node aktarici/sunucu.mjs
//
// Ne yapar: bir cihazın bıraktığı şifreli paketi, eşleştiği cihaz gelip alana kadar bellekte
// tutar. Ne yapamaz: paketleri açamaz, değiştiremez, sahtesini üretemez (anahtarlar yalnızca
// eşleşen iki cihazdadır). Ne görür: bağlananların IP adresini, kutu kimliklerini, paketlerin
// boyutunu ve zamanını.
//
// - Bağımlılığı ve veritabanı yoktur; Node.js 20+ yeter.
// - Hiçbir şeyi diske yazmaz, kayıt (log) tutmaz. Kapanınca bekleyen paketler silinir.
// - Adresin içindeki erişim anahtarını bilmeyen aktarıcıyı kullanamaz.
// - Bu dosyayı çalıştıran kişi aktarıcının işletenidir (bkz. docs/KURULUM.md → Sorumluluk).
//
// Ayarlar (ortam değişkenleri):
//   PORT    dinlenecek kapı (varsayılan 8790)
//   ADRES   dinlenecek arayüz (varsayılan 0.0.0.0)
//   ERISIM  erişim anahtarı; verilmezse her açılışta yenisi üretilir ve ekrana yazılır
//   SAAT    bir paketin en çok bekleyeceği süre, saat (varsayılan 72)

import { randomBytes } from "node:crypto";
import { createServer } from "node:http";

const PORT = Number(process.env.PORT ?? 8790);
const HOST = process.env.ADRES ?? "0.0.0.0";
const KEY = process.env.ERISIM || randomBytes(18).toString("base64url");
const TTL_MS = Math.min(72, Math.max(1, Number(process.env.SAAT ?? 72))) * 3600_000;

const MAX_PACKET = 700; // karakter; en uzun mühürlü paket 412
const MAX_PER_BOX = 100;
const MAX_BOXES = 50_000;
const RATE = 240; // IP başına dakikadaki istek
const ID_RE = /^[A-Za-z0-9_-]{22}$/;
const PACKET_RE = /^[A-Za-z0-9_~-]{90,700}$/;
if (!/^[A-Za-z0-9_-]{8,128}$/.test(KEY)) {
  console.error("ERISIM yalnızca harf, rakam, - ve _ içermeli; en az 8 karakter olmalı.");
  process.exit(1);
}

/** kutu kimliği → { n: sıradaki numara, items: [{ n, p, exp }] } ; yalnızca bellekte */
const boxes = new Map();
/** IP → { count, reset } ; hız sınırı için, bir dakikada sıfırlanır */
const hits = new Map();

function purge(now = Date.now()) {
  for (const [id, box] of boxes) {
    box.items = box.items.filter((x) => x.exp > now);
    if (box.items.length === 0) boxes.delete(id);
  }
  for (const [ip, h] of hits) if (h.reset <= now) hits.delete(ip);
}
setInterval(purge, 60_000).unref();

function limited(ip) {
  const now = Date.now();
  let h = hits.get(ip);
  if (!h || h.reset <= now) hits.set(ip, (h = { count: 0, reset: now + 60_000 }));
  return ++h.count > RATE;
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

function send(res, status, body) {
  const text = body === undefined ? "" : JSON.stringify(body);
  res.writeHead(status, { ...CORS, ...(text ? { "Content-Type": "application/json" } : {}) });
  res.end(text);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      // Biraz büyük gövde okunup reddedilir (istemci düzgün bir yanıt alsın);
      // çok büyük gövdede bağlantı kesilir.
      if (size > limit * 64) req.destroy();
      else if (size <= limit) chunks.push(c);
    });
    req.on("end", () =>
      size > limit ? reject(new Error("buyuk")) : resolve(Buffer.concat(chunks).toString("utf8")),
    );
    req.on("error", reject);
    req.on("close", () => reject(new Error("kesildi")));
  });
}

const PREFIX = `/a/${KEY}`;

const server = createServer(async (req, res) => {
  try {
    if (req.method === "OPTIONS") return send(res, 204);
    if (limited(req.socket.remoteAddress ?? "?")) return send(res, 429, { hata: "yavasla" });
    const path = new URL(req.url ?? "/", "http://x").pathname;
    // Erişim anahtarını bilmeyene aktarıcının varlığı bile söylenmez.
    if (path !== PREFIX && !path.startsWith(`${PREFIX}/`)) return send(res, 404, { hata: "yok" });
    const rest = path.slice(PREFIX.length).replace(/\/+$/, "");

    if (rest === "" && req.method === "GET") return send(res, 200, { "pounfy-aktarici": 1 });

    const m = /^\/kutu\/([^/]+)(\/sil)?$/.exec(rest);
    if (!m || !ID_RE.test(m[1])) return send(res, 404, { hata: "yok" });
    const id = m[1];
    const now = Date.now();

    if (req.method === "GET" && !m[2]) {
      const box = boxes.get(id);
      const items = box ? box.items.filter((x) => x.exp > now) : [];
      return send(res, 200, { paketler: items.map((x) => ({ n: x.n, p: x.p })) });
    }

    if (req.method === "POST" && !m[2]) {
      const packet = (await readBody(req, MAX_PACKET + 16)).trim();
      if (!PACKET_RE.test(packet)) return send(res, 400, { hata: "gecersiz" });
      let box = boxes.get(id);
      if (!box) {
        if (boxes.size >= MAX_BOXES) return send(res, 507, { hata: "dolu" });
        boxes.set(id, (box = { n: 0, items: [] }));
      }
      if (box.items.some((x) => x.p === packet)) return send(res, 200, { durum: "vardi" });
      if (box.items.length >= MAX_PER_BOX) return send(res, 507, { hata: "kutu_dolu" });
      box.items.push({ n: ++box.n, p: packet, exp: now + TTL_MS });
      return send(res, 201, { durum: "ok" });
    }

    if (req.method === "POST" && m[2]) {
      let list;
      try {
        list = JSON.parse(await readBody(req, 4096));
      } catch {
        return send(res, 400, { hata: "gecersiz" });
      }
      if (!Array.isArray(list) || !list.every((n) => Number.isInteger(n))) {
        return send(res, 400, { hata: "gecersiz" });
      }
      const box = boxes.get(id);
      if (box) {
        box.items = box.items.filter((x) => !list.includes(x.n));
        if (box.items.length === 0) boxes.delete(id);
      }
      return send(res, 200, { durum: "ok" });
    }

    return send(res, 405, { hata: "yontem" });
  } catch {
    if (!res.headersSent) send(res, 400, { hata: "gecersiz" });
  }
});

server.listen(PORT, HOST, () => {
  const port = server.address().port;
  console.log("pounfy aktarıcısı çalışıyor.");
  console.log(`  bu bilgisayardan : http://localhost:${port}${PREFIX}`);
  console.log(`  dışarıdan        : http(s)://<alan adınız ya da IP adresiniz>${PREFIX}`);
  console.log('Bu adresi Mühür\'deki "aktarıcı adresi" kutusuna yazın. Adresi bilen herkes');
  console.log("aktarıcıyı kullanabilir; yalnızca güvendiğiniz kişilerle paylaşın.");
  console.log("Telefonlar için adresin https olması gerekir (bkz. docs/KURULUM.md).");
});

export { server, KEY };
