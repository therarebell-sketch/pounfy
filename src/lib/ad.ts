// Mahlas ve balon tonu yardımcıları. Sunucu gerektirmeyen sayfalar da kullandığı için
// veritabanı istemcisinden (db.ts) ayrı durur.

export const cleanName = (name: string) => name.replace(/\s+/g, " ").trim();
export const validName = (name: string) =>
  cleanName(name).length >= 2 && cleanName(name).length <= 24;

// Her konuşmacının balon tonu: kurucudan (siyah) açığa doğru, aralarında 3 basamak fark.
// 6 tondan sonra tonlar tekrar eder ama balon çerçeveli olur.
const TONES = ["#111111", "#404040", "#6b6b6b", "#969696", "#c2c2c2", "#ededed"];
export function toneStyle(tone: number) {
  const i = ((tone % TONES.length) + TONES.length) % TONES.length;
  const bg = TONES[i]!;
  const ring = tone >= TONES.length;
  const shadows = [
    i === TONES.length - 1 ? "inset 0 0 0 1px #d0d0d0" : "",
    ring ? "0 0 0 2px #ffffff, 0 0 0 3.5px #111111" : "",
  ].filter(Boolean);
  return {
    backgroundColor: bg,
    color: i < 3 ? "#ffffff" : "#111111",
    boxShadow: shadows.join(", ") || undefined,
  };
}
