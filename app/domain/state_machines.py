from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum

from .errors import DomainError, ErrorCode


class RequestStatus(StrEnum):
    DRAFT = "draft"
    PENDING_MODERATION = "pending_moderation"
    CHANGES_REQUESTED = "changes_requested"
    PUBLISHED = "published"
    IN_DISCUSSION = "in_discussion"
    CONVERTED_TO_DEAL = "converted_to_deal"
    PAUSED = "paused"
    CLOSED = "closed"
    EXPIRED = "expired"
    REJECTED = "rejected"
    REMOVED = "removed"
    ARCHIVED = "archived"


class ResponseStatus(StrEnum):
    SENT = "sent"
    VIEWED = "viewed"
    SHORTLISTED = "shortlisted"
    REJECTED = "rejected"
    ACCEPTED = "accepted"
    WITHDRAWN = "withdrawn"
    EXPIRED = "expired"


class DealStatus(StrEnum):
    CREATED = "created"
    AWAITING_CONFIRMATION = "awaiting_confirmation"
    ACTIVE = "active"
    SUBMITTED = "submitted"
    REVISION_REQUESTED = "revision_requested"
    ACCEPTED = "accepted"
    COMPLETED = "completed"
    PAUSED = "paused"
    CANCELLED = "cancelled"
    DISPUTED = "disputed"
    RESOLVED = "resolved"
    EXPIRED = "expired"


class ReportStatus(StrEnum):
    OPEN = "open"
    REVIEWING = "reviewing"
    WAITING_FOR_USER = "waiting_for_user"
    ESCALATED = "escalated"
    RESOLVED = "resolved"
    REJECTED = "rejected"


@dataclass(frozen=True, slots=True)
class TransitionRule:
    from_state: str
    to_state: str
    allowed_roles: frozenset[str]


_STAFF = frozenset({"admin", "owner"})
_MODS = frozenset({"moderator_content", "moderator_safety", "admin", "owner"})
_SAFETY = frozenset({"moderator_safety", "admin", "owner"})

REQUEST_TRANSITIONS: tuple[TransitionRule, ...] = (
    TransitionRule("draft", "pending_moderation", frozenset({"employer", "admin", "owner"})),
    TransitionRule("pending_moderation", "published", _MODS),
    TransitionRule("pending_moderation", "changes_requested", _MODS),
    TransitionRule("pending_moderation", "rejected", _MODS),
    TransitionRule("pending_moderation", "removed", _SAFETY),
    TransitionRule("changes_requested", "pending_moderation", frozenset({"employer", "admin", "owner"})),
    TransitionRule("published", "in_discussion", frozenset({"employer", "system", "admin", "owner"})),
    TransitionRule("published", "paused", frozenset({"employer", "moderator_safety", "admin", "owner"})),
    TransitionRule("published", "closed", frozenset({"employer", "admin", "owner"})),
    TransitionRule("published", "expired", frozenset({"system", "admin", "owner"})),
    TransitionRule("published", "removed", _SAFETY),
    TransitionRule("paused", "published", frozenset({"employer", "admin", "owner"})),
    TransitionRule("paused", "closed", frozenset({"employer", "admin", "owner"})),
    TransitionRule("in_discussion", "converted_to_deal", frozenset({"employer", "system", "admin", "owner"})),
    TransitionRule("in_discussion", "published", frozenset({"employer", "system", "admin", "owner"})),
    TransitionRule("in_discussion", "closed", frozenset({"employer", "admin", "owner"})),
    TransitionRule("in_discussion", "removed", _SAFETY),
    TransitionRule("converted_to_deal", "archived", frozenset({"employer", "system", "admin", "owner"})),
    TransitionRule("closed", "archived", frozenset({"employer", "system", "admin", "owner"})),
    TransitionRule("expired", "published", frozenset({"employer", "admin", "owner"})),
    TransitionRule("expired", "archived", frozenset({"employer", "system", "admin", "owner"})),
    TransitionRule("rejected", "archived", frozenset({"employer", "system", "admin", "owner"})),
)

RESPONSE_TRANSITIONS: tuple[TransitionRule, ...] = (
    TransitionRule("sent", "viewed", frozenset({"employer", "system", "admin", "owner"})),
    TransitionRule("sent", "shortlisted", frozenset({"employer", "admin", "owner"})),
    TransitionRule("sent", "rejected", frozenset({"employer", "admin", "owner"})),
    TransitionRule("sent", "accepted", frozenset({"employer", "admin", "owner"})),
    TransitionRule("sent", "withdrawn", frozenset({"worker", "admin", "owner"})),
    TransitionRule("sent", "expired", frozenset({"system", "admin", "owner"})),
    TransitionRule("viewed", "shortlisted", frozenset({"employer", "admin", "owner"})),
    TransitionRule("viewed", "rejected", frozenset({"employer", "admin", "owner"})),
    TransitionRule("viewed", "accepted", frozenset({"employer", "admin", "owner"})),
    TransitionRule("viewed", "withdrawn", frozenset({"worker", "admin", "owner"})),
    TransitionRule("shortlisted", "accepted", frozenset({"employer", "admin", "owner"})),
    TransitionRule("shortlisted", "rejected", frozenset({"employer", "admin", "owner"})),
    TransitionRule("shortlisted", "withdrawn", frozenset({"worker", "admin", "owner"})),
)

DEAL_TRANSITIONS: tuple[TransitionRule, ...] = (
    TransitionRule("created", "awaiting_confirmation", frozenset({"system", "employer", "admin", "owner"})),
    TransitionRule("awaiting_confirmation", "active", frozenset({"worker", "system", "admin", "owner"})),
    TransitionRule("awaiting_confirmation", "cancelled", frozenset({"worker", "employer", "admin", "owner"})),
    TransitionRule("active", "submitted", frozenset({"worker", "admin", "owner"})),
    TransitionRule("active", "paused", frozenset({"worker", "employer", "moderator_safety", "admin", "owner"})),
    TransitionRule("active", "disputed", frozenset({"worker", "employer", "admin", "owner"})),
    TransitionRule("active", "cancelled", frozenset({"employer", "moderator_safety", "admin", "owner"})),
    TransitionRule("paused", "active", frozenset({"worker", "employer", "moderator_safety", "admin", "owner"})),
    TransitionRule("paused", "disputed", frozenset({"worker", "employer", "admin", "owner"})),
    TransitionRule("paused", "cancelled", _SAFETY),
    TransitionRule("submitted", "revision_requested", frozenset({"employer", "admin", "owner"})),
    TransitionRule("submitted", "accepted", frozenset({"employer", "admin", "owner"})),
    TransitionRule("submitted", "disputed", frozenset({"worker", "employer", "admin", "owner"})),
    TransitionRule("revision_requested", "active", frozenset({"worker", "system", "admin", "owner"})),
    TransitionRule("revision_requested", "submitted", frozenset({"worker", "admin", "owner"})),
    TransitionRule("revision_requested", "disputed", frozenset({"worker", "employer", "admin", "owner"})),
    TransitionRule("accepted", "completed", frozenset({"employer", "system", "admin", "owner"})),
    TransitionRule("disputed", "resolved", _SAFETY),
    TransitionRule("resolved", "completed", _SAFETY),
    TransitionRule("resolved", "cancelled", _SAFETY),
)

REPORT_TRANSITIONS: tuple[TransitionRule, ...] = (
    TransitionRule("open", "reviewing", frozenset({"moderator_safety", "moderator_content", "support", "admin", "owner"})),
    TransitionRule("open", "escalated", frozenset({"system", "moderator_safety", "moderator_content", "support", "admin", "owner"})),
    TransitionRule("reviewing", "waiting_for_user", _SAFETY),
    TransitionRule("reviewing", "escalated", _SAFETY),
    TransitionRule("reviewing", "resolved", _SAFETY),
    TransitionRule("reviewing", "rejected", _SAFETY),
    TransitionRule("waiting_for_user", "reviewing", _SAFETY),
    TransitionRule("waiting_for_user", "resolved", _SAFETY),
    TransitionRule("escalated", "resolved", _STAFF | frozenset({"moderator_safety"})),
    TransitionRule("escalated", "rejected", _STAFF | frozenset({"moderator_safety"})),
)


def _index(rules: tuple[TransitionRule, ...]) -> dict[tuple[str, str], frozenset[str]]:
    return {(r.from_state, r.to_state): r.allowed_roles for r in rules}


_TABLES: dict[str, dict[tuple[str, str], frozenset[str]]] = {
    "request": _index(REQUEST_TRANSITIONS),
    "response": _index(RESPONSE_TRANSITIONS),
    "deal": _index(DEAL_TRANSITIONS),
    "report": _index(REPORT_TRANSITIONS),
}


def validate_transition(machine: str, from_state: str, to_state: str, actor_roles: set[str]) -> None:
    table = _TABLES.get(machine)
    if table is None:
        raise DomainError(ErrorCode.INTERNAL_ERROR, 500, "err.internal", f"Unknown machine {machine}")
    allowed = table.get((from_state, to_state))
    if allowed is None:
        raise DomainError(
            ErrorCode.INVALID_TRANSITION,
            409,
            "err.invalid_transition",
            f"{machine}: {from_state} -> {to_state} is not allowed",
        )
    if not actor_roles.intersection(allowed):
        raise DomainError(
            ErrorCode.FORBIDDEN_ROLE,
            403,
            "err.forbidden_role",
            f"{machine}: roles {sorted(actor_roles)} cannot perform {from_state} -> {to_state}",
        )


def allowed_next_states(machine: str, from_state: str, actor_roles: set[str]) -> list[str]:
    table = _TABLES.get(machine, {})
    return sorted(
        to_s
        for (fr_s, to_s), roles in table.items()
        if fr_s == from_state and actor_roles.intersection(roles)
    )
