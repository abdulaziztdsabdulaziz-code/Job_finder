from __future__ import annotations

from typing import Any

from app.domain.errors import DomainError, ErrorCode
from app.domain.matching import estimate_fair_price, score_request_for_worker
from app.domain.safety import scan_text_safety, validate_safe_url
from app.domain.state_machines import validate_transition
from app.domain.translit import normalize_search_tokens
from app.repositories import Repository


class RequestsService:
    def __init__(self, repo: Repository):
        self.repo = repo

    async def _require_flag_off(self, flag_key: str) -> None:
        flags = await self.repo.get_feature_flags()
        if flags.get(flag_key, {}).get("enabled") is True:
            raise DomainError(ErrorCode.FEATURE_DISABLED, 503, "err.feature_disabled", f"Temporarily paused by {flag_key}")

    async def _is_minor_allowed(self, user: dict[str, Any]) -> tuple[bool, bool]:
        """Returns (is_minor, teen_learning_active)."""
        is_minor = user.get("age_band", "adult_18_plus") != "adult_18_plus"
        if not is_minor:
            return False, False
        flags = await self.repo.get_feature_flags()
        jur = await self.repo.get_jurisdiction(user.get("jurisdiction_code", "UZ"))
        teen_on = flags.get("teen_mode_learning", {}).get("enabled") is True
        legal_ok = jur is not None and jur.get("legal_review_status") == "approved"
        return True, (teen_on or legal_ok)

    async def create_request(
        self,
        *,
        user: dict[str, Any],
        kind: str,
        title: str,
        description: str,
        expected_result: str,
        category_id: str,
        tags: list[str],
        budget_amount_minor: int,
        budget_max_minor: int,
        budget_mode: str,
        estimated_hours: int,
        max_responses: int,
        submit_now: bool = True,
    ) -> dict[str, Any]:
        await self._require_flag_off("kill_switch_freeze_publishing")
        if user.get("is_banned"):
            raise DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role", "Account restricted")
        is_minor, _ = await self._is_minor_allowed(user)
        if is_minor:
            raise DomainError(ErrorCode.AGE_POLICY_BLOCKED, 403, "err.age_policy_blocked", "Minors cannot publish employer requests")

        if budget_max_minor < budget_amount_minor:
            budget_max_minor = budget_amount_minor

        # Daily rate guard for 'new' requesters (Section 73.2)
        if user.get("trust_level") == "new":
            existing = await self.repo.list_requests(requester_id=user["telegram_id"], limit=20)
            if len(existing) >= 5:
                raise DomainError(ErrorCode.RATE_LIMITED, 429, "err.rate_limited", "New accounts have a daily/active request limit")

        full_text = f"{title} {description} {expected_result}"
        scan = scan_text_safety(full_text, context="request")
        search_text = normalize_search_tokens(f"{title} {description} {category_id} {' '.join(tags)}")

        status = "draft"
        if submit_now:
            if scan.blocked:
                status = "removed"
            elif user.get("trust_level") == "trusted" and scan.risk_score == 0:
                status = "published"
            else:
                status = "pending_moderation"

        req = await self.repo.create_request({
            "requester_id": user["telegram_id"],
            "kind": kind,
            "title": title.strip(),
            "description": description.strip(),
            "expected_result": expected_result.strip(),
            "category_id": category_id,
            "tags": [t.strip().lower() for t in tags[:8] if t.strip()],
            "budget_amount_minor": budget_amount_minor,
            "budget_max_minor": budget_max_minor,
            "currency": "UZS",
            "budget_mode": budget_mode,
            "estimated_hours": estimated_hours,
            "max_responses": max_responses,
            "status": status,
            "risk_score": scan.risk_score,
            "risk_reasons": scan.reasons_ru if user.get("language_code") != "uz" else scan.reasons_uz,
            "minor_safe": False,  # Always false until explicitly approved by moderator (Section 73.8)
            "allowed_age_bands": ["adult_18_plus"],
            "language": user.get("language_code", "ru"),
            "is_official": False,
            "moderation_note": "; ".join(scan.reasons_ru) if scan.blocked else "",
            "search_text": search_text,
        })

        if scan.blocked:
            await self.repo.create_report({
                "reporter_id": user["telegram_id"],
                "target_type": "request",
                "target_id": req["id"],
                "reason_code": ",".join(scan.triggers) or "auto_safety_block",
                "details": "Auto-blocked by safety pre-check on request submission",
                "severity": "high" if scan.risk_score < 80 else "critical",
            })
        elif status == "pending_moderation":
            await self.repo.enqueue_outbox("moderation.new_request", None, {"request_id": req["id"], "risk_score": scan.risk_score})

        return req

    async def list_feed(
        self,
        *,
        user: dict[str, Any],
        category_id: str | None = None,
        kind: str | None = None,
        search: str = "",
        limit: int = 20,
        offset: int = 0,
    ) -> list[dict[str, Any]]:
        flags = await self.repo.get_feature_flags()
        if not flags.get("requests_board", {}).get("enabled", True):
            return []

        is_minor, teen_ok = await self._is_minor_allowed(user)
        if is_minor and not teen_ok:
            return []

        rows = await self.repo.list_requests(
            statuses=["published"],
            category_id=category_id,
            kind=kind,
            minor_only=is_minor,
            search_query=search,
            limit=min(limit, 50),
            offset=max(offset, 0),
        )
        saved_ids = set(await self.repo.list_saved_request_ids(user["telegram_id"]))
        w_skills = {s.lower() for s in user.get("skills", [])}
        w_interests = {i.lower() for i in user.get("interests", [])}
        lang = user.get("language_code", "ru")

        enriched: list[dict[str, Any]] = []
        for r in rows:
            requester = await self.repo.get_user(r["requester_id"]) or {}
            trust = requester.get("trust_level", "new")
            exp = score_request_for_worker(
                worker_skills=w_skills,
                worker_interests=w_interests,
                worker_lang=lang,
                request_tags={t.lower() for t in r.get("tags", [])},
                request_category=r.get("category_id", ""),
                request_lang=r.get("language", "ru"),
                responses_count=r.get("responses_count", 0),
                max_responses=r.get("max_responses", 10),
                is_official=bool(r.get("is_official")),
                trust_level=trust,
            )
            r_out = {
                **r,
                "saved": r["id"] in saved_ids,
                "match_score": exp.score,
                "why_seen": exp.reasons_uz if lang.startswith("uz") else exp.reasons_ru,
                "fair_price": estimate_fair_price(r.get("category_id", "design"), int(r.get("estimated_hours", 2))),
                "employer_safety": {
                    "display_name": "JobFinder Official" if r.get("is_official") else requester.get("display_name", "Заказчик"),
                    "trust_level": trust,
                    "is_official": bool(r.get("is_official")),
                },
            }
            enriched.append(r_out)
        enriched.sort(key=lambda x: (x["match_score"], x["created_at"]), reverse=True)
        return enriched

    async def change_request_status(self, request_id: str, to_status: str, actor: dict[str, Any], reason: str = "") -> dict[str, Any]:
        req = await self.repo.get_request(request_id)
        if not req:
            raise DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found")
        actor_roles = set(actor.get("roles", []))
        if req["requester_id"] != actor["telegram_id"] and not actor_roles.intersection({"admin", "owner", "moderator_content", "moderator_safety"}):
            raise DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role")
        validate_transition("request", req["status"], to_status, actor_roles)
        updated = await self.repo.transition_request(request_id, to_status, actor["telegram_id"], actor.get("active_role", "employer"), reason)
        assert updated is not None
        return updated

    async def submit_response(
        self,
        *,
        request_id: str,
        worker: dict[str, Any],
        message: str,
        price_amount_minor: int,
        eta_days: int,
        portfolio_note: str = "",
    ) -> dict[str, Any]:
        await self._require_flag_off("kill_switch_freeze_responses")
        if worker.get("is_banned") or worker.get("study_pause"):
            raise DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role", "Account paused or restricted")

        req = await self.repo.get_request(request_id)
        if not req:
            raise DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found")
        if req["requester_id"] == worker["telegram_id"]:
            raise DomainError(ErrorCode.VALIDATION_ERROR, 400, "err.validation", "Cannot respond to your own request")
        if req["status"] not in {"published", "in_discussion"}:
            raise DomainError(ErrorCode.INVALID_TRANSITION, 409, "err.invalid_transition", "Request is not accepting responses")

        is_minor, teen_ok = await self._is_minor_allowed(worker)
        if is_minor:
            if not teen_ok or not req.get("minor_safe"):
                raise DomainError(ErrorCode.AGE_POLICY_BLOCKED, 403, "err.age_policy_blocked", "Request is not marked safe for minors")
            employer = await self.repo.get_user(req["requester_id"]) or {}
            if not req.get("is_official") and employer.get("trust_level") not in {"verified", "trusted"}:
                raise DomainError(ErrorCode.AGE_POLICY_BLOCKED, 403, "err.age_policy_blocked", "Employer must be verified for minor responses")

        active_count = await self.repo.count_active_responses_by_worker(worker["telegram_id"])
        if active_count >= 15:
            raise DomainError(ErrorCode.RATE_LIMITED, 429, "err.rate_limited", "Too many active responses")

        scan = scan_text_safety(f"{message} {portfolio_note}", context="offer")
        if scan.blocked:
            raise DomainError(ErrorCode.SAFETY_BLOCKED, 422, "err.safety_blocked", "; ".join(scan.reasons_ru))

        if portfolio_note.startswith("http"):
            ok, why = validate_safe_url(portfolio_note)
            if not ok:
                raise DomainError(ErrorCode.VALIDATION_ERROR, 400, "err.validation", why)

        quality = min(100, 40 + (20 if len(message.strip()) >= 40 else 0) + (20 if portfolio_note else 0) + (20 if worker.get("skills") else 0))
        resp = await self.repo.create_response({
            "request_id": request_id,
            "responder_id": worker["telegram_id"],
            "message": message.strip(),
            "price_amount_minor": max(0, price_amount_minor),
            "currency": req.get("currency", "UZS"),
            "eta_days": eta_days,
            "portfolio_note": portfolio_note.strip(),
            "quality_score": quality,
        })
        await self.repo.enqueue_outbox(
            "request.new_response",
            req["requester_id"],
            {"request_id": request_id, "title": req["title"], "response_id": resp["id"]},
        )
        return resp

    async def list_responses(self, request_id: str, actor: dict[str, Any]) -> list[dict[str, Any]]:
        req = await self.repo.get_request(request_id)
        if not req:
            raise DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found")
        roles = set(actor.get("roles", []))
        if req["requester_id"] != actor["telegram_id"] and not roles.intersection({"admin", "owner", "moderator_safety"}):
            raise DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role")
        rows = await self.repo.list_responses_for_request(request_id)
        out: list[dict[str, Any]] = []
        for r in rows:
            responder = await self.repo.get_user(r["responder_id"]) or {}
            # Privacy for minors: hide bio/location/age, show only display_name, skills, level (73.8)
            out.append({
                **r,
                "worker_card": {
                    "display_name": responder.get("display_name", "Исполнитель"),
                    "skills": responder.get("skills", []),
                    "level": responder.get("level", 1),
                    "trust_level": responder.get("trust_level", "new"),
                },
            })
        return out

    async def update_response_action(self, request_id: str, response_id: str, action: str, employer: dict[str, Any]) -> dict[str, Any]:
        req = await self.repo.get_request(request_id)
        resp = await self.repo.get_response(response_id)
        if not req or not resp or resp["request_id"] != request_id:
            raise DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found")
        if req["requester_id"] != employer["telegram_id"]:
            raise DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role")

        if action == "accept":
            deal, upd_resp = await self.repo.accept_response_atomic(request_id, response_id, employer["telegram_id"])
            await self.repo.enqueue_outbox("deal.created", deal["worker_id"], {"deal_id": deal["id"], "title": deal["title"]})
            return {"deal": deal, "response": upd_resp}

        target = {"shortlist": "shortlisted", "reject": "rejected"}.get(action)
        if not target:
            raise DomainError(ErrorCode.VALIDATION_ERROR, 400, "err.validation", "Unknown response action")
        validate_transition("response", resp["status"], target, set(employer.get("roles", [])))
        upd = await self.repo.update_response_status(response_id, target)
        assert upd is not None
        return {"response": upd}
