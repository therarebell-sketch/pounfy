// Mühürlü paketleri sunucudaki oda kutusuna bırakır. Sunucu paketin içini göremez.
import { db } from "./db";
import { outbox, removeFromOutbox } from "./muhur";

export type DropStatus = "ok" | "oda_yok" | "yavasla" | "gecersiz" | "ag_yok";

export async function dropPacket(kutu: string, paket: string): Promise<DropStatus> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "ag_yok";
  try {
    const { data, error } = await db.rpc("muhur_birak", { p_kutu: kutu, p_paket: paket });
    if (error) return "ag_yok";
    const known: readonly string[] = ["ok", "oda_yok", "yavasla", "gecersiz"];
    return typeof data === "string" && known.includes(data) ? (data as DropStatus) : "ag_yok";
  } catch {
    return "ag_yok";
  }
}

let busy = false;

/** Bekleyen paketleri göndermeyi dener. Gidenler ve geçersizler sıradan çıkar; diğerleri bekler. */
export async function flushOutbox() {
  const list = outbox();
  if (busy || list.length === 0) return { sent: 0, waiting: list.length };
  busy = true;
  let sent = 0;
  try {
    for (const p of list) {
      const s = await dropPacket(p.kutu, p.paket);
      if (s === "ag_yok") break;
      if (s === "ok" || s === "gecersiz") removeFromOutbox(p.paket);
      if (s === "ok") sent++;
    }
  } finally {
    busy = false;
  }
  return { sent, waiting: outbox().length };
}
