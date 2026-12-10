from __future__ import annotations

import secrets
from typing import Any

from fastapi import APIRouter, Cookie, Depends, Header, Request, Response
from fastapi.responses import JSONResponse

from app.api.schemas import (
    AdminTelegramAuthIn,
    AdminTotpVerifyIn,
    FlagUpdateIn,
    JurisdictionPatchIn,
    ModerateRequestIn,
    OfficialRequestIn,
    UnmaskIn,
    UserAdminUpdateIn,
)
from app.domain.errors import DomainError, ErrorCode
from app.domain.rbac import Permission, require_permission
from app.domain.safety import scan_text_safety
from app.security import (
    InitDataError,
    generate_totp_secret,
    sign_admin_session,
    totp_provisioning_uri,
    verify_admin_session,
    verify_init_data,
    verify_totp_code,
)
from app.services.admin_service import mask_user_pii

router = APIRouter(prefix="/admin/v1")

_STAFF_ROLES = {"owner", "admin", "moderator_content", "moderator_safety", "support", "analyst", "translator", "legal_viewer"}


async def require_admin_session(
    request: Request,
    jf_admin_session: str | None = Cookie(default=None),
    x_csrf_token: str | None = Header(default=None),
) -> dict[str, Any]:
    settings = request.app.state.settings
    sess = verify_admin_session(jf_admin_session or "", settings.session_secret)
    if not sess or not sess.get("totp_ok"):
        raise DomainError(ErrorCode.UNAUTHORIZED, 401, "err.unauthorized", "Admin 2FA session required")
    if (
        request.method not in {"GET", "HEAD", "OPTIONS"}
        and (not x_csrf_token or not secrets.compare_digest(x_csrf_token, sess.get("csrf", "")))
    ):
        raise DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role", "Invalid CSRF token")
    user = await request.app.state.repo.get_user(int(sess["uid"]))
    if not user or not set(user.get("roles", [])).intersection(_STAFF_ROLES):
        raise DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role")
    return user


@router.post("/auth/telegram")
async def admin_auth_telegram(body: AdminTelegramAuthIn, request: Request) -> JSONResponse:
    settings = request.app.state.settings
    try:
        info = verify_init_data(body.init_data, settings.bot_token, settings.initdata_max_age)
    except InitDataError:
        raise DomainError(ErrorCode.UNAUTHORIZED, 401, "err.unauthorized") from None

    uid = int(info["user"]["id"])
    repo = request.app.state.repo
    user = await repo.touch_user(uid, info["user"].get("language_code"), info["user"].get("first_name"))
    if not set(user.get("roles", [])).intersection(_STAFF_ROLES):
        raise DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role", "Not an authorized staff member")

    totp_rec = await repo.get_admin_totp(uid)
    provisioning_uri = ""
    if not totp_rec:
        secret = settings.admin_totp_bootstrap_secret or generate_totp_secret()
        await repo.save_admin_totp(uid, secret, enabled=False)
        provisioning_uri = totp_provisioning_uri(secret, f"tg-{uid}", settings.admin_totp_issuer)
        totp_enabled = False
    else:
        totp_enabled = bool(totp_rec.get("enabled"))
        if not totp_enabled:
            provisioning_uri = totp_provisioning_uri(totp_rec["secret_b32"], f"tg-{uid}", settings.admin_totp_issuer)

    pre_token = sign_admin_session({"uid": uid, "totp_ok": False}, settings.session_secret, ttl_seconds=300)
    resp = JSONResponse({
        "totp_enrolled": totp_enabled,
        "provisioning_uri": provisioning_uri,
        "manual_secret": (totp_rec["secret_b32"] if totp_rec else secret) if not totp_enabled else "",
    })
    resp.set_cookie(
        "jf_admin_pre", pre_token, httponly=True, samesite="strict",
        secure=(settings.environment == "production"), max_age=300,
    )
    return resp


@router.post("/auth/verify-2fa")
async def admin_verify_2fa(
    body: AdminTotpVerifyIn,
    request: Request,
    jf_admin_pre: str | None = Cookie(default=None),
) -> JSONResponse:
    settings = request.app.state.settings
    guard = request.app.state.guard
    pre = verify_admin_session(jf_admin_pre or "", settings.session_secret)
    if not pre:
        raise DomainError(ErrorCode.UNAUTHORIZED, 401, "err.unauthorized", "Start Telegram auth first")
    uid = int(pre["uid"])
    if not await guard.allow_rate("admin_2fa", uid, limit=6, window=300):
        raise DomainError(ErrorCode.RATE_LIMITED, 429, "err.rate_limited")

    repo = request.app.state.repo
    totp_rec = await repo.get_admin_totp(uid)
    if not totp_rec or not verify_totp_code(totp_rec["secret_b32"], body.code):
        raise DomainError(ErrorCode.TWO_FA_REQUIRED, 401, "err.two_fa_required", "Invalid 2FA code")

    if not totp_rec.get("enabled"):
        await repo.save_admin_totp(uid, totp_rec["secret_b32"], enabled=True)

    csrf = secrets.token_urlsafe(24)
    sess_token = sign_admin_session({"uid": uid, "totp_ok": True, "csrf": csrf}, settings.session_secret, ttl_seconds=1800)
    await repo.append_audit_log(uid, "admin", "admin.login_2fa", "session", str(uid), "2FA verified")
    resp = JSONResponse({"ok": True, "csrf_token": csrf})
    resp.delete_cookie("jf_admin_pre")
    resp.set_cookie(
        "jf_admin_session", sess_token, httponly=True, samesite="strict",
        secure=(settings.environment == "production"), max_age=1800,
    )
    return resp


@router.post("/auth/logout")
async def admin_logout(response: Response) -> dict[str, bool]:
    response.delete_cookie("jf_admin_session")
    return {"ok": True}


@router.get("/me")
async def admin_me(actor: dict[str, Any] = Depends(require_admin_session)) -> dict[str, Any]:
    return {"admin": mask_user_pii(actor)}


@router.get("/analytics")
async def admin_analytics(request: Request, actor: dict[str, Any] = Depends(require_admin_session)) -> dict[str, Any]:
    require_permission(set(actor.get("roles", [])), Permission.ANALYTICS_READ)
    return {"summary": await request.app.state.repo.get_analytics_summary()}


@router.get("/requests/queue")
async def admin_queue(request: Request, actor: dict[str, Any] = Depends(require_admin_session)) -> dict[str, Any]:
    return {"items": await request.app.state.admin_svc.get_moderation_queue(actor)}


@router.post("/requests/{request_id}/moderate")
async def admin_moderate_request(
    request_id: str,
    body: ModerateRequestIn,
    request: Request,
    actor: dict[str, Any] = Depends(require_admin_session),
) -> dict[str, Any]:
    req = await request.app.state.admin_svc.moderate_request(
        request_id=request_id, action=body.action, actor=actor, reason=body.reason, minor_safe=body.minor_safe
    )
    return {"request": req}


@router.post("/requests/official")
async def admin_create_official(
    body: OfficialRequestIn,
    request: Request,
    actor: dict[str, Any] = Depends(require_admin_session),
) -> dict[str, Any]:
    req = await request.app.state.admin_svc.create_official_request(actor=actor, **body.model_dump())
    return {"request": req}


@router.get("/reports")
async def admin_reports(request: Request, actor: dict[str, Any] = Depends(require_admin_session)) -> dict[str, Any]:
    require_permission(set(actor.get("roles", [])), Permission.SAFETY_VIEW)
    return {"items": await request.app.state.repo.list_reports()}


@router.post("/reports/{report_id}/resolve")
async def admin_resolve_report(
    report_id: str, request: Request, actor: dict[str, Any] = Depends(require_admin_session)
) -> dict[str, Any]:
    require_permission(set(actor.get("roles", [])), Permission.SAFETY_RESOLVE)
    rep = await request.app.state.repo.update_report(report_id, {"status": "resolved", "assigned_to": actor["telegram_id"]})
    await request.app.state.repo.append_audit_log(actor["telegram_id"], "admin", "report.resolve", "report", report_id)
    return {"report": rep}


@router.get("/users")
async def admin_list_users(request: Request, actor: dict[str, Any] = Depends(require_admin_session)) -> dict[str, Any]:
    require_permission(set(actor.get("roles", [])), Permission.USERS_VIEW_MASKED)
    users = await request.app.state.repo.list_users(limit=100)
    return {"items": [mask_user_pii(u) for u in users]}


@router.post("/users/{target_id}/update")
async def admin_update_user(
    target_id: int, body: UserAdminUpdateIn, request: Request, actor: dict[str, Any] = Depends(require_admin_session)
) -> dict[str, Any]:
    u = await request.app.state.admin_svc.set_user_trust_or_ban(
        actor, target_id, trust_level=body.trust_level, is_banned=body.is_banned, reason=body.reason
    )
    return {"user": u}


@router.post("/users/{target_id}/unmask")
async def admin_unmask_user(
    target_id: int, body: UnmaskIn, request: Request, actor: dict[str, Any] = Depends(require_admin_session)
) -> dict[str, Any]:
    return {"user": await request.app.state.admin_svc.break_glass_unmask(actor, target_id, body.reason)}


@router.get("/flags")
async def admin_list_flags(request: Request, actor: dict[str, Any] = Depends(require_admin_session)) -> dict[str, Any]:
    require_permission(set(actor.get("roles", [])), Permission.FLAGS_MANAGE)
    return {"flags": await request.app.state.repo.get_feature_flags()}


@router.post("/flags/{key}")
async def admin_toggle_flag(
    key: str, body: FlagUpdateIn, request: Request, actor: dict[str, Any] = Depends(require_admin_session)
) -> dict[str, Any]:
    flag = await request.app.state.admin_svc.toggle_flag(actor, key, body.enabled, body.reason)
    return {"flag": flag}


@router.get("/jurisdictions/{code}")
async def admin_get_jurisdiction(
    code: str, request: Request, actor: dict[str, Any] = Depends(require_admin_session)
) -> dict[str, Any]:
    require_permission(set(actor.get("roles", [])), Permission.JURISDICTION_EDIT)
    return {"jurisdiction": await request.app.state.repo.get_jurisdiction(code)}


@router.patch("/jurisdictions/{code}")
async def admin_patch_jurisdiction(
    code: str, body: JurisdictionPatchIn, request: Request, actor: dict[str, Any] = Depends(require_admin_session)
) -> dict[str, Any]:
    roles = set(actor.get("roles", []))
    require_permission(roles, Permission.JURISDICTION_EDIT)
    if body.legal_review_status == "approved":
        require_permission(roles, Permission.JURISDICTION_APPROVE)
    patch = body.model_dump(exclude_none=True)
    jur = await request.app.state.repo.update_jurisdiction(code, patch)
    await request.app.state.repo.append_audit_log(actor["telegram_id"], "admin", "jurisdiction.update", "jurisdiction", code, diff_json=patch)
    return {"jurisdiction": jur}


@router.get("/audit-logs")
async def admin_audit_logs(request: Request, actor: dict[str, Any] = Depends(require_admin_session)) -> dict[str, Any]:
    require_permission(set(actor.get("roles", [])), Permission.AUDIT_READ)
    return {"items": await request.app.state.repo.list_audit_logs(limit=100)}


@router.post("/safety/dry-run")
async def admin_safety_dry_run(
    body: dict[str, str], actor: dict[str, Any] = Depends(require_admin_session)
) -> dict[str, Any]:
    require_permission(set(actor.get("roles", [])), Permission.SAFETY_VIEW)
    scan = scan_text_safety(body.get("text", ""), context="request")
    return {"risk_score": scan.risk_score, "risk_level": scan.risk_level, "triggers": scan.triggers, "blocked": scan.blocked}
