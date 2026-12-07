// Aktarıcıyı dener: node aktarici/dene.mjs
// Kendi aktarıcısını rastgele bir kapıda açar, akışı ve sınırları kontrol eder, kapatır.
import assert from "node:assert/strict";

process.env.PORT = "0";
process.env.ADRES = "127.0.0.1";
process.env.ORAN = "100000"; // testte hız sınırı yüksek; sınır en sonda ayrıca denenir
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
// Oda kutusu: okununca silinmez, herkes okur; ?sonra=n ile yalnızca yenileri gelir.
const oda = "R".repeat(22);
const op = (i) => "P".repeat(60) + String(i).padStart(4, "0");
assert.deepEqual((await call(`/oda/${oda}`)).body, { paketler: [], son: 0 });
assert.equal((await call(`/oda/${oda}?saat=1`, { method: "POST", body: op(1) })).status, 201);
assert.equal((await call(`/oda/${oda}`, { method: "POST", body: op(2) })).body.n, 2);
assert.equal((await call(`/oda/${oda}`, { method: "POST", body: op(2) })).body.durum, "vardi");
assert.equal((await call(`/oda/${oda}`, { method: "POST", body: "x".repeat(7000) })).status, 400);
let got2 = (await call(`/oda/${oda}`)).body;
assert.deepEqual(
  got2.paketler.map((x) => x.p),
  [op(1), op(2)],
);
assert.equal(got2.son, 2);
assert.equal((await call(`/oda/${oda}`)).body.paketler.length, 2); // okumak silmez
assert.deepEqual(
  (await call(`/oda/${oda}?sonra=1`)).body.paketler.map((x) => x.p),
  [op(2)],
);
assert.equal((await call(`/oda/${oda}`, { method: "DELETE" })).status, 405);
// Halka: 500'ü geçince en eskiler düşer.
for (let i = 3; i <= 503; i++) await call(`/oda/${oda}`, { method: "POST", body: op(i) });
const all = [];
for (let after = 0; ;) {
  const page = (await call(`/oda/${oda}?sonra=${after}`)).body;
  if (!page.paketler.length) break;
  all.push(...page.paketler);
  after = page.paketler.at(-1).n;
}
assert.equal(all.length, 500);
assert.equal(all[0].p, op(4));

// Hız sınırı: ayrı bir aktarıcıda (ORAN=20) dakikada 20 istekten sonrası reddedilir.
{
  const { spawn } = await import("node:child_process");
  const child = spawn(process.execPath, [new URL("./sunucu.mjs", import.meta.url).pathname], {
    env: { ...process.env, PORT: "0", ADRES: "127.0.0.1", ERISIM: "oran-deneme-123", ORAN: "20" },
  });
  const url = await new Promise((resolve, reject) => {
    let out = "";
    child.stdout.on("data", (d) => {
      out += d;
      const m = /http:\/\/localhost:(\d+)(\/a\/\S+)/.exec(out);
      if (m) resolve(`http://127.0.0.1:${m[1]}${m[2]}`);
    });
    child.on("exit", () => reject(new Error("aktarıcı açılmadı")));
  });
  let limited = 0;
  for (let i = 0; i < 30; i++) if ((await fetch(url)).status === 429) limited++;
  child.kill();
  assert.ok(limited >= 9, `hız sınırı devreye girmeli (${limited})`);
}

server.close();
console.log(
  "tamam: aktarıcı paket alıyor, veriyor, siliyor; erişim anahtarı ve sınırlar çalışıyor",
);
