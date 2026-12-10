"""In-memory repository used strictly for unit/API/concurrency tests when Postgres is absent."""
from __future__ import annotations

import asyncio
import hashlib
import json
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from app.domain.errors import DomainError, ErrorCode
from app.domain.translit import normalize_search_tokens


def _now() -> datetime:
    return datetime.now(UTC)


class InMemoryRepo:
    def __init__(self, owners: set[int] | None = None, moderators: set[int] | None = None):
        self._owners = owners or set()
        self._moderators = moderators or set()
        self._lock = asyncio.Lock()
        self.users: dict[int, dict[str, Any]] = {}
        self.quests: dict[int, set[str]] = {}
        self.requests: dict[str, dict[str, Any]] = {}
        self.request_history: list[dict[str, Any]] = []
        self.responses: dict[str, dict[str, Any]] = {}
        self.saved_requests: set[tuple[int, str]] = set()
        self.subscriptions: dict[int, dict[str, Any]] = {}
        self.deals: dict[str, dict[str, Any]] = {}
        self.deal_messages: dict[str, list[dict[str, Any]]] = {}
        self.reviews: list[dict[str, Any]] = []
        self.reports: dict[str, dict[str, Any]] = {}
        self.support_tickets: dict[str, dict[str, Any]] = {}
        self.guardian_links: dict[str, dict[str, Any]] = {}
        self.admin_totp: dict[int, dict[str, Any]] = {}
        self.audit_logs: list[dict[str, Any]] = []
        self.idempotency: dict[tuple[str, int], dict[str, Any]] = {}
        self.outbox: list[dict[str, Any]] = []
        self.feature_flags: dict[str, dict[str, Any]] = {
            "requests_board": {"key": "requests_board", "enabled": True, "description": "Requests Board"},
            "teen_mode_learning": {"key": "teen_mode_learning", "enabled": False, "description": "L1 Teen learning mode"},
            "guardian_panel": {"key": "guardian_panel", "enabled": False, "description": "Guardian oversight panel"},
            "payments_enabled": {"key": "payments_enabled", "enabled": False, "description": "Paid deals"},
            "ai_assistant": {"key": "ai_assistant", "enabled": False, "description": "External AI"},
            "mentor_mode": {"key": "mentor_mode", "enabled": False, "description": "Collab/mentor for minors"},
            "motion_lite_default": {"key": "motion_lite_default", "enabled": False, "description": "Lite motion default"},
            "kill_switch_freeze_publishing": {"key": "kill_switch_freeze_publishing", "enabled": False, "description": "Freeze publishing"},
            "kill_switch_freeze_responses": {"key": "kill_switch_freeze_responses", "enabled": False, "description": "Freeze responses"},
            "kill_switch_freeze_chats": {"key": "kill_switch_freeze_chats", "enabled": False, "description": "Freeze chats"},
        }
        self.jurisdictions: dict[str, dict[str, Any]] = {
            "UZ": {
                "country_code": "UZ",
                "enabled": True,
                "min_age_work": None,
                "age_bands": {
                    "adult_18_plus": {"min_age": 18, "max_hours_week": 45, "quiet_hours": False, "guardian_required": False},
                    "teen_16_17": {"min_age": 16, "max_hours_week": 18, "quiet_hours": True, "guardian_required": True, "requires_legal_approval": True},
                },
                "guardian_consent_required": True,
                "payments_allowed_for_minors": False,
                "legal_review_status": "not_started",
                "version": 1,
            }
        }
        self.categories: list[dict[str, Any]] = [
            {"id": "design", "name_ru": "Дизайн и баннеры", "name_uz": "Dizayn va bannerlar", "minor_safe": True},
            {"id": "video", "name_ru": "Монтаж и субтитры", "name_uz": "Video montaj va subtitrlar", "minor_safe": True},
            {"id": "dev", "name_ru": "Код, боты и вёрстка", "name_uz": "Kod, botlar va verstka", "minor_safe": True},
            {"id": "texts", "name_ru": "Тексты и переводы", "name_uz": "Matnlar va tarjimalar", "minor_safe": True},
            {"id": "smm", "name_ru": "SMM и оформление", "name_uz": "SMM va bezak", "minor_safe": True},
            {"id": "education", "name_ru": "Объяснение тем и помощь", "name_uz": "Mavzularni tushuntirish", "minor_safe": True},
        ]
        self.tags: list[dict[str, Any]] = [
            {"slug": "design", "label_ru": "Дизайн", "label_uz": "Dizayn", "synonyms": ["dizayn", "banner", "logo"]},
            {"slug": "bot", "label_ru": "Telegram-бот", "label_uz": "Telegram-bot", "synonyms": ["telegram", "aiogram", "python"]},
            {"slug": "video", "label_ru": "Монтаж видео", "label_uz": "Video montaj", "synonyms": ["reels", "shorts"]},
            {"slug": "translate", "label_ru": "Перевод RU/UZ", "label_uz": "Tarjima RU/UZ", "synonyms": ["tarjima", "uzbek"]},
            {"slug": "web", "label_ru": "Сайт и вёрстка", "label_uz": "Sayt va verstka", "synonyms": ["html", "css"]},
            {"slug": "smm", "label_ru": "SMM-посты", "label_uz": "SMM-postlar", "synonyms": ["smm", "kontent"]},
        ]

    async def healthcheck(self) -> bool:
        return True

    async def touch_user(self, telegram_id: int, language_code: str | None, display_name: str | None = None) -> dict[str, Any]:
        lang = "uz" if (language_code or "").lower().startswith("uz") else "ru"
        if telegram_id not in self.users:
            roles = ["worker", "employer"]
            if telegram_id in self._owners:
                roles.extend(["owner", "admin"])
            elif telegram_id in self._moderators:
                roles.extend(["moderator_content", "moderator_safety"])
            self.users[telegram_id] = {
                "telegram_id": telegram_id,
                "language_code": lang,
                "display_name": display_name or f"User #{str(telegram_id)[-4:]}",
                "active_role": "worker",
                "roles": list(dict.fromkeys(roles)),
                "jurisdiction_code": "UZ",
                "age_band": "adult_18_plus",
                "trust_level": "verified" if telegram_id in self._owners else "new",
                "risk_score": 0,
                "skills": [],
                "interests": [],
                "bio": "",
                "xp": 0,
                "level": 1,
                "study_pause": False,
                "quiet_start_hour": 22,
                "quiet_end_hour": 8,
                "weekly_hour_limit": 20,
                "onboarding_done": False,
                "is_banned": False,
                "ban_reason": None,
                "bot_reachable": True,
                "referral_code": f"JF{abs(telegram_id) % 1000000:06d}",
                "created_at": _now().isoformat(),
                "last_seen_at": _now().isoformat(),
            }
        else:
            u = self.users[telegram_id]
            u["last_seen_at"] = _now().isoformat()
            if language_code:
                u["language_code"] = lang
        return dict(self.users[telegram_id])

    async def get_user(self, telegram_id: int) -> dict[str, Any] | None:
        u = self.users.get(telegram_id)
        return dict(u) if u else None

    async def update_user(self, telegram_id: int, patch: dict[str, Any]) -> dict[str, Any]:
        u = self.users[telegram_id]
        u.update(patch)
        return dict(u)

    async def list_users(self, limit: int = 50) -> list[dict[str, Any]]:
        return [dict(u) for u in list(self.users.values())[:limit]]

    async def anonymize_user(self, telegram_id: int) -> bool:
        if telegram_id not in self.users:
            return False
        u = self.users[telegram_id]
        u["display_name"] = "Deleted User"
        u["bio"] = ""
        u["skills"] = []
        u["interests"] = []
        u["anonymized_at"] = _now().isoformat()
        for r in self.requests.values():
            if r["requester_id"] == telegram_id and r["status"] in {"published", "in_discussion", "pending_moderation"}:
                r["status"] = "closed"
        return True

    async def export_user_data(self, telegram_id: int) -> dict[str, Any]:
        return {
            "user": self.users.get(telegram_id),
            "requests": [r for r in self.requests.values() if r["requester_id"] == telegram_id],
            "responses": [resp for resp in self.responses.values() if resp["responder_id"] == telegram_id],
            "deals": [d for d in self.deals.values() if telegram_id in (d["employer_id"], d["worker_id"])],
        }

    async def complete_quest(self, telegram_id: int, quest_id: str, xp_reward: int) -> list[str]:
        done = self.quests.setdefault(telegram_id, set())
        if quest_id not in done:
            done.add(quest_id)
            u = self.users.get(telegram_id)
            if u:
                u["xp"] = int(u["xp"]) + xp_reward
                u["level"] = max(1, 1 + int(u["xp"]) // 100)
        return sorted(done)

    async def get_completed_quests(self, telegram_id: int) -> list[str]:
        return sorted(self.quests.get(telegram_id, set()))

    async def get_feature_flags(self) -> dict[str, dict[str, Any]]:
        return {k: dict(v) for k, v in self.feature_flags.items()}

    async def set_feature_flag(self, key: str, enabled: bool, updated_by: int) -> dict[str, Any]:
        item = self.feature_flags.setdefault(key, {"key": key, "enabled": enabled, "description": key})
        item["enabled"] = enabled
        item["updated_by"] = updated_by
        item["updated_at"] = _now().isoformat()
        return dict(item)

    async def get_jurisdiction(self, country_code: str) -> dict[str, Any] | None:
        j = self.jurisdictions.get(country_code.upper())
        return dict(j) if j else None

    async def update_jurisdiction(self, country_code: str, patch: dict[str, Any]) -> dict[str, Any]:
        j = self.jurisdictions[country_code.upper()]
        j.update(patch)
        j["version"] = int(j.get("version", 1)) + 1
        j["updated_at"] = _now().isoformat()
        return dict(j)

    async def list_categories(self) -> list[dict[str, Any]]:
        return list(self.categories)

    async def list_tags(self) -> list[dict[str, Any]]:
        return list(self.tags)

    async def create_request(self, data: dict[str, Any]) -> dict[str, Any]:
        rid = str(uuid.uuid4())
        now_iso = _now().isoformat()
        req = {
            "id": rid,
            "responses_count": 0,
            "version": 1,
            "created_at": now_iso,
            "updated_at": now_iso,
            "published_at": now_iso if data.get("status") == "published" else None,
            "expires_at": (_now() + timedelta(days=14)).isoformat(),
            **data,
        }
        self.requests[rid] = req
        return dict(req)

    async def get_request(self, request_id: str) -> dict[str, Any] | None:
        r = self.requests.get(request_id)
        return dict(r) if r else None

    async def update_request(self, request_id: str, expected_version: int, patch: dict[str, Any]) -> dict[str, Any] | None:
        r = self.requests.get(request_id)
        if not r or r["version"] != expected_version:
            return None
        r.update(patch)
        r["version"] += 1
        r["updated_at"] = _now().isoformat()
        return dict(r)

    async def transition_request(
        self, request_id: str, to_status: str, actor_id: int | None, actor_role: str, reason: str = "", extra_patch: dict[str, Any] | None = None
    ) -> dict[str, Any] | None:
        r = self.requests.get(request_id)
        if not r:
            return None
        old = r["status"]
        r["status"] = to_status
        if extra_patch:
            r.update(extra_patch)
        if to_status == "published" and not r.get("published_at"):
            r["published_at"] = _now().isoformat()
        r["version"] += 1
        r["updated_at"] = _now().isoformat()
        self.request_history.append({
            "request_id": request_id, "from_status": old, "to_status": to_status,
            "actor_id": actor_id, "actor_role": actor_role, "reason": reason, "created_at": _now().isoformat(),
        })
        return dict(r)

    async def list_requests(
        self,
        *,
        statuses: list[str] | None = None,
        requester_id: int | None = None,
        category_id: str | None = None,
        kind: str | None = None,
        minor_only: bool = False,
        search_query: str = "",
        limit: int = 20,
        offset: int = 0,
    ) -> list[dict[str, Any]]:
        items = list(self.requests.values())
        if statuses:
            s_set = set(statuses)
            items = [x for x in items if x["status"] in s_set]
        if requester_id is not None:
            items = [x for x in items if x["requester_id"] == requester_id]
        if category_id:
            items = [x for x in items if x["category_id"] == category_id]
        if kind:
            items = [x for x in items if x["kind"] == kind]
        if minor_only:
            items = [x for x in items if x.get("minor_safe") is True]
        if search_query.strip():
            q_tokens = set(normalize_search_tokens(search_query).split())
            items = [x for x in items if q_tokens.intersection(set(x.get("search_text", "").split()))]
        items.sort(key=lambda x: x["created_at"], reverse=True)
        return [dict(x) for x in items[offset : offset + limit]]

    async def toggle_saved_request(self, user_id: int, request_id: str) -> bool:
        pair = (user_id, request_id)
        if pair in self.saved_requests:
            self.saved_requests.remove(pair)
            return False
        self.saved_requests.add(pair)
        return True

    async def list_saved_request_ids(self, user_id: int) -> list[str]:
        return [rid for uid, rid in self.saved_requests if uid == user_id]

    async def upsert_subscription(self, user_id: int, tags: list[str], categories: list[str], digest_mode: str) -> dict[str, Any]:
        sub = {"user_id": user_id, "tags": tags, "categories": categories, "digest_mode": digest_mode, "updated_at": _now().isoformat()}
        self.subscriptions[user_id] = sub
        return dict(sub)

    async def get_subscription(self, user_id: int) -> dict[str, Any]:
        return dict(self.subscriptions.get(user_id, {"user_id": user_id, "tags": [], "categories": [], "digest_mode": "daily"}))

    async def create_response(self, data: dict[str, Any]) -> dict[str, Any]:
        async with self._lock:
            req = self.requests.get(data["request_id"])
            if not req:
                raise DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found", "Request not found")
            if req["responses_count"] >= req["max_responses"]:
                raise DomainError(ErrorCode.CONFLICT, 409, "err.conflict", "Response limit reached")
            for existing in self.responses.values():
                if (
                    existing["request_id"] == data["request_id"]
                    and existing["responder_id"] == data["responder_id"]
                    and existing["status"] != "withdrawn"
                ):
                    raise DomainError(ErrorCode.CONFLICT, 409, "err.conflict", "Already responded")
            rid = str(uuid.uuid4())
            resp = {"id": rid, "status": "sent", "created_at": _now().isoformat(), "updated_at": _now().isoformat(), **data}
            self.responses[rid] = resp
            req["responses_count"] += 1
            return dict(resp)

    async def get_response(self, response_id: str) -> dict[str, Any] | None:
        r = self.responses.get(response_id)
        return dict(r) if r else None

    async def list_responses_for_request(self, request_id: str) -> list[dict[str, Any]]:
        return [dict(r) for r in self.responses.values() if r["request_id"] == request_id]

    async def count_active_responses_by_worker(self, worker_id: int) -> int:
        return sum(1 for r in self.responses.values() if r["responder_id"] == worker_id and r["status"] in {"sent", "viewed", "shortlisted"})

    async def update_response_status(self, response_id: str, status: str) -> dict[str, Any] | None:
        r = self.responses.get(response_id)
        if not r:
            return None
        r["status"] = status
        r["updated_at"] = _now().isoformat()
        return dict(r)

    async def accept_response_atomic(self, request_id: str, response_id: str, employer_id: int) -> tuple[dict[str, Any], dict[str, Any]]:
        async with self._lock:
            req = self.requests.get(request_id)
            resp = self.responses.get(response_id)
            if not req or not resp or resp["request_id"] != request_id:
                raise DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found")
            if req["requester_id"] != employer_id:
                raise DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role")
            if req["status"] not in {"published", "in_discussion"}:
                raise DomainError(ErrorCode.INVALID_TRANSITION, 409, "err.invalid_transition", "Request already converted or closed")
            if resp["status"] not in {"sent", "viewed", "shortlisted"}:
                raise DomainError(ErrorCode.INVALID_TRANSITION, 409, "err.invalid_transition", "Response is not selectable")
            # Check no other accepted response exists
            for other in self.responses.values():
                if other["request_id"] == request_id and other["status"] == "accepted":
                    raise DomainError(ErrorCode.CONFLICT, 409, "err.conflict", "Executor already selected")

            resp["status"] = "accepted"
            resp["updated_at"] = _now().isoformat()
            req["status"] = "converted_to_deal"
            req["version"] += 1
            deal_id = str(uuid.uuid4())
            deal = {
                "id": deal_id,
                "request_id": request_id,
                "response_id": response_id,
                "employer_id": employer_id,
                "worker_id": resp["responder_id"],
                "title": req["title"],
                "amount_minor": resp.get("price_amount_minor") or req.get("budget_amount_minor", 0),
                "currency": req.get("currency", "UZS"),
                "status": "active",
                "max_revisions": 2,
                "revisions_used": 0,
                "acceptance_items": [{"label": req.get("expected_result") or "Выполнить по ТЗ", "done": False}],
                "submission_note": "",
                "submission_url": "",
                "submission_ver": 0,
                "safety_frozen": False,
                "version": 1,
                "created_at": _now().isoformat(),
                "updated_at": _now().isoformat(),
                "completed_at": None,
            }
            self.deals[deal_id] = deal
            self.deal_messages[deal_id] = [{
                "id": str(uuid.uuid4()),
                "deal_id": deal_id,
                "sender_id": employer_id,
                "body": "Сделка создана. Общайтесь только внутри платформы.",
                "is_system": True,
                "blocked_reason": "",
                "risk_flags": [],
                "created_at": _now().isoformat(),
            }]
            return dict(deal), dict(resp)

    async def get_deal(self, deal_id: str) -> dict[str, Any] | None:
        d = self.deals.get(deal_id)
        return dict(d) if d else None

    async def list_deals_for_user(self, user_id: int) -> list[dict[str, Any]]:
        return [dict(d) for d in self.deals.values() if user_id in (d["employer_id"], d["worker_id"])]

    async def update_deal(self, deal_id: str, patch: dict[str, Any]) -> dict[str, Any] | None:
        d = self.deals.get(deal_id)
        if not d:
            return None
        d.update(patch)
        d["version"] += 1
        d["updated_at"] = _now().isoformat()
        return dict(d)

    async def add_deal_message(self, data: dict[str, Any]) -> dict[str, Any]:
        mid = str(uuid.uuid4())
        msg = {"id": mid, "created_at": _now().isoformat(), **data}
        self.deal_messages.setdefault(data["deal_id"], []).append(msg)
        return dict(msg)

    async def list_deal_messages(self, deal_id: str) -> list[dict[str, Any]]:
        return [dict(m) for m in self.deal_messages.get(deal_id, [])]

    async def create_review(self, data: dict[str, Any]) -> dict[str, Any]:
        for rev in self.reviews:
            if rev["deal_id"] == data["deal_id"] and rev["author_id"] == data["author_id"]:
                raise DomainError(ErrorCode.CONFLICT, 409, "err.conflict", "Review already submitted")
        item = {"id": str(uuid.uuid4()), "created_at": _now().isoformat(), **data}
        self.reviews.append(item)
        return dict(item)

    async def list_reviews_for_user(self, target_id: int) -> list[dict[str, Any]]:
        return [dict(r) for r in self.reviews if r["target_id"] == target_id]

    async def create_report(self, data: dict[str, Any]) -> dict[str, Any]:
        rid = str(uuid.uuid4())
        item = {"id": rid, "status": "open", "created_at": _now().isoformat(), "updated_at": _now().isoformat(), **data}
        self.reports[rid] = item
        return dict(item)

    async def list_reports(self, status: str | None = None) -> list[dict[str, Any]]:
        items = list(self.reports.values())
        if status:
            items = [r for r in items if r["status"] == status]
        return [dict(r) for r in items]

    async def update_report(self, report_id: str, patch: dict[str, Any]) -> dict[str, Any] | None:
        r = self.reports.get(report_id)
        if not r:
            return None
        r.update(patch)
        r["updated_at"] = _now().isoformat()
        return dict(r)

    async def create_support_ticket(self, data: dict[str, Any]) -> dict[str, Any]:
        tid = str(uuid.uuid4())
        tno = f"JF-{len(self.support_tickets) + 1001}"
        item = {"id": tid, "ticket_no": tno, "status": "open", "reply_text": "", "created_at": _now().isoformat(), **data}
        self.support_tickets[tid] = item
        return dict(item)

    async def list_support_tickets(self, user_id: int | None = None) -> list[dict[str, Any]]:
        items = list(self.support_tickets.values())
        if user_id is not None:
            items = [t for t in items if t["user_id"] == user_id]
        return [dict(t) for t in items]

    async def create_guardian_link(self, minor_id: int, invite_hash: str) -> dict[str, Any]:
        lid = str(uuid.uuid4())
        link = {"id": lid, "minor_id": minor_id, "guardian_id": None, "invite_hash": invite_hash, "status": "pending", "paused_by_guard": False, "created_at": _now().isoformat()}
        self.guardian_links[lid] = link
        return dict(link)

    async def confirm_guardian_link(self, invite_hash: str, guardian_id: int) -> dict[str, Any] | None:
        for link in self.guardian_links.values():
            if link["invite_hash"] == invite_hash and link["status"] == "pending":
                link["guardian_id"] = guardian_id
                link["status"] = "active"
                link["confirmed_at"] = _now().isoformat()
                return dict(link)
        return None

    async def get_guardian_links_for_user(self, user_id: int) -> list[dict[str, Any]]:
        return [dict(x) for x in self.guardian_links.values() if user_id in (x["minor_id"], x.get("guardian_id"))]

    async def set_guardian_pause(self, minor_id: int, guardian_id: int, paused: bool) -> dict[str, Any] | None:
        for link in self.guardian_links.values():
            if link["minor_id"] == minor_id and link.get("guardian_id") == guardian_id and link["status"] == "active":
                link["paused_by_guard"] = paused
                return dict(link)
        return None

    async def get_admin_totp(self, telegram_id: int) -> dict[str, Any] | None:
        return dict(self.admin_totp[telegram_id]) if telegram_id in self.admin_totp else None

    async def save_admin_totp(self, telegram_id: int, secret_b32: str, enabled: bool) -> None:
        self.admin_totp[telegram_id] = {"telegram_id": telegram_id, "secret_b32": secret_b32, "enabled": enabled}

    async def append_audit_log(
        self, actor_id: int, actor_role: str, action: str, target_type: str, target_id: str, reason: str = "", diff_json: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        prev_hash = self.audit_logs[-1]["entry_hash"] if self.audit_logs else "GENESIS"
        seq = len(self.audit_logs) + 1
        payload = json.dumps({
            "seq": seq, "actor_id": actor_id, "actor_role": actor_role, "action": action,
            "target_type": target_type, "target_id": target_id, "reason": reason,
            "diff": diff_json or {}, "prev_hash": prev_hash,
        }, sort_keys=True, ensure_ascii=False)
        entry_hash = hashlib.sha256(payload.encode("utf-8")).hexdigest()
        entry = {
            "seq": seq, "actor_id": actor_id, "actor_role": actor_role, "action": action,
            "target_type": target_type, "target_id": target_id, "reason": reason,
            "diff_json": diff_json or {}, "prev_hash": prev_hash, "entry_hash": entry_hash,
            "created_at": _now().isoformat(),
        }
        self.audit_logs.append(entry)
        return dict(entry)

    async def list_audit_logs(self, limit: int = 100) -> list[dict[str, Any]]:
        return [dict(x) for x in reversed(self.audit_logs[-limit:])]

    async def get_idempotency(self, key: str, user_id: int) -> dict[str, Any] | None:
        return self.idempotency.get((key, user_id))

    async def save_idempotency(self, key: str, user_id: int, response_code: int, response_body: dict[str, Any]) -> None:
        self.idempotency[(key, user_id)] = {"response_code": response_code, "response_body": response_body}

    async def enqueue_outbox(self, event_type: str, recipient_id: int | None, payload: dict[str, Any]) -> dict[str, Any]:
        ev = {
            "id": str(uuid.uuid4()), "event_type": event_type, "recipient_id": recipient_id,
            "payload": payload, "status": "pending", "attempts": 0, "last_error": "", "created_at": _now().isoformat(),
        }
        self.outbox.append(ev)
        return dict(ev)

    async def fetch_pending_outbox(self, limit: int = 50) -> list[dict[str, Any]]:
        return [dict(x) for x in self.outbox if x["status"] == "pending"][:limit]

    async def mark_outbox_sent(self, event_id: str) -> None:
        for ev in self.outbox:
            if ev["id"] == event_id:
                ev["status"] = "sent"

    async def mark_outbox_retry(self, event_id: str, error: str, dlq: bool = False) -> None:
        for ev in self.outbox:
            if ev["id"] == event_id:
                ev["attempts"] += 1
                ev["last_error"] = error
                if dlq or ev["attempts"] >= 5:
                    ev["status"] = "dlq"

    async def get_analytics_summary(self) -> dict[str, Any]:
        return {
            "total_users": len(self.users),
            "total_requests": len(self.requests),
            "pending_moderation": sum(1 for r in self.requests.values() if r["status"] == "pending_moderation"),
            "published_requests": sum(1 for r in self.requests.values() if r["status"] == "published"),
            "total_responses": len(self.responses),
            "active_deals": sum(1 for d in self.deals.values() if d["status"] in {"active", "submitted", "revision_requested"}),
            "completed_deals": sum(1 for d in self.deals.values() if d["status"] == "completed"),
            "open_reports": sum(1 for r in self.reports.values() if r["status"] in {"open", "escalated"}),
        }
