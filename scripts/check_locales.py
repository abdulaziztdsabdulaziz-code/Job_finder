#!/usr/bin/env python3
"""Check RU/UZ locale key and placeholder parity across backend and Mini App."""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PLACEHOLDER_RE = re.compile(r"\{([a-zA-Z0-9_]+)\}")


def check_pair(ru_path: Path, uz_path: Path) -> list[str]:
    errs: list[str] = []
    ru = json.loads(ru_path.read_text(encoding="utf-8"))
    uz = json.loads(uz_path.read_text(encoding="utf-8"))
    missing_uz = sorted(set(ru) - set(uz))
    extra_uz = sorted(set(uz) - set(ru))
    if missing_uz:
        errs.append(f"{uz_path}: missing keys {missing_uz}")
    if extra_uz:
        errs.append(f"{uz_path}: extra keys {extra_uz}")
    for k in sorted(set(ru) & set(uz)):
        p_ru = set(PLACEHOLDER_RE.findall(ru[k]))
        p_uz = set(PLACEHOLDER_RE.findall(uz[k]))
        if p_ru != p_uz:
            errs.append(f"{k}: placeholder mismatch ru={p_ru} uz={p_uz}")
    return errs


def main() -> int:
    errors = []
    errors.extend(check_pair(ROOT / "app" / "locales" / "ru.json", ROOT / "app" / "locales" / "uz.json"))
    errors.extend(check_pair(ROOT / "miniapp" / "locales" / "ru.json", ROOT / "miniapp" / "locales" / "uz.json"))
    if errors:
        for e in errors:
            print("ERROR:", e, file=sys.stderr)
        return 1
    print("OK: RU/UZ locale parity & placeholders verified.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
