// Mühür'ün aktarıcıyla konuşan tek dosyası. Aktarıcı, eşleşen iki cihaz arasında şifreli
// paket taşıyan küçük bir sunucudur (aktarici/sunucu.mjs); onu kullanıcı ya da güvendiği biri
// çalıştırır. Buradan aktarıcıya yalnızca şunlar gider: kutu kimliği ve mühürlü paket (ya da
// eşleşme yanıtı). Düz metin, ad ya da anahtar gitmez. Aktarıcı bağlananın IP adresini görür.
//
// Bu dosya yalnızca aktarıcılı sayfada (sunucusuz/aktarici) çağrılır; Yakın ve aktarıcısız
// Mühür sayfalarında tarayıcı ağ erişimini zaten engeller (connect-src 'none').

import {
  completeInvite,
  contacts,
  dropOutgoing,
  outgoing,
  storeIncoming,
  waitingInvites,
  type Contact,
} from "./muhur-kisiler";

export type SyncResult = {
  /** Bu turda konuşulması gereken bir aktarıcı var mıydı? */
  used: boolean;
  /** Ulaşılamayan aktarıcı oldu mu? (Paketler kuyrukta bekler.) */
  unreachable: boolean;
  /** Bu turda aktarıcıdan tamamlanan eşleşmeler. */
  paired: Contact[];
  /** Bu turda alınan yeni paket sayısı. */
  received: number;
};

const TIMEOUT = 8000;

async function call(url: string, init?: RequestInit) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    return await fetch(url, {
      ...init,
      signal: ctl.signal,
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
  } finally {
    clearTimeout(timer);
  }
}

type Listing = { n: number; p: string }[];

async function fetchBox(relay: string, box: string): Promise<Listing> {
  const res = await call(`${relay}/kutu/${box}`);
  if (!res.ok) throw new Error("aktarici");
  const body = (await res.json()) as { paketler?: unknown };
  if (!Array.isArray(body.paketler)) throw new Error("aktarici");
  // Aktarıcıya güvenilmez: liste ve paket boyutu sınırlanır.
  return (body.paketler as { n?: unknown; p?: unknown }[])
    .slice(0, 100)
    .flatMap((x) =>
      Number.isInteger(x.n) && typeof x.p === "string" && x.p.length <= 700
        ? [{ n: x.n as number, p: x.p }]
        : [],
    );
}

const ack = (relay: string, box: string, ns: number[]) =>
  call(`${relay}/kutu/${box}/sil`, { method: "POST", body: JSON.stringify(ns) });

async function run(): Promise<SyncResult> {
  const out: SyncResult = { used: false, unreachable: false, paired: [], received: 0 };

  // 1. Giden kuyruk: mühürlü paketler ve eşleşme yanıtları.
  const sent: string[] = [];
  for (const g of outgoing()) {
    out.used = true;
    try {
      const res = await call(`${g.relay}/kutu/${g.box}`, { method: "POST", body: g.p });
      // 400: aktarıcı paketi hiç kabul etmeyecek; kuyrukta tutmanın anlamı yok.
      if (res.ok || res.status === 400) sent.push(g.id);
      else out.unreachable = true;
    } catch {
      out.unreachable = true;
    }
  }
  if (sent.length) await dropOutgoing(sent);

  // 2. Yanıtı beklenen davetler.
  for (const w of await waitingInvites()) {
    out.used = true;
    try {
      const list = await fetchBox(w.relay, w.box);
      for (const item of list) {
        const c = await completeInvite(item.p);
        if (c) out.paired.push(c);
      }
      if (list.length)
        await ack(
          w.relay,
          w.box,
          list.map((x) => x.n),
        );
    } catch {
      out.unreachable = true;
    }
  }

  // 3. Gelen kutuları. Paket bu cihaza yazıldıktan SONRA aktarıcıdan silinir.
  for (const c of contacts()) {
    if (!c.relay || !c.inbox) continue;
    out.used = true;
    try {
      const list = await fetchBox(c.relay, c.inbox);
      if (!list.length) continue;
      out.received += await storeIncoming(
        c.id,
        list.map((x) => x.p),
      );
      await ack(
        c.relay,
        c.inbox,
        list.map((x) => x.n),
      );
    } catch {
      out.unreachable = true;
    }
  }
  return out;
}

/** Aktarıcılarla eşitler: bekleyenleri gönderir, gelenleri alır. Aynı anda tek tur çalışır. */
export function syncRelay(): Promise<SyncResult> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  return locks
    ? (locks.request("pervay-muhur-esitle", run) as unknown as Promise<SyncResult>)
    : run();
}

/** Adres gerçekten bir pounfy aktarıcısı mı? (Ayar kaydedilirken denenir.) */
export async function checkRelay(relay: string) {
  try {
    const res = await call(relay);
    const body = (await res.json()) as Record<string, unknown>;
    return res.ok && body["pounfy-aktarici"] === 1;
  } catch {
    return false;
  }
}
