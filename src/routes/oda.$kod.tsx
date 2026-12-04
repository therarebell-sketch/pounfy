import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowRight, Copy, Lock, LogOut, Share2, Users, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  cleanName,
  db,
  forgetRoomPassword,
  memberId,
  rememberRoomName,
  rememberRoomPassword,
  roomName,
  roomPassword,
  toCode,
  toneStyle,
  validName,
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

type Message = {
  id: number;
  name: string;
  body: string;
  tone: number;
  mine: boolean;
  created_at: string;
};
type Member = { name: string; tone: number; me: boolean };

const errorText = {
  kod_gecersiz: "Oda kodu 3–64 karakter olmalı; harf, rakam ve tire kullanılabilir.",
  parola_gecersiz: "Parola boş olamaz.",
  cok_fazla_deneme: "Bu odaya çok fazla yanlış parola denendi. Birkaç dakika sonra tekrar dene.",
  parola_yanlis: "Parola yanlış.",
  mahlas_gecersiz: "Mahlas 2–24 karakter olmalı.",
  mahlas_alinmis: "Bu mahlas odada başka biri tarafından kullanılıyor. Başka bir mahlas seç.",
} as const;
const explain = (msg?: string) =>
  (msg && Object.entries(errorText).find(([k]) => msg.includes(k))?.[1]) ||
  "Bir sorun oldu, tekrar dene.";
const timeFmt = (iso: string) =>
  new Date(iso).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });

function RoomPage() {
  const { kod } = Route.useParams();
  const code = toCode(kod);
  const [creds, setCreds] = useState<{ password: string; name: string } | null>(null);
  const [ready, setReady] = useState(false);
  const [reason, setReason] = useState<string | null>(null);

  useEffect(() => {
    const p = roomPassword(code);
    const n = roomName(code);
    setCreds(p && n ? { password: p, name: n } : null);
    setReady(true);
  }, [code]);

  const kicked = useCallback(
    (why?: string) => {
      forgetRoomPassword(code);
      setReason(why ?? null);
      setCreds(null);
    },
    [code],
  );

  if (!ready) return null;
  if (!creds)
    return (
      <JoinForm
        code={code}
        initialName={roomName(code) ?? ""}
        initialError={reason}
        onJoined={(p, n) => {
          rememberRoomPassword(code, p);
          rememberRoomName(code, n);
          setReason(null);
          setCreds({ password: p, name: n });
        }}
      />
    );
  return <Room code={code} password={creds.password} name={creds.name} onKicked={kicked} />;
}

function JoinForm({
  code,
  initialName,
  initialError,
  onJoined,
}: {
  code: string;
  initialName: string;
  initialError: string | null;
  onJoined: (password: string, name: string) => void;
}) {
  const [password, setPassword] = useState("");
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<string | null>(initialError);
  const [busy, setBusy] = useState(false);

  return (
    <section className="pt-4 max-sm:pt-0">
      <p className="pv-muted mb-2 inline-flex items-center gap-1.5 text-sm">
        <Lock size={14} aria-hidden="true" /> gizli oda
      </p>
      <h1 className="pv-h1 break-all">{code}</h1>
      <p className="pv-muted mb-6">
        Bu odaya girmek için parolayı ve mahlasını yaz. Oda yoksa bu parolayla açılır.
      </p>
      <form
        className="flex max-w-[480px] flex-col gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!password || !validName(name)) return;
          setBusy(true);
          setError(null);
          const { data, error: err } = await db.rpc("room_join", {
            p_code: code,
            p_password: password,
            p_member: memberId(),
            p_name: cleanName(name),
          });
          setBusy(false);
          if (err) return setError(explain(err.message));
          if (data !== true) return setError(errorText.parola_yanlis);
          onJoined(password, cleanName(name));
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
          className="pv-input"
          placeholder="parola"
          maxLength={128}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <label className="sr-only" htmlFor="oda-mahlas">
          Mahlas
        </label>
        <input
          id="oda-mahlas"
          autoComplete="off"
          className="pv-input"
          placeholder="mahlas (odada görünecek adın)"
          maxLength={24}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className="pv-btn" disabled={busy || !password || !validName(name)}>
          gir <ArrowRight size={16} aria-hidden="true" />
        </button>
      </form>
      {error && <p className="mt-3 text-sm">{error}</p>}
    </section>
  );
}

function SharePanel({ code, onClose }: { code: string; onClose: () => void }) {
  const link =
    typeof window === "undefined" ? `/oda/${code}` : `${window.location.origin}/oda/${code}`;
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  return (
    <section
      aria-label="Odayı paylaş"
      className="mt-5 flex flex-col gap-3 rounded-[14px] border border-[#E2E2E2] bg-[#FAFAFA] p-5"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold">Bu bağlantıyı gönder</h2>
        <button
          className="pv-icon-btn h-9 w-9 border-0 bg-transparent"
          aria-label="Paylaşmayı kapat"
          onClick={onClose}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        <label className="sr-only" htmlFor="baglanti">
          Oda bağlantısı
        </label>
        <input
          id="baglanti"
          readOnly
          value={link}
          className="pv-input min-w-0 flex-[1_1_240px]"
          onFocus={(e) => e.currentTarget.select()}
        />
        <button
          className="pv-btn-secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {
              setCopied(false);
            }
          }}
        >
          <Copy size={16} aria-hidden="true" />
          {copied ? "kopyalandı" : "kopyala"}
        </button>
        {canShare && (
          <button
            className="pv-btn"
            onClick={() => {
              navigator.share({ title: "pervay gizli oda", url: link }).catch(() => {});
            }}
          >
            <Share2 size={16} aria-hidden="true" />
            paylaş…
          </button>
        )}
      </div>
      <p className="pv-muted flex items-start gap-2 text-[13px]">
        <Lock size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
        Parola bağlantıda yok. Parolayı başka bir yoldan, ayrıca ilet.
      </p>
    </section>
  );
}

function Room({
  code,
  password,
  name,
  onKicked,
}: {
  code: string;
  password: string;
  name: string;
  onKicked: (why?: string) => void;
}) {
  const navigate = useNavigate();
  const me = useRef(memberId());
  const lastId = useRef(0);
  const [messages, setMessages] = useState<Message[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [share, setShare] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  const join = useCallback(async () => {
    const res = await db.rpc("room_join", {
      p_code: code,
      p_password: password,
      p_member: me.current,
      p_name: name,
    });
    if (res.error?.message.includes("mahlas_alinmis")) onKicked(errorText.mahlas_alinmis);
    return res;
  }, [code, password, name, onKicked]);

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

  return (
    <section className="-mt-6 max-sm:-mt-8">
      <div className="sticky top-0 z-10 -mx-6 flex items-start justify-between gap-3 border-b border-[#EDEDED] bg-white px-6 py-3">
        <div className="min-w-0">
          <h1 className="break-all text-[28px] leading-tight font-semibold tracking-tight">
            {code}
          </h1>
          <p className="pv-muted mt-1 flex items-center gap-1.5 text-sm">
            <Users size={15} aria-hidden="true" /> {members.length} kişi · son kişi çıkınca mesajlar
            silinir
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            className={
              share
                ? "pv-icon-btn h-10 w-10 border-[#111] bg-[#111] text-white"
                : "pv-icon-btn h-10 w-10"
            }
            aria-label="Odayı paylaş"
            title="Odayı paylaş"
            aria-expanded={share}
            onClick={() => setShare((s) => !s)}
          >
            <Share2 size={18} aria-hidden="true" />
          </button>
          <button
            className="pv-icon-btn h-10 w-10"
            aria-label="Odadan çık"
            title="Odadan çık"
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
            <LogOut size={18} aria-hidden="true" />
          </button>
        </div>
      </div>

      {share && <SharePanel code={code} onClose={() => setShare(false)} />}

      <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2" aria-label="Odadakiler">
        <span className="pv-muted mr-1 text-xs">odadakiler</span>
        {members.map((m) => (
          <span key={`${m.tone}-${m.name}`} className="inline-flex items-center gap-1.5 text-sm">
            <span
              aria-hidden="true"
              className={`inline-block h-[18px] w-[18px] rounded-full ${m.me ? "outline-2 outline-offset-2 outline-[#111]" : ""}`}
              style={toneStyle(m.tone)}
            />
            {m.name}
            {m.me && <span className="pv-muted">(sen)</span>}
          </span>
        ))}
      </div>

      <div className="mt-5 flex flex-col gap-1.5 border-t border-[#EDEDED] pt-5">
        {messages.length === 0 && (
          <p className="pv-muted py-2">Henüz mesaj yok. Bağlantıyı paylaş, parolayı ayrıca ilet.</p>
        )}
        {messages.map((m, i) => {
          const prev = messages[i - 1];
          const first = !prev || prev.tone !== m.tone || prev.mine !== m.mine;
          return (
            <div
              key={m.id}
              className={`flex flex-col ${m.mine ? "items-end" : "items-start"} ${first ? "mt-2" : ""}`}
            >
              {first && (
                <span className="pv-muted mb-1 text-xs">
                  {m.mine ? `${m.name} (sen)` : m.name} · {timeFmt(m.created_at)}
                </span>
              )}
              <p
                className={`m-0 max-w-[78%] whitespace-pre-wrap break-words px-3.5 py-2.5 ${m.mine ? "rounded-[16px_4px_16px_16px]" : "rounded-[4px_16px_16px_16px]"}`}
                style={toneStyle(m.tone)}
              >
                {m.body}
              </p>
            </div>
          );
        })}
        <div ref={bottom} className="scroll-mb-24" />
      </div>

      <form
        className="sticky bottom-0 z-10 -mx-6 mt-4 flex gap-2 border-t border-[#EDEDED] bg-white px-6 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]"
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
        <button
          type="submit"
          className="pv-icon-btn border-0 bg-[#111] text-white"
          aria-label="Gönder"
          disabled={sending || !text.trim()}
        >
          <ArrowRight size={18} aria-hidden="true" />
        </button>
      </form>
      {notice && <p className="mt-3 text-sm">{notice}</p>}
    </section>
  );
}
