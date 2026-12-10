from __future__ import annotations

from enum import StrEnum

from .errors import DomainError, ErrorCode


class Permission(StrEnum):
    REQUESTS_CREATE = "requests.create"
    REQUESTS_MODERATE = "requests.moderate"
    REQUESTS_OFFICIAL = "requests.official"
    SAFETY_VIEW = "safety.view"
    SAFETY_RESOLVE = "safety.resolve"
    USERS_VIEW_MASKED = "users.view_masked"
    USERS_UNMASK_PII = "users.unmask_pii"
    USERS_BAN_PERM = "users.ban_perm"
    FLAGS_MANAGE = "flags.manage"
    KILL_SWITCH = "flags.kill_switch"
    JURISDICTION_EDIT = "jurisdiction.edit"
    JURISDICTION_APPROVE = "jurisdiction.approve"
    ANALYTICS_READ = "analytics.read"
    AUDIT_READ = "audit.read"
    LOCALE_EDIT = "locale.edit"
    SUPPORT_HANDLE = "support.handle"


ROLE_PERMISSIONS: dict[str, frozenset[Permission]] = {
    "worker": frozenset(),
    "employer": frozenset({Permission.REQUESTS_CREATE}),
    "guardian": frozenset(),
    "moderator_content": frozenset({Permission.REQUESTS_MODERATE, Permission.USERS_VIEW_MASKED}),
    "moderator_safety": frozenset({
        Permission.REQUESTS_MODERATE,
        Permission.SAFETY_VIEW,
        Permission.SAFETY_RESOLVE,
        Permission.USERS_VIEW_MASKED,
    }),
    "support": frozenset({Permission.SUPPORT_HANDLE, Permission.USERS_VIEW_MASKED}),
    "analyst": frozenset({Permission.ANALYTICS_READ}),
    "translator": frozenset({Permission.LOCALE_EDIT}),
    "legal_viewer": frozenset({Permission.JURISDICTION_EDIT}),
    "admin": frozenset({
        Permission.REQUESTS_CREATE,
        Permission.REQUESTS_MODERATE,
        Permission.REQUESTS_OFFICIAL,
        Permission.SAFETY_VIEW,
        Permission.SAFETY_RESOLVE,
        Permission.USERS_VIEW_MASKED,
        Permission.FLAGS_MANAGE,
        Permission.ANALYTICS_READ,
        Permission.AUDIT_READ,
        Permission.LOCALE_EDIT,
        Permission.SUPPORT_HANDLE,
    }),
    "owner": frozenset(Permission),
}


def has_permission(roles: set[str], perm: Permission) -> bool:
    return any(perm in ROLE_PERMISSIONS.get(role, frozenset()) for role in roles)


def require_permission(roles: set[str], perm: Permission) -> None:
    if not has_permission(roles, perm):
        raise DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role", f"Missing permission {perm.value}")
