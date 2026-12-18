import { DomainError, ErrorCode } from "./errors.js";

interface TransitionRule {
  from: string;
  to: string;
  allowedRoles: Set<string>;
}

const STAFF = new Set(["admin", "owner"]);
const MODS = new Set(["moderator_content", "moderator_safety", "admin", "owner"]);
const SAFETY = new Set(["moderator_safety", "admin", "owner"]);

function r(from: string, to: string, roles: string[] | Set<string>): TransitionRule {
  return { from, to, allowedRoles: roles instanceof Set ? roles : new Set(roles) };
}

const REQUEST_TRANSITIONS: TransitionRule[] = [
  r("draft", "pending_moderation", ["employer", "admin", "owner"]),
  r("pending_moderation", "published", MODS),
  r("pending_moderation", "changes_requested", MODS),
  r("pending_moderation", "rejected", MODS),
  r("pending_moderation", "removed", SAFETY),
  r("changes_requested", "pending_moderation", ["employer", "admin", "owner"]),
  r("published", "in_discussion", ["employer", "system", "admin", "owner"]),
  r("published", "paused", ["employer", "moderator_safety", "admin", "owner"]),
  r("published", "closed", ["employer", "admin", "owner"]),
  r("published", "expired", ["system", "admin", "owner"]),
  r("published", "removed", SAFETY),
  r("paused", "published", ["employer", "admin", "owner"]),
  r("paused", "closed", ["employer", "admin", "owner"]),
  r("in_discussion", "converted_to_deal", ["employer", "system", "admin", "owner"]),
  r("in_discussion", "published", ["employer", "system", "admin", "owner"]),
  r("in_discussion", "closed", ["employer", "admin", "owner"]),
  r("in_discussion", "removed", SAFETY),
  r("converted_to_deal", "archived", ["employer", "system", "admin", "owner"]),
  r("closed", "archived", ["employer", "system", "admin", "owner"]),
  r("expired", "published", ["employer", "admin", "owner"]),
  r("expired", "archived", ["employer", "system", "admin", "owner"]),
  r("rejected", "archived", ["employer", "system", "admin", "owner"]),
];

const RESPONSE_TRANSITIONS: TransitionRule[] = [
  r("sent", "viewed", ["employer", "system", "admin", "owner"]),
  r("sent", "shortlisted", ["employer", "admin", "owner"]),
  r("sent", "rejected", ["employer", "admin", "owner"]),
  r("sent", "accepted", ["employer", "admin", "owner"]),
  r("sent", "withdrawn", ["worker", "admin", "owner"]),
  r("sent", "expired", ["system", "admin", "owner"]),
  r("viewed", "shortlisted", ["employer", "admin", "owner"]),
  r("viewed", "rejected", ["employer", "admin", "owner"]),
  r("viewed", "accepted", ["employer", "admin", "owner"]),
  r("viewed", "withdrawn", ["worker", "admin", "owner"]),
  r("shortlisted", "accepted", ["employer", "admin", "owner"]),
  r("shortlisted", "rejected", ["employer", "admin", "owner"]),
  r("shortlisted", "withdrawn", ["worker", "admin", "owner"]),
];

const DEAL_TRANSITIONS: TransitionRule[] = [
  r("created", "awaiting_confirmation", ["system", "employer", "admin", "owner"]),
  r("awaiting_confirmation", "active", ["worker", "system", "admin", "owner"]),
  r("awaiting_confirmation", "cancelled", ["worker", "employer", "admin", "owner"]),
  r("active", "submitted", ["worker", "admin", "owner"]),
  r("active", "paused", ["worker", "employer", "moderator_safety", "admin", "owner"]),
  r("active", "disputed", ["worker", "employer", "admin", "owner"]),
  r("active", "cancelled", ["employer", "moderator_safety", "admin", "owner"]),
  r("paused", "active", ["worker", "employer", "moderator_safety", "admin", "owner"]),
  r("paused", "disputed", ["worker", "employer", "admin", "owner"]),
  r("paused", "cancelled", SAFETY),
  r("submitted", "revision_requested", ["employer", "admin", "owner"]),
  r("submitted", "accepted", ["employer", "admin", "owner"]),
  r("submitted", "disputed", ["worker", "employer", "admin", "owner"]),
  r("revision_requested", "active", ["worker", "system", "admin", "owner"]),
  r("revision_requested", "submitted", ["worker", "admin", "owner"]),
  r("revision_requested", "disputed", ["worker", "employer", "admin", "owner"]),
  r("accepted", "completed", ["employer", "system", "admin", "owner"]),
  r("disputed", "resolved", SAFETY),
  r("resolved", "completed", SAFETY),
  r("resolved", "cancelled", SAFETY),
];

const REPORT_TRANSITIONS: TransitionRule[] = [
  r("open", "reviewing", ["moderator_safety", "moderator_content", "support", "admin", "owner"]),
  r("open", "escalated", ["system", "moderator_safety", "moderator_content", "support", "admin", "owner"]),
  r("reviewing", "waiting_for_user", SAFETY),
  r("reviewing", "escalated", SAFETY),
  r("reviewing", "resolved", SAFETY),
  r("reviewing", "rejected", SAFETY),
  r("waiting_for_user", "reviewing", SAFETY),
  r("waiting_for_user", "resolved", SAFETY),
  r("escalated", "resolved", new Set([...STAFF, "moderator_safety"])),
  r("escalated", "rejected", new Set([...STAFF, "moderator_safety"])),
];

function indexRules(rules: TransitionRule[]): Map<string, Set<string>> {
  const m = new Map<string, Set<string>>();
  for (const rule of rules) {
    m.set(`${rule.from}->${rule.to}`, rule.allowedRoles);
  }
  return m;
}

const TABLES: Record<string, Map<string, Set<string>>> = {
  request: indexRules(REQUEST_TRANSITIONS),
  response: indexRules(RESPONSE_TRANSITIONS),
  deal: indexRules(DEAL_TRANSITIONS),
  report: indexRules(REPORT_TRANSITIONS),
};

export function validateTransition(machine: string, fromState: string, toState: string, actorRoles: Set<string>): void {
  const table = TABLES[machine];
  if (!table) {
    throw new DomainError(ErrorCode.INTERNAL_ERROR, 500, "err.internal", `Unknown machine ${machine}`);
  }
  const allowed = table.get(`${fromState}->${toState}`);
  if (!allowed) {
    throw new DomainError(
      ErrorCode.INVALID_TRANSITION,
      409,
      "err.invalid_transition",
      `${machine}: ${fromState} -> ${toState} is not allowed`,
    );
  }
  let hasRole = false;
  for (const role of actorRoles) {
    if (allowed.has(role)) {
      hasRole = true;
      break;
    }
  }
  if (!hasRole) {
    throw new DomainError(
      ErrorCode.FORBIDDEN_ROLE,
      403,
      "err.forbidden_role",
      `${machine}: roles ${Array.from(actorRoles).sort().join(",")} cannot perform ${fromState} -> ${toState}`,
    );
  }
}
