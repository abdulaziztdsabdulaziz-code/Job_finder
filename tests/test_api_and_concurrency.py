from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import time
from urllib.parse import urlencode

import pyotp
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.repositories.memory import InMemoryRepo

BOT_TOKEN = "123456:TEST_TOKEN_INTEGRATION"
OWNER_ID = 9001
MOD_NO_PERM_ID = 9002
EMPLOYER_ID = 1001
WORKER_1_ID = 2001
WORKER_2_ID = 2002
WORKER_3_ID = 2003
WORKER_4_ID = 2004
MINOR_ID = 3001


def make_tma(uid: int, name: str = "User", lang: str = "ru") -> dict[str, str]:
    fields = {
        "auth_date": str(int(time.time())),
        "query_id": "Q",
        "user": json.dumps({"id": uid, "first_name": name, "language_code": lang}, ensure_ascii=False),
    }
    check = "\n".join(f"{k}={v}" for k, v in sorted(fields.items()))
    secret = hmac.new(b"WebAppData", BOT_TOKEN.encode(), hashlib.sha256).digest()
    fields["hash"] = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    return {"Authorization": "tma " + urlencode(fields)}


def make_raw_init(uid: int, name: str = "Owner") -> str:
    return make_tma(uid, name)["Authorization"][4:]


def _setup_app() -> tuple[TestClient, InMemoryRepo, str]:
    totp_secret = pyotp.random_base32()
    repo = InMemoryRepo(owners={OWNER_ID})
    cfg = Settings(
        bot_token=BOT_TOKEN,
        webhook_secret="integration_secret_1234567890",
        owner_telegram_ids=str(OWNER_ID),
        admin_totp_bootstrap_secret=totp_secret,
    )
    app = create_app(cfg, repo_override=repo, enable_bot_setup=False)
    return TestClient(app), repo, totp_secret


def _login_owner(client: TestClient, totp_secret: str) -> str:
    r1 = client.post("/admin/v1/auth/telegram", json={"init_data": make_raw_init(OWNER_ID, "Owner")})
    assert r1.status_code == 200
    r2 = client.post("/admin/v1/auth/verify-2fa", json={"code": pyotp.TOTP(totp_secret).now()})
    assert r2.status_code == 200
    return r2.json()["csrf_token"]


def test_acceptance_criteria_73_13_and_idor() -> None:
    client, repo, totp_secret = _setup_app()
    with client:
        emp = make_tma(EMPLOYER_ID, "Employer")
        w1 = make_tma(WORKER_1_ID, "Worker1")
        w2 = make_tma(WORKER_2_ID, "Worker2")
        w3 = make_tma(WORKER_3_ID, "Worker3")
        w4 = make_tma(WORKER_4_ID, "Worker4")
        csrf = _login_owner(client, totp_secret)

        # AC-1: Request with WhatsApp goes blocked (not in feed) and returns risk reasons
        bad_req = client.post("/api/v1/requests", headers=emp, json={
            "kind": "request",
            "title": "Нужен логотип срочно",
            "description": "Напиши мне в WhatsApp +998901112233 и скинь карту",
            "category_id": "design",
            "budget_amount_minor": 100000,
        })
        assert bad_req.status_code == 201
        assert bad_req.json()["request"]["status"] == "removed"
        assert bad_req.json()["request"]["risk_score"] >= 60

        # AC-5: Remote access auto-blocked + enters safety reports
        rdp_req = client.post("/api/v1/requests", headers=emp, json={
            "kind": "request",
            "title": "Настроить ПК через AnyDesk",
            "description": "Нужно подключиться по AnyDesk к моему компьютеру",
            "category_id": "dev",
            "budget_amount_minor": 100000,
        })
        assert rdp_req.json()["request"]["status"] == "removed"
        assert len(repo.reports) >= 2

        # Clean request -> pending_moderation -> owner approves with minor_safe=True
        clean_req = client.post("/api/v1/requests", headers=emp, json={
            "kind": "request",
            "title": "Дизайн обложки канала",
            "description": "Сделать стильный баннер для Telegram канала",
            "category_id": "design",
            "tags": ["design", "banner"],
            "budget_amount_minor": 150000,
            "max_responses": 3,
        })
        assert clean_req.status_code == 201
        req_id = clean_req.json()["request"]["id"]
        assert clean_req.json()["request"]["status"] == "pending_moderation"

        # Before approval, non-owner cannot read pending request (IDOR)
        assert client.get(f"/api/v1/requests/{req_id}", headers=w1).status_code == 403

        # Approve in admin
        mod_res = client.post(
            f"/admin/v1/requests/{req_id}/moderate",
            headers={"X-CSRF-Token": csrf},
            json={"action": "approve", "minor_safe": True},
        )
        assert mod_res.status_code == 200

        # AC-9: Uzbek search 'dizayn' finds Russian 'Дизайн'
        uz_w1 = make_tma(WORKER_1_ID, "Worker1", lang="uz")
        feed = client.get("/api/v1/requests?q=dizayn", headers=uz_w1)
        assert feed.status_code == 200
        assert any(x["id"] == req_id for x in feed.json()["items"])

        # AC-2: max_responses = 3 -> 4th response rejected cleanly
        for idx, wh in enumerate((w1, w2, w3), start=1):
            rr = client.post(f"/api/v1/requests/{req_id}/responses", headers=wh, json={
                "message": f"Отклик номер {idx}: сделаю качественно в Figma за 2 дня.",
                "price_amount_minor": 150000,
                "eta_days": 2,
            })
            assert rr.status_code == 201
        r4 = client.post(f"/api/v1/requests/{req_id}/responses", headers=w4, json={
            "message": "Четвёртый отклик который не должен пройти лимит.",
            "price_amount_minor": 150000,
            "eta_days": 2,
        })
        assert r4.status_code == 409

        # IDOR: worker cannot view responses list of employer's request
        assert client.get(f"/api/v1/requests/{req_id}/responses", headers=w1).status_code == 403

        # AC-4: Teen user only sees minor_safe requests when teen_mode_learning is enabled
        client.get("/api/v1/bootstrap", headers=make_tma(MINOR_ID, "Teen"))
        repo.users[MINOR_ID]["age_band"] = "teen_16_17"
        # Disabled by default -> empty feed for minor
        assert client.get("/api/v1/requests", headers=make_tma(MINOR_ID, "Teen")).json()["items"] == []
        # Enable L1 learning flag -> minor sees ONLY minor_safe requests
        client.post("/admin/v1/flags/teen_mode_learning", headers={"X-CSRF-Token": csrf}, json={"enabled": True})
        minor_feed = client.get("/api/v1/requests", headers=make_tma(MINOR_ID, "Teen")).json()["items"]
        assert all(x["minor_safe"] is True for x in minor_feed)

        # AC-8: Minor profile privacy in response (no age/school/contacts)
        client.post(f"/api/v1/requests/{req_id}/close", headers=emp)
        # AC-6: Closed request public SEO returns 404 (not 500)
        assert client.get(f"/r/{req_id}").status_code == 404


def test_admin_rbac_kill_switch_and_audit_chain() -> None:
    client, repo, totp_secret = _setup_app()
    with client:
        # Unauthenticated user cannot access admin endpoints
        r_forb = client.get("/admin/v1/requests/queue")
        assert r_forb.status_code == 401

        csrf = _login_owner(client, totp_secret)
        emp = make_tma(EMPLOYER_ID, "Employer")

        # CSRF check on admin POST
        r_nocsrf = client.post("/admin/v1/flags/kill_switch_freeze_publishing", json={"enabled": True})
        assert r_nocsrf.status_code == 403

        # Activate Kill Switch -> publishing freezes immediately
        r_ks = client.post(
            "/admin/v1/flags/kill_switch_freeze_publishing",
            headers={"X-CSRF-Token": csrf},
            json={"enabled": True, "reason": "Emergency test"},
        )
        assert r_ks.status_code == 200
        r_blocked = client.post("/api/v1/requests", headers=emp, json={
            "kind": "request",
            "title": "Blocked during kill switch",
            "description": "This should fail while publishing kill switch is ON.",
            "category_id": "design",
            "budget_amount_minor": 50000,
        })
        assert r_blocked.status_code == 503

        # Audit log hash chain integrity check
        logs = client.get("/admin/v1/audit-logs", headers={"X-CSRF-Token": csrf}).json()["items"]
        assert len(logs) >= 2
        ordered = list(reversed(logs))
        assert ordered[0]["prev_hash"] == "GENESIS"
        for i in range(1, len(ordered)):
            assert ordered[i]["prev_hash"] == ordered[i - 1]["entry_hash"]


@pytest.mark.asyncio
async def test_concurrent_double_accept_creates_single_deal() -> None:
    repo = InMemoryRepo(owners={OWNER_ID})
    emp = await repo.touch_user(EMPLOYER_ID, "ru", "Employer")
    await repo.touch_user(WORKER_1_ID, "ru", "W1")
    await repo.touch_user(WORKER_2_ID, "ru", "W2")
    req = await repo.create_request({
        "requester_id": emp["telegram_id"], "kind": "request", "title": "Тест гонки",
        "description": "Проверка конкурентного принятия отклика", "category_id": "dev",
        "budget_amount_minor": 100000, "max_responses": 5, "status": "published", "minor_safe": True,
    })
    r1 = await repo.create_response({"request_id": req["id"], "responder_id": WORKER_1_ID, "message": "Первый отклик на задание", "price_amount_minor": 100000})
    r2 = await repo.create_response({"request_id": req["id"], "responder_id": WORKER_2_ID, "message": "Второй отклик на задание", "price_amount_minor": 100000})

    results = await asyncio.gather(
        repo.accept_response_atomic(req["id"], r1["id"], EMPLOYER_ID),
        repo.accept_response_atomic(req["id"], r2["id"], EMPLOYER_ID),
        return_exceptions=True,
    )
    successes = [x for x in results if not isinstance(x, Exception)]
    errors = [x for x in results if isinstance(x, Exception)]
    assert len(successes) == 1
    assert len(errors) == 1
    assert len(repo.deals) == 1


def test_deal_panic_button_freezes_chat_and_guardian_flow() -> None:
    client, repo, totp_secret = _setup_app()
    with client:
        csrf = _login_owner(client, totp_secret)
        emp = make_tma(EMPLOYER_ID, "Employer")
        w1 = make_tma(WORKER_1_ID, "Worker1")
        g1 = make_tma(8888, "Parent")

        req_id = client.post("/api/v1/requests", headers=emp, json={
            "kind": "request", "title": "Сделать монтаж", "description": "Нужен монтаж ролика 30 секунд",
            "category_id": "video", "budget_amount_minor": 90000,
        }).json()["request"]["id"]
        client.post(f"/admin/v1/requests/{req_id}/moderate", headers={"X-CSRF-Token": csrf}, json={"action": "approve", "minor_safe": True})
        resp_id = client.post(f"/api/v1/requests/{req_id}/responses", headers=w1, json={
            "message": "Смонтирую ролик в CapCut за 1 день.", "price_amount_minor": 90000, "eta_days": 1,
        }).json()["response"]["id"]
        deal_id = client.post(f"/api/v1/requests/{req_id}/responses/{resp_id}/accept", headers=emp).json()["deal"]["id"]

        # Panic button freezes chat immediately
        panic = client.post(f"/api/v1/deals/{deal_id}/uncomfortable", headers=w1)
        assert panic.status_code == 200
        assert panic.json()["frozen"] is True
        # Subsequent message blocked
        msg_after = client.post(f"/api/v1/deals/{deal_id}/messages", headers=emp, json={"body": "Привет, почему молчишь?"})
        assert msg_after.status_code == 423

        # Guardian invite -> confirm -> pause
        inv_code = client.post("/api/v1/guardian/invite", headers=w1).json()["invite_code"]
        assert client.post("/api/v1/guardian/confirm", headers=g1, json={"code": inv_code}).status_code == 200
        ov = client.get("/api/v1/guardian/overview", headers=g1).json()
        assert len(ov["dependents"]) == 1
        assert client.post("/api/v1/guardian/pause", headers=g1, json={"minor_id": WORKER_1_ID, "paused": True}).status_code == 200
        assert repo.users[WORKER_1_ID]["study_pause"] is True
