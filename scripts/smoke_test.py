#!/usr/bin/env python3
"""End-to-end smoke test (< 2 minutes): register -> request -> 2FA approve -> response -> accept -> deal -> review."""
from __future__ import annotations

import hashlib
import hmac
import json
import sys
import time
from pathlib import Path
from urllib.parse import urlencode

import pyotp
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app.config import Settings  # noqa: E402
from app.main import create_app  # noqa: E402
from app.repositories.memory import InMemoryRepo  # noqa: E402

BOT_TOKEN = "123456:SMOKE_TEST_TOKEN"
OWNER_ID = 900001
EMPLOYER_ID = 100001
WORKER_ID = 200002


def make_init_data(uid: int, name: str) -> str:
    fields = {
        "auth_date": str(int(time.time())),
        "query_id": "SMOKE",
        "user": json.dumps({"id": uid, "first_name": name, "language_code": "ru"}, ensure_ascii=False),
    }
    check = "\n".join(f"{k}={v}" for k, v in sorted(fields.items()))
    secret = hmac.new(b"WebAppData", BOT_TOKEN.encode(), hashlib.sha256).digest()
    fields["hash"] = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    return urlencode(fields)


def main() -> int:
    totp_secret = pyotp.random_base32()
    cfg = Settings(
        bot_token=BOT_TOKEN,
        webhook_secret="smoke_secret_1234567890",
        owner_telegram_ids=str(OWNER_ID),
        admin_totp_bootstrap_secret=totp_secret,
    )
    app = create_app(cfg, repo_override=InMemoryRepo(owners={OWNER_ID}), enable_bot_setup=False)

    with TestClient(app) as client:
        assert client.get("/healthz").status_code == 200
        assert client.get("/health/ready").status_code == 200

        emp_hdr = {"Authorization": f"tma {make_init_data(EMPLOYER_ID, 'Employer')}"}
        wrk_hdr = {"Authorization": f"tma {make_init_data(WORKER_ID, 'Worker')}"}
        own_init = make_init_data(OWNER_ID, "Owner")

        # 1. Employer creates a request
        r1 = client.post("/api/v1/requests", headers=emp_hdr, json={
            "kind": "request",
            "title": "Нужен дизайн обложки для Telegram",
            "description": "Сделать стильную обложку 1280x720 в брендовых цветах",
            "category_id": "design",
            "tags": ["design", "banner"],
            "budget_amount_minor": 120000,
            "submit_now": True,
        })
        assert r1.status_code == 201, r1.text
        req_id = r1.json()["request"]["id"]

        # 2. Owner logs in with Telegram + TOTP 2FA and approves request
        a1 = client.post("/admin/v1/auth/telegram", json={"init_data": own_init})
        assert a1.status_code == 200
        a2 = client.post("/admin/v1/auth/verify-2fa", json={"code": pyotp.TOTP(totp_secret).now()})
        assert a2.status_code == 200
        csrf = a2.json()["csrf_token"]

        m1 = client.post(
            f"/admin/v1/requests/{req_id}/moderate",
            headers={"X-CSRF-Token": csrf},
            json={"action": "approve", "minor_safe": True},
        )
        assert m1.status_code == 200, m1.text

        # 3. Worker responds
        p1 = client.post(f"/api/v1/requests/{req_id}/responses", headers=wrk_hdr, json={
            "message": "Сделаю 2 варианта обложки за 2 дня, есть портфолио в Figma.",
            "price_amount_minor": 120000,
            "eta_days": 2,
        })
        assert p1.status_code == 201, p1.text
        resp_id = p1.json()["response"]["id"]

        # 4. Employer accepts -> Deal created
        acc = client.post(f"/api/v1/requests/{req_id}/responses/{resp_id}/accept", headers=emp_hdr)
        assert acc.status_code == 200, acc.text
        deal_id = acc.json()["deal"]["id"]

        # 5. Worker submits work -> Employer completes -> Review
        sub = client.post(f"/api/v1/deals/{deal_id}/submit", headers=wrk_hdr, json={
            "note": "Готово, загружено в Figma", "link_url": "https://figma.com/file/demo"
        })
        assert sub.status_code == 200
        comp = client.post(f"/api/v1/deals/{deal_id}/complete", headers=emp_hdr)
        assert comp.status_code == 200
        rev = client.post(f"/api/v1/deals/{deal_id}/review", headers=emp_hdr, json={"rating": 5, "comment": "Отлично!"})
        assert rev.status_code == 200

    print("SMOKE TEST PASSED: end-to-end Requests Board -> Moderation -> Deal -> Review flow works.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
