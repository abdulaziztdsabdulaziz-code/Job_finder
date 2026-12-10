#!/usr/bin/env python3
"""Audit UI actions: ensure every API call in Mini App & Admin matches a registered FastAPI OpenAPI path."""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app.config import Settings  # noqa: E402
from app.main import create_app  # noqa: E402
from app.repositories.memory import InMemoryRepo  # noqa: E402


def main() -> int:
    cfg = Settings(bot_token="123456:TEST_TOKEN_AUDIT", webhook_secret="audit_secret_1234567890")
    app = create_app(cfg, repo_override=InMemoryRepo(), enable_bot_setup=False)
    openapi_paths = list(app.openapi().get("paths", {}).keys())
    route_regexes = [
        re.compile("^" + re.sub(r"\{[^}]+\}", r"[^/]+", p) + "$")
        for p in openapi_paths
    ]

    js_files = [ROOT / "miniapp" / "js" / "app.js", ROOT / "admin" / "admin.js"]
    call_re = re.compile(r"api\(\s*['\"](/(?:api|admin)/[^'\"]+)['\"]")
    unmatched: list[str] = []
    checked = 0
    for jf in js_files:
        text = jf.read_text(encoding="utf-8")
        for m in call_re.finditer(text):
            checked += 1
            path = m.group(1).split("?")[0]
            if path.endswith("/"):
                ok = any(p.startswith(path) for p in openapi_paths)
            else:
                ok = any(rx.match(path) for rx in route_regexes)
            if not ok:
                unmatched.append(f"{jf.name}: {path}")
    if unmatched:
        for u in unmatched:
            print("DEAD UI ROUTE:", u, file=sys.stderr)
        return 1
    print(f"OK: {checked} static UI API routes verified against {len(openapi_paths)} OpenAPI endpoints.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
