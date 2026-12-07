// Aktarıcıyı dener: node aktarici/dene.mjs
// Kendi aktarıcısını rastgele bir kapıda açar, akışı ve sınırları kontrol eder, kapatır.
import assert from "node:assert/strict";

process.env.PORT = "0";
process.env.ADRES = "127.0.0.1";
process.env.ERISIM = "deneme-anahtari-123";
const { server } = await import("./sunucu.mjs");
await new Promise((r) => (server.listening ? r() : server.once("listening", r)));
const base = `http://127.0.0.1:${server.address().port}/a/deneme-anahtari-123`;
const call = async (path, init) => {
  const res = await fetch(base + path, init);
  const text = await res.text();
  return {
    status: res.status,
    body: text ? JSON.parse(text) : null,
    cors: res.headers.get("access-control-allow-origin"),
  };
};
const kutu = "A".repeat(22);
const paket = "B".repeat(156);

assert.deepEqual((await call("")).body, { "pounfy-aktarici": 1 });
assert.equal((await call("")).cors, "*");
// Erişim anahtarı yanlışsa hiçbir şey yok.
assert.equal((await fetch(base.replace("deneme-anahtari-123", "yanlis-anahtar-0000"))).status, 404);
assert.equal((await fetch(base.replace("/a/deneme-anahtari-123", "/"))).status, 404);

assert.deepEqual((await call(`/kutu/${kutu}`)).body, { paketler: [] });
assert.equal((await call(`/kutu/${kutu}`, { method: "POST", body: paket })).status, 201);
assert.equal((await call(`/kutu/${kutu}`, { method: "POST", body: paket })).body.durum, "vardi");
assert.equal((await call(`/kutu/${kutu}`, { method: "POST", body: "C".repeat(200) })).status, 201);
// Geçersiz paketler ve kutular
assert.equal((await call(`/kutu/${kutu}`, { method: "POST", body: "kısa" })).status, 400);
assert.equal((await call(`/kutu/${kutu}`, { method: "POST", body: "D".repeat(5000) })).status, 400);
assert.equal(
  (await call(`/kutu/${kutu}`, { method: "POST", body: "<script>".repeat(30) })).status,
  400,
);
assert.equal((await call(`/kutu/kisa`)).status, 404);
// Başka kutu bu paketleri görmez.
assert.deepEqual((await call(`/kutu/${"Z".repeat(22)}`)).body, { paketler: [] });

const got = (await call(`/kutu/${kutu}`)).body.paketler;
assert.deepEqual(
  got.map((x) => x.p),
  [paket, "C".repeat(200)],
);
// Alındı bildirilmeden silinmez; bildirilince silinir.
assert.equal((await call(`/kutu/${kutu}`)).body.paketler.length, 2);
assert.equal(
  (await call(`/kutu/${kutu}/sil`, { method: "POST", body: JSON.stringify([got[0].n]) })).status,
  200,
);
assert.deepEqual(
  (await call(`/kutu/${kutu}`)).body.paketler.map((x) => x.p),
  ["C".repeat(200)],
);
assert.equal((await call(`/kutu/${kutu}/sil`, { method: "POST", body: "bozuk" })).status, 400);
// Kutu sınırı
for (let i = 0; i < 99; i++) {
  await call(`/kutu/${kutu}`, {
    method: "POST",
    body: "E".repeat(150) + String(i).padStart(3, "0"),
  });
}
assert.equal((await call(`/kutu/${kutu}`, { method: "POST", body: "F".repeat(160) })).status, 507);
// Hız sınırı: bir dakikada 240 istekten sonrası reddedilir.
let limited = 0;
for (let i = 0; i < 150; i++) if ((await call("")).status === 429) limited++;
assert.ok(limited > 0, "hız sınırı devreye girmeli");

server.close();
console.log(
  "tamam: aktarıcı paket alıyor, veriyor, siliyor; erişim anahtarı ve sınırlar çalışıyor",
);
