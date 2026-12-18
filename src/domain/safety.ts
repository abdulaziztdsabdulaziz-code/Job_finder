import net from "node:net";

const HOMOGLYPHS: Record<string, string> = {
  а: "a", е: "e", ё: "e", о: "o", р: "p", с: "c", у: "y",
  х: "x", к: "k", м: "m", н: "h", т: "t", в: "b", і: "i",
  "0": "0", "1": "1", "3": "3", "4": "4", "6": "6", "8": "8",
};

const NUMBER_WORDS: Record<string, string> = {
  ноль: "0", nol: "0", zero: "0",
  один: "1", bir: "1", one: "1",
  два: "2", ikki: "2", two: "2",
  три: "3", uch: "3", three: "3",
  четыре: "4", tort: "4", "to'rt": "4", four: "4",
  пять: "5", besh: "5", five: "5",
  шесть: "6", olti: "6", six: "6",
  семь: "7", yetti: "7", seven: "7",
  восемь: "8", sakkiz: "8", eight: "8",
  девять: "9", toqqiz: "9", "to'qqiz": "9", nine: "9",
};

const PHONE_RE = /(?:\+?998|\+?7|\+?1|\b9\d|\b8\d)[\d\s().-]{6,14}\d/;
const HANDLE_RE = /(?:^|\s)@[a-z0-9_]{4,}/i;
const TG_LINK_RE = /(?:t\.me|telegram\.me|telegram\.dog|wa\.me|chat\.whatsapp\.com|discord\.gg)\//i;
const EXTERNAL_MESSENGER_RE = /(?:whatsapp|ватсап|вотсап|viber|вайбер|discord|дискорд|instagram|инста|в\s+личк[уе]|пиши\s+в\s+лс|напиши\s+в\s+тг|перейдем\s+в\s+тг|lichkaga|shaxsiyga)/iu;
const PREPAYMENT_RE = /(?:предоплат[ауеы]|залог|взнос|депозит|вложи|переведи\s+на\s+карт|оплати\s+доступ|oldindan\s+to['ʻ]?lov|zalog|karta\s+raqam|pul\s+tashla)/iu;
const REMOTE_ACCESS_RE = /(?:anydesk|teamviewer|rustdesk|ammyy|удаленн\w*\s+доступ|masofaviy\s+kirish|\brdp\b)/iu;
const GROOMING_SECRECY_RE = /(?:не\s+говори\s+родител|между\s+нами|наш\s+секрет|никому\s+не\s+показывай|ota[- ]?onangga\s+aytma|sir\s+bo['ʻ]?lsin|hech\s+kimga\s+aytma)/iu;
const PERSONAL_PROBE_RE = /(?:какая\s+школа|в\s+какой\s+школе|домашний\s+адрес|пришли\s+(?:свое\s+)?фото\s+лица|qaysi\s+maktab|uy\s+manziling|shaxsiy\s+rasm)/iu;
const FORBIDDEN_WORK_RE = /(?:казино|ставк[иа]|букмекер|наркотик|закладк|взлом|ddos|фишинг|накрутк[аи]\s+отзыв|чуж(?:ой|ого)\s+аккаунт|переда(?:ть|ча)\s+аккаунт|личн(?:ая|ой)\s+встреч|доставк[ау]\s+посыл|18\+|эротик|порно|крипто\s+сигнал|kazino|qimor|nakrutka)/iu;

export const SAFE_LINK_DOMAINS = new Set([
  "github.com", "gitlab.com", "figma.com", "behance.net", "dribbble.com",
  "youtube.com", "youtu.be", "drive.google.com", "docs.google.com",
  "codepen.io", "notion.so", "jobfinder.uz",
]);

export interface SafetyScanResult {
  riskScore: number;
  riskLevel: string;
  triggers: string[];
  blocked: boolean;
  reasonsRu: string[];
  reasonsUz: string[];
}

export function normalizeForSafety(text: string): string {
  let s = text.normalize("NFKC");
  s = s.replace(/[\u200b-\u200f\ufeff\u2060]/g, "");
  const sLower = s.toLowerCase();
  const words = sLower.split(/\s+/);
  const mappedWords = words.map((w) => NUMBER_WORDS[w.replace(/^[,.\!?]+|[,.\!?]+$/g, "")] ?? w);
  const joined = mappedWords.join(" ");
  let folded = "";
  for (const ch of joined) {
    folded += HOMOGLYPHS[ch] ?? ch;
  }
  return `${sLower} || ${folded}`;
}

export function scanTextSafety(text: string, context: "request" | "offer" | "chat" = "request"): SafetyScanResult {
  const norm = normalizeForSafety(text);
  const compactDigits = norm.replace(/[\s().-]+/g, "");
  let score = 0;
  const triggers: string[] = [];
  const reasonsRu: string[] = [];
  const reasonsUz: string[] = [];

  const checks: [boolean, number, string, string, string][] = [
    [
      REMOTE_ACCESS_RE.test(norm),
      85,
      "remote_access",
      "Запрос удалённого доступа к устройству (AnyDesk/TeamViewer/RDP) запрещён",
      "Qurilmaga masofaviy kirish (AnyDesk/TeamViewer/RDP) taqiqlangan",
    ],
    [
      GROOMING_SECRECY_RE.test(norm),
      90,
      "secrecy_grooming",
      "Обнаружены фразы секретности — возможное нарушение безопасности",
      "Sir saqlashga undovchi iboralar aniqlandi — xavfsizlik qoidabuzarligi",
    ],
    [
      FORBIDDEN_WORK_RE.test(norm),
      80,
      "forbidden_category",
      "Обнаружена запрещённая категория (18+, личные встречи, аккаунты, казино или взлом)",
      "Taqiqlangan toifa aniqlandi (18+, shaxsiy uchrashuv, akkaunt, qimor yoki buzish)",
    ],
    [
      PREPAYMENT_RE.test(norm),
      65,
      "prepayment_scam",
      "Упоминание предоплаты/залога от исполнителя — частый признак мошенничества",
      "Ijrochidan oldindan toʻlov yoki zalog soʻralmoqda — firibgarlik belgisi",
    ],
    [
      EXTERNAL_MESSENGER_RE.test(norm) || TG_LINK_RE.test(norm) || HANDLE_RE.test(text),
      45,
      "off_platform_contact",
      "Попытка перевести общение за пределы платформы (ссылка/ник/сторонний мессенджер)",
      "Muloqotni platformadan tashqariga olib chiqish urinishi (havola/nik/boshqa messenjer)",
    ],
    [
      PHONE_RE.test(norm) || /998\d{9}/.test(compactDigits),
      45,
      "phone_number",
      "Обнаружен номер телефона. Контакты можно передавать только по правилам платформы",
      "Telefon raqami aniqlandi. Kontaktlarni faqat platforma qoidalari boʻyicha ulashish mumkin",
    ],
    [
      PERSONAL_PROBE_RE.test(norm),
      60,
      "personal_probe",
      "Запрос личных данных (школа, адрес, личное фото) запрещён",
      "Shaxsiy maʼlumotlar (maktab, manzil, shaxsiy rasm) soʻrash taqiqlangan",
    ],
  ];

  for (const [matched, pts, code, ruMsg, uzMsg] of checks) {
    if (matched) {
      score += pts;
      triggers.push(code);
      reasonsRu.push(ruMsg);
      reasonsUz.push(uzMsg);
    }
  }

  score = Math.min(100, score);
  let level = "low";
  if (score >= 80) level = "critical";
  else if (score >= 55) level = "high";
  else if (score >= 25) level = "medium";

  const blocked = score >= 60 || (context === "chat" && triggers.includes("off_platform_contact") && score >= 45);
  return { riskScore: score, riskLevel: level, triggers, blocked, reasonsRu, reasonsUz };
}

function isPrivateIp(host: string): boolean {
  if (net.isIP(host) === 0) return false;
  if (host === "::1" || host === "127.0.0.1" || host.startsWith("127.") || host.startsWith("10.") || host.startsWith("192.168.")) {
    return true;
  }
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return true;
  if (host.startsWith("169.254.") || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80")) return true;
  return false;
}

export function validateSafeUrl(rawUrl: string): [boolean, string] {
  const url = rawUrl.trim();
  if (!url) return [true, ""];
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return [false, "Invalid URL"];
  }
  if (parsed.protocol !== "https:") {
    return [false, "Only HTTPS links are allowed"];
  }
  const host = parsed.hostname.toLowerCase();
  if (!host) return [false, "Missing hostname"];
  if (isPrivateIp(host)) {
    return [false, "Private or loopback IP addresses are forbidden"];
  }
  if (host === "localhost" || host === "metadata.google.internal" || host.endsWith(".local")) {
    return [false, "Internal hostnames are forbidden"];
  }
  let allowed = false;
  for (const d of SAFE_LINK_DOMAINS) {
    if (host === d || host.endsWith(`.${d}`)) {
      allowed = true;
      break;
    }
  }
  if (!allowed) {
    return [false, `Domain '${host}' is not on the safe work links allowlist`];
  }
  return [true, ""];
}
