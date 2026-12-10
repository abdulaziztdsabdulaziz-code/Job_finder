#!/usr/bin/env python3
"""Export OpenAPI JSON schema for contract inspection."""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app.config import Settings  # noqa: E402
from app.main import create_app  # noqa: E402
from app.repositories.memory import InMemoryRepo  # noqa: E402


def main() -> int:
    cfg = Settings(bot_token="123456:TEST_TOKEN_OPENAPI", webhook_secret="openapi_secret_1234567890")
    app = create_app(cfg, repo_override=InMemoryRepo(), enable_bot_setup=False)
    schema = app.openapi()
    out = ROOT / "docs" / "openapi.json"
    out.write_text(json.dumps(schema, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"OK: exported {len(schema.get('paths', {}))} OpenAPI paths to {out.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
