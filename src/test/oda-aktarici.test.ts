import { describe, expect, it } from "vitest";
import {
  connectRoom,
  newRelayRoom,
  openRoomMsg,
  parseRoomLinkCode,
  roomLinkCode,
  sealRoomMsg,
  type RoomMsg,
} from "@/lib/oda-aktarici";

const msg = (m: string): RoomMsg => ({
  t: "m",
  id: crypto.randomUUID(),
  ad: "ayşe",
  m,
  at: 1,
  exp: 2,
});

describe("aktarıcı odası", () => {
  it("katılma kodu odayı birebir taşır; bozuk kod reddedilir", () => {
    const r = newRelayRoom("https://aktarici.ornek.test/a/anahtar/", 6)!;
    expect(r.relay).toBe("https://aktarici.ornek.test/a/anahtar");
    const code = roomLinkCode(r);
    expect(parseRoomLinkCode(`https://x.test/oda/aktarici/#${code}`)).toEqual(r);
    expect(parseRoomLinkCode(code.slice(0, -3))).toBeNull();
    expect(parseRoomLinkCode("ok1~" + btoa('["javascript:x","a-b-1","x",6]'))).toBeNull();
    expect(newRelayRoom("ftp://x", 1)).toBeNull();
    // Herkes için gizli mod bağlantıda taşınır; yoksa alan da yoktur.
    expect(parseRoomLinkCode(code)!.secret).toBeUndefined();
    const s = newRelayRoom("https://a.test/a/k", 1, true)!;
    expect(parseRoomLinkCode(roomLinkCode(s))!.secret).toBe(true);
  });

  it("aynı odadakiler açar; başka oda, değiştirilmiş paket açamaz; boy sızmaz", async () => {
    const r = newRelayRoom("https://a.test/a/k", 24)!;
    const a = await connectRoom(r);
    const b = await connectRoom({ ...r });
    expect(a.box).toBe(b.box);
    expect(a.box).toMatch(/^[A-Za-z0-9_-]{22}$/);
    const p = await sealRoomMsg(a, msg("kırmızı araba evin önünde"));
    expect(p).not.toContain("araba");
    expect(await openRoomMsg(b, p)).toMatchObject({ m: "kırmızı araba evin önünde", ad: "ayşe" });

    const other = await connectRoom({ ...r, password: newRelayRoom(r.relay, 24)!.password });
    expect(other.box).not.toBe(a.box);
    expect(await openRoomMsg(other, p)).toBeNull();

    const bytes = p.split("");
    bytes[40] = bytes[40] === "A" ? "B" : "A";
    expect(await openRoomMsg(b, bytes.join(""))).toBeNull();

    const short = await sealRoomMsg(a, msg("a"));
    const longer = await sealRoomMsg(a, msg("a".repeat(150)));
    expect(short.length).toBe(longer.length);
    await expect(sealRoomMsg(a, msg("ş".repeat(2500)))).rejects.toThrow();
  });
});
