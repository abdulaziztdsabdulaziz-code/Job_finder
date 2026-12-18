import { DomainError, ErrorCode } from "./errors.js";

export enum Permission {
  REQUESTS_CREATE = "requests.create",
  REQUESTS_MODERATE = "requests.moderate",
  REQUESTS_OFFICIAL = "requests.official",
  SAFETY_VIEW = "safety.view",
  SAFETY_RESOLVE = "safety.resolve",
  USERS_VIEW_MASKED = "users.view_masked",
  USERS_UNMASK_PII = "users.unmask_pii",
  USERS_BAN_PERM = "users.ban_perm",
  FLAGS_MANAGE = "flags.manage",
  KILL_SWITCH = "flags.kill_switch",
  JURISDICTION_EDIT = "jurisdiction.edit",
  JURISDICTION_APPROVE = "jurisdiction.approve",
  ANALYTICS_READ = "analytics.read",
  AUDIT_READ = "audit.read",
  LOCALE_EDIT = "locale.edit",
  SUPPORT_HANDLE = "support.handle",
}

const ALL_PERMISSIONS = new Set<Permission>(Object.values(Permission));

export const ROLE_PERMISSIONS: Record<string, Set<Permission>> = {
  worker: new Set(),
  employer: new Set([Permission.REQUESTS_CREATE]),
  guardian: new Set(),
  moderator_content: new Set([Permission.REQUESTS_MODERATE, Permission.USERS_VIEW_MASKED]),
  moderator_safety: new Set([
    Permission.REQUESTS_MODERATE,
    Permission.SAFETY_VIEW,
    Permission.SAFETY_RESOLVE,
    Permission.USERS_VIEW_MASKED,
  ]),
  support: new Set([Permission.SUPPORT_HANDLE, Permission.USERS_VIEW_MASKED]),
  analyst: new Set([Permission.ANALYTICS_READ]),
  translator: new Set([Permission.LOCALE_EDIT]),
  legal_viewer: new Set([Permission.JURISDICTION_EDIT]),
  admin: new Set([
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
  ]),
  owner: ALL_PERMISSIONS,
};

export function hasPermission(roles: Set<string>, perm: Permission): boolean {
  for (const role of roles) {
    if (ROLE_PERMISSIONS[role]?.has(perm)) return true;
  }
  return false;
}

export function requirePermission(roles: Set<string>, perm: Permission): void {
  if (!hasPermission(roles, perm)) {
    throw new DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role", `Missing permission ${perm}`);
  }
}
