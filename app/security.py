"""Security primitives: Telegram Mini App initData, webhook secret, Admin TOTP 2FA, CSRF & session tokens."""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time
from urllib.parse import parse_qsl

import pyotp


class InitDataError(ValueError):
    """initData verification failed. Details are for server logs only."""


def verify_init_data(init_data: str, bot_token: str, max_age: int = 3600, now: float | None = None) -> dict:
    if not init_data or len(init_data) > 4096:
        raise InitDataError("empty or too long")
    pairs = parse_qsl(init_data, keep_blank_values=True)
    fields = dict(pairs)
    if len(fields) != len(pairs):
        raise InitDataError("duplicate keys")
    received_hash = fields.pop("hash", None)
    if not received_hash:
        raise InitDataError("no hash")

    check_string = "\n".join(f"{k}={v}" for k, v in sorted(fields.items()))
    secret = hmac.new(b"WebAppData", bot_token.encode("utf-8"), hashlib.sha256).digest()
    expected = hmac.new(secret, check_string.encode("utf-8"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected.encode("ascii"), received_hash.encode("ascii")):
        raise InitDataError("bad hash")

    try:
        auth_date = int(fields["auth_date"])
    except (KeyError, ValueError):
        raise InitDataError("bad auth_date") from None
    t = time.time() if now is None else now
    if auth_date > t + 60:
        raise InitDataError("auth_date in the future")
    if t - auth_date > max_age:
        raise InitDataError("expired")

    try:
        user = json.loads(fields.get("user", ""))
        int(user["id"])
    except (ValueError, KeyError, TypeError):
        raise InitDataError("bad user") from None
    return {"user": user, "auth_date": auth_date}


def check_webhook_secret(header_value: str | None, expected: str) -> bool:
    if not header_value or not expected:
        return False
    return hmac.compare_digest(header_value.encode("utf-8"), expected.encode("utf-8"))


def generate_totp_secret() -> str:
    return pyotp.random_base32()


def verify_totp_code(secret_b32: str, code: str) -> bool:
    clean = code.strip().replace(" ", "")
    if not clean.isdigit() or len(clean) != 6:
        return False
    return bool(pyotp.TOTP(secret_b32).verify(clean, valid_window=1))


def totp_provisioning_uri(secret_b32: str, account_name: str, issuer: str) -> str:
    return pyotp.TOTP(secret_b32).provisioning_uri(name=account_name, issuer_name=issuer)


def sign_admin_session(
    payload: dict,
    secret_key: str,
    ttl_seconds: int = 1800,
    now: int | None = None,
) -> str:
    ts = int(time.time()) if now is None else now
    data = {**payload, "iat": ts, "exp": ts + ttl_seconds, "nonce": secrets.token_hex(8)}
    raw = json.dumps(data, separators=(",", ":"), sort_keys=True).encode("utf-8")
    b64 = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    sig = hmac.new(secret_key.encode("utf-8"), b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{b64}.{sig}"


def verify_admin_session(token: str, secret_key: str, now: int | None = None) -> dict | None:
    if not token or "." not in token:
        return None
    b64, sig = token.rsplit(".", 1)
    expected = hmac.new(secret_key.encode("utf-8"), b64.encode("ascii"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, sig):
        return None
    padded = b64 + "=" * (-len(b64) % 4)
    try:
        data = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
    except Exception:
        return None
    ts = int(time.time()) if now is None else now
    if int(data.get("exp", 0)) < ts:
        return None
    return data


def hash_invite_code(raw_code: str, secret_key: str) -> str:
    return hmac.new(secret_key.encode("utf-8"), raw_code.encode("utf-8"), hashlib.sha256).hexdigest()
