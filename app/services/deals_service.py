from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from app.domain.errors import DomainError, ErrorCode
from app.domain.safety import scan_text_safety, validate_safe_url
from app.domain.state_machines import validate_transition
from app.repositories import Repository


class DealsService:
    def __init__(self, repo: Repository):
        self.repo = repo

    async def get_deal_checked(self, deal_id: str, actor: dict[str, Any]) -> dict[str, Any]:
        deal = await self.repo.get_deal(deal_id)
        if not deal:
            raise DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found")
        uid = actor["telegram_id"]
        roles = set(actor.get("roles", []))
        if uid not in (deal["employer_id"], deal["worker_id"]) and not roles.intersection({"moderator_safety", "admin", "owner"}):
            raise DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role")
        return deal

    async def submit_work(self, deal_id: str, worker: dict[str, Any], note: str, link_url: str = "") -> dict[str, Any]:
        deal = await self.get_deal_checked(deal_id, worker)
        if deal["worker_id"] != worker["telegram_id"]:
            raise DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role")
        if deal.get("safety_frozen"):
            raise DomainError(ErrorCode.SAFETY_BLOCKED, 423, "err.safety_blocked", "Deal is frozen for safety review")
        ok, err = validate_safe_url(link_url)
        if not ok:
            raise DomainError(ErrorCode.VALIDATION_ERROR, 400, "err.validation", err)
        validate_transition("deal", deal["status"], "submitted", {"worker"})
        upd = await self.repo.update_deal(deal_id, {
            "status": "submitted",
            "submission_note": note.strip(),
            "submission_url": link_url.strip(),
            "submission_ver": int(deal.get("submission_ver", 0)) + 1,
        })
        await self.repo.add_deal_message({
            "deal_id": deal_id,
            "sender_id": worker["telegram_id"],
            "body": f"Работа сдана (версия {int(deal.get('submission_ver', 0)) + 1}): {note.strip()[:200]}",
            "is_system": True,
        })
        await self.repo.enqueue_outbox("deal.submitted", deal["employer_id"], {"deal_id": deal_id, "title": deal["title"]})
        assert upd is not None
        return upd

    async def request_revision(self, deal_id: str, employer: dict[str, Any], reason: str) -> dict[str, Any]:
        deal = await self.get_deal_checked(deal_id, employer)
        if deal["employer_id"] != employer["telegram_id"]:
            raise DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role")
        if int(deal.get("revisions_used", 0)) >= int(deal.get("max_revisions", 2)):
            raise DomainError(ErrorCode.CONFLICT, 409, "err.conflict", "Maximum revisions reached; open a dispute if needed")
        validate_transition("deal", deal["status"], "revision_requested", {"employer"})
        upd = await self.repo.update_deal(deal_id, {
            "status": "revision_requested",
            "revisions_used": int(deal.get("revisions_used", 0)) + 1,
        })
        await self.repo.add_deal_message({
            "deal_id": deal_id,
            "sender_id": employer["telegram_id"],
            "body": f"Запрошена доработка: {reason.strip()[:300]}",
            "is_system": True,
        })
        await self.repo.enqueue_outbox("deal.revision", deal["worker_id"], {"deal_id": deal_id, "title": deal["title"]})
        assert upd is not None
        return upd

    async def complete_deal(self, deal_id: str, employer: dict[str, Any]) -> dict[str, Any]:
        deal = await self.get_deal_checked(deal_id, employer)
        if deal["employer_id"] != employer["telegram_id"]:
            raise DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role")
        validate_transition("deal", deal["status"], "accepted", {"employer"})
        validate_transition("deal", "accepted", "completed", {"employer"})
        upd = await self.repo.update_deal(deal_id, {
            "status": "completed",
            "completed_at": datetime.now(UTC).isoformat(),
        })
        worker = await self.repo.get_user(deal["worker_id"])
        if worker:
            new_xp = int(worker.get("xp", 0)) + 100
            await self.repo.update_user(worker["telegram_id"], {"xp": new_xp, "level": max(1, 1 + new_xp // 100)})
        await self.repo.enqueue_outbox("deal.completed", deal["worker_id"], {"deal_id": deal_id, "title": deal["title"]})
        assert upd is not None
        return upd

    async def send_message(self, deal_id: str, sender: dict[str, Any], body: str) -> dict[str, Any]:
        flags = await self.repo.get_feature_flags()
        if flags.get("kill_switch_freeze_chats", {}).get("enabled") is True:
            raise DomainError(ErrorCode.FEATURE_DISABLED, 503, "err.feature_disabled", "Chats temporarily paused")

        deal = await self.get_deal_checked(deal_id, sender)
        if deal.get("safety_frozen"):
            raise DomainError(ErrorCode.SAFETY_BLOCKED, 423, "err.safety_blocked", "Chat is frozen for safety review")

        scan = scan_text_safety(body, context="chat")
        if scan.blocked:
            await self.repo.create_report({
                "reporter_id": sender["telegram_id"],
                "target_type": "deal",
                "target_id": deal_id,
                "reason_code": ",".join(scan.triggers) or "chat_safety_violation",
                "details": "Auto-flagged chat message",
                "severity": "high" if scan.risk_score < 80 else "critical",
            })
            if scan.risk_score >= 80:
                await self.repo.update_deal(deal_id, {"safety_frozen": True})
            raise DomainError(ErrorCode.SAFETY_BLOCKED, 422, "err.safety_blocked", "; ".join(scan.reasons_ru))

        msg = await self.repo.add_deal_message({
            "deal_id": deal_id,
            "sender_id": sender["telegram_id"],
            "body": body.strip(),
            "is_system": False,
            "blocked_reason": "",
            "risk_flags": scan.triggers,
        })
        recipient = deal["worker_id"] if sender["telegram_id"] == deal["employer_id"] else deal["employer_id"]
        await self.repo.enqueue_outbox("deal.new_message", recipient, {"deal_id": deal_id, "title": deal["title"]})
        return msg

    async def trigger_uncomfortable(self, deal_id: str, actor: dict[str, Any]) -> dict[str, Any]:
        """Panic button 'Мне некомфортно' (Section 52.4 & 73.8): instant freeze without revealing reporter."""
        await self.get_deal_checked(deal_id, actor)
        await self.repo.update_deal(deal_id, {"safety_frozen": True})
        report = await self.repo.create_report({
            "reporter_id": actor["telegram_id"],
            "target_type": "deal",
            "target_id": deal_id,
            "reason_code": "uncomfortable_panic",
            "details": "User pressed 'Мне некомфортно' safety button",
            "severity": "critical",
        })
        await self.repo.add_deal_message({
            "deal_id": deal_id,
            "sender_id": actor["telegram_id"],
            "body": "Диалог временно приостановлен проверкой безопасности.",
            "is_system": True,
        })
        await self.repo.enqueue_outbox("safety.panic_alert", None, {"deal_id": deal_id, "report_id": report["id"]})
        return {"frozen": True, "report_id": report["id"]}

    async def submit_review(
        self, deal_id: str, author: dict[str, Any], rating: int, comment: str = ""
    ) -> dict[str, Any]:
        deal = await self.get_deal_checked(deal_id, author)
        if deal["status"] != "completed":
            raise DomainError(ErrorCode.INVALID_TRANSITION, 409, "err.invalid_transition", "Review allowed only after completion")
        target_id = deal["worker_id"] if author["telegram_id"] == deal["employer_id"] else deal["employer_id"]
        return await self.repo.create_review({
            "deal_id": deal_id,
            "author_id": author["telegram_id"],
            "target_id": target_id,
            "rating": rating,
            "quality_score": rating,
            "timely_score": rating,
            "comm_score": rating,
            "comment": comment.strip(),
        })
