from __future__ import annotations

import secrets
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from fastapi.responses import JSONResponse

from app.api.schemas import (
    DealMessageIn,
    DealRevisionIn,
    DealSubmitIn,
    GuardianConfirmIn,
    GuardianPauseIn,
    OfferScanIn,
    ProfileUpdateIn,
    ReportIn,
    RequestCreateIn,
    ResponseCreateIn,
    ReviewIn,
    SubscriptionIn,
    SupportTicketIn,
)
from app.domain.errors import DomainError, ErrorCode
from app.domain.matching import estimate_fair_price
from app.domain.safety import scan_text_safety
from app.security import InitDataError, hash_invite_code, verify_init_data
from app.services.platform import ACADEMY_LESSONS, QUESTS_CATALOG, compute_earn_path

router = APIRouter()


async def get_current_user(
    request: Request,
    authorization: str | None = Header(default=None),
) -> dict[str, Any]:
    if not authorization or not authorization.startswith("tma "):
        raise HTTPException(status_code=401, detail="Unauthorized")
    settings = request.app.state.settings
    try:
        info = verify_init_data(authorization[4:], settings.bot_token, settings.initdata_max_age)
    except InitDataError:
        raise HTTPException(status_code=401, detail="Invalid Telegram initData") from None

    tg_user = info["user"]
    uid = int(tg_user["id"])
    guard = request.app.state.guard
    if not await guard.allow_rate("api", uid, limit=60, window=60):
        raise DomainError(ErrorCode.RATE_LIMITED, 429, "err.rate_limited")

    repo = request.app.state.repo
    user = await repo.touch_user(uid, tg_user.get("language_code"), tg_user.get("first_name"))
    if user.get("is_banned"):
        raise DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role", "Account banned")
    return user


async def _check_idempotency(request: Request, user_id: int, key: str | None) -> JSONResponse | None:
    if not key:
        return None
    cached = await request.app.state.repo.get_idempotency(key, user_id)
    if cached:
        return JSONResponse(status_code=int(cached["response_code"]), content=cached["response_body"])
    return None


@router.get("/api/me")
async def legacy_me(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {
        "id": user["telegram_id"],
        "first_name": user.get("display_name"),
        "language_code": user.get("language_code"),
    }


@router.get("/api/v1/bootstrap")
async def bootstrap(request: Request, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    repo = request.app.state.repo
    flags = await repo.get_feature_flags()
    categories = await repo.list_categories()
    tags = await repo.list_tags()
    quests_done = await repo.get_completed_quests(user["telegram_id"])
    deals = await repo.list_deals_for_user(user["telegram_id"])
    reviews = await repo.list_reviews_for_user(user["telegram_id"])
    earn_path = compute_earn_path(user, quests_done, deals, reviews)
    return {
        "user": user,
        "feature_flags": {k: bool(v.get("enabled")) for k, v in flags.items()},
        "categories": categories,
        "tags": tags,
        "quests": QUESTS_CATALOG,
        "quests_done": quests_done,
        "academy": ACADEMY_LESSONS,
        "earn_path": earn_path,
        "saved_request_ids": await repo.list_saved_request_ids(user["telegram_id"]),
    }


@router.patch("/api/v1/profile")
async def update_profile(
    body: ProfileUpdateIn,
    request: Request,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    patch = body.model_dump(exclude_none=True)
    if "skills" in patch:
        patch["skills"] = [s.strip().lower() for s in patch["skills"] if s.strip()]
    if "interests" in patch:
        patch["interests"] = [i.strip().lower() for i in patch["interests"] if i.strip()]
    updated = await request.app.state.repo.update_user(user["telegram_id"], patch)
    return {"user": updated}


@router.post("/api/v1/quests/{quest_id}/complete")
async def complete_quest(
    quest_id: str,
    request: Request,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    quest = next((q for q in QUESTS_CATALOG if q["id"] == quest_id), None)
    if not quest:
        raise DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found")
    done = await request.app.state.repo.complete_quest(user["telegram_id"], quest_id, int(quest["xp"]))
    updated = await request.app.state.repo.get_user(user["telegram_id"])
    return {"quests_done": done, "user": updated}


@router.post("/api/v1/offer-scanner")
async def offer_scanner(
    body: OfferScanIn,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    res = scan_text_safety(body.text, context="offer")
    lang = user.get("language_code", "ru")
    return {
        "risk_score": res.risk_score,
        "risk_level": res.risk_level,
        "triggers": res.triggers,
        "reasons": res.reasons_uz if lang.startswith("uz") else res.reasons_ru,
        "safe_advice": (
            "Hech qachon oldindan toʻlov qilmang va muloqotni platformadan tashqariga olib chiqmang."
            if lang.startswith("uz")
            else "Никогда не вноси предоплату, не давай удалённый доступ и общайся только внутри JobFinder."
        ),
    }


@router.get("/api/v1/fair-price")
async def fair_price(
    category_id: str = Query(default="design"),
    hours: int = Query(default=3, ge=1, le=200),
) -> dict[str, Any]:
    return estimate_fair_price(category_id, hours)


@router.get("/api/v1/requests")
async def list_requests(
    request: Request,
    category_id: str | None = Query(default=None),
    kind: str | None = Query(default=None),
    q: str = Query(default="", max_length=120),
    mine: bool = Query(default=False),
    limit: int = Query(default=20, ge=1, le=50),
    offset: int = Query(default=0, ge=0),
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    if mine:
        rows = await request.app.state.repo.list_requests(requester_id=user["telegram_id"], limit=limit, offset=offset)
        return {"items": rows}
    items = await request.app.state.requests_svc.list_feed(
        user=user, category_id=category_id, kind=kind, search=q, limit=limit, offset=offset
    )
    return {"items": items}


@router.post("/api/v1/requests")
async def create_request(
    body: RequestCreateIn,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: dict[str, Any] = Depends(get_current_user),
) -> JSONResponse:
    cached = await _check_idempotency(request, user["telegram_id"], idempotency_key)
    if cached:
        return cached
    req = await request.app.state.requests_svc.create_request(user=user, **body.model_dump())
    payload = {"request": req}
    if idempotency_key:
        await request.app.state.repo.save_idempotency(idempotency_key, user["telegram_id"], 201, payload)
    return JSONResponse(status_code=201, content=payload)


@router.get("/api/v1/requests/{request_id}")
async def get_request(
    request_id: str,
    request: Request,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    req = await request.app.state.repo.get_request(request_id)
    if not req:
        raise DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found")
    if (
        req["status"] not in {"published", "in_discussion", "converted_to_deal", "closed", "expired"}
        and req["requester_id"] != user["telegram_id"]
        and not set(user.get("roles", [])).intersection({"admin", "owner", "moderator_content", "moderator_safety"})
    ):
        raise DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role")
    return {"request": req}


@router.post("/api/v1/requests/{request_id}/save")
async def toggle_save_request(
    request_id: str,
    request: Request,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    saved = await request.app.state.repo.toggle_saved_request(user["telegram_id"], request_id)
    return {"saved": saved}


@router.post("/api/v1/requests/{request_id}/pause")
async def pause_request(request_id: str, request: Request, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"request": await request.app.state.requests_svc.change_request_status(request_id, "paused", user)}


@router.post("/api/v1/requests/{request_id}/close")
async def close_request(request_id: str, request: Request, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"request": await request.app.state.requests_svc.change_request_status(request_id, "closed", user)}


@router.post("/api/v1/requests/{request_id}/responses")
async def submit_response(
    request_id: str,
    body: ResponseCreateIn,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: dict[str, Any] = Depends(get_current_user),
) -> JSONResponse:
    cached = await _check_idempotency(request, user["telegram_id"], idempotency_key)
    if cached:
        return cached
    resp = await request.app.state.requests_svc.submit_response(
        request_id=request_id,
        worker=user,
        message=body.message,
        price_amount_minor=body.price_amount_minor,
        eta_days=body.eta_days,
        portfolio_note=body.portfolio_note,
    )
    payload = {"response": resp}
    if idempotency_key:
        await request.app.state.repo.save_idempotency(idempotency_key, user["telegram_id"], 201, payload)
    return JSONResponse(status_code=201, content=payload)


@router.get("/api/v1/requests/{request_id}/responses")
async def list_responses(
    request_id: str,
    request: Request,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    items = await request.app.state.requests_svc.list_responses(request_id, user)
    return {"items": items}


@router.post("/api/v1/requests/{request_id}/responses/{response_id}/{action}")
async def response_action(
    request_id: str,
    response_id: str,
    action: str,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: dict[str, Any] = Depends(get_current_user),
) -> JSONResponse:
    cached = await _check_idempotency(request, user["telegram_id"], idempotency_key)
    if cached:
        return cached
    res = await request.app.state.requests_svc.update_response_action(request_id, response_id, action, user)
    if idempotency_key:
        await request.app.state.repo.save_idempotency(idempotency_key, user["telegram_id"], 200, res)
    return JSONResponse(status_code=200, content=res)


@router.post("/api/v1/requests/{request_id}/report")
async def report_request(
    request_id: str,
    body: ReportIn,
    request: Request,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    rep = await request.app.state.repo.create_report({
        "reporter_id": user["telegram_id"],
        "target_type": "request",
        "target_id": request_id,
        "reason_code": body.reason_code,
        "details": body.details,
        "severity": "high",
    })
    return {"report": rep}


@router.put("/api/v1/request-subscriptions")
async def upsert_sub(
    body: SubscriptionIn,
    request: Request,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    sub = await request.app.state.repo.upsert_subscription(
        user["telegram_id"], body.tags, body.categories, body.digest_mode
    )
    return {"subscription": sub}


@router.get("/api/v1/deals")
async def list_deals(request: Request, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"items": await request.app.state.repo.list_deals_for_user(user["telegram_id"])}


@router.get("/api/v1/deals/{deal_id}")
async def get_deal(deal_id: str, request: Request, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    deal = await request.app.state.deals_svc.get_deal_checked(deal_id, user)
    msgs = await request.app.state.repo.list_deal_messages(deal_id)
    return {"deal": deal, "messages": msgs}


@router.post("/api/v1/deals/{deal_id}/submit")
async def submit_deal(
    deal_id: str, body: DealSubmitIn, request: Request, user: dict[str, Any] = Depends(get_current_user)
) -> dict[str, Any]:
    return {"deal": await request.app.state.deals_svc.submit_work(deal_id, user, body.note, body.link_url)}


@router.post("/api/v1/deals/{deal_id}/revision")
async def revision_deal(
    deal_id: str, body: DealRevisionIn, request: Request, user: dict[str, Any] = Depends(get_current_user)
) -> dict[str, Any]:
    return {"deal": await request.app.state.deals_svc.request_revision(deal_id, user, body.reason)}


@router.post("/api/v1/deals/{deal_id}/complete")
async def complete_deal(deal_id: str, request: Request, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"deal": await request.app.state.deals_svc.complete_deal(deal_id, user)}


@router.post("/api/v1/deals/{deal_id}/messages")
async def post_deal_message(
    deal_id: str, body: DealMessageIn, request: Request, user: dict[str, Any] = Depends(get_current_user)
) -> dict[str, Any]:
    return {"message": await request.app.state.deals_svc.send_message(deal_id, user, body.body)}


@router.post("/api/v1/deals/{deal_id}/uncomfortable")
async def uncomfortable_panic(deal_id: str, request: Request, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return await request.app.state.deals_svc.trigger_uncomfortable(deal_id, user)


@router.post("/api/v1/deals/{deal_id}/review")
async def post_review(
    deal_id: str, body: ReviewIn, request: Request, user: dict[str, Any] = Depends(get_current_user)
) -> dict[str, Any]:
    return {"review": await request.app.state.deals_svc.submit_review(deal_id, user, body.rating, body.comment)}


@router.post("/api/v1/guardian/invite")
async def create_guardian_invite(request: Request, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    raw_code = secrets.token_urlsafe(6).upper()[:8]
    code_hash = hash_invite_code(raw_code, request.app.state.settings.session_secret)
    await request.app.state.repo.create_guardian_link(user["telegram_id"], code_hash)
    return {"invite_code": raw_code}


@router.post("/api/v1/guardian/confirm")
async def confirm_guardian(
    body: GuardianConfirmIn, request: Request, user: dict[str, Any] = Depends(get_current_user)
) -> dict[str, Any]:
    guard = request.app.state.guard
    if not await guard.allow_rate("guardian_confirm", user["telegram_id"], limit=5, window=600):
        raise DomainError(ErrorCode.RATE_LIMITED, 429, "err.rate_limited")
    code_hash = hash_invite_code(body.code.strip().upper(), request.app.state.settings.session_secret)
    link = await request.app.state.repo.confirm_guardian_link(code_hash, user["telegram_id"])
    if not link:
        raise DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found", "Invite code invalid or already used")
    return {"link": link}


@router.get("/api/v1/guardian/overview")
async def guardian_overview(request: Request, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    links = await request.app.state.repo.get_guardian_links_for_user(user["telegram_id"])
    summaries: list[dict[str, Any]] = []
    for link in links:
        if link.get("guardian_id") == user["telegram_id"] and link.get("status") == "active":
            minor_id = link["minor_id"]
            deals = await request.app.state.repo.list_deals_for_user(minor_id)
            summaries.append({
                "minor_id": minor_id,
                "paused_by_guard": link.get("paused_by_guard", False),
                "active_deals_count": sum(1 for d in deals if d["status"] in {"active", "submitted"}),
                "safety_frozen_count": sum(1 for d in deals if d.get("safety_frozen")),
            })
    return {"links": links, "dependents": summaries}


@router.post("/api/v1/guardian/pause")
async def guardian_pause(
    body: GuardianPauseIn, request: Request, user: dict[str, Any] = Depends(get_current_user)
) -> dict[str, Any]:
    link = await request.app.state.repo.set_guardian_pause(body.minor_id, user["telegram_id"], body.paused)
    if not link:
        raise DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role")
    await request.app.state.repo.update_user(body.minor_id, {"study_pause": body.paused})
    return {"link": link}


@router.post("/api/v1/support")
async def create_support(
    body: SupportTicketIn, request: Request, user: dict[str, Any] = Depends(get_current_user)
) -> dict[str, Any]:
    t = await request.app.state.repo.create_support_ticket({
        "user_id": user["telegram_id"],
        "category": body.category,
        "message": body.message.strip(),
    })
    return {"ticket": t}


@router.get("/api/v1/support")
async def list_my_support(request: Request, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"items": await request.app.state.repo.list_support_tickets(user["telegram_id"])}


@router.get("/api/v1/me/export")
async def export_my_data(request: Request, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return await request.app.state.repo.export_user_data(user["telegram_id"])


@router.post("/api/v1/me/delete")
async def delete_my_data(request: Request, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    ok = await request.app.state.repo.anonymize_user(user["telegram_id"])
    return {"anonymized": ok}
