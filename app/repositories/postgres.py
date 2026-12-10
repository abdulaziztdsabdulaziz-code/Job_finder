"""Supabase PostgreSQL Repository backed by asyncpg."""
from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime, timedelta
from typing import Any

import asyncpg

from app.domain.errors import DomainError, ErrorCode
from app.domain.translit import normalize_search_tokens


def _rec_to_dict(rec: asyncpg.Record | None) -> dict[str, Any] | None:
    if rec is None:
        return None
    d: dict[str, Any] = {}
    for k, v in dict(rec).items():
        if isinstance(v, datetime):
            d[k] = v.isoformat()
        elif hasattr(v, "hex") and not isinstance(v, (str, bytes)):
            d[k] = str(v)
        elif isinstance(v, str) and k in {"risk_reasons", "acceptance_items", "risk_flags", "age_bands", "diff_json", "payload", "response_body"}:
            try:
                d[k] = json.loads(v)
            except Exception:
                d[k] = v
        else:
            d[k] = v
    return d


class PostgresRepo:
    def __init__(self, pool: asyncpg.Pool, owners: set[int] | None = None, moderators: set[int] | None = None):
        self.pool = pool
        self._owners = owners or set()
        self._moderators = moderators or set()

    async def healthcheck(self) -> bool:
        val = await self.pool.fetchval("select 1")
        return val == 1

    async def touch_user(self, telegram_id: int, language_code: str | None, display_name: str | None = None) -> dict[str, Any]:
        lang = "uz" if (language_code or "").lower().startswith("uz") else "ru"
        roles = ["worker", "employer"]
        if telegram_id in self._owners:
            roles.extend(["owner", "admin"])
        elif telegram_id in self._moderators:
            roles.extend(["moderator_content", "moderator_safety"])
        roles = list(dict.fromkeys(roles))
        name = display_name or f"User #{str(telegram_id)[-4:]}"
        trust = "verified" if telegram_id in self._owners else "new"
        ref = f"JF{abs(telegram_id) % 1000000:06d}"
        row = await self.pool.fetchrow(
            """insert into public.app_users
                 (telegram_id, language_code, display_name, roles, trust_level, referral_code)
               values ($1, $2, $3, $4, $5, $6)
               on conflict (telegram_id) do update
                 set last_seen_at = now(),
                     language_code = case when $7 then excluded.language_code else public.app_users.language_code end
               returning *""",
            telegram_id, lang, name, roles, trust, ref, language_code is not None,
        )
        return _rec_to_dict(row) or {}

    async def get_user(self, telegram_id: int) -> dict[str, Any] | None:
        row = await self.pool.fetchrow("select * from public.app_users where telegram_id = $1", telegram_id)
        return _rec_to_dict(row)

    async def update_user(self, telegram_id: int, patch: dict[str, Any]) -> dict[str, Any]:
        allowed = {
            "language_code", "display_name", "active_role", "roles", "age_band", "trust_level",
            "risk_score", "skills", "interests", "bio", "xp", "level", "study_pause",
            "quiet_start_hour", "quiet_end_hour", "weekly_hour_limit", "onboarding_done",
            "is_banned", "ban_reason", "bot_reachable",
        }
        cols = [k for k in patch if k in allowed]
        if not cols:
            return await self.get_user(telegram_id) or {}
        sets = ", ".join(f"{c} = ${i + 2}" for i, c in enumerate(cols))
        vals = [telegram_id] + [patch[c] for c in cols]
        row = await self.pool.fetchrow(f"update public.app_users set {sets} where telegram_id = $1 returning *", *vals)
        return _rec_to_dict(row) or {}

    async def list_users(self, limit: int = 50) -> list[dict[str, Any]]:
        rows = await self.pool.fetch("select * from public.app_users order by created_at desc limit $1", limit)
        return [_rec_to_dict(r) or {} for r in rows]

    async def anonymize_user(self, telegram_id: int) -> bool:
        async with self.pool.acquire() as conn, conn.transaction():
            res = await conn.execute(
                """update public.app_users
                   set display_name = 'Deleted User', bio = '', skills = '{}', interests = '{}', anonymized_at = now()
                   where telegram_id = $1""",
                telegram_id,
            )
            await conn.execute(
                """update public.requests set status = 'closed', updated_at = now()
                   where requester_id = $1 and status in ('published', 'in_discussion', 'pending_moderation')""",
                telegram_id,
            )
            return "UPDATE 1" in res

    async def export_user_data(self, telegram_id: int) -> dict[str, Any]:
        u = await self.get_user(telegram_id)
        reqs = await self.list_requests(requester_id=telegram_id, limit=200)
        deals = await self.list_deals_for_user(telegram_id)
        return {"user": u, "requests": reqs, "deals": deals}

    async def complete_quest(self, telegram_id: int, quest_id: str, xp_reward: int) -> list[str]:
        async with self.pool.acquire() as conn, conn.transaction():
            res = await conn.execute(
                "insert into public.user_quest_progress (user_id, quest_id) values ($1, $2) on conflict do nothing",
                telegram_id, quest_id,
            )
            if "INSERT 0 1" in res:
                await conn.execute(
                    "update public.app_users set xp = xp + $2, level = greatest(1, 1 + (xp + $2) / 100) where telegram_id = $1",
                    telegram_id, xp_reward,
                )
        return await self.get_completed_quests(telegram_id)

    async def get_completed_quests(self, telegram_id: int) -> list[str]:
        rows = await self.pool.fetch("select quest_id from public.user_quest_progress where user_id = $1 order by quest_id", telegram_id)
        return [r["quest_id"] for r in rows]

    async def get_feature_flags(self) -> dict[str, dict[str, Any]]:
        rows = await self.pool.fetch("select * from public.feature_flags order by key")
        return {r["key"]: _rec_to_dict(r) or {} for r in rows}

    async def set_feature_flag(self, key: str, enabled: bool, updated_by: int) -> dict[str, Any]:
        row = await self.pool.fetchrow(
            """insert into public.feature_flags (key, enabled, updated_by, updated_at)
               values ($1, $2, $3, now())
               on conflict (key) do update set enabled = $2, updated_by = $3, updated_at = now()
               returning *""",
            key, enabled, updated_by,
        )
        return _rec_to_dict(row) or {}

    async def get_jurisdiction(self, country_code: str) -> dict[str, Any] | None:
        row = await self.pool.fetchrow("select * from public.jurisdiction_policies where country_code = $1", country_code.upper())
        return _rec_to_dict(row)

    async def update_jurisdiction(self, country_code: str, patch: dict[str, Any]) -> dict[str, Any]:
        allowed = {"enabled", "min_age_work", "guardian_consent_required", "payments_allowed_for_minors", "legal_review_status", "reviewer_name", "tax_regime_notes"}
        cols = [k for k in patch if k in allowed]
        if not cols:
            return await self.get_jurisdiction(country_code) or {}
        sets = ", ".join(f"{c} = ${i + 2}" for i, c in enumerate(cols))
        vals = [country_code.upper()] + [patch[c] for c in cols]
        row = await self.pool.fetchrow(
            f"update public.jurisdiction_policies set {sets}, version = version + 1, updated_at = now() where country_code = $1 returning *",
            *vals,
        )
        return _rec_to_dict(row) or {}

    async def list_categories(self) -> list[dict[str, Any]]:
        rows = await self.pool.fetch("select * from public.categories where active = true order by sort_order")
        return [_rec_to_dict(r) or {} for r in rows]

    async def list_tags(self) -> list[dict[str, Any]]:
        rows = await self.pool.fetch("select * from public.tags where active = true order by slug")
        return [_rec_to_dict(r) or {} for r in rows]

    async def create_request(self, data: dict[str, Any]) -> dict[str, Any]:
        row = await self.pool.fetchrow(
            """insert into public.requests (
                 requester_id, kind, title, description, expected_result, category_id, tags,
                 budget_amount_minor, budget_max_minor, currency, budget_mode, estimated_hours,
                 max_responses, status, risk_score, risk_reasons, minor_safe, allowed_age_bands,
                 language, is_official, moderation_note, search_text, expires_at, published_at
               ) values (
                 $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17,$18,$19,$20,$21,$22,
                 now() + interval '14 days',
                 case when $14 = 'published' then now() else null end
               ) returning *""",
            data["requester_id"], data.get("kind", "request"), data["title"], data["description"],
            data.get("expected_result", ""), data["category_id"], data.get("tags", []),
            data.get("budget_amount_minor", 0), data.get("budget_max_minor", data.get("budget_amount_minor", 0)),
            data.get("currency", "UZS"), data.get("budget_mode", "fixed"), data.get("estimated_hours", 2),
            data.get("max_responses", 10), data.get("status", "draft"), data.get("risk_score", 0),
            json.dumps(data.get("risk_reasons", [])), data.get("minor_safe", False),
            data.get("allowed_age_bands", ["adult_18_plus"]), data.get("language", "ru"),
            data.get("is_official", False), data.get("moderation_note", ""), data.get("search_text", ""),
        )
        return _rec_to_dict(row) or {}

    async def get_request(self, request_id: str) -> dict[str, Any] | None:
        row = await self.pool.fetchrow("select * from public.requests where id = $1::uuid", request_id)
        return _rec_to_dict(row)

    async def update_request(self, request_id: str, expected_version: int, patch: dict[str, Any]) -> dict[str, Any] | None:
        allowed = {"title", "description", "expected_result", "category_id", "tags", "budget_amount_minor", "budget_max_minor", "budget_mode", "estimated_hours", "search_text", "risk_score", "risk_reasons"}
        cols = [k for k in patch if k in allowed]
        if not cols:
            return await self.get_request(request_id)
        sets = ", ".join(
            f"{c} = ${i + 3}::jsonb" if c == "risk_reasons" else f"{c} = ${i + 3}"
            for i, c in enumerate(cols)
        )
        vals = [request_id, expected_version] + [json.dumps(patch[c]) if c == "risk_reasons" else patch[c] for c in cols]
        row = await self.pool.fetchrow(
            f"update public.requests set {sets}, version = version + 1, updated_at = now() where id = $1::uuid and version = $2 returning *",
            *vals,
        )
        return _rec_to_dict(row)

    async def transition_request(
        self, request_id: str, to_status: str, actor_id: int | None, actor_role: str, reason: str = "", extra_patch: dict[str, Any] | None = None
    ) -> dict[str, Any] | None:
        async with self.pool.acquire() as conn, conn.transaction():
            cur = await conn.fetchrow("select status from public.requests where id = $1::uuid for update", request_id)
            if not cur:
                return None
            old_status = cur["status"]
            minor_safe = (extra_patch or {}).get("minor_safe")
            mod_note = (extra_patch or {}).get("moderation_note")
            row = await conn.fetchrow(
                """update public.requests
                   set status = $2,
                       minor_safe = coalesce($3, minor_safe),
                       moderation_note = coalesce($4, moderation_note),
                       published_at = case when $2 = 'published' and published_at is null then now() else published_at end,
                       version = version + 1,
                       updated_at = now()
                   where id = $1::uuid returning *""",
                request_id, to_status, minor_safe, mod_note,
            )
            await conn.execute(
                """insert into public.request_status_history (request_id, from_status, to_status, actor_id, actor_role, reason)
                   values ($1::uuid, $2, $3, $4, $5, $6)""",
                request_id, old_status, to_status, actor_id, actor_role, reason,
            )
            return _rec_to_dict(row)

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
        where = ["1=1"]
        params: list[Any] = []
        if statuses:
            params.append(statuses)
            where.append(f"status = any(${len(params)})")
        if requester_id is not None:
            params.append(requester_id)
            where.append(f"requester_id = ${len(params)}")
        if category_id:
            params.append(category_id)
            where.append(f"category_id = ${len(params)}")
        if kind:
            params.append(kind)
            where.append(f"kind = ${len(params)}")
        if minor_only:
            where.append("minor_safe = true")
        if search_query.strip():
            tokens = normalize_search_tokens(search_query).split()[:5]
            if tokens:
                ors = []
                for tok in tokens:
                    params.append(f"%{tok}%")
                    ors.append(f"search_text ilike ${len(params)}")
                where.append("(" + " or ".join(ors) + ")")
        params.extend([limit, offset])
        sql = f"select * from public.requests where {' and '.join(where)} order by created_at desc limit ${len(params)-1} offset ${len(params)}"
        rows = await self.pool.fetch(sql, *params)
        return [_rec_to_dict(r) or {} for r in rows]

    async def toggle_saved_request(self, user_id: int, request_id: str) -> bool:
        res = await self.pool.execute(
            "delete from public.request_saved where user_id = $1 and request_id = $2::uuid",
            user_id, request_id,
        )
        if "DELETE 1" in res:
            return False
        await self.pool.execute(
            "insert into public.request_saved (user_id, request_id) values ($1, $2::uuid) on conflict do nothing",
            user_id, request_id,
        )
        return True

    async def list_saved_request_ids(self, user_id: int) -> list[str]:
        rows = await self.pool.fetch("select request_id from public.request_saved where user_id = $1", user_id)
        return [str(r["request_id"]) for r in rows]

    async def upsert_subscription(self, user_id: int, tags: list[str], categories: list[str], digest_mode: str) -> dict[str, Any]:
        row = await self.pool.fetchrow(
            """insert into public.request_subscriptions (user_id, tags, categories, digest_mode, updated_at)
               values ($1, $2, $3, $4, now())
               on conflict (user_id) do update set tags=$2, categories=$3, digest_mode=$4, updated_at=now()
               returning *""",
            user_id, tags, categories, digest_mode,
        )
        return _rec_to_dict(row) or {}

    async def get_subscription(self, user_id: int) -> dict[str, Any]:
        row = await self.pool.fetchrow("select * from public.request_subscriptions where user_id = $1", user_id)
        return _rec_to_dict(row) or {"user_id": user_id, "tags": [], "categories": [], "digest_mode": "daily"}

    async def create_response(self, data: dict[str, Any]) -> dict[str, Any]:
        async with self.pool.acquire() as conn, conn.transaction():
            req = await conn.fetchrow("select id, responses_count, max_responses from public.requests where id = $1::uuid for update", data["request_id"])
            if not req:
                raise DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found")
            if req["responses_count"] >= req["max_responses"]:
                raise DomainError(ErrorCode.CONFLICT, 409, "err.conflict", "Response limit reached")
            try:
                row = await conn.fetchrow(
                    """insert into public.request_responses
                         (request_id, responder_id, message, price_amount_minor, currency, eta_days, portfolio_note, quality_score)
                       values ($1::uuid, $2, $3, $4, $5, $6, $7, $8) returning *""",
                    data["request_id"], data["responder_id"], data["message"], data.get("price_amount_minor", 0),
                    data.get("currency", "UZS"), data.get("eta_days", 3), data.get("portfolio_note", ""), data.get("quality_score", 50),
                )
            except asyncpg.UniqueViolationError:
                raise DomainError(ErrorCode.CONFLICT, 409, "err.conflict", "Already responded") from None
            await conn.execute("update public.requests set responses_count = responses_count + 1 where id = $1::uuid", data["request_id"])
            return _rec_to_dict(row) or {}

    async def get_response(self, response_id: str) -> dict[str, Any] | None:
        row = await self.pool.fetchrow("select * from public.request_responses where id = $1::uuid", response_id)
        return _rec_to_dict(row)

    async def list_responses_for_request(self, request_id: str) -> list[dict[str, Any]]:
        rows = await self.pool.fetch("select * from public.request_responses where request_id = $1::uuid order by quality_score desc, created_at asc", request_id)
        return [_rec_to_dict(r) or {} for r in rows]

    async def count_active_responses_by_worker(self, worker_id: int) -> int:
        val = await self.pool.fetchval(
            "select count(*) from public.request_responses where responder_id = $1 and status in ('sent','viewed','shortlisted')",
            worker_id,
        )
        return int(val or 0)

    async def update_response_status(self, response_id: str, status: str) -> dict[str, Any] | None:
        row = await self.pool.fetchrow(
            "update public.request_responses set status = $2, updated_at = now() where id = $1::uuid returning *",
            response_id, status,
        )
        return _rec_to_dict(row)

    async def accept_response_atomic(self, request_id: str, response_id: str, employer_id: int) -> tuple[dict[str, Any], dict[str, Any]]:
        async with self.pool.acquire() as conn, conn.transaction():
            req = await conn.fetchrow("select * from public.requests where id = $1::uuid for update", request_id)
            resp = await conn.fetchrow("select * from public.request_responses where id = $1::uuid and request_id = $2::uuid for update", response_id, request_id)
            if not req or not resp:
                raise DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found")
            if req["requester_id"] != employer_id:
                raise DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role")
            if req["status"] not in {"published", "in_discussion"}:
                raise DomainError(ErrorCode.INVALID_TRANSITION, 409, "err.invalid_transition")
            if resp["status"] not in {"sent", "viewed", "shortlisted"}:
                raise DomainError(ErrorCode.INVALID_TRANSITION, 409, "err.invalid_transition")
            try:
                upd_resp = await conn.fetchrow(
                    "update public.request_responses set status = 'accepted', updated_at = now() where id = $1::uuid returning *",
                    response_id,
                )
            except asyncpg.UniqueViolationError:
                raise DomainError(ErrorCode.CONFLICT, 409, "err.conflict", "Executor already selected") from None
            await conn.execute(
                "update public.requests set status = 'converted_to_deal', version = version + 1, updated_at = now() where id = $1::uuid",
                request_id,
            )
            amount = resp["price_amount_minor"] or req["budget_amount_minor"]
            items = json.dumps([{"label": req["expected_result"] or "Выполнить по ТЗ", "done": False}])
            deal_row = await conn.fetchrow(
                """insert into public.deals
                     (request_id, response_id, employer_id, worker_id, title, amount_minor, currency, acceptance_items)
                   values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8::jsonb)
                   returning *""",
                request_id, response_id, employer_id, resp["responder_id"], req["title"], amount, req["currency"], items,
            )
            await conn.execute(
                """insert into public.deal_messages (deal_id, sender_id, body, is_system)
                   values ($1::uuid, $2, 'Сделка создана. Общайтесь только внутри платформы.', true)""",
                deal_row["id"], employer_id,
            )
            return _rec_to_dict(deal_row) or {}, _rec_to_dict(upd_resp) or {}

    async def get_deal(self, deal_id: str) -> dict[str, Any] | None:
        row = await self.pool.fetchrow("select * from public.deals where id = $1::uuid", deal_id)
        return _rec_to_dict(row)

    async def list_deals_for_user(self, user_id: int) -> list[dict[str, Any]]:
        rows = await self.pool.fetch("select * from public.deals where employer_id = $1 or worker_id = $1 order by created_at desc", user_id)
        return [_rec_to_dict(r) or {} for r in rows]

    async def update_deal(self, deal_id: str, patch: dict[str, Any]) -> dict[str, Any] | None:
        allowed = {"status", "revisions_used", "submission_note", "submission_url", "submission_ver", "safety_frozen", "completed_at"}
        cols = [k for k in patch if k in allowed]
        if not cols:
            return await self.get_deal(deal_id)
        sets = ", ".join(f"{c} = ${i + 2}" for i, c in enumerate(cols))
        vals = [deal_id] + [patch[c] for c in cols]
        row = await self.pool.fetchrow(
            f"update public.deals set {sets}, version = version + 1, updated_at = now() where id = $1::uuid returning *",
            *vals,
        )
        return _rec_to_dict(row)

    async def add_deal_message(self, data: dict[str, Any]) -> dict[str, Any]:
        row = await self.pool.fetchrow(
            """insert into public.deal_messages (deal_id, sender_id, body, is_system, blocked_reason, risk_flags)
               values ($1::uuid, $2, $3, $4, $5, $6::jsonb) returning *""",
            data["deal_id"], data["sender_id"], data["body"], data.get("is_system", False),
            data.get("blocked_reason", ""), json.dumps(data.get("risk_flags", [])),
        )
        return _rec_to_dict(row) or {}

    async def list_deal_messages(self, deal_id: str) -> list[dict[str, Any]]:
        rows = await self.pool.fetch("select * from public.deal_messages where deal_id = $1::uuid order by created_at asc", deal_id)
        return [_rec_to_dict(r) or {} for r in rows]

    async def create_review(self, data: dict[str, Any]) -> dict[str, Any]:
        try:
            row = await self.pool.fetchrow(
                """insert into public.reviews (deal_id, author_id, target_id, rating, quality_score, timely_score, comm_score, comment)
                   values ($1::uuid, $2, $3, $4, $5, $6, $7, $8) returning *""",
                data["deal_id"], data["author_id"], data["target_id"], data["rating"],
                data.get("quality_score", data["rating"]), data.get("timely_score", data["rating"]),
                data.get("comm_score", data["rating"]), data.get("comment", ""),
            )
            return _rec_to_dict(row) or {}
        except asyncpg.UniqueViolationError:
            raise DomainError(ErrorCode.CONFLICT, 409, "err.conflict", "Review already submitted") from None

    async def list_reviews_for_user(self, target_id: int) -> list[dict[str, Any]]:
        rows = await self.pool.fetch("select * from public.reviews where target_id = $1 order by created_at desc", target_id)
        return [_rec_to_dict(r) or {} for r in rows]

    async def create_report(self, data: dict[str, Any]) -> dict[str, Any]:
        row = await self.pool.fetchrow(
            """insert into public.safety_reports (reporter_id, target_type, target_id, reason_code, details, severity)
               values ($1, $2, $3, $4, $5, $6) returning *""",
            data["reporter_id"], data["target_type"], data["target_id"], data["reason_code"],
            data.get("details", ""), data.get("severity", "medium"),
        )
        return _rec_to_dict(row) or {}

    async def list_reports(self, status: str | None = None) -> list[dict[str, Any]]:
        if status:
            rows = await self.pool.fetch("select * from public.safety_reports where status = $1 order by created_at desc", status)
        else:
            rows = await self.pool.fetch("select * from public.safety_reports order by created_at desc")
        return [_rec_to_dict(r) or {} for r in rows]

    async def update_report(self, report_id: str, patch: dict[str, Any]) -> dict[str, Any] | None:
        allowed = {"status", "assigned_to", "resolution"}
        cols = [k for k in patch if k in allowed]
        if not cols:
            return None
        sets = ", ".join(f"{c} = ${i + 2}" for i, c in enumerate(cols))
        vals = [report_id] + [patch[c] for c in cols]
        row = await self.pool.fetchrow(f"update public.safety_reports set {sets}, updated_at = now() where id = $1::uuid returning *", *vals)
        return _rec_to_dict(row)

    async def create_support_ticket(self, data: dict[str, Any]) -> dict[str, Any]:
        tno = f"JF-{int(datetime.now(UTC).timestamp()) % 1000000}"
        row = await self.pool.fetchrow(
            "insert into public.support_tickets (ticket_no, user_id, category, message) values ($1, $2, $3, $4) returning *",
            tno, data["user_id"], data["category"], data["message"],
        )
        return _rec_to_dict(row) or {}

    async def list_support_tickets(self, user_id: int | None = None) -> list[dict[str, Any]]:
        if user_id is not None:
            rows = await self.pool.fetch("select * from public.support_tickets where user_id = $1 order by created_at desc", user_id)
        else:
            rows = await self.pool.fetch("select * from public.support_tickets order by created_at desc")
        return [_rec_to_dict(r) or {} for r in rows]

    async def create_guardian_link(self, minor_id: int, invite_hash: str) -> dict[str, Any]:
        row = await self.pool.fetchrow(
            "insert into public.guardian_links (minor_id, invite_hash) values ($1, $2) returning *",
            minor_id, invite_hash,
        )
        return _rec_to_dict(row) or {}

    async def confirm_guardian_link(self, invite_hash: str, guardian_id: int) -> dict[str, Any] | None:
        row = await self.pool.fetchrow(
            """update public.guardian_links
               set guardian_id = $2, status = 'active', confirmed_at = now()
               where invite_hash = $1 and status = 'pending' returning *""",
            invite_hash, guardian_id,
        )
        return _rec_to_dict(row)

    async def get_guardian_links_for_user(self, user_id: int) -> list[dict[str, Any]]:
        rows = await self.pool.fetch("select * from public.guardian_links where minor_id = $1 or guardian_id = $1", user_id)
        return [_rec_to_dict(r) or {} for r in rows]

    async def set_guardian_pause(self, minor_id: int, guardian_id: int, paused: bool) -> dict[str, Any] | None:
        row = await self.pool.fetchrow(
            """update public.guardian_links set paused_by_guard = $3
               where minor_id = $1 and guardian_id = $2 and status = 'active' returning *""",
            minor_id, guardian_id, paused,
        )
        return _rec_to_dict(row)

    async def get_admin_totp(self, telegram_id: int) -> dict[str, Any] | None:
        row = await self.pool.fetchrow("select * from public.admin_totp where telegram_id = $1", telegram_id)
        return _rec_to_dict(row)

    async def save_admin_totp(self, telegram_id: int, secret_b32: str, enabled: bool) -> None:
        await self.pool.execute(
            """insert into public.admin_totp (telegram_id, secret_b32, enabled)
               values ($1, $2, $3)
               on conflict (telegram_id) do update set secret_b32 = $2, enabled = $3""",
            telegram_id, secret_b32, enabled,
        )

    async def append_audit_log(
        self, actor_id: int, actor_role: str, action: str, target_type: str, target_id: str, reason: str = "", diff_json: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        async with self.pool.acquire() as conn, conn.transaction():
            await conn.execute("lock table public.audit_logs in share row exclusive mode")
            last = await conn.fetchrow("select seq, entry_hash from public.audit_logs order by seq desc limit 1")
            prev_hash = last["entry_hash"] if last else "GENESIS"
            seq = (last["seq"] + 1) if last else 1
            payload = json.dumps({
                "seq": seq, "actor_id": actor_id, "actor_role": actor_role, "action": action,
                "target_type": target_type, "target_id": target_id, "reason": reason,
                "diff": diff_json or {}, "prev_hash": prev_hash,
            }, sort_keys=True, ensure_ascii=False)
            entry_hash = hashlib.sha256(payload.encode("utf-8")).hexdigest()
            row = await conn.fetchrow(
                """insert into public.audit_logs
                     (seq, actor_id, actor_role, action, target_type, target_id, reason, diff_json, prev_hash, entry_hash)
                   values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10) returning *""",
                seq, actor_id, actor_role, action, target_type, target_id, reason, json.dumps(diff_json or {}), prev_hash, entry_hash,
            )
            return _rec_to_dict(row) or {}

    async def list_audit_logs(self, limit: int = 100) -> list[dict[str, Any]]:
        rows = await self.pool.fetch("select * from public.audit_logs order by seq desc limit $1", limit)
        return [_rec_to_dict(r) or {} for r in rows]

    async def get_idempotency(self, key: str, user_id: int) -> dict[str, Any] | None:
        row = await self.pool.fetchrow(
            "select response_code, response_body from public.idempotency_keys where key = $1 and user_id = $2 and expires_at > now()",
            key, user_id,
        )
        return _rec_to_dict(row)

    async def save_idempotency(self, key: str, user_id: int, response_code: int, response_body: dict[str, Any]) -> None:
        exp = datetime.now(UTC) + timedelta(hours=24)
        await self.pool.execute(
            """insert into public.idempotency_keys (key, user_id, response_code, response_body, expires_at)
               values ($1, $2, $3, $4::jsonb, $5) on conflict (key) do nothing""",
            key, user_id, response_code, json.dumps(response_body), exp,
        )

    async def enqueue_outbox(self, event_type: str, recipient_id: int | None, payload: dict[str, Any]) -> dict[str, Any]:
        row = await self.pool.fetchrow(
            "insert into public.outbox_events (event_type, recipient_id, payload) values ($1, $2, $3::jsonb) returning *",
            event_type, recipient_id, json.dumps(payload),
        )
        return _rec_to_dict(row) or {}

    async def fetch_pending_outbox(self, limit: int = 50) -> list[dict[str, Any]]:
        rows = await self.pool.fetch(
            "select * from public.outbox_events where status = 'pending' and next_retry_at <= now() order by created_at asc limit $1",
            limit,
        )
        return [_rec_to_dict(r) or {} for r in rows]

    async def mark_outbox_sent(self, event_id: str) -> None:
        await self.pool.execute("update public.outbox_events set status = 'sent' where id = $1::uuid", event_id)

    async def mark_outbox_retry(self, event_id: str, error: str, dlq: bool = False) -> None:
        await self.pool.execute(
            """update public.outbox_events
               set attempts = attempts + 1,
                   last_error = $2,
                   status = case when $3 or attempts + 1 >= 5 then 'dlq' else 'pending' end,
                   next_retry_at = now() + (interval '15 seconds' * power(2, least(attempts, 5)))
               where id = $1::uuid""",
            event_id, error[:500], dlq,
        )

    async def get_analytics_summary(self) -> dict[str, Any]:
        row = await self.pool.fetchrow(
            """select
                 (select count(*) from public.app_users) as total_users,
                 (select count(*) from public.requests) as total_requests,
                 (select count(*) from public.requests where status = 'pending_moderation') as pending_moderation,
                 (select count(*) from public.requests where status = 'published') as published_requests,
                 (select count(*) from public.request_responses) as total_responses,
                 (select count(*) from public.deals where status in ('active','submitted','revision_requested')) as active_deals,
                 (select count(*) from public.deals where status = 'completed') as completed_deals,
                 (select count(*) from public.safety_reports where status in ('open','escalated')) as open_reports"""
        )
        return dict(row) if row else {}
