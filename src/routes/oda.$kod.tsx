import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  db,
  forgetRoomPassword,
  memberId,
  rememberRoomPassword,
  roomPassword,
  toCode,
} from "@/lib/db";

export const Route = createFileRoute("/oda/$kod")({
  head: () => ({
    meta: [
      { title: "gizli oda — pervay" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: RoomPage,
});

type Message = { id: number; name: string; body: string; mine: boolean; created_at: string };
type Member = { name: string; me: boolean };

const errorText = {
  kod_gecersiz: "Oda kodu 3–64 karakter olmalı; harf, rakam ve tire kullanılabilir.",
  parola_gecersiz: "Parola boş olamaz.",
  cok_fazla_deneme: "Bu odaya çok fazla yanlış parola denendi. Birkaç dakika sonra tekrar dene.",
  parola_yanlis: "Parola yanlış.",
} as const;
const explain = (msg?: string) =>
  (msg && Object.entries(errorText).find(([k]) => msg.includes(k))?.[1]) ||
  "Bir sorun oldu, tekrar dene.";

function RoomPage() {
  const { kod } = Route.useParams();
  const code = toCode(kod);
  const [password, setPassword] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setPassword(roomPassword(code) ?? null);
    setReady(true);
  }, [code]);

  if (!ready) return null;
  if (!password)
    return (
      <JoinForm
        code={code}
        onJoined={(p) => {
          rememberRoomPassword(code, p);
          setPassword(p);
        }}
      />
    );
  return (
    <Room
      code={code}
      password={password}
      onKicked={() => {
        forgetRoomPassword(code);
        setPassword(null);
      }}
    />
  );
}

function JoinForm({ code, onJoined }: { code: string; onJoined: (password: string) => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <section>
      <h1 className="pv-h1 mb-1">{code}</h1>
      <p className="pv-muted mb-5">
        Bu odaya girmek için parolayı yaz. Oda yoksa bu parolayla açılır.
      </p>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!password) return;
          setBusy(true);
          setError(null);
          const { data, error: err } = await db.rpc("room_join", {
            p_code: code,
            p_password: password,
            p_member: memberId(),
            p_name: "",
          });
          setBusy(false);
          if (err) return setError(explain(err.message));
          if (data !== true) return setError(errorText.parola_yanlis);
          onJoined(password);
        }}
      >
        <label className="sr-only" htmlFor="oda-parola">
          Parola
        </label>
        <input
          id="oda-parola"
          type="password"
          autoFocus
          autoComplete="off"
          className="pv-input min-w-0 flex-[1_1_200px]"
          placeholder="parola"
          maxLength={128}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <button type="submit" className="pv-btn" disabled={busy || !password}>
          gir
        </button>
      </form>
      {error && <p className="mt-3 text-sm">{error}</p>}
    </section>
  );
}

function Room({
  code,
  password,
  onKicked,
}: {
  code: string;
  password: string;
  onKicked: () => void;
}) {
  const navigate = useNavigate();
  const me = useRef(memberId());
  const lastId = useRef(0);
  const name = useRef("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [copied, setCopied] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  const join = useCallback(
    () =>
      db.rpc("room_join", {
        p_code: code,
        p_password: password,
        p_member: me.current,
        p_name: name.current,
      }),
    [code, password],
  );

  const poll = useCallback(async () => {
    const { data, error } = await db.rpc("room_poll", {
      p_code: code,
      p_password: password,
      p_member: me.current,
      p_after: lastId.current,
    });
    if (error) return setNotice("Bağlantı koptu, yeniden deneniyor…");
    if (data?.error === "odada_degilsin") {
      await join();
      return;
    }
    if (data?.error) {
      onKicked();
      return;
    }
    setNotice(null);
    const fresh = (data.messages as Message[]).filter((m) => m.id > lastId.current);
    const newest = fresh.at(-1);
    if (newest) {
      lastId.current = newest.id;
      setMessages((prev) => [...prev, ...fresh]);
    }
    setMembers(data.members as Member[]);
  }, [code, password, join, onKicked]);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const loop = async () => {
      await poll();
      if (alive) timer = setTimeout(loop, 2000);
    };
    join().then(loop);
    const leave = () => {
      void db.rpc("room_leave", { p_code: code, p_password: password, p_member: me.current });
    };
    window.addEventListener("pagehide", leave);
    return () => {
      alive = false;
      clearTimeout(timer);
      window.removeEventListener("pagehide", leave);
    };
  }, [code, password, join, poll]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest" });
  }, [messages.length]);

  const myName = members.find((m) => m.me)?.name ?? "imzasız";

  return (
    <section>
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="pv-h1 mb-0">{code}</h1>
        <div className="flex gap-5 text-[15px]">
          <button
            className="pv-link"
            onClick={async () => {
              await navigator.clipboard?.writeText(code);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? "kopyalandı" : "kodu kopyala"}
          </button>
          <button
            className="pv-link"
            onClick={async () => {
              await db.rpc("room_leave", {
                p_code: code,
                p_password: password,
                p_member: me.current,
              });
              forgetRoomPassword(code);
              navigate({ to: "/" });
            }}
          >
            çık
          </button>
        </div>
      </div>
      <p className="pv-muted mb-6 text-sm">
        {members.length} kişi:{" "}
        {members.map((m) => (m.me ? `${m.name} (sen)` : m.name)).join(", ") || "…"} · son kişi
        çıkınca mesajlar silinir
      </p>

      <div className="border-t border-[#E5E5E5]">
        {messages.length === 0 && (
          <p className="pv-muted py-4">Henüz mesaj yok. Kodu ve parolayı karşındakine ilet.</p>
        )}
        {messages.map((m) => (
          <div key={m.id} className="border-b border-[#E5E5E5] py-3.5">
            <p className="pv-muted mb-0.5 text-[13px]">
              {m.mine ? <strong className="font-semibold text-[#111]">{m.name}</strong> : m.name} ·{" "}
              {new Date(m.created_at).toLocaleTimeString("tr-TR", {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </p>
            <p className="whitespace-pre-wrap break-words">{m.body}</p>
          </div>
        ))}
        <div ref={bottom} />
      </div>

      <form
        className="mt-6 flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const body = text.trim();
          if (!body) return;
          setSending(true);
          const { data, error } = await db.rpc("room_send", {
            p_code: code,
            p_password: password,
            p_member: me.current,
            p_body: body,
          });
          setSending(false);
          if (error || data !== "ok") {
            if (data === "odada_degilsin") await join();
            return setNotice("Mesaj gönderilemedi, tekrar dene.");
          }
          setText("");
          await poll();
        }}
      >
        <label className="sr-only" htmlFor="mesaj">
          Mesaj
        </label>
        <input
          id="mesaj"
          className="pv-input min-w-0 flex-1"
          placeholder="mesaj yaz"
          autoComplete="off"
          maxLength={2000}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="pv-btn" disabled={sending || !text.trim()}>
          gönder
        </button>
      </form>
      {notice && <p className="mt-3 text-sm">{notice}</p>}

      <div className="pv-muted mt-6 text-[13px]">
        bu odadaki adın: {myName} ·{" "}
        {editingName ? (
          <form
            className="mt-2 flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              name.current = nameDraft.trim().slice(0, 40);
              await join();
              setEditingName(false);
              await poll();
            }}
          >
            <label className="sr-only" htmlFor="oda-ad">
              Bu odadaki adın
            </label>
            <input
              id="oda-ad"
              autoFocus
              className="pv-input min-w-0 flex-1"
              placeholder="boş kalırsa: imzasız"
              maxLength={40}
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
            />
            <button type="submit" className="pv-btn">
              kaydet
            </button>
          </form>
        ) : (
          <button
            className="pv-link pv-muted"
            onClick={() => {
              setNameDraft(name.current);
              setEditingName(true);
            }}
          >
            değiştir
          </button>
        )}
      </div>
      <p className="mt-10 text-sm">
        <Link to="/">ana sayfa</Link>
      </p>
    </section>
  );
}
