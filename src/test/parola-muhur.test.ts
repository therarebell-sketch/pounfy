import { webcrypto } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  MAX_SEALED_TEXT,
  newWordPassword,
  openSealed,
  PASSWORD_WORDS,
  sealAudio,
  sealedBytes,
  sealText,
  tidyWords,
  WORDS,
} from "@/lib/parola-muhur";

const BASE = "https://therarebell-sketch.github.io/pounfy/aktarici/#";

describe("parolayla mühür", () => {
  it("kelime listesi: 512 kelime, sadeleştirilince de hepsi farklı", () => {
    expect(WORDS.length).toBe(512);
    expect(new Set(WORDS.map(tidyWords)).size).toBe(512);
    expect(WORDS.every((w) => /^[a-z]+$/.test(tidyWords(w)))).toBe(true);
    const p = newWordPassword();
    expect(p.split(" ")).toHaveLength(PASSWORD_WORDS);
    expect(tidyWords("  Çay   KEDİ-ışık ")).toBe("cay kedi isik");
  });

  it("yazı: doğru parola açar (yazım farkı önemsiz), yanlış parola ve oynanmış paket açamaz", async () => {
    const pw = "deniz kalem bulut çay kedi fener ada";
    const code = await sealText(pw, "kırmızı araba evin önünde", 24, 1_700_000_000_000);
    expect(code.startsWith("pm1~")).toBe(true);
    expect(code).not.toContain("araba");
    const raw = sealedBytes(BASE + code)!;
    const o = await openSealed("DENİZ kalem  bulut cay KEDI fener ada", raw);
    expect(o).toMatchObject({ kind: "yazi", text: "kırmızı araba evin önünde" });
    expect(o!.expiresAt - o!.sentAt).toBe(24 * 3600_000);
    expect(await openSealed("deniz kalem bulut çay kedi fener", raw)).toBeNull();
    const bad = raw.slice();
    bad[40] = bad[40]! ^ 1;
    expect(await openSealed(pw, bad)).toBeNull();
    // Aynı yazı iki kez mühürlenince paketler farklıdır (yeni tuz ve iv).
    expect(await sealText(pw, "a", 1)).not.toBe(await sealText(pw, "a", 1));
  });

  it("yazı: boy sızmaz, en uzun bağlantı 3 SMS'e sığar, fazlası reddedilir", async () => {
    const pw = newWordPassword();
    const a = await sealText(pw, "a", 1);
    const b = await sealText(pw, "b".repeat(50), 1);
    expect(a.length).toBe(b.length);
    const longest = await sealText(pw, "x".repeat(MAX_SEALED_TEXT), 72);
    expect((BASE + longest).length).toBeLessThanOrEqual(3 * 153);
    await expect(sealText(pw, "x".repeat(MAX_SEALED_TEXT + 1), 1)).rejects.toThrow();
  });

  it("ses: dosya olarak mühürlenir ve açılır", async () => {
    const pw = newWordPassword();
    const audio = webcrypto.getRandomValues(new Uint8Array(30_000));
    const file = await sealAudio(pw, audio, "audio/webm;codecs=opus", 6);
    expect(new TextDecoder().decode(file.subarray(0, 5))).toBe("PNFY1");
    const o = await openSealed(pw, sealedBytes(file)!);
    expect(o?.kind).toBe("ses");
    expect(o?.audio?.mime).toBe("audio/webm;codecs=opus");
    expect(Buffer.from(o!.audio!.bytes).equals(Buffer.from(audio))).toBe(true);
    expect(sealedBytes(new Uint8Array(100))).toBeNull();
    expect(sealedBytes("pm1~kısa")).toBeNull();
  });

  it("bağımsız açıcı: tarif yalnızca node:crypto ile uygulanınca da açılır", async () => {
    const { pbkdf2Sync, hkdfSync, createDecipheriv } = await import("node:crypto");
    const pw = newWordPassword();
    const raw = sealedBytes(await sealText(pw, "bağımsız", 1))!;
    const master = pbkdf2Sync(
      Buffer.from(tidyWords(pw)),
      raw.subarray(0, 16),
      600_000,
      32,
      "sha256",
    );
    const key = Buffer.from(
      hkdfSync("sha256", master, Buffer.alloc(32), "pervay/parola-muhur/v1", 32),
    );
    const ct = raw.subarray(28);
    const d = createDecipheriv("aes-256-gcm", key, raw.subarray(16, 28));
    d.setAAD(Buffer.from("pm1"));
    d.setAuthTag(Buffer.from(ct.subarray(ct.length - 16)));
    const plain = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
    expect(plain[0]).toBe(1);
    const len = plain.readUInt16BE(6);
    expect(plain.subarray(8, 8 + len).toString()).toBe("bağımsız");
  });
});
