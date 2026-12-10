from __future__ import annotations

import re
import unicodedata

_CYR_TO_LAT: dict[str, str] = {
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "yo",
    "ж": "j", "з": "z", "и": "i", "й": "y", "к": "k", "л": "l", "м": "m",
    "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u",
    "ф": "f", "х": "x", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "sh",
    "ъ": "", "ы": "i", "ь": "", "э": "e", "ю": "yu", "я": "ya",
    "ў": "o'", "қ": "q", "ғ": "g'", "ҳ": "h",
}

_LAT_DIGRAPHS: list[tuple[str, str]] = [
    ("oʻ", "ў"), ("o'", "ў"), ("o`", "ў"), ("o’", "ў"),
    ("gʻ", "ғ"), ("g'", "ғ"), ("g`", "ғ"), ("g’", "ғ"),
    ("sh", "ш"), ("ch", "ч"), ("yo", "ё"), ("yu", "ю"), ("ya", "я"), ("ts", "ц"),
]

_LAT_TO_CYR: dict[str, str] = {
    "a": "а", "b": "б", "c": "к", "d": "д", "e": "е", "f": "ф", "g": "г",
    "h": "ҳ", "i": "и", "j": "ж", "k": "к", "l": "л", "m": "м", "n": "н",
    "o": "о", "p": "п", "q": "қ", "r": "р", "s": "с", "t": "т", "u": "у",
    "v": "в", "w": "в", "x": "х", "y": "й", "z": "з",
}

_SYNONYM_GROUPS: list[tuple[str, ...]] = [
    ("dizayn", "dizain", "дизайн", "design", "banner", "баннер", "logo", "логотип"),
    ("montaj", "монтаж", "video", "видео", "reels", "shorts", "subtitr", "субтитр"),
    ("tarjima", "перевод", "translate", "переводчик", "tarjimon"),
    ("bot", "бот", "telegram", "aiogram", "python", "скрипт", "script"),
    ("sayt", "сайт", "verstka", "вёрстка", "верстка", "html", "css", "landing", "лендинг"),
    ("smm", "смм", "post", "пост", "kontent", "контент"),
]


def cyr_to_lat(text: str) -> str:
    s = unicodedata.normalize("NFKC", text).lower()
    out: list[str] = []
    for ch in s:
        out.append(_CYR_TO_LAT.get(ch, ch))
    return "".join(out)


def lat_to_cyr(text: str) -> str:
    s = unicodedata.normalize("NFKC", text).lower()
    for src, dst in _LAT_DIGRAPHS:
        s = s.replace(src, dst)
    out: list[str] = []
    for ch in s:
        out.append(_LAT_TO_CYR.get(ch, ch))
    return "".join(out)


def normalize_search_tokens(text: str) -> str:
    """Produce a dual-script + synonym enriched lowercase string for search indexing & queries."""
    base = unicodedata.normalize("NFKC", text).lower()
    lat = cyr_to_lat(base)
    # Collapse Uzbek apostrophe variants so oʻ / o' / o match flexibly
    lat_clean = re.sub(r"[ʻ'`’]", "", lat)
    cyr = lat_to_cyr(base)
    tokens = set(re.findall(r"[a-zа-яўқғҳ0-9_]+", f"{base} {lat} {lat_clean} {cyr}"))
    expanded = set(tokens)
    for group in _SYNONYM_GROUPS:
        if tokens.intersection(group):
            expanded.update(group)
    return " ".join(sorted(expanded))
