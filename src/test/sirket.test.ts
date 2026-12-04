import { describe, expect, it } from "vitest";
import {
  decryptMessage,
  encryptMessage,
  keyWords,
  newChannelKey,
  newDeviceKeys,
  parseInvite,
  unwrap,
  unwrapRaw,
  wrapFor,
} from "@/lib/sirket";

describe("şirket alanı anahtarları", () => {
  it("kanal anahtarı yalnızca sarıldığı cihazda açılır", async () => {
    const ali = await newDeviceKeys();
    const ayse = await newDeviceKeys();
    const raw = newChannelKey();
    const forAli = await wrapFor(raw, ali.pub);
    expect(forAli.length).toBeGreaterThan(40);
    expect(forAli.length).toBeLessThan(400);
    const key = await unwrap(forAli, ali.priv);
    const box = await encryptMessage(key, "bütçe toplantısı yarın");
    expect(box).not.toContain("bütçe");
    expect(await decryptMessage(key, box)).toBe("bütçe toplantısı yarın");
    await expect(unwrap(forAli, ayse.priv)).rejects.toBeTruthy();
    expect(Array.from(await unwrapRaw(forAli, ali.priv))).toEqual(Array.from(raw));
  });

  it("aynı anahtarı iki kişiye ayrı ayrı sarınca ikisi de aynı mesajı okur", async () => {
    const a = await newDeviceKeys();
    const b = await newDeviceKeys();
    const raw = newChannelKey();
    const ka = await unwrap(await wrapFor(raw, a.pub), a.priv);
    const kb = await unwrap(await wrapFor(raw, b.pub), b.priv);
    expect(await decryptMessage(kb, await encryptMessage(ka, "merhaba"))).toBe("merhaba");
  });

  it("yenilenen anahtarla yazılanı eski anahtar açamaz", async () => {
    const a = await newDeviceKeys();
    const k1 = await unwrap(await wrapFor(newChannelKey(), a.pub), a.priv);
    const k2 = await unwrap(await wrapFor(newChannelKey(), a.pub), a.priv);
    expect(await decryptMessage(k1, await encryptMessage(k2, "yeni"))).toBeNull();
  });

  it("güvenlik kelimeleri ve davet bağlantısı", async () => {
    const a = await newDeviceKeys();
    expect(await keyWords(a.pub)).toBe(await keyWords(a.pub));
    expect((await keyWords(a.pub)).split(" · ")).toHaveLength(4);
    const id = "0b9a2f7e-3c1d-4e5f-8a9b-1c2d3e4f5a6b";
    const secret = "A".repeat(43);
    expect(parseInvite(`#${id}.${secret}`)).toEqual({ alan: id, davet: secret });
    expect(parseInvite("#bozuk")).toBeNull();
  });
});
