#!/usr/bin/env node
// pounfy aktarıcısı: Mühür'ün mühürlü paketlerini iki cihaz arasında taşıyan küçük sunucu.
//
//   node aktarici/sunucu.mjs
//
// Ne yapar: bir cihazın bıraktığı şifreli paketi, eşleştiği cihaz gelip alana kadar bellekte
// tutar. Oda kutularında (/oda/) paketler alınınca silinmez; odadaki herkes okuyabilsin diye
// süreleri dolana kadar bekler. Ne yapamaz: paketleri açamaz, değiştiremez, sahtesini üretemez (anahtarlar yalnızca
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
//   ORAN    bir IP adresinin dakikada en çok kaç istek gönderebileceği (varsayılan 240)

import { randomBytes } from "node:crypto";
import { createServer } from "node:http";

const PORT = Number(process.env.PORT ?? 8790);
const HOST = process.env.ADRES ?? "0.0.0.0";
const KEY = process.env.ERISIM || randomBytes(18).toString("base64url");
const TTL_MS = Math.min(72, Math.max(1, Number(process.env.SAAT ?? 72))) * 3600_000;

const MAX_PACKET = 700; // karakter; en uzun mühürlü paket 412
const MAX_PER_BOX = 100;
const MAX_BOXES = 50_000;
const RATE = Math.max(10, Number(process.env.ORAN ?? 240)); // IP başına dakikadaki istek
const ID_RE = /^[A-Za-z0-9_-]{22}$/;
const PACKET_RE = /^[A-Za-z0-9_~-]{90,700}$/;
// Oda paketleri: en uzun oda mesajı ~5.500 karakter.
const ROOM_PACKET_RE = /^[A-Za-z0-9_-]{40,6000}$/;
const MAX_PER_ROOM = 500; // dolunca en eski paket düşer
const MAX_LIST = 200; // tek yanıtta en çok paket
const MAX_CHARS = 200_000_000; // bellekteki bütün paketlerin toplam boyu (~200 MB)
if (!/^[A-Za-z0-9_-]{8,128}$/.test(KEY)) {
  console.error("ERISIM yalnızca harf, rakam, - ve _ içermeli; en az 8 karakter olmalı.");
  process.exit(1);
}

/** kutu kimliği → { n: sıradaki numara, items: [{ n, p, exp }] } ; yalnızca bellekte */
const boxes = new Map();
/** oda kutusu kimliği → { n, items: [{ n, p, exp }] } ; yalnızca bellekte */
const rooms = new Map();
/** IP → { count, reset } ; hız sınırı için, bir dakikada sıfırlanır */
const hits = new Map();
let chars = 0;

function purge(now = Date.now()) {
  for (const map of [boxes, rooms]) {
    for (const [id, box] of map) {
      const keep = box.items.filter((x) => x.exp > now);
      for (const x of box.items) if (x.exp <= now) chars -= x.p.length;
      box.items = keep;
      if (box.items.length === 0) map.delete(id);
    }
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

    // Oda kutusu: GET ?sonra=n → n'den sonraki paketler; POST ?saat=h → h saat bekleyen paket.
    const r = /^\/oda\/([^/]+)$/.exec(rest);
    if (r) {
      if (!ID_RE.test(r[1])) return send(res, 404, { hata: "yok" });
      const id = r[1];
      const now = Date.now();
      const query = new URL(req.url ?? "/", "http://x").searchParams;
      if (req.method === "GET") {
        const after = Math.max(0, Number.parseInt(query.get("sonra") ?? "0", 10) || 0);
        const room = rooms.get(id);
        const items = room ? room.items.filter((x) => x.exp > now && x.n > after) : [];
        return send(res, 200, {
          paketler: items.slice(0, MAX_LIST).map((x) => ({ n: x.n, p: x.p })),
          son: room ? room.n : 0,
        });
      }
      if (req.method === "POST") {
        const packet = (await readBody(req, 6016)).trim();
        if (!ROOM_PACKET_RE.test(packet)) return send(res, 400, { hata: "gecersiz" });
        const hours = Math.min(
          72,
          Math.max(1, Number.parseInt(query.get("saat") ?? "24", 10) || 24),
        );
        let room = rooms.get(id);
        if (!room) {
          if (boxes.size + rooms.size >= MAX_BOXES) return send(res, 507, { hata: "dolu" });
          rooms.set(id, (room = { n: 0, items: [] }));
        }
        if (room.items.some((x) => x.p === packet)) return send(res, 200, { durum: "vardi" });
        if (chars + packet.length > MAX_CHARS) return send(res, 507, { hata: "dolu" });
        room.items.push({ n: ++room.n, p: packet, exp: now + Math.min(hours * 3600_000, TTL_MS) });
        chars += packet.length;
        while (room.items.length > MAX_PER_ROOM) chars -= room.items.shift().p.length;
        return send(res, 201, { durum: "ok", n: room.n });
      }
      return send(res, 405, { hata: "yontem" });
    }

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
      if (chars + packet.length > MAX_CHARS) return send(res, 507, { hata: "dolu" });
      box.items.push({ n: ++box.n, p: packet, exp: now + TTL_MS });
      chars += packet.length;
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
        for (const x of box.items) if (list.includes(x.n)) chars -= x.p.length;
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
