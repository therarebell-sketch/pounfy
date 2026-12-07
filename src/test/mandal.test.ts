import { describe, expect, it } from "vitest";
import {
  cleanRelay,
  finishInvite,
  generateKeyPair,
  inviteCode,
  joinInvite,
  looksLikePacket,
  MAX_SKIP,
  MAX_TEXT_BYTES,
  openMessage,
  parseInvite,
  replyBox,
  sealMessage,
  sessionFromJSON,
  sessionToJSON,
  type Session,
} from "@/lib/mandal";

async function pair() {
  const inviter = await generateKeyPair();
  const code = inviteCode(inviter.pub, "ayşe");
  const j = (await joinInvite(code, "mert"))!;
  const f = (await finishInvite(inviter, j.reply))!;
  return { a: f.session, b: j.session, j, f, inviter };
}

describe("mühür: eşleşme", () => {
  it("iki taraf aynı güvenlik kodunu görür, adlar karşıya geçer", async () => {
    const { j, f } = await pair();
    expect(j.code).toBe(f.code);
    expect(j.code).toMatch(/^(\d{5} ){5}\d{5}$/);
    expect(j.inviterName).toBe("ayşe");
    expect(f.joinerName).toBe("mert");
  });

  it("davet kodu bağlantı içinden de okunur; bozuk kod reddedilir", async () => {
    const kp = await generateKeyPair();
    const code = inviteCode(kp.pub, "x");
    expect(parseInvite(`https://ornek.test/m#${code}`)?.name).toBe("x");
    expect(parseInvite(code.slice(0, -3))).toBeNull();
    expect(parseInvite("pv1~abc")).toBeNull();
    expect(await joinInvite("pd1~" + "A".repeat(44), "m")).toBeNull(); // sıfır anahtar
  });

  it("başka bir davete ait ya da değiştirilmiş yanıt kabul edilmez", async () => {
    const { j } = await pair();
    const other = await generateKeyPair();
    expect(await finishInvite(other, j.reply)).toBeNull();
    const i = j.reply.length - 20;
    const bad = j.reply.slice(0, i) + (j.reply[i] === "A" ? "B" : "A") + j.reply.slice(i + 1);
    const { inviter } = await pair();
    expect(await finishInvite(inviter, bad)).toBeNull();
  });

  it("araya giren biri varsa güvenlik kodları tutmaz", async () => {
    const ayse = await generateKeyPair();
    const araci = await generateKeyPair();
    // Mert, Ayşe'nin yerine aracının davetini alıyor; aracı da Ayşe'ye kendi yanıtını veriyor.
    const mert = (await joinInvite(inviteCode(araci.pub, "ayşe"), "mert"))!;
    const sahte = (await joinInvite(inviteCode(ayse.pub, "ayşe"), "mert"))!;
    const ayseTarafi = (await finishInvite(ayse, sahte.reply))!;
    expect(mert.code).not.toBe(ayseTarafi.code);
  });
});

describe("mühür: aktarıcı kutuları", () => {
  it("iki tarafın gelen/giden kutuları karşılıklı aynıdır; davet aktarıcı adresini taşır", async () => {
    const inviter = await generateKeyPair();
    const code = inviteCode(inviter.pub, "ayşe", "https://aktarici.ornek.test/a/anahtar");
    expect(parseInvite(code)?.relay).toBe("https://aktarici.ornek.test/a/anahtar");
    const j = (await joinInvite(code, "mert"))!;
    const f = (await finishInvite(inviter, j.reply))!;
    expect(j.relay).toBe("https://aktarici.ornek.test/a/anahtar");
    expect(j.inbox).toBe(f.outbox);
    expect(j.outbox).toBe(f.inbox);
    expect(j.inbox).not.toBe(j.outbox);
    expect(j.inbox).toMatch(/^[A-Za-z0-9_-]{22}$/);
    // Yanıt kutusu davetteki açık anahtardan türetilir; iki taraf da aynısını hesaplar.
    expect(j.replyBox).toBe(await replyBox(inviter.pub));
    expect(j.replyBox).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(j.replyBox).not.toBe(j.inbox);
    // Başka bir eşleşmenin kutuları farklıdır.
    const other = await pair();
    expect(other.j.inbox).not.toBe(j.inbox);
    // Aktarıcısız davet ve geçersiz adres
    expect(parseInvite(inviteCode(inviter.pub, "ayşe"))?.relay).toBeNull();
    expect(cleanRelay("  https://x.test/a/k/ ")).toBe("https://x.test/a/k");
    expect(cleanRelay("javascript:alert(1)")).toBeNull();
    expect(cleanRelay("ftp://x.test")).toBeNull();
  });
});

describe("mühür: her mesajda değişen anahtar", () => {
  it("iki taraf da eşleşir eşleşmez gönderebilir", async () => {
    const { a, b } = await pair();
    const m1 = await sealMessage(a, "kırmızı araba evin önünde", 24);
    const o1 = (await openMessage(b, m1.packet))!;
    expect(o1.text).toBe("kırmızı araba evin önünde");
    expect(o1.expiresAt).toBe(m1.expiresAt);

    const { a: a2, b: b2 } = await pair();
    const m2 = await sealMessage(b2, "ben de yazabiliyorum", 1);
    expect((await openMessage(a2, m2.packet))?.text).toBe("ben de yazabiliyorum");
  });

  it("uzun bir karşılıklı konuşma, her adımda yeni anahtarla", async () => {
    let { a, b } = await pair();
    const packets = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const fromA = i % 3 !== 0;
      const s = await sealMessage(fromA ? a : b, `mesaj ${i}`, 24);
      packets.add(s.packet.slice(0, 60));
      if (fromA) a = s.session;
      else b = s.session;
      const o = (await openMessage(fromA ? b : a, s.packet))!;
      expect(o.text).toBe(`mesaj ${i}`);
      if (fromA) b = o.session;
      else a = o.session;
    }
    expect(packets.size).toBe(12);
  });

  it("aynı paket ikinci kez açılamaz; eski durumla da açılamaz (ileri gizlilik)", async () => {
    const { a, b } = await pair();
    const m = await sealMessage(a, "bir kez", 24);
    const o = (await openMessage(b, m.packet))!;
    expect(await openMessage(o.session, m.packet)).toBeNull();
    // Mesaj anahtarı yeni durumda artık yok: durum ele geçse de bu paket çözülemez.
    expect(JSON.stringify(sessionToJSON(o.session))).not.toContain(
      JSON.stringify(sessionToJSON(b).CKr),
    );
  });

  it("sırası karışan ve kaybolan mesajlar", async () => {
    let { a, b } = await pair();
    const sent: string[] = [];
    for (let i = 0; i < 5; i++) {
      const s = await sealMessage(a, `m${i}`, 24);
      a = s.session;
      sent.push(s.packet);
    }
    // 3 kayboldu; sıra: 4, 0, 2, 1
    for (const i of [4, 0, 2, 1]) {
      const o = (await openMessage(b, sent[i]!))!;
      expect(o.text).toBe(`m${i}`);
      b = o.session;
    }
    // Karşı taraf yanıtlıyor (DH mandalı), sonra geç kalan 3 yine açılıyor.
    const r = await sealMessage(b, "yanıt", 24);
    b = r.session;
    a = (await openMessage(a, r.packet))!.session;
    const yeni = await sealMessage(a, "yeni zincir", 24);
    b = (await openMessage(b, yeni.packet))!.session;
    expect((await openMessage(b, sent[3]!))?.text).toBe("m3");
  });

  it("çok fazla atlama reddedilir ve oturumu bozmaz", async () => {
    let { a, b } = await pair();
    let last = "";
    for (let i = 0; i <= MAX_SKIP + 1; i++) {
      const s = await sealMessage(a, "x", 1);
      a = s.session;
      last = s.packet;
    }
    const before = JSON.stringify(sessionToJSON(b));
    expect(await openMessage(b, last)).toBeNull();
    expect(JSON.stringify(sessionToJSON(b))).toBe(before);
  });

  it("değiştirilmiş paket ve başka oturumun paketi açılmaz, oturum değişmez", async () => {
    const { a, b } = await pair();
    const { b: stranger } = await pair();
    const m = await sealMessage(a, "gizli", 24);
    const before = JSON.stringify(sessionToJSON(b));
    for (const i of [0, 3, 40, 52, 60, m.packet.length - 2]) {
      const c = m.packet[i] === "A" ? "B" : "A";
      expect(await openMessage(b, m.packet.slice(0, i) + c + m.packet.slice(i + 1))).toBeNull();
    }
    expect(await openMessage(stranger, m.packet)).toBeNull();
    expect(JSON.stringify(sessionToJSON(b))).toBe(before);
    expect((await openMessage(b, m.packet))?.text).toBe("gizli");
  });

  it("durum saklanıp geri yüklenince konuşma sürer", async () => {
    let { a, b } = await pair();
    const round = (s: Session) => sessionFromJSON(JSON.parse(JSON.stringify(sessionToJSON(s))));
    const m1 = await sealMessage(a, "bir", 24);
    a = round(m1.session);
    b = round((await openMessage(round(b), m1.packet))!.session);
    const m2 = await sealMessage(b, "iki", 24);
    expect((await openMessage(a, m2.packet))?.text).toBe("iki");
  });

  it("uzunluk sızmaz; en uzun bağlantı 3 SMS'e sığar", async () => {
    const { a } = await pair();
    const k1 = await sealMessage(a, "a", 24);
    const k2 = await sealMessage(k1.session, "kırmızı araba evin önünde, saat altıda", 24);
    expect(k1.packet.length).toBe(k2.packet.length);
    expect(looksLikePacket(k1.packet)).toBe(true);
    expect(looksLikePacket("abc")).toBe(false);
    const big = await sealMessage(a, "ş".repeat(Math.floor(MAX_TEXT_BYTES / 2)), 72);
    expect(`https://kullanici.github.io/pounfy/muhur/#${big.packet}`.length).toBeLessThanOrEqual(
      459,
    );
    await expect(sealMessage(a, "x".repeat(MAX_TEXT_BYTES + 1), 24)).rejects.toThrow();
  });
});

// Bağımsız doğrulama: aynı paketi, mandal.ts'i hiç kullanmadan, Node'un kendi şifreleme
// kitaplığıyla ve yalnızca belgede yazan tarife göre açar. Tarif ile kod ayrışırsa bu test kırılır.
describe("mühür: tarife uygunluk (bağımsız çözücü)", () => {
  it("ilk mesaj belgelenen adımlarla açılır", async () => {
    const nc = await import("node:crypto");
    const { unb64url } = await import("@/lib/mandal");
    const inviter = await generateKeyPair();
    const j = (await joinInvite(inviteCode(inviter.pub, "a"), "b"))!;
    const sealed = await sealMessage(j.session, "tarif doğru", 24, 1_800_000_000_000);

    const reply = Buffer.from(unb64url(j.reply.slice(4))!);
    const joinerPub = reply.subarray(0, 32);
    const joinerRatchet = reply.subarray(32, 64);
    const priv = nc.createPrivateKey({
      key: Buffer.from(inviter.priv),
      format: "der",
      type: "pkcs8",
    });
    const x25519 = (pub: Buffer) =>
      nc.diffieHellman({
        privateKey: priv,
        publicKey: nc.createPublicKey({
          key: Buffer.concat([Buffer.from("302a300506032b656e032100", "hex"), pub]),
          format: "der",
          type: "spki",
        }),
      });
    const hkdf = (salt: Buffer, ikm: Buffer, info: Buffer, n: number) =>
      Buffer.from(nc.hkdfSync("sha256", ikm, salt, info, n));
    const zero = Buffer.alloc(32);
    const inviterPub = Buffer.from(inviter.pub);

    const sk = hkdf(
      zero,
      x25519(joinerPub),
      Buffer.concat([Buffer.from("pervay/mandal/sk"), inviterPub, joinerPub]),
      32,
    );
    const ck = hkdf(sk, x25519(joinerRatchet), Buffer.from("pervay/mandal/rk"), 64).subarray(32);
    const mk = nc
      .createHmac("sha256", ck)
      .update(Buffer.from([1]))
      .digest();
    const km = hkdf(zero, mk, Buffer.from("pervay/mandal/mk"), 44);

    const raw = Buffer.from(unb64url(sealed.packet)!);
    const header = raw.subarray(0, 37);
    expect(header[0]).toBe(2);
    expect(header.subarray(1, 33).equals(joinerRatchet)).toBe(true);
    const body = raw.subarray(37);
    const d = nc.createDecipheriv("aes-256-gcm", km.subarray(0, 32), km.subarray(32));
    d.setAAD(Buffer.concat([inviterPub, joinerPub, header]));
    d.setAuthTag(body.subarray(body.length - 16));
    const plain = Buffer.concat([d.update(body.subarray(0, body.length - 16)), d.final()]);
    expect(plain.length).toBe(64);
    expect(plain.readUInt32BE(0)).toBe(1_800_000_000);
    expect(plain[4]).toBe(24);
    const len = plain.readUInt16BE(5);
    expect(plain.subarray(7, 7 + len).toString("utf8")).toBe("tarif doğru");
    expect(plain.subarray(7 + len).every((b) => b === 0)).toBe(true);
  });
});
