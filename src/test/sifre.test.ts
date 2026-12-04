import { describe, expect, it } from "vitest";
import { open, roomChannel, roomKey, seal } from "@/lib/sifre";
import { packSignal, signalToSdp, unpackSignal } from "@/lib/yakin";

describe("oda şifreleme", () => {
  it("aynı kod ve parolayla açılır, başka parolayla açılmaz", async () => {
    const key = await roomKey("mavi-vapur-27", "gizli");
    const box = await seal(key, "merhaba dünya 👋");
    expect(box.startsWith("e1:")).toBe(true);
    expect(box).not.toContain("merhaba");
    expect(await open(await roomKey("mavi-vapur-27", "gizli"), box)).toBe("merhaba dünya 👋");
    expect(await open(await roomKey("mavi-vapur-27", "baska"), box)).toBeNull();
    expect(await open(key, "eski düz mesaj")).toBe("eski düz mesaj");
  });
  it("kanal adı parolaya bağlı", async () => {
    expect(await roomChannel("a-b", "x")).not.toBe(await roomChannel("a-b", "y"));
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
