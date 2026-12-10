from __future__ import annotations

import hashlib
import hmac
import re

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    environment: str = "development"  # development | staging | production
    log_level: str = "INFO"

    bot_token: str
    webhook_secret: str  # 16–256 chars: A-Z a-z 0-9 _ -
    bot_mode: str = "webhook"  # webhook | polling
    public_base_url: str = ""
    admin_base_url: str = ""
    railway_public_domain: str = ""

    database_url: str = ""  # Supabase Session/Transaction pooler URI
    redis_url: str = ""  # Optional; falls back to memory/DB when empty
    auto_migrate: bool = True

    owner_telegram_ids: str = ""
    moderator_telegram_ids: str = ""
    session_secret: str = ""
    admin_totp_issuer: str = "JobFinderAdmin"
    admin_totp_bootstrap_secret: str = ""  # Optional fixed B32 secret for owner 2FA
    initdata_max_age: int = 3600

    default_locale: str = "ru"
    default_currency: str = "UZS"
    timezone: str = "Asia/Tashkent"
    default_jurisdiction: str = "UZ"

    ai_enabled: bool = False
    ai_api_key: str = ""
    ai_base_url: str = ""
    ai_model: str = ""
    ai_max_tokens: int = 600
    ai_timeout: float = 12.0

    payments_enabled: bool = False
    payment_provider: str = "mock"

    sentry_dsn: str = ""
    file_storage_provider: str = "disabled"  # disabled | s3
    s3_endpoint: str = ""
    s3_bucket: str = ""
    s3_access_key: str = ""
    s3_secret_key: str = ""

    allow_inmemory_fallback: bool = True

    @model_validator(mode="after")
    def _validate(self) -> Settings:
        if not re.fullmatch(r"[A-Za-z0-9_-]{16,256}", self.webhook_secret):
            raise ValueError("WEBHOOK_SECRET must be 16–256 chars of A-Z a-z 0-9 _ -")
        if ":" not in self.bot_token:
            raise ValueError("BOT_TOKEN looks invalid (expected '<digits>:<secret>')")
        if self.environment == "production" and not self.database_url:
            raise ValueError("DATABASE_URL is required in production")
        if not self.session_secret:
            # Derive deterministic fallback from webhook_secret+bot_token only if explicit SESSION_SECRET omitted
            digest = hmac.new(
                self.webhook_secret.encode("utf-8"),
                f"jf-session:{self.bot_token}".encode(),
                hashlib.sha256,
            ).hexdigest()
            self.session_secret = digest
        return self

    @property
    def base_url(self) -> str:
        if self.public_base_url:
            return self.public_base_url.rstrip("/")
        if self.railway_public_domain:
            return f"https://{self.railway_public_domain}"
        return ""

    @property
    def owners(self) -> set[int]:
        return {int(x) for x in self.owner_telegram_ids.replace(" ", "").split(",") if x.isdigit()}

    @property
    def moderators(self) -> set[int]:
        return {int(x) for x in self.moderator_telegram_ids.replace(" ", "").split(",") if x.isdigit()}
