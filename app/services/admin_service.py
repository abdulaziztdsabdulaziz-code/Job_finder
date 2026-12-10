from __future__ import annotations

from typing import Any

from app.domain.errors import DomainError, ErrorCode
from app.domain.rbac import Permission, require_permission
from app.domain.state_machines import validate_transition
from app.domain.translit import normalize_search_tokens
from app.repositories import Repository


def mask_user_pii(user: dict[str, Any]) -> dict[str, Any]:
    tid = str(user.get("telegram_id", ""))
    masked_id = f"***{tid[-4:]}" if len(tid) > 4 else "***"
    return {
        "telegram_id": user.get("telegram_id"),
        "masked_id": masked_id,
        "display_name": user.get("display_name", "User"),
        "roles": user.get("roles", []),
        "age_band": user.get("age_band"),
        "trust_level": user.get("trust_level"),
        "risk_score": user.get("risk_score", 0),
        "is_banned": user.get("is_banned", False),
        "language_code": user.get("language_code", "ru"),
        "pii_masked": True,
    }


class AdminService:
    def __init__(self, repo: Repository):
        self.repo = repo

    async def get_moderation_queue(self, actor: dict[str, Any]) -> list[dict[str, Any]]:
        require_permission(set(actor.get("roles", [])), Permission.REQUESTS_MODERATE)
        return await self.repo.list_requests(statuses=["pending_moderation", "changes_requested"], limit=100)

    async def moderate_request(
        self,
        *,
        request_id: str,
        action: str,
        actor: dict[str, Any],
        reason: str = "",
        minor_safe: bool = False,
    ) -> dict[str, Any]:
        roles = set(actor.get("roles", []))
        require_permission(roles, Permission.REQUESTS_MODERATE)
        req = await self.repo.get_request(request_id)
        if not req:
            raise DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found")

        mapping = {
            "approve": "published",
            "reject": "rejected",
            "request_changes": "changes_requested",
            "escalate": "removed",
        }
        to_status = mapping.get(action)
        if not to_status:
            raise DomainError(ErrorCode.VALIDATION_ERROR, 400, "err.validation", "Invalid moderation action")

        validate_transition("request", req["status"], to_status, roles)
        extra = {
            "minor_safe": bool(minor_safe) if to_status == "published" else False,
            "moderation_note": reason.strip(),
        }
        upd = await self.repo.transition_request(request_id, to_status, actor["telegram_id"], "moderator", reason, extra)
        assert upd is not None

        if action == "escalate":
            await self.repo.create_report({
                "reporter_id": actor["telegram_id"],
                "target_type": "request",
                "target_id": request_id,
                "reason_code": "moderator_escalated",
                "details": reason or "Escalated during moderation",
                "severity": "high",
            })

        await self.repo.append_audit_log(
            actor["telegram_id"], "admin", f"request.{action}", "request", request_id, reason, {"to_status": to_status, "minor_safe": extra["minor_safe"]}
        )
        await self.repo.enqueue_outbox(
            "request.moderated",
            req["requester_id"],
            {"request_id": request_id, "title": req["title"], "status": to_status, "reason": reason},
        )
        return upd

    async def create_official_request(
        self,
        *,
        actor: dict[str, Any],
        title: str,
        description: str,
        category_id: str,
        tags: list[str],
        budget_amount_minor: int,
        minor_safe: bool,
    ) -> dict[str, Any]:
        require_permission(set(actor.get("roles", [])), Permission.REQUESTS_OFFICIAL)
        req = await self.repo.create_request({
            "requester_id": actor["telegram_id"],
            "kind": "task",
            "title": title.strip(),
            "description": description.strip(),
            "expected_result": "Выполнить по инструкции JobFinder Official",
            "category_id": category_id,
            "tags": tags,
            "budget_amount_minor": budget_amount_minor,
            "budget_max_minor": budget_amount_minor,
            "currency": "UZS",
            "budget_mode": "learning_xp" if budget_amount_minor == 0 else "fixed",
            "estimated_hours": 2,
            "max_responses": 25,
            "status": "published",
            "risk_score": 0,
            "risk_reasons": [],
            "minor_safe": minor_safe,
            "allowed_age_bands": ["adult_18_plus", "teen_16_17"] if minor_safe else ["adult_18_plus"],
            "language": "ru",
            "is_official": True,
            "moderation_note": "JobFinder Official",
            "search_text": normalize_search_tokens(f"{title} {description} {category_id} {' '.join(tags)}"),
        })
        await self.repo.append_audit_log(actor["telegram_id"], "admin", "request.create_official", "request", req["id"], "official")
        return req

    async def toggle_flag(self, actor: dict[str, Any], key: str, enabled: bool, reason: str = "") -> dict[str, Any]:
        roles = set(actor.get("roles", []))
        if key.startswith("kill_switch_"):
            require_permission(roles, Permission.KILL_SWITCH)
        else:
            require_permission(roles, Permission.FLAGS_MANAGE)
        res = await self.repo.set_feature_flag(key, enabled, actor["telegram_id"])
        await self.repo.append_audit_log(actor["telegram_id"], "admin", "feature_flag.update", "feature_flag", key, reason, {"enabled": enabled})
        return res

    async def set_user_trust_or_ban(
        self, actor: dict[str, Any], target_id: int, *, trust_level: str | None = None, is_banned: bool | None = None, reason: str = ""
    ) -> dict[str, Any]:
        roles = set(actor.get("roles", []))
        require_permission(roles, Permission.USERS_VIEW_MASKED)
        if is_banned is True:
            require_permission(roles, Permission.USERS_BAN_PERM)
        patch: dict[str, Any] = {}
        if trust_level:
            patch["trust_level"] = trust_level
        if is_banned is not None:
            patch["is_banned"] = is_banned
            patch["ban_reason"] = reason
        upd = await self.repo.update_user(target_id, patch)
        await self.repo.append_audit_log(actor["telegram_id"], "admin", "user.update", "user", str(target_id), reason, patch)
        return mask_user_pii(upd)

    async def break_glass_unmask(self, actor: dict[str, Any], target_id: int, reason: str) -> dict[str, Any]:
        require_permission(set(actor.get("roles", [])), Permission.USERS_UNMASK_PII)
        if len(reason.strip()) < 8:
            raise DomainError(ErrorCode.VALIDATION_ERROR, 400, "err.validation", "Reason (min 8 chars) required for break-glass unmask")
        u = await self.repo.get_user(target_id)
        if not u:
            raise DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found")
        if u.get("age_band") != "adult_18_plus":
            raise DomainError(ErrorCode.AGE_POLICY_BLOCKED, 403, "err.age_policy_blocked", "Unmasking/exporting minor PII is prohibited")
        await self.repo.append_audit_log(actor["telegram_id"], "owner", "user.break_glass_unmask", "user", str(target_id), reason)
        return u
