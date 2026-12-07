import { describe, expect, it } from "vitest";
import {
  open,
  openName,
  roomSecrets,
  seal,
  sealName,
  strongPassword,
  tidyPassword,
  validPassword,
} from "@/lib/sifre";
import { packSignal, signalToSdp, unpackSignal } from "@/lib/yakin";

describe("oda şifreleme", () => {
  it("sunucuya giden hiçbir şey parolayı ya da kodu açık içermez", async () => {
    const s1 = await roomSecrets("mavi-vapur-27", "gizli-parola-1");
    expect(s1.id).toMatch(/^[0-9a-f]{64}$/);
    expect(s1.id).not.toContain("mavi");
    expect(s1.auth).not.toContain("gizli");
    expect(s1.auth).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const box = await seal(s1.key, "merhaba dünya 👋");
    expect(box.startsWith("e1:")).toBe(true);
    expect(box).not.toContain("merhaba");
  });
  it("aynı kod+parola aynı anahtarı, farklı parola farklı anahtarı verir", async () => {
    const a = await roomSecrets("mavi-vapur-27", "gizli-parola-1");
    const b = await roomSecrets("mavi-vapur-27", "baska-parola-2");
    const box = await seal(a.key, "selam");
    expect(await open(a.key, box)).toBe("selam");
    expect(await open(b.key, box)).toBeNull();
    expect(a.id).toBe(b.id);
    expect(a.auth).not.toBe(b.auth);
    expect(a.channel).not.toBe(b.channel);
  });
  it("mahlas şifrelenir; aynı isim aynı izi verir", async () => {
    const s1 = await roomSecrets("oda-1", "parola-123");
    const x = await sealName(s1, "Ayşe");
    const y = await sealName(s1, "ayşe");
    expect(x).toMatch(/^[A-Za-z0-9_-]{16}\.e1:/);
    expect(x).not.toContain("Ayşe");
    expect(x.slice(0, 16)).toBe(y.slice(0, 16));
    expect(x).not.toBe(y);
    expect(await openName(s1.key, x)).toBe("Ayşe");
    expect(await openName(s1.key, "eski-isim")).toBe("eski-isim");
  });
  it("güçlü parola biçimi", () => {
    const p = strongPassword();
    expect(p).toMatch(/^([a-z2-9]{4}-){5}[a-z2-9]{2}$/);
    expect(validPassword(p)).toBe(true);
    expect(validPassword(tidyPassword(`  ${p.toUpperCase()} `))).toBe(true);
    // Elle yazılmış, eksik ya da bir harfi değişmiş parola kabul edilmez.
    expect(validPassword("ahmet2024!")).toBe(false);
    expect(validPassword(p.slice(0, -1))).toBe(false);
    const i = 2;
    expect(validPassword(p.slice(0, i) + (p[i] === "a" ? "b" : "a") + p.slice(i + 1))).toBe(false);
    expect(new Set(Array.from({ length: 50 }, strongPassword)).size).toBe(50);
  });
});

describe("yakın sohbet kodu", () => {
  it("bağlantıdan geri çözülür", () => {
    const sdp = [
      "v=0",
      "a=ice-ufrag:abcd",
      "a=ice-pwd:0123456789abcdef+/ghij",
      "a=fingerprint:sha-256 " +
        Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, "0").toUpperCase()).join(
          ":",
        ),
      "a=setup:actpass",
      "a=mid:0",
      "a=candidate:1 1 udp 2122260223 192.168.1.5 50000 typ host",
      "a=candidate:2 1 udp 2122260222 fe80::1 50001 typ host",
    ].join("\r\n");
    const code = packSignal(sdp, "o");
    const sig = unpackSignal(`https://pervay.example/yakin#${encodeURIComponent(code)}`);
    expect(sig?.kind).toBe("o");
    expect(sig?.candidates).toEqual(["192.168.1.5:50000", "fe80::1:50001"]);
    expect(signalToSdp(sig!)).toContain("a=candidate:2 1 udp 2122260222 fe80::1 50001 typ host");
    expect(signalToSdp(sig!)).toContain("a=ice-pwd:0123456789abcdef+/ghij");
  });
});
