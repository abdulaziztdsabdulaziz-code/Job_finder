from __future__ import annotations

import contextvars
import json
import logging
import re
from datetime import UTC, datetime

correlation_id_var: contextvars.ContextVar[str] = contextvars.ContextVar("correlation_id", default="-")

_TOKEN_RE = re.compile(r"\d{6,12}:[A-Za-z0-9_-]{16,}")
_DSN_PASS_RE = re.compile(r"(postgres(?:ql)?://[^:]+:)([^@]+)(@)")
_TMA_RE = re.compile(r"(tma\s+)[A-Za-z0-9_%=&.-]{16,}", re.IGNORECASE)


def redact_secrets(text: str) -> str:
    text = _TOKEN_RE.sub("[REDACTED_BOT_TOKEN]", text)
    text = _DSN_PASS_RE.sub(r"\1[REDACTED]\3", text)
    text = _TMA_RE.sub(r"\1[REDACTED_INITDATA]", text)
    return text


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, object] = {
            "ts": datetime.now(UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "correlation_id": correlation_id_var.get(),
            "msg": redact_secrets(record.getMessage()),
        }
        for attr in ("operation", "latency_ms", "status", "error_code"):
            val = getattr(record, attr, None)
            if val is not None:
                payload[attr] = val
        if record.exc_info:
            payload["exc"] = redact_secrets(self.formatException(record.exc_info))
        return json.dumps(payload, ensure_ascii=False)


def configure_logging(level: str = "INFO") -> None:
    root = logging.getLogger()
    root.setLevel(getattr(logging, level.upper(), logging.INFO))
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    root.handlers = [handler]
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("aiohttp").setLevel(logging.WARNING)
    logging.getLogger("uvicorn.access").setLevel(logging.WARNING)
