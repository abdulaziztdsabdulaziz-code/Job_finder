from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum


class ErrorCode(StrEnum):
    UNAUTHORIZED = "UNAUTHORIZED"
    FORBIDDEN_ROLE = "FORBIDDEN_ROLE"
    NOT_FOUND = "NOT_FOUND"
    VALIDATION_ERROR = "VALIDATION_ERROR"
    INVALID_TRANSITION = "INVALID_TRANSITION"
    RATE_LIMITED = "RATE_LIMITED"
    AGE_POLICY_BLOCKED = "AGE_POLICY_BLOCKED"
    FEATURE_DISABLED = "FEATURE_DISABLED"
    SAFETY_BLOCKED = "SAFETY_BLOCKED"
    CONFLICT = "CONFLICT"
    IDEMPOTENCY_CONFLICT = "IDEMPOTENCY_CONFLICT"
    TWO_FA_REQUIRED = "TWO_FA_REQUIRED"
    INTERNAL_ERROR = "INTERNAL_ERROR"


@dataclass
class DomainError(Exception):
    code: ErrorCode
    http_status: int
    i18n_key: str
    detail: str = ""

    def __str__(self) -> str:
        return f"{self.code.value}: {self.detail or self.i18n_key}"
