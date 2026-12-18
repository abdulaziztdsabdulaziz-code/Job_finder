const CYR_TO_LAT: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo",
  ж: "j", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m",
  н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u",
  ф: "f", х: "x", ц: "ts", ч: "ch", ш: "sh", щ: "sh",
  ъ: "", ы: "i", ь: "", э: "e", ю: "yu", я: "ya",
  ў: "o'", қ: "q", ғ: "g'", ҳ: "h",
};

const LAT_DIGRAPHS: [string, string][] = [
  ["oʻ", "ў"], ["o'", "ў"], ["o`", "ў"], ["o’", "ў"],
  ["gʻ", "ғ"], ["g'", "ғ"], ["g`", "ғ"], ["g’", "ғ"],
  ["sh", "ш"], ["ch", "ч"], ["yo", "ё"], ["yu", "ю"], ["ya", "я"], ["ts", "ц"],
];

const LAT_TO_CYR: Record<string, string> = {
  a: "а", b: "б", c: "к", d: "д", e: "е", f: "ф", g: "г",
  h: "ҳ", i: "и", j: "ж", k: "к", l: "л", m: "м", n: "н",
  o: "о", p: "п", q: "қ", r: "р", s: "с", t: "т", u: "у",
  v: "в", w: "в", x: "х", y: "й", z: "з",
};

const SYNONYM_GROUPS: string[][] = [
  ["dizayn", "dizain", "дизайн", "design", "banner", "баннер", "logo", "логотип"],
  ["montaj", "монтаж", "video", "видео", "reels", "shorts", "subtitr", "субтитр"],
  ["tarjima", "перевод", "translate", "переводчик", "tarjimon"],
  ["bot", "бот", "telegram", "aiogram", "python", "скрипт", "script"],
  ["sayt", "сайт", "verstka", "вёрстка", "верстка", "html", "css", "landing", "лендинг"],
  ["smm", "смм", "post", "пост", "kontent", "контент"],
];

export function cyrToLat(text: string): string {
  const s = text.normalize("NFKC").toLowerCase();
  let out = "";
  for (const ch of s) {
    out += CYR_TO_LAT[ch] ?? ch;
  }
  return out;
}

export function latToCyr(text: string): string {
  let s = text.normalize("NFKC").toLowerCase();
  for (const [src, dst] of LAT_DIGRAPHS) {
    s = s.split(src).join(dst);
  }
  let out = "";
  for (const ch of s) {
    out += LAT_TO_CYR[ch] ?? ch;
  }
  return out;
}

export function normalizeSearchTokens(text: string): string {
  const base = text.normalize("NFKC").toLowerCase();
  const lat = cyrToLat(base);
  const latClean = lat.replace(/[ʻ'`’]/g, "");
  const cyr = latToCyr(base);
  const combined = `${base} ${lat} ${latClean} ${cyr}`;
  const matches = combined.match(/[a-zа-яёўқғҳ0-9_]+/g) || [];
  const tokens = new Set(matches);
  const expanded = new Set(tokens);
  for (const group of SYNONYM_GROUPS) {
    if (group.some((w) => tokens.has(w))) {
      for (const w of group) expanded.add(w);
    }
  }
  return Array.from(expanded).sort().join(" ");
}
