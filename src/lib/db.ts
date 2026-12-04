import type { SupabaseClient } from "@supabase/supabase-js";
import { queryOptions } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { tr } from "date-fns/locale";
import { supabase } from "@/integrations/supabase/client";

// Konu ve oda tabloları otomatik üretilen tiplerde yok; bu yüzden tipsiz istemci kullanılıyor.
export const db = supabase as unknown as SupabaseClient;

export type Topic = {
  id: string;
  slug: string;
  title: string;
  definition: string;
  edit_count: number;
  created_at: string;
  updated_at: string;
};

export type Opinion = {
  id: string;
  topic_id: string;
  author_name: string | null;
  body: string;
  created_at: string;
};

export type Revision = {
  id: number;
  topic_id: string;
  definition: string;
  created_at: string;
};

// Sunucu saati cihazdan birkaç saniye ileride olabilir; "sonra" yerine hep "önce" yazsın.
export const ago = (iso: string) =>
  formatDistanceToNow(new Date(Math.min(new Date(iso).getTime(), Date.now())), {
    addSuffix: true,
    locale: tr,
  });

// "Uçtan Uca Şifreleme" -> "uctan-uca-sifreleme" (veritabanındaki pervay_slug ile aynı kural)
export function toCode(text: string) {
  return text
    .replace(/I/g, "ı")
    .replace(/İ/g, "i")
    .toLowerCase()
    .replace(
      /[çğıöşüâîû]/g,
      (c) => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" })[c] ?? c,
    )
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export const topicsQuery = (search: string) =>
  queryOptions({
    queryKey: ["topics", search],
    queryFn: async () => {
      let q = db
        .from("topics")
        .select("id,slug,title,definition,updated_at")
        .order("updated_at", { ascending: false })
        .limit(30);
      const s = search.trim();
      if (s) q = q.ilike("title", `%${s.replace(/[%_\\]/g, (c) => `\\${c}`)}%`);
      const { data, error } = await q;
      if (error) throw error;
      return data as Pick<Topic, "id" | "slug" | "title" | "definition" | "updated_at">[];
    },
  });

export const topicQuery = (slug: string) =>
  queryOptions({
    queryKey: ["topic", slug],
    queryFn: async () => {
      const { data, error } = await db.from("topics").select("*").eq("slug", slug).maybeSingle();
      if (error) throw error;
      return data as Topic | null;
    },
  });

export const opinionsQuery = (topicId: string) =>
  queryOptions({
    queryKey: ["opinions", topicId],
    queryFn: async () => {
      const { data, error } = await db
        .from("opinions")
        .select("*")
        .eq("topic_id", topicId)
        .order("created_at", { ascending: true })
        .limit(500);
      if (error) throw error;
      return data as Opinion[];
    },
  });

export const revisionsQuery = (topicId: string) =>
  queryOptions({
    queryKey: ["revisions", topicId],
    queryFn: async () => {
      const { data, error } = await db
        .from("topic_revisions")
        .select("*")
        .eq("topic_id", topicId)
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return data as Revision[];
    },
  });

// Oda parolası adres çubuğuna ya da tarayıcı deposuna yazılmaz; yalnızca bu sekmenin belleğinde durur.
const roomPasswords = new Map<string, string>();
export const rememberRoomPassword = (code: string, password: string) =>
  roomPasswords.set(code, password);
export const roomPassword = (code: string) => roomPasswords.get(code);
export const forgetRoomPassword = (code: string) => roomPasswords.delete(code);

export function memberId() {
  if (typeof window === "undefined") return "";
  let id = window.sessionStorage.getItem("pervay-uye");
  if (!id) {
    id = crypto.randomUUID();
    window.sessionStorage.setItem("pervay-uye", id);
  }
  return id;
}
