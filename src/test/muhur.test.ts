import { describe, expect, it } from "vitest";
import { roomSecrets } from "@/lib/sifre";
import {
  linkFor,
  mailbox,
  MAX_TEXT_BYTES,
  openPacket,
  packetMailbox,
  sealPacket,
  smsHref,
} from "@/lib/muhur";

describe("mühürlü mesaj", () => {
  it("aynı odada açılır, başka odada açılmaz", async () => {
    const a = await roomSecrets("muhur-oda", "parola-12345");
    const b = await roomSecrets("muhur-oda", "baska-parola-1");
    const s = await sealPacket(a, "operasyon", "kırmızı araba evin önünde", 24, 1_765_000_000_000);
    expect(packetMailbox(s.paket)).toBe(await mailbox(a));
    expect(s.kutu).toHaveLength(11);
    const o = await openPacket(a, s.paket);
    expect(o?.name).toBe("operasyon");
    expect(o?.text).toBe("kırmızı araba evin önünde");
    expect(o?.expiresAt).toBe(s.expiresAt);
    expect(o?.id).toBe(s.id);
    expect(await openPacket(b, s.paket)).toBeNull();
  });

  it("tek harfi değişen paket açılmaz", async () => {
    const a = await roomSecrets("muhur-oda", "parola-12345");
    const s = await sealPacket(a, "op", "toplantı iptal", 1);
    for (const i of [0, 5, 20, 40, s.paket.length - 2]) {
      const c = s.paket[i] === "A" ? "B" : "A";
      const bad = s.paket.slice(0, i) + c + s.paket.slice(i + 1);
      expect(await openPacket(a, bad)).toBeNull();
    }
  });

  it("uzunluk sızmaz ve en uzun bağlantı 3 SMS'e sığar", async () => {
    const a = await roomSecrets("muhur-oda", "parola-12345");
    const k1 = await sealPacket(a, "op", "a", 24);
    const k2 = await sealPacket(a, "op", "abcdefghij klmnopqrs", 24);
    expect(k1.paket.length).toBe(k2.paket.length);
    const longName = "ğ".repeat(24);
    const longText = "ş".repeat(MAX_TEXT_BYTES / 2);
    const big = await sealPacket(a, longName, longText, 72);
    expect(linkFor(big.paket, "https://pounfy.com").length).toBeLessThanOrEqual(459);
    expect((await openPacket(a, big.paket))?.text).toBe(longText);
    await expect(sealPacket(a, "op", "x".repeat(MAX_TEXT_BYTES + 1), 24)).rejects.toThrow();
  });

  it("SMS bağlantısı", () => {
    expect(smsHref("+90 555 111 22 33", "https://pounfy.com/m#abc")).toBe(
      "sms:+905551112233?&body=https%3A%2F%2Fpounfy.com%2Fm%23abc",
    );
    expect(smsHref("", "x")).toBe("sms:?&body=x");
  });
});
