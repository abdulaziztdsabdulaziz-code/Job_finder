from __future__ import annotations

import ipaddress
import re
import unicodedata
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta, timezone
from urllib.parse import urlparse
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

# Cyrillic/Greek homoglyphs -> Latin lookalikes for anti-evasion normalization
_HOMOGLYPHS: dict[str, str] = {
    "а": "a", "е": "e", "ё": "e", "о": "o", "р": "p", "с": "c", "у": "y",
    "х": "x", "к": "k", "м": "m", "н": "h", "т": "t", "в": "b", "і": "i",
    "0": "0", "1": "1", "3": "3", "4": "4", "6": "6", "8": "8",
}

_NUMBER_WORDS: dict[str, str] = {
    "ноль": "0", "nol": "0", "zero": "0",
    "один": "1", "bir": "1", "one": "1",
    "два": "2", "ikki": "2", "two": "2",
    "три": "3", "uch": "3", "three": "3",
    "четыре": "4", "tort": "4", "to'rt": "4", "four": "4",
    "пять": "5", "besh": "5", "five": "5",
    "шесть": "6", "olti": "6", "six": "6",
    "семь": "7", "yetti": "7", "seven": "7",
    "восемь": "8", "sakkiz": "8", "eight": "8",
    "девять": "9", "toqqiz": "9", "to'qqiz": "9", "nine": "9",
}

_PHONE_RE = re.compile(r"(?:\+?998|\+?7|\+?1|\b9\d|\b8\d)[\d\s().-]{6,14}\d")
_HANDLE_RE = re.compile(r"(?:^|\s)@[a-z0-9_]{4,}", re.IGNORECASE)
_TG_LINK_RE = re.compile(r"(?:t\.me|telegram\.me|telegram\.dog|wa\.me|chat\.whatsapp\.com|discord\.gg)/", re.IGNORECASE)
_EXTERNAL_MESSENGER_RE = re.compile(
    r"\b(?:whatsapp|ватсап|вотсап|viber|вайбер|discord|дискорд|instagram|инста|"
    r"в\s+личк[уе]|пиши\s+в\s+лс|напиши\s+в\s+тг|перейдем\s+в\s+тг|lichkaga|shaxsiyga)\b",
    re.IGNORECASE,
)
_PREPAYMENT_RE = re.compile(
    r"\b(?:предоплат[ауеы]|залог|взнос|депозит|вложи|переведи\s+на\s+карт|оплати\s+доступ|"
    r"oldindan\s+to['ʻ]?lov|zalog|karta\s+raqam|pul\s+tashla)\b",
    re.IGNORECASE,
)
_REMOTE_ACCESS_RE = re.compile(
    r"\b(?:anydesk|teamviewer|rustdesk|ammyy|удаленн\w*\s+доступ|masofaviy\s+kirish|\brdp\b)\b",
    re.IGNORECASE,
)
_GROOMING_SECRECY_RE = re.compile(
    r"\b(?:не\s+говори\s+родител|между\s+нами|наш\s+секрет|никому\s+не\s+показывай|"
    r"ota[- ]?onangga\s+aytma|sir\s+bo['ʻ]?lsin|hech\s+kimga\s+aytma)\b",
    re.IGNORECASE,
)
_PERSONAL_PROBE_RE = re.compile(
    r"\b(?:какая\s+школа|в\s+какой\s+школе|домашний\s+адрес|пришли\s+(?:свое\s+)?фото\s+лица|"
    r"qaysi\s+maktab|uy\s+manziling|shaxsiy\s+rasm)\b",
    re.IGNORECASE,
)
_FORBIDDEN_WORK_RE = re.compile(
    r"\b(?:казино|ставк[иа]|букмекер|наркотик|закладк|взлом|ddos|фишинг|накрутк[аи]\s+отзыв|"
    r"чуж(?:ой|ого)\s+аккаунт|переда(?:ть|ча)\s+аккаунт|личн(?:ая|ой)\s+встреч|"
    r"доставк[ау]\s+посыл|18\+|эротик|порно|крипто\s+сигнал|kazino|qimor|nakrutka)\b",
    re.IGNORECASE,
)

SAFE_LINK_DOMAINS: frozenset[str] = frozenset({
    "github.com", "gitlab.com", "figma.com", "behance.net", "dribbble.com",
    "youtube.com", "youtu.be", "drive.google.com", "docs.google.com",
    "codepen.io", "notion.so", "jobfinder.uz",
})


@dataclass(frozen=True, slots=True)
class SafetyScanResult:
    risk_score: int
    risk_level: str
    triggers: list[str]
    blocked: bool
    reasons_ru: list[str]
    reasons_uz: list[str]


def normalize_for_safety(text: str) -> str:
    """Normalize text against homoglyph, spacing, and spelled-out digit evasion."""
    s = unicodedata.normalize("NFKC", text)
    # Strip zero-width characters
    s = re.sub(r"[\u200b-\u200f\ufeff\u2060]", "", s)
    s_lower = s.lower()
    # Replace word-digits with digits for phone detection
    words = s_lower.split()
    mapped_words = [_NUMBER_WORDS.get(w.strip(",.!?"), w) for w in words]
    joined = " ".join(mapped_words)
    # Also create homoglyph-folded Latin string
    folded = "".join(_HOMOGLYPHS.get(ch, ch) for ch in joined)
    return f"{s_lower} || {folded}"


def scan_text_safety(text: str, *, context: str = "request") -> SafetyScanResult:
    norm = normalize_for_safety(text)
    compact_digits = re.sub(r"[\s().-]+", "", norm)
    score = 0
    triggers: list[str] = []
    reasons_ru: list[str] = []
    reasons_uz: list[str] = []

    checks: list[tuple[bool, int, str, str, str]] = [
        (
            bool(_REMOTE_ACCESS_RE.search(norm)),
            85,
            "remote_access",
            "Запрос удалённого доступа к устройству (AnyDesk/TeamViewer/RDP) запрещён",
            "Qurilmaga masofaviy kirish (AnyDesk/TeamViewer/RDP) taqiqlangan",
        ),
        (
            bool(_GROOMING_SECRECY_RE.search(norm)),
            90,
            "secrecy_grooming",
            "Обнаружены фразы секретности — возможное нарушение безопасности",
            "Sir saqlashga undovchi iboralar aniqlandi — xavfsizlik qoidabuzarligi",
        ),
        (
            bool(_FORBIDDEN_WORK_RE.search(norm)),
            80,
            "forbidden_category",
            "Обнаружена запрещённая категория (18+, личные встречи, аккаунты, казино или взлом)",
            "Taqiqlangan toifa aniqlandi (18+, shaxsiy uchrashuv, akkaunt, qimor yoki buzish)",
        ),
        (
            bool(_PREPAYMENT_RE.search(norm)),
            65,
            "prepayment_scam",
            "Упоминание предоплаты/залога от исполнителя — частый признак мошенничества",
            "Ijrochidan oldindan toʻlov yoki zalog soʻralmoqda — firibgarlik belgisi",
        ),
        (
            bool(_EXTERNAL_MESSENGER_RE.search(norm) or _TG_LINK_RE.search(norm) or _HANDLE_RE.search(text)),
            45,
            "off_platform_contact",
            "Попытка перевести общение за пределы платформы (ссылка/ник/сторонний мессенджер)",
            "Muloqotni platformadan tashqariga olib chiqish urinishi (havola/nik/boshqa messenjer)",
        ),
        (
            bool(_PHONE_RE.search(norm) or re.search(r"998\d{9}", compact_digits)),
            45,
            "phone_number",
            "Обнаружен номер телефона. Контакты можно передавать только по правилам платформы",
            "Telefon raqami aniqlandi. Kontaktlarni faqat platforma qoidalari boʻyicha ulashish mumkin",
        ),
        (
            bool(_PERSONAL_PROBE_RE.search(norm)),
            60,
            "personal_probe",
            "Запрос личных данных (школа, адрес, личное фото) запрещён",
            "Shaxsiy maʼlumotlar (maktab, manzil, shaxsiy rasm) soʻrash taqiqlangan",
        ),
    ]

    for matched, pts, code, ru_msg, uz_msg in checks:
        if matched:
            score += pts
            triggers.append(code)
            reasons_ru.append(ru_msg)
            reasons_uz.append(uz_msg)

    score = min(100, score)
    if score >= 80:
        level = "critical"
    elif score >= 55:
        level = "high"
    elif score >= 25:
        level = "medium"
    else:
        level = "low"

    blocked = score >= 60 or (context == "chat" and "off_platform_contact" in triggers and score >= 45)
    return SafetyScanResult(
        risk_score=score,
        risk_level=level,
        triggers=triggers,
        blocked=blocked,
        reasons_ru=reasons_ru,
        reasons_uz=reasons_uz,
    )


def validate_safe_url(raw_url: str) -> tuple[bool, str]:
    """Validate user-submitted external URL without making outbound requests (SSRF-safe)."""
    url = raw_url.strip()
    if not url:
        return True, ""
    parsed = urlparse(url)
    if parsed.scheme != "https":
        return False, "Only HTTPS links are allowed"
    host = (parsed.hostname or "").lower()
    if not host:
        return False, "Missing hostname"
    try:
        ip = ipaddress.ip_address(host)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
            return False, "Private or loopback IP addresses are forbidden"
    except ValueError:
        pass
    if host in {"localhost", "metadata.google.internal"} or host.endswith(".local"):
        return False, "Internal hostnames are forbidden"
    if not any(host == d or host.endswith("." + d) for d in SAFE_LINK_DOMAINS):
        return False, f"Domain '{host}' is not on the safe work links allowlist"
    return True, ""


def is_quiet_hours(now_utc: datetime, tz_name: str, start_hour: int, end_hour: int) -> bool:
    try:
        tz: timezone | ZoneInfo = ZoneInfo(tz_name)
    except ZoneInfoNotFoundError:
        tz = timezone(timedelta(hours=5)) if tz_name == "Asia/Tashkent" else UTC
    local_dt = now_utc.astimezone(tz)
    h = local_dt.hour
    if start_hour > end_hour:
        return h >= start_hour or h < end_hour
    if start_hour < end_hour:
        return start_hour <= h < end_hour
    return False
