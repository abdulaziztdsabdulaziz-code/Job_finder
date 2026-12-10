from __future__ import annotations

import json
import logging
from pathlib import Path

log = logging.getLogger("jobfinder.i18n")
_LOCALES_DIR = Path(__file__).resolve().parent / "locales"
_CACHE: dict[str, dict[str, str]] = {}


def _load(lang: str) -> dict[str, str]:
    code = "uz" if lang.lower().startswith("uz") else "ru"
    if code not in _CACHE:
        path = _LOCALES_DIR / f"{code}.json"
        _CACHE[code] = json.loads(path.read_text(encoding="utf-8"))
    return _CACHE[code]


def t(key: str, locale: str = "ru", **kwargs: object) -> str:
    table = _load(locale)
    val = table.get(key)
    if val is None:
        log.warning("missing i18n key %s for locale %s", key, locale)
        val = _load("ru").get(key, key)
    if kwargs:
        try:
            return val.format(**kwargs)
        except Exception:
            return val
    return val
