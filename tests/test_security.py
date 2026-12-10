from __future__ import annotations

import hashlib
import hmac
import json
import time
from urllib.parse import urlencode

import pyotp
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.domain.safety import validate_safe_url
from app.guards import SeenUpdates, SlidingWindowLimiter
from app.logging_setup import redact_secrets
from app.main import create_app
from app.repositories.memory import InMemoryRepo
from app.security import (
    InitDataError,
    check_webhook_secret,
    generate_totp_secret,
    sign_admin_session,
    verify_admin_session,
    verify_init_data,
    verify_totp_code,
)

TOKEN = "123456:TEST_TOKEN_SECURITY"


def make_init_data(token: str = TOKEN, auth_date: int | None = None, user: dict | None = None, tamper: bool = False) -> str:
    fields = {
        "auth_date": str(int(time.time()) if auth_date is None else auth_date),
        "query_id": "AAH",
        "user": json.dumps(user or {"id": 42, "first_name": "Тест", "language_code": "ru"}, ensure_ascii=False),
    }
    check = "\n".join(f"{k}={v}" for k, v in sorted(fields.items()))
    secret = hmac.new(b"WebAppData", token.encode(), hashlib.sha256).digest()
    fields["hash"] = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    if tamper:
        fields["user"] = fields["user"].replace("42", "1")
    return urlencode(fields)


def test_init_data_valid_and_attacks() -> None:
    info = verify_init_data(make_init_data(), TOKEN)
    assert info["user"]["id"] == 42

    for bad in ("", "auth_date=1&user=%7B%7D", "a=b", "x" * 5000):
        with pytest.raises(InitDataError):
            verify_init_data(bad, TOKEN)

    with pytest.raises(InitDataError):
        verify_init_data(make_init_data(token="999:OTHER"), TOKEN)
    with pytest.raises(InitDataError):
        verify_init_data(make_init_data(tamper=True), TOKEN)
    with pytest.raises(InitDataError):
        verify_init_data(make_init_data(auth_date=int(time.time()) - 7200), TOKEN, max_age=3600)
    with pytest.raises(InitDataError):
        verify_init_data(make_init_data(auth_date=int(time.time()) + 600), TOKEN)
    with pytest.raises(InitDataError):
        verify_init_data(make_init_data() + "&auth_date=1", TOKEN)


def test_webhook_secret_and_totp_and_session() -> None:
    assert check_webhook_secret("s3cret_value_123456", "s3cret_value_123456")
    assert not check_webhook_secret("wrong", "s3cret_value_123456")
    assert not check_webhook_secret(None, "s3cret_value_123456")

    sec = generate_totp_secret()
    code = pyotp.TOTP(sec).now()
    assert verify_totp_code(sec, code)
    assert not verify_totp_code(sec, "000000" if code != "000000" else "111111")

    tok = sign_admin_session({"uid": 7, "totp_ok": True}, "secret-key", ttl_seconds=60, now=1000)
    assert verify_admin_session(tok, "secret-key", now=1020)["uid"] == 7
    assert verify_admin_session(tok, "wrong-key", now=1020) is None
    assert verify_admin_session(tok, "secret-key", now=2000) is None


def test_ssrf_url_validation_and_log_redaction() -> None:
    assert validate_safe_url("https://github.com/org/repo")[0] is True
    assert validate_safe_url("http://github.com/org/repo")[0] is False
    assert validate_safe_url("https://127.0.0.1/admin")[0] is False
    assert validate_safe_url("https://169.254.169.254/latest/meta-data")[0] is False
    assert validate_safe_url("https://evil-phish.example.com/steal")[0] is False

    raw = f"error calling https://api.telegram.org/bot{TOKEN}/getMe with postgres://u:MySecretPass@host/db"
    redacted = redact_secrets(raw)
    assert TOKEN not in redacted
    assert "MySecretPass" not in redacted


def test_guards_and_webhook_security_headers() -> None:
    lim = SlidingWindowLimiter(limit=3, window=10, max_keys=5)
    assert all(lim.allow("u", now=t) for t in (0, 1, 2))
    assert not lim.allow("u", now=3)
    assert lim.allow("u", now=11.5)

    seen = SeenUpdates(size=2)
    assert not seen.seen(1)
    assert seen.seen(1)
    seen.seen(2)
    seen.seen(3)
    assert not seen.seen(1)

    cfg = Settings(bot_token=TOKEN, webhook_secret="webhook_secret_1234567890")
    app = create_app(cfg, repo_override=InMemoryRepo(), enable_bot_setup=False)
    with TestClient(app) as client:
        # Wrong webhook secret -> 403
        r_bad = client.post("/telegram/webhook", json={"update_id": 1}, headers={"X-Telegram-Bot-Api-Secret-Token": "wrong"})
        assert r_bad.status_code == 403
        # Valid webhook secret -> 200
        r_ok = client.post("/telegram/webhook", json={"update_id": 1}, headers={"X-Telegram-Bot-Api-Secret-Token": "webhook_secret_1234567890"})
        assert r_ok.status_code == 200
        # Duplicate update_id still returns 200 idempotently
        r_dup = client.post("/telegram/webhook", json={"update_id": 1}, headers={"X-Telegram-Bot-Api-Secret-Token": "webhook_secret_1234567890"})
        assert r_dup.status_code == 200
        # Security headers present
        assert r_ok.headers["X-Content-Type-Options"] == "nosniff"
