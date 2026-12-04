import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ClipboardCheck,
  ArrowRight,
  Copy,
  Hash,
  LogOut,
  Plus,
  Settings,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SecretText, SecretToggle } from "@/components/gizli";
import { taskBadge, TasksView } from "@/components/sirket-gorevler";
import { toneStyle } from "@/lib/db";
import { tNow, useT } from "@/lib/dil";
import {
  addToChannel,
  approve,
  channelKeys,
  createChannel,
  createInvite,
  decryptMessage,
  deleteSpace,
  fetchMessages,
  fetchTasks,
  forgetMembership,
  getState,
  keyWords,
  loadMembership,
  removeFromChannel,
  removeMember,
  sendMessage,
  setRetention,
  setRole,
  type Channel,
  type Member,
  type Membership,
  type State,
  type Task,
} from "@/lib/sirket";

export const Route = createFileRoute("/sirket/$alan")({
  head: () => ({
    meta: [{ title: "şirket alanı — pervay" }, { name: "robots", content: "noindex, nofollow" }],
  }),
  component: SpacePage,
});

const errorText: Record<string, string> = {
  yetkisiz: "Bu cihazın bu alana erişimi yok ya da kaldırılmış.",
  yonetici_degil: "Bu işlem için yönetici olmalısın.",
  son_yonetici: "Alanda en az bir yönetici kalmalı.",
  kendini_cikaramazsin: "Kendini çıkaramazsın; başka bir yönetici çıkarabilir.",
  anahtar_yok: "Bu kanalın güncel anahtarı bu cihazda yok.",
  kanalda_degilsin: "Bu kanalda değilsin.",
  surum_eski: "Kanal anahtarı yenilendi; sayfa yenileniyor.",
};
const explain = (e: unknown) => {
  const msg = e instanceof Error ? e.message : String(e);
  const k = Object.keys(errorText).find((x) => msg.includes(x));
  return k ? errorText[k]! : "Bir sorun oldu, tekrar dene.";
};

const timeFmt = (iso: string) =>
  new Date(iso).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });

type Tab = "kanallar" | "gorevler" | "kisiler" | "ayarlar";

function SpacePage() {
  const t = useT();
  const { alan } = Route.useParams();
  const [m, setM] = useState<Membership | null | undefined>(undefined);
  const [st, setSt] = useState<State | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [tab, setTab] = useState<Tab>("kanallar");
  const [error, setError] = useState<string | null>(null);
  const [words, setWords] = useState("");

  useEffect(() => {
    loadMembership(alan)
      .then((x) => setM(x ?? null))
      .catch(() => setM(null));
  }, [alan]);

  const refresh = useCallback(async () => {
    if (!m) return;
    try {
      const next = await getState(m);
      setSt(next);
      if (next.ben.durum === "aktif") setTasks(await fetchTasks(m));
      setError(null);
    } catch (e) {
      setError(explain(e));
    }
  }, [m]);

  useEffect(() => {
    if (!m) return;
    void refresh();
    void keyWords(m.pub).then(setWords);
    const timer = setInterval(() => void refresh(), 5000);
    return () => clearInterval(timer);
  }, [m, refresh]);

  if (m === undefined) return null;
  if (m === null)
    return (
      <section className="pt-4">
        <h1 className="pv-h1">{t("Bu cihazda üyelik yok")}</h1>
        <p className="pv-muted">
          {t(
            "Bu alana bu cihazdan katılmamışsın. Yöneticinden bu cihaz için davet bağlantısı iste.",
          )}
        </p>
        <Link to="/sirket">{t("şirket alanına dön")}</Link>
      </section>
    );
  if (!st) return <p className="pv-muted pt-4">{error ? t(error) : t("alan açılıyor…")}</p>;

  if (st.ben.durum === "bekliyor")
    return (
      <section className="pt-4">
        <p className="pv-muted mb-2 text-sm">{st.alan.ad}</p>
        <h1 className="pv-h1">{t("Yönetici onayı bekleniyor")}</h1>
        <p className="pv-muted mb-6">
          {t(
            "Yöneticine aşağıdaki güvenlik kelimelerini söyle. Onun ekranında seninkinin yanında aynı kelimeler görünüyorsa seni onaylar. Bu sayfa kendiliğinden yenilenir.",
          )}
        </p>
        <p className="m-0 rounded-[14px] bg-[#111] px-5 py-4 text-2xl font-semibold tracking-tight text-white">
          {words}
        </p>
      </section>
    );

  const admin = st.ben.rol === "yonetici";
  const pending = (st.uyeler ?? []).filter((u) => u.durum === "bekliyor").length;

  return (
    <section className="-mt-6 max-sm:-mt-8">
      <div className="sticky top-0 z-10 -mx-6 border-b border-[#EDEDED] bg-white px-6 py-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <Link to="/sirket" className="pv-muted inline-flex items-center gap-1 text-xs">
              <ArrowLeft size={12} aria-hidden="true" /> {t("alanlar")}
            </Link>
            <h1 className="m-0 truncate text-[24px] leading-tight font-semibold tracking-tight">
              {st.alan.ad}
            </h1>
          </div>
          <SecretToggle />
        </div>
        <nav className="mt-3 flex gap-1" aria-label={t("Alan menüsü")}>
          {(
            [
              ["kanallar", t("kanallar"), Hash],
              ["gorevler", t("görevler"), ClipboardCheck],
              ["kisiler", t("kişiler"), Users],
              ["ayarlar", t("ayarlar"), Settings],
            ] as const
          ).map(([k, label, Icon]) => (
            <button
              key={k}
              className={`pv-tab ${tab === k ? "is-active" : ""}`}
              aria-current={tab === k ? "page" : undefined}
              onClick={() => setTab(k)}
            >
              <Icon size={15} aria-hidden="true" /> {label}
              {k === "kisiler" && admin && pending > 0 && (
                <span className="ml-1 rounded-full bg-[#111] px-1.5 text-[11px] text-white">
                  {pending}
                </span>
              )}
              {k === "gorevler" && taskBadge(tasks, st) > 0 && (
                <span className="ml-1 rounded-full bg-[#111] px-1.5 text-[11px] text-white">
                  {taskBadge(tasks, st)}
                </span>
              )}
            </button>
          ))}
        </nav>
      </div>
      {error && (
        <p role="alert" className="mt-4 rounded-[10px] bg-[#F4F4F4] px-4 py-3 text-sm">
          {t(error)}
        </p>
      )}
      {tab === "kanallar" && <Channels m={m} st={st} onChange={refresh} />}
      {tab === "gorevler" && <TasksView m={m} st={st} tasks={tasks} onChange={refresh} />}
      {tab === "kisiler" && <People m={m} st={st} onChange={refresh} />}
      {tab === "ayarlar" && <SettingsView m={m} st={st} onChange={refresh} />}
    </section>
  );
}

function Channels({
  m,
  st,
  onChange,
}: {
  m: Membership;
  st: State;
  onChange: () => Promise<void>;
}) {
  const t = useT();
  const kanallar = st.kanallar ?? [];
  const [sel, setSel] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const current = kanallar.find((k) => k.id === sel) ?? kanallar[0];

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-2">
        {kanallar.map((k) => (
          <button
            key={k.id}
            className={
              k.id === current?.id ? "pv-btn h-9 px-3 text-sm" : "pv-btn-secondary h-9 px-3 text-sm"
            }
            onClick={() => {
              setSel(k.id);
              setCreating(false);
            }}
          >
            <Hash size={14} aria-hidden="true" /> {k.ad}
          </button>
        ))}
        <button
          className="pv-icon-btn h-9 w-9"
          aria-label={t("Yeni kanal")}
          title={t("Yeni kanal")}
          onClick={() => setCreating((v) => !v)}
        >
          <Plus size={16} aria-hidden="true" />
        </button>
      </div>
      {creating ? (
        <NewChannel
          m={m}
          st={st}
          onDone={async (id) => {
            await onChange();
            setSel(id);
            setCreating(false);
          }}
        />
      ) : current ? (
        <ChannelChat key={current.id} m={m} st={st} kanal={current} onChange={onChange} />
      ) : (
        <p className="pv-muted mt-6">{t("Henüz bir kanalın yok.")}</p>
      )}
    </div>
  );
}

function NewChannel({
  m,
  st,
  onDone,
}: {
  m: Membership;
  st: State;
  onDone: (id: string) => Promise<void>;
}) {
  const t = useT();
  const active = (st.uyeler ?? []).filter((u) => u.durum === "aktif");
  const [ad, setAd] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set([m.uye]));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="mt-5 flex max-w-[480px] flex-col gap-2 rounded-[14px] border border-[#E2E2E2] p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ad.trim()) return;
        setBusy(true);
        setError(null);
        try {
          const id = await createChannel(
            m,
            ad.trim(),
            active.filter((u) => picked.has(u.id)),
          );
          await onDone(id);
        } catch (err) {
          setError(explain(err));
          setBusy(false);
        }
      }}
    >
      <h2 className="m-0 text-base font-semibold">{t("Yeni kanal")}</h2>
      <input
        className="pv-input"
        placeholder={t("kanal adı")}
        aria-label={t("kanal adı")}
        maxLength={40}
        value={ad}
        onChange={(e) => setAd(e.target.value)}
      />
      <p className="pv-muted m-0 mt-2 text-sm">{t("kimler olsun?")}</p>
      {active.map((u) => (
        <label key={u.id} className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={picked.has(u.id)}
            disabled={u.id === m.uye}
            onChange={(e) =>
              setPicked((prev) => {
                const next = new Set(prev);
                if (e.target.checked) next.add(u.id);
                else next.delete(u.id);
                return next;
              })
            }
          />
          {u.ad} {u.unvan && <span className="pv-muted">· {u.unvan}</span>}
        </label>
      ))}
      <button type="submit" className="pv-btn mt-2 self-start" disabled={busy || !ad.trim()}>
        {t("kanalı aç")}
      </button>
      {error && <p className="m-0 text-sm">{t(error)}</p>}
    </form>
  );
}

type Shown = { id: number; mine: boolean; ad: string; text: string; zaman: string };

function ChannelChat({
  m,
  st,
  kanal,
  onChange,
}: {
  m: Membership;
  st: State;
  kanal: Channel;
  onChange: () => Promise<void>;
}) {
  const t = useT();
  const [keys, setKeys] = useState<Map<number, CryptoKey>>(new Map());
  const [msgs, setMsgs] = useState<Shown[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const last = useRef(0);
  const bottom = useRef<HTMLDivElement>(null);
  const keySig = useMemo(
    () =>
      (st.anahtarlar ?? [])
        .filter((k) => k.kanal === kanal.id)
        .map((k) => `${k.surum}:${k.sarili.slice(0, 8)}`)
        .join(","),
    [st.anahtarlar, kanal.id],
  );

  useEffect(() => {
    void channelKeys(m, st, kanal.id).then(setKeys);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m, kanal.id, keySig]);

  const poll = useCallback(async () => {
    try {
      const fresh = await fetchMessages(m, kanal.id, last.current);
      if (!fresh.length) return;
      last.current = fresh.at(-1)!.id;
      const shown = await Promise.all(
        fresh.map(async (x) => {
          const key = keys.get(x.surum);
          const plain = key ? await decryptMessage(key, x.govde) : null;
          return {
            id: x.id,
            mine: x.uye === m.uye,
            ad: x.ad,
            text: plain ?? tNow("🔒 bu cihaz bu mesajı açamıyor (sen katılmadan önce yazılmış)"),
            zaman: x.zaman,
          };
        }),
      );
      setMsgs((prev) => [...prev, ...shown]);
    } catch (e) {
      setNote(explain(e));
    }
  }, [m, kanal.id, keys]);

  useEffect(() => {
    if (!keys.size) return;
    last.current = 0;
    setMsgs([]);
    void poll();
  }, [keys]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!keys.size) return;
    const timer = setInterval(() => void poll(), 3000);
    return () => clearInterval(timer);
  }, [poll, keys.size]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest" });
  }, [msgs.length]);

  const members = (st.uyeler ?? []).filter((u) => kanal.uyeler.includes(u.id));
  const addable = (st.uyeler ?? []).filter(
    (u) => u.durum === "aktif" && !kanal.uyeler.includes(u.id),
  );

  return (
    <div className="mt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="pv-muted m-0 flex items-center gap-1.5 text-sm">
          <ShieldCheck size={14} aria-hidden="true" />
          {t("uçtan uca şifreli")} · {members.map((u) => u.ad).join(", ")}
        </p>
        <div className="flex gap-2">
          {addable.length > 0 && (
            <button
              className="pv-icon-btn h-9 w-9"
              aria-label={t("Kanala kişi ekle")}
              title={t("Kanala kişi ekle")}
              onClick={() => setAdding((v) => !v)}
            >
              <UserPlus size={16} aria-hidden="true" />
            </button>
          )}
          {kanal.ad !== "genel" && (
            <button
              className="pv-icon-btn h-9 w-9"
              aria-label={t("Kanaldan ayrıl")}
              title={t("Kanaldan ayrıl")}
              onClick={async () => {
                try {
                  await removeFromChannel(m, kanal.id, m.uye);
                  await onChange();
                } catch (e) {
                  setNote(explain(e));
                }
              }}
            >
              <LogOut size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      {adding && (
        <div className="mt-3 flex flex-wrap gap-2 rounded-[12px] border border-[#E2E2E2] p-3">
          {addable.map((u) => (
            <button
              key={u.id}
              className="pv-btn-secondary h-9 text-sm"
              onClick={async () => {
                try {
                  await addToChannel(m, st, kanal, u);
                  await onChange();
                  setAdding(false);
                } catch (e) {
                  setNote(explain(e));
                }
              }}
            >
              <Plus size={14} aria-hidden="true" /> {u.ad}
            </button>
          ))}
        </div>
      )}

      <div className="mt-4 flex flex-col gap-1.5">
        {msgs.length === 0 && <p className="pv-muted py-2">{t("Henüz mesaj yok.")}</p>}
        {msgs.map((x, i) => {
          const prev = msgs[i - 1];
          const first = !prev || prev.ad !== x.ad || prev.mine !== x.mine;
          return (
            <div
              key={x.id}
              className={`flex flex-col ${x.mine ? "items-end" : "items-start"} ${first ? "mt-2" : ""}`}
            >
              {first && (
                <span className="pv-muted mb-1 text-xs">
                  {x.mine ? t("{x} (sen)", { x: x.ad }) : x.ad} · {timeFmt(x.zaman)}
                </span>
              )}
              <p
                className={`m-0 max-w-[78%] whitespace-pre-wrap break-words px-3.5 py-2.5 ${x.mine ? "rounded-[16px_4px_16px_16px]" : "rounded-[4px_16px_16px_16px]"}`}
                style={toneStyle(x.mine ? 0 : 4)}
              >
                <SecretText text={x.text} seed={String(x.id)} />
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
          const body = text.trim().slice(0, 4000);
          const key = keys.get(kanal.surum);
          if (!body || !key) return;
          setBusy(true);
          try {
            await sendMessage(m, kanal, key, body);
            setText("");
            await poll();
          } catch (err) {
            setNote(explain(err));
            if (String(err).includes("surum_eski")) await onChange();
          }
          setBusy(false);
        }}
      >
        <label htmlFor="kanal-mesaj" className="sr-only">
          {t("Mesaj")}
        </label>
        <input
          id="kanal-mesaj"
          className="pv-input min-w-0 flex-1"
          placeholder={t("mesaj yaz")}
          autoComplete="off"
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button
          type="submit"
          className="pv-icon-btn border-0 bg-[#111] text-white"
          aria-label={t("Gönder")}
          disabled={busy || !text.trim() || !keys.get(kanal.surum)}
        >
          <ArrowRight size={18} aria-hidden="true" />
        </button>
      </form>
      {note && <p className="mt-2 text-sm">{t(note)}</p>}
    </div>
  );
}

function MemberRow({
  m,
  st,
  u,
  onChange,
}: {
  m: Membership;
  st: State;
  u: Member;
  onChange: () => Promise<void>;
}) {
  const t = useT();
  const [words, setWords] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const admin = st.ben.rol === "yonetici";
  const me = u.id === m.uye;

  useEffect(() => {
    void keyWords(u.acik).then(setWords);
  }, [u.acik]);

  const run = async (f: () => Promise<unknown>) => {
    setBusy(true);
    setNote(null);
    try {
      await f();
      await onChange();
    } catch (e) {
      setNote(explain(e));
    }
    setBusy(false);
  };

  return (
    <li className="flex flex-col gap-2 border-b border-[#EDEDED] py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{u.ad}</span>
        {u.unvan && <span className="pv-muted text-sm">· {u.unvan}</span>}
        {u.rol === "yonetici" && (
          <span className="rounded-full border border-[#E2E2E2] px-2 text-xs">{t("yönetici")}</span>
        )}
        {me && <span className="pv-muted text-sm">{t("(sen)")}</span>}
      </div>
      {u.durum === "bekliyor" ? (
        admin && (
          <div className="flex flex-col gap-2 rounded-[12px] bg-[#111] p-4 text-white">
            <p className="m-0 text-sm text-white/70">
              {t("Onaylamadan önce bu kişiden ekranındaki kelimeleri söylemesini iste:")}
            </p>
            <p className="m-0 text-xl font-semibold">{words}</p>
            <div className="flex flex-wrap gap-2">
              <button
                className="pv-btn h-10 border border-white bg-white text-[#111]"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await approve(m, u.id);
                    const fresh = await getState(m);
                    const genel = fresh.kanallar?.find((k) => k.ad === "genel");
                    const target = fresh.uyeler?.find((x) => x.id === u.id);
                    if (genel && target) await addToChannel(m, fresh, genel, target);
                  })
                }
              >
                {t("aynı, onayla")}
              </button>
              <button
                className="pv-btn h-10 border border-white/40 bg-transparent"
                disabled={busy}
                onClick={() => run(() => removeMember(m, u.id))}
              >
                {t("farklı, reddet")}
              </button>
            </div>
          </div>
        )
      ) : (
        <p className="pv-muted m-0 text-xs">
          {t("güvenlik kelimeleri")}: {words}
        </p>
      )}
      {admin && !me && u.durum === "aktif" && (
        <div className="flex flex-wrap gap-2">
          <button
            className="pv-btn-secondary h-9 text-sm"
            disabled={busy}
            onClick={() => run(() => setRole(m, u.id, u.rol === "yonetici" ? "uye" : "yonetici"))}
          >
            {u.rol === "yonetici" ? t("üye yap") : t("yönetici yap")}
          </button>
          {confirm ? (
            <>
              <button
                className="pv-btn h-9 text-sm"
                disabled={busy}
                onClick={() => run(() => removeMember(m, u.id))}
              >
                {t("evet, çıkar")}
              </button>
              <button className="pv-btn-secondary h-9 text-sm" onClick={() => setConfirm(false)}>
                {t("vazgeç")}
              </button>
            </>
          ) : (
            <button className="pv-btn-secondary h-9 text-sm" onClick={() => setConfirm(true)}>
              {t("alandan çıkar")}
            </button>
          )}
        </div>
      )}
      {note && <p className="m-0 text-sm">{t(note)}</p>}
    </li>
  );
}

function People({ m, st, onChange }: { m: Membership; st: State; onChange: () => Promise<void> }) {
  const t = useT();
  const admin = st.ben.rol === "yonetici";
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const members = [...(st.uyeler ?? [])].sort((a, b) =>
    a.durum === b.durum ? 0 : a.durum === "bekliyor" ? -1 : 1,
  );
  return (
    <div className="mt-5">
      {admin && (
        <div className="mb-6 flex flex-col gap-2 rounded-[14px] border border-[#E2E2E2] p-5">
          <h2 className="m-0 text-base font-semibold">{t("Kişi davet et")}</h2>
          <p className="pv-muted m-0 text-sm">
            {t(
              "Her kişi için ayrı bağlantı oluştur. Bağlantı tek kullanımlıktır ve 7 gün geçerlidir. Katılan kişiyi aşağıda onaylarsın.",
            )}
          </p>
          {link ? (
            <div className="flex flex-wrap gap-2">
              <input
                readOnly
                value={link}
                aria-label={t("Davet bağlantısı")}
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
                <Copy size={16} aria-hidden="true" /> {copied ? t("kopyalandı") : t("kopyala")}
              </button>
              <button className="pv-btn-secondary" onClick={() => setLink(null)}>
                {t("yeni bağlantı")}
              </button>
            </div>
          ) : (
            <button
              className="pv-btn self-start"
              onClick={async () => {
                try {
                  setLink(await createInvite(m));
                } catch (e) {
                  setNote(explain(e));
                }
              }}
            >
              <UserPlus size={16} aria-hidden="true" /> {t("davet bağlantısı oluştur")}
            </button>
          )}
          {note && <p className="m-0 text-sm">{t(note)}</p>}
        </div>
      )}
      <ul className="m-0 list-none p-0">
        {members.map((u) => (
          <MemberRow key={u.id} m={m} st={st} u={u} onChange={onChange} />
        ))}
      </ul>
    </div>
  );
}

function SettingsView({
  m,
  st,
  onChange,
}: {
  m: Membership;
  st: State;
  onChange: () => Promise<void>;
}) {
  const t = useT();
  const navigate = useNavigate();
  const admin = st.ben.rol === "yonetici";
  const [confirm, setConfirm] = useState<"cihaz" | "alan" | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const days = st.alan.saklama_gun ?? 7;
  const options = [
    [1, "1 gün"],
    [7, "7 gün"],
    [30, "30 gün"],
    [90, "90 gün"],
    [0, "süresiz"],
  ] as const;

  return (
    <div className="mt-5 flex max-w-[480px] flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h2 className="m-0 text-base font-semibold">{t("Mesajlar ne kadar saklansın?")}</h2>
        <p className="pv-muted m-0 text-sm">
          {t(
            "Bu süre dolan mesajlar herkes için silinir. Değişiklik yeni mesajlar için geçerlidir.",
          )}
        </p>
        <div role="radiogroup" aria-label={t("Saklama süresi")} className="flex flex-wrap gap-2">
          {options.map(([d, label]) => (
            <button
              key={d}
              role="radio"
              aria-checked={days === d}
              disabled={!admin}
              className={days === d ? "pv-btn h-10 text-sm" : "pv-btn-secondary h-10 text-sm"}
              onClick={async () => {
                try {
                  await setRetention(m, d);
                  await onChange();
                } catch (e) {
                  setNote(explain(e));
                }
              }}
            >
              {t(label)}
            </button>
          ))}
        </div>
        {!admin && (
          <p className="pv-muted m-0 text-xs">{t("Bunu yalnızca yönetici değiştirebilir.")}</p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <h2 className="m-0 text-base font-semibold">{t("Bu cihaz")}</h2>
        <p className="pv-muted m-0 text-sm">
          {t(
            "Bu cihazdaki anahtarı silersen bu alana bu cihazdan bir daha giremezsin; yönetici seni yeniden davet etmeli.",
          )}
        </p>
        {confirm === "cihaz" ? (
          <div className="flex gap-2">
            <button
              className="pv-btn"
              onClick={async () => {
                await forgetMembership(m.alan);
                await navigate({ to: "/sirket" });
              }}
            >
              {t("evet, bu cihazdan sil")}
            </button>
            <button className="pv-btn-secondary" onClick={() => setConfirm(null)}>
              {t("vazgeç")}
            </button>
          </div>
        ) : (
          <button className="pv-btn-secondary self-start" onClick={() => setConfirm("cihaz")}>
            {t("bu cihazdan çık")}
          </button>
        )}
      </div>

      {admin && (
        <div className="flex flex-col gap-2">
          <h2 className="m-0 text-base font-semibold">{t("Alanı sil")}</h2>
          <p className="pv-muted m-0 text-sm">
            {t("Alan, tüm kanallar ve tüm mesajlar herkes için kalıcı olarak silinir.")}
          </p>
          {confirm === "alan" ? (
            <div className="flex gap-2">
              <button
                className="pv-btn"
                onClick={async () => {
                  try {
                    await deleteSpace(m);
                    await forgetMembership(m.alan);
                    await navigate({ to: "/sirket" });
                  } catch (e) {
                    setNote(explain(e));
                  }
                }}
              >
                {t("evet, alanı sil")}
              </button>
              <button className="pv-btn-secondary" onClick={() => setConfirm(null)}>
                {t("vazgeç")}
              </button>
            </div>
          ) : (
            <button className="pv-btn-secondary self-start" onClick={() => setConfirm("alan")}>
              {t("alanı sil")}
            </button>
          )}
        </div>
      )}
      {note && <p className="m-0 text-sm">{t(note)}</p>}
    </div>
  );
}
