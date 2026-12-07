// Veritabanı kurulum dosyasını (docs/kurulum.sql) boş bir PostgreSQL üzerinde dener.
// Gerçek bir sunucu gerekmez: PGlite, PostgreSQL'i bu bilgisayarda bellekte çalıştırır.
//
//   npm i --no-save @electric-sql/pglite
//   node docs/dene-sql.mjs
//
// Kontrol ettikleri: dosya hatasız kuruluyor mu, oda açma / mesaj / yetki / mühür akışı
// çalışıyor mu, tablolar ve yardımcı fonksiyonlar tarayıcıya (anon rolüne) kapalı mı.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const db = new PGlite({ extensions: { pgcrypto } });
// Supabase'de hazır gelen roller ve şema:
await db.exec(
  "create role anon nologin; create role authenticated nologin; create schema if not exists extensions; grant usage on schema extensions to public;",
);
await db.exec(readFileSync(new URL("./kurulum.sql", import.meta.url), "utf8"));

const one = async (sql, params) => Object.values((await db.query(sql, params)).rows[0])[0];
const id = createHash("sha256").update("pervay-oda:deneme").digest("hex");
const auth = "A".repeat(43);
const kurucu = randomUUID();
const uye = randomUUID();

await db.exec("set role anon"); // tarayıcının rolü
assert.equal(await one("select room_join($1,$2,$3,$4)", [id, auth, kurucu, "aaaaaaaaaaaaaaaa.e1:eA=="]), true);
assert.equal(await one("select room_join($1,$2,$3,$4)", [id, auth, uye, "bbbbbbbbbbbbbbbb.e1:eA=="]), true);
assert.equal(
  await one("select room_join($1,$2,$3,$4)", [id, "B".repeat(43), randomUUID(), "cccccccccccccccc.e1:eA=="]),
  false,
  "yanlış parola kabul edilmemeli",
);
assert.equal(await one("select room_send($1,$2,$3,$4)", [id, auth, kurucu, "e1:sifreli"]), "ok");
const poll = await one("select room_poll($1,$2,$3,0)", [id, auth, uye]);
assert.equal(poll.rol, "uye");
assert.equal(poll.messages.length, 1);
assert.deepEqual(poll.members.map((m) => m.rol), ["kurucu", "uye"]);
assert.equal(await one("select room_settings($1,$2,$3,true,true,72,30)", [id, auth, uye]), "yonetici_degil");
assert.equal(await one("select room_destroy($1,$2,$3)", [id, auth, uye]), "yonetici_degil");
assert.deepEqual((await one("select room_drops_get($1,$2,$3,$4,0)", [id, auth, kurucu, "kutuDeneme1"])).drops, []);
assert.equal(await one("select muhur_birak($1,$2)", ["kutuDeneme1", "A".repeat(60)]), "ok");
assert.equal((await one("select room_drops_get($1,$2,$3,$4,0)", [id, auth, kurucu, "kutuDeneme1"])).drops.length, 1);
assert.equal(await one("select room_destroy($1,$2,$3)", [id, auth, kurucu]), "ok");
for (const sql of ["select * from rooms", "select * from room_messages", "select room_check('abc','x')", "select room_cleanup()"]) {
  await assert.rejects(db.query(sql), /permission denied/, `tarayıcıya kapalı olmalı: ${sql}`);
}
console.log("tamam: veritabanı kurulumu ve oda akışı çalışıyor, tablolar tarayıcıya kapalı");
