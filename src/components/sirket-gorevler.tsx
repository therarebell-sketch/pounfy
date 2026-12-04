// Şirket alanı · görevler. Müdür (yönetici) görev atar; atanan kişi safhayı ilerletir;
// müdür kontrol edip onaylar ya da notla geri gönderir. Her adım geçmişe yazılır.
// Başlık, açıklama ve notlar kanal anahtarıyla şifrelidir.
import {
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Hash,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { SecretText } from "@/components/gizli";
import { useT } from "@/lib/dil";
import {
  channelKeys,
  createTask,
  decryptMessage,
  deleteTask,
  editTask,
  setTaskStage,
  type Channel,
  type Member,
  type Membership,
  type State,
  type Task,
  type TaskStage,
} from "@/lib/sirket";

export const STAGES: { id: TaskStage; label: string }[] = [
  { id: "yapilacak", label: "Yapılacak" },
  { id: "yapiliyor", label: "Yapılıyor" },
  { id: "kontrolde", label: "Kontrolde" },
  { id: "tamamlandi", label: "Tamamlandı" },
];

type Plain = { baslik: string; aciklama: string; notlar: Record<number, string> };
type Filter = "hepsi" | "bana" | "kontrol";

const dateFmt = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString("tr-TR", { day: "numeric", month: "short" });
const timeFmt = (iso: string) =>
  new Date(iso).toLocaleString("tr-TR", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
const today = () => new Date().toISOString().slice(0, 10);

/** Görev sekmesinin rozetindeki sayı: müdür için kontrol bekleyen, üye için üzerindeki açık iş. */
export function taskBadge(tasks: Task[], st: State) {
  if (st.ben.rol === "yonetici") return tasks.filter((t) => t.safha === "kontrolde").length;
  return tasks.filter(
    (t) => t.atanan === st.ben.id && t.safha !== "tamamlandi" && t.safha !== "kontrolde",
  ).length;
}

function useAllKeys(m: Membership, st: State) {
  const [keys, setKeys] = useState<Map<string, Map<number, CryptoKey>>>(new Map());
  const sig = (st.anahtarlar ?? []).map((k) => `${k.kanal}:${k.surum}`).join(",");
  useEffect(() => {
    let gone = false;
    void (async () => {
      const out = new Map<string, Map<number, CryptoKey>>();
      for (const k of st.kanallar ?? []) out.set(k.id, await channelKeys(m, st, k.id));
      if (!gone) setKeys(out);
    })();
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m, sig]);
  return keys;
}

export function TasksView({
  m,
  st,
  tasks,
  onChange,
}: {
  m: Membership;
  st: State;
  tasks: Task[];
  onChange: () => Promise<void>;
}) {
  const t = useT();
  const admin = st.ben.rol === "yonetici";
  const keys = useAllKeys(m, st);
  const [plain, setPlain] = useState<Record<string, Plain>>({});
  const [filter, setFilter] = useState<Filter>(admin ? "hepsi" : "bana");
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const people = useMemo(() => new Map((st.uyeler ?? []).map((u) => [u.id, u])), [st.uyeler]);
  const channels = useMemo(() => new Map((st.kanallar ?? []).map((k) => [k.id, k])), [st.kanallar]);

  // Şifreli alanları aç
  useEffect(() => {
    let gone = false;
    void (async () => {
      const out: Record<string, Plain> = {};
      for (const task of tasks) {
        const ks = keys.get(task.kanal);
        const k = ks?.get(task.surum);
        const notlar: Record<number, string> = {};
        for (const e of task.gecmis) {
          const nk = e.not && e.surum !== null ? ks?.get(e.surum) : undefined;
          if (e.not && nk) notlar[e.id] = (await decryptMessage(nk, e.not)) ?? "";
        }
        out[task.id] = {
          baslik: k ? ((await decryptMessage(k, task.baslik)) ?? "🔒") : "🔒",
          aciklama: k && task.aciklama ? ((await decryptMessage(k, task.aciklama)) ?? "") : "",
          notlar,
        };
      }
      if (!gone) setPlain(out);
    })();
    return () => {
      gone = true;
    };
  }, [tasks, keys]);

  const visible = tasks.filter((x) =>
    filter === "bana" ? x.atanan === m.uye : filter === "kontrol" ? x.safha === "kontrolde" : true,
  );

  return (
    <div className="mt-5">
      <div className="flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label={t("Görev süzgeci")} className="flex flex-wrap gap-1">
          {(
            [
              ["hepsi", t("hepsi")],
              ["bana", t("bana atanan")],
              ["kontrol", t("kontrol bekleyen")],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              role="radio"
              aria-checked={filter === k}
              className={
                filter === k ? "pv-btn h-9 px-3 text-sm" : "pv-btn-secondary h-9 px-3 text-sm"
              }
              onClick={() => setFilter(k)}
            >
              {label}
            </button>
          ))}
        </div>
        {admin && (
          <button
            className="pv-btn ml-auto h-9 px-3 text-sm"
            onClick={() => setCreating((v) => !v)}
          >
            <Plus size={15} aria-hidden="true" /> {t("yeni görev")}
          </button>
        )}
      </div>

      {creating && (
        <TaskForm
          m={m}
          st={st}
          keys={keys}
          onDone={async () => {
            setCreating(false);
            await onChange();
          }}
        />
      )}

      {tasks.length === 0 && !creating && (
        <p className="pv-muted mt-6">
          {admin
            ? t("Henüz görev yok. 'yeni görev' ile atayabilirsin.")
            : t("Sana atanmış görev yok.")}
        </p>
      )}

      {STAGES.map((stage) => {
        const list = visible.filter((x) => x.safha === stage.id);
        if (!list.length) return null;
        const done = stage.id === "tamamlandi";
        const collapsed = done && !showDone;
        return (
          <section key={stage.id} className="mt-6" aria-label={t(stage.label)}>
            <button
              className="pv-muted mb-2 flex items-center gap-1 border-0 bg-transparent p-0 text-sm font-medium"
              onClick={() => done && setShowDone((v) => !v)}
              aria-expanded={done ? !collapsed : undefined}
            >
              {done &&
                (collapsed ? (
                  <ChevronRight size={14} aria-hidden="true" />
                ) : (
                  <ChevronDown size={14} aria-hidden="true" />
                ))}
              {t(stage.label)} · {list.length}
            </button>
            {!collapsed && (
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {list.map((task) => (
                  <TaskCard
                    key={task.id}
                    m={m}
                    st={st}
                    task={task}
                    plain={plain[task.id]}
                    people={people}
                    channel={channels.get(task.kanal)}
                    keys={keys.get(task.kanal)}
                    open={open === task.id}
                    onToggle={() => setOpen((v) => (v === task.id ? null : task.id))}
                    onChange={onChange}
                  />
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

function TaskForm({
  m,
  st,
  keys,
  task,
  plain,
  onDone,
}: {
  m: Membership;
  st: State;
  keys: Map<string, Map<number, CryptoKey>>;
  task?: Task | undefined;
  plain?: Plain | undefined;
  onDone: () => Promise<void>;
}) {
  const t = useT();
  const kanallar = st.kanallar ?? [];
  const [kanalId, setKanalId] = useState(task?.kanal ?? kanallar[0]?.id ?? "");
  const [baslik, setBaslik] = useState(plain?.baslik ?? "");
  const [aciklama, setAciklama] = useState(plain?.aciklama ?? "");
  const [atanan, setAtanan] = useState<string>(task?.atanan ?? "");
  const [sonTarih, setSonTarih] = useState(task?.son_tarih ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kanal = kanallar.find((k) => k.id === kanalId);
  const members = (st.uyeler ?? []).filter(
    (u) => kanal?.uyeler.includes(u.id) && u.durum === "aktif",
  );

  return (
    <form
      className="mt-4 flex flex-col gap-2 rounded-[14px] border border-[#E2E2E2] p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        const key = kanal ? keys.get(kanal.id)?.get(kanal.surum) : undefined;
        if (!kanal || !key || !baslik.trim()) return;
        setBusy(true);
        setError(null);
        const data = {
          baslik: baslik.trim(),
          aciklama: aciklama.trim(),
          atanan: atanan || null,
          sonTarih: sonTarih || null,
        };
        try {
          if (task) await editTask(m, task, kanal, key, data);
          else await createTask(m, kanal, key, data);
          await onDone();
        } catch {
          setError("Kaydedilemedi, tekrar dene.");
          setBusy(false);
        }
      }}
    >
      <h3 className="m-0 text-base font-semibold">
        {task ? t("Görevi düzenle") : t("Yeni görev")}
      </h3>
      {!task && (
        <label className="flex flex-col gap-1 text-sm">
          {t("kanal")}
          <select
            className="pv-input"
            value={kanalId}
            onChange={(e) => {
              setKanalId(e.target.value);
              setAtanan("");
            }}
          >
            {kanallar.map((k) => (
              <option key={k.id} value={k.id}>
                #{k.ad}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="flex flex-col gap-1 text-sm">
        {t("görev")}
        <input
          className="pv-input"
          maxLength={200}
          value={baslik}
          onChange={(e) => setBaslik(e.target.value)}
          autoComplete="off"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {t("açıklama (isteğe bağlı)")}
        <textarea
          className="pv-input h-24 py-2"
          maxLength={4000}
          value={aciklama}
          onChange={(e) => setAciklama(e.target.value)}
        />
      </label>
      <div className="grid grid-cols-2 gap-2 max-sm:grid-cols-1">
        <label className="flex flex-col gap-1 text-sm">
          {t("kime")}
          <select className="pv-input" value={atanan} onChange={(e) => setAtanan(e.target.value)}>
            <option value="">{t("henüz kimse")}</option>
            {members.map((u) => (
              <option key={u.id} value={u.id}>
                {u.ad}
                {u.unvan ? ` · ${u.unvan}` : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {t("son tarih (isteğe bağlı)")}
          <input
            type="date"
            className="pv-input"
            min={today()}
            value={sonTarih}
            onChange={(e) => setSonTarih(e.target.value)}
          />
        </label>
      </div>
      <p className="pv-muted m-0 text-xs">
        {t(
          "Görev, seçtiğin kanaldaki herkes tarafından görülür ve o kanalın anahtarıyla şifrelenir.",
        )}
      </p>
      <button type="submit" className="pv-btn mt-1 self-start" disabled={busy || !baslik.trim()}>
        {task ? t("kaydet") : t("görevi ata")}
      </button>
      {error && <p className="m-0 text-sm">{t(error)}</p>}
    </form>
  );
}

function eventText(
  t: ReturnType<typeof useT>,
  e: Task["gecmis"][number],
  people: Map<string, Member>,
  task: Task,
) {
  switch (e.olay) {
    case "olusturuldu":
      return t("{x} görevi oluşturdu", { x: e.ad });
    case "atandi":
      return t("{x} görevi {y} kişisine atadı", {
        x: e.ad,
        y: (task.atanan && people.get(task.atanan)?.ad) || t("kimse"),
      });
    case "onaylandi":
      return t("{x} kontrol etti ve onayladı", { x: e.ad });
    case "geri_gonderildi":
      return t("{x} düzeltme için geri gönderdi", { x: e.ad });
    default:
      return t("{x} → {y}", {
        x: e.ad,
        y: t(STAGES.find((s) => s.id === e.safha)?.label ?? ""),
      });
  }
}

function TaskCard({
  m,
  st,
  task,
  plain,
  people,
  channel,
  keys,
  open,
  onToggle,
  onChange,
}: {
  m: Membership;
  st: State;
  task: Task;
  plain?: Plain | undefined;
  people: Map<string, Member>;
  channel?: Channel | undefined;
  keys?: Map<number, CryptoKey> | undefined;
  open: boolean;
  onToggle: () => void;
  onChange: () => Promise<void>;
}) {
  const t = useT();
  const admin = st.ben.rol === "yonetici";
  const mine = task.atanan === m.uye;
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const assignee = task.atanan ? people.get(task.atanan) : undefined;
  const late = task.son_tarih && task.safha !== "tamamlandi" && task.son_tarih < today();
  const currentKey = channel ? keys?.get(channel.surum) : undefined;

  const move = async (safha: TaskStage, needNote = false) => {
    if (!channel) return;
    if (needNote && !note.trim()) {
      setMsg("Geri gönderirken ne düzeltilmesi gerektiğini yaz.");
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      await setTaskStage(m, task, safha, note.trim(), channel, currentKey);
      setNote("");
      await onChange();
    } catch {
      setMsg("Kaydedilemedi, tekrar dene.");
    }
    setBusy(false);
  };

  const keysAll = useMemo(
    () => new Map(channel && keys ? [[channel.id, keys]] : []),
    [channel, keys],
  );

  return (
    <li className="rounded-[12px] border border-[#E2E2E2]">
      <button
        className="flex w-full items-start gap-3 border-0 bg-transparent px-4 py-3 text-left"
        aria-expanded={open}
        onClick={onToggle}
      >
        <span
          aria-hidden="true"
          className={`mt-1 inline-block h-3 w-3 shrink-0 rounded-full border border-[#111] ${
            task.safha === "tamamlandi"
              ? "bg-[#111]"
              : task.safha === "kontrolde"
                ? "bg-[#6b6b6b]"
                : task.safha === "yapiliyor"
                  ? "bg-[#c2c2c2]"
                  : "bg-transparent"
          }`}
        />
        <span className="min-w-0 flex-1">
          <span className="block font-medium break-words">
            <SecretText text={plain?.baslik ?? "…"} seed={task.id} />
          </span>
          <span className="pv-muted mt-0.5 flex flex-wrap items-center gap-x-2 text-xs">
            <span>{assignee ? assignee.ad : t("atanmadı")}</span>
            {channel && (
              <span className="inline-flex items-center gap-0.5">
                <Hash size={11} aria-hidden="true" />
                {channel.ad}
              </span>
            )}
            {task.son_tarih && (
              <span
                className={`inline-flex items-center gap-0.5 ${late ? "font-semibold text-[#111]" : ""}`}
              >
                <CalendarDays size={11} aria-hidden="true" />
                {dateFmt(task.son_tarih)}
                {late && ` · ${t("gecikti")}`}
              </span>
            )}
            {mine && <span className="font-semibold text-[#111]">{t("sana atandı")}</span>}
          </span>
        </span>
      </button>

      {open && (
        <div className="flex flex-col gap-3 border-t border-[#EDEDED] px-4 py-3">
          {plain?.aciklama && (
            <p className="m-0 whitespace-pre-wrap text-sm">
              <SecretText text={plain.aciklama} seed={`${task.id}-a`} />
            </p>
          )}

          <ol className="m-0 flex list-none flex-col gap-1.5 p-0 text-xs">
            {task.gecmis.map((e) => (
              <li key={e.id} className="flex flex-col">
                <span>
                  <span className="pv-muted">{timeFmt(e.zaman)} · </span>
                  {eventText(t, e, people, task)}
                </span>
                {plain?.notlar[e.id] && (
                  <span className="mt-0.5 rounded-[8px] bg-[#F4F4F4] px-2.5 py-1.5 text-sm">
                    <SecretText text={plain.notlar[e.id]!} seed={`${task.id}-${e.id}`} />
                  </span>
                )}
              </li>
            ))}
          </ol>

          {(mine || admin) && task.safha !== "tamamlandi" && (
            <input
              className="pv-input h-10 text-sm"
              placeholder={t("not ekle (isteğe bağlı)")}
              aria-label={t("Not")}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          )}

          <div className="flex flex-wrap gap-2">
            {mine && task.safha === "yapilacak" && (
              <button
                className="pv-btn h-10 text-sm"
                disabled={busy}
                onClick={() => move("yapiliyor")}
              >
                {t("başladım")}
              </button>
            )}
            {mine && task.safha === "yapiliyor" && (
              <button
                className="pv-btn h-10 text-sm"
                disabled={busy}
                onClick={() => move("kontrolde")}
              >
                {t("bitti, kontrole gönder")}
              </button>
            )}
            {admin && task.safha === "kontrolde" && (
              <>
                <button
                  className="pv-btn h-10 text-sm"
                  disabled={busy}
                  onClick={() => move("tamamlandi")}
                >
                  <Check size={15} aria-hidden="true" /> {t("onayla, tamamlandı")}
                </button>
                <button
                  className="pv-btn-secondary h-10 text-sm"
                  disabled={busy}
                  onClick={() => move("yapiliyor", true)}
                >
                  <RotateCcw size={15} aria-hidden="true" /> {t("geri gönder")}
                </button>
              </>
            )}
            {admin && task.safha === "tamamlandi" && (
              <button
                className="pv-btn-secondary h-10 text-sm"
                disabled={busy}
                onClick={() => move("yapiliyor")}
              >
                <RotateCcw size={15} aria-hidden="true" /> {t("yeniden aç")}
              </button>
            )}
            {admin && (
              <button
                className="pv-btn-secondary h-10 text-sm"
                onClick={() => setEditing((v) => !v)}
              >
                {t("düzenle / yeniden ata")}
              </button>
            )}
            {admin &&
              (confirmDelete ? (
                <>
                  <button
                    className="pv-btn h-10 text-sm"
                    onClick={async () => {
                      await deleteTask(m, task);
                      await onChange();
                    }}
                  >
                    {t("evet, sil")}
                  </button>
                  <button
                    className="pv-btn-secondary h-10 text-sm"
                    onClick={() => setConfirmDelete(false)}
                  >
                    {t("vazgeç")}
                  </button>
                </>
              ) : (
                <button
                  className="pv-icon-btn h-10 w-10"
                  aria-label={t("Görevi sil")}
                  title={t("Görevi sil")}
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              ))}
          </div>
          {msg && <p className="m-0 text-sm">{t(msg)}</p>}
          {editing && (
            <TaskForm
              m={m}
              st={st}
              keys={keysAll}
              task={task}
              plain={plain}
              onDone={async () => {
                setEditing(false);
                await onChange();
              }}
            />
          )}
        </div>
      )}
    </li>
  );
}
