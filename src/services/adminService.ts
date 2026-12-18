import { DomainError, ErrorCode } from "../domain/errors.js";
import { Permission, requirePermission } from "../domain/rbac.js";
import { validateTransition } from "../domain/stateMachines.js";
import { normalizeSearchTokens } from "../domain/translit.js";
import type { InMemoryRepo, UserRecord } from "../repositories/memory.js";

export function maskUserPii(user: UserRecord) {
  const tid = String(user.telegram_id || "");
  const maskedId = tid.length > 4 ? `***${tid.slice(-4)}` : "***";
  return {
    telegram_id: user.telegram_id,
    masked_id: maskedId,
    display_name: user.display_name || "User",
    roles: user.roles || [],
    age_band: user.age_band,
    trust_level: user.trust_level,
    risk_score: user.risk_score || 0,
    is_banned: user.is_banned || false,
    language_code: user.language_code || "ru",
    pii_masked: true,
  };
}

export class AdminService {
  constructor(private readonly repo: InMemoryRepo) {}

  async getModerationQueue(actor: UserRecord) {
    requirePermission(new Set(actor.roles || []), Permission.REQUESTS_MODERATE);
    return this.repo.listRequests({ statuses: ["pending_moderation", "changes_requested"], limit: 100 });
  }

  async moderateRequest(params: {
    requestId: string;
    action: string;
    actor: UserRecord;
    reason?: string;
    minorSafe?: boolean;
  }) {
    const roles = new Set(params.actor.roles || []);
    requirePermission(roles, Permission.REQUESTS_MODERATE);
    const req = await this.repo.getRequest(params.requestId);
    if (!req) throw new DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found");

    const mapping: Record<string, string> = {
      approve: "published",
      reject: "rejected",
      request_changes: "changes_requested",
      escalate: "removed",
    };
    const toStatus = mapping[params.action];
    if (!toStatus) throw new DomainError(ErrorCode.VALIDATION_ERROR, 400, "err.validation", "Invalid moderation action");

    validateTransition("request", req.status, toStatus, roles);
    const reason = (params.reason || "").trim();
    const extra = {
      minor_safe: toStatus === "published" ? Boolean(params.minorSafe) : false,
      moderation_note: reason,
    };
    const upd = await this.repo.transitionRequest(params.requestId, toStatus, params.actor.telegram_id, "moderator", reason, extra);
    if (!upd) throw new DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found");

    if (params.action === "escalate") {
      await this.repo.createReport({
        reporter_id: params.actor.telegram_id,
        target_type: "request",
        target_id: params.requestId,
        reason_code: "moderator_escalated",
        details: reason || "Escalated during moderation",
        severity: "high",
      });
    }

    await this.repo.appendAuditLog(
      params.actor.telegram_id,
      "admin",
      `request.${params.action}`,
      "request",
      params.requestId,
      reason,
      { to_status: toStatus, minor_safe: extra.minor_safe },
    );
    await this.repo.enqueueOutbox("request.moderated", req.requester_id, {
      request_id: params.requestId,
      title: req.title,
      status: toStatus,
      reason,
    });
    return upd;
  }

  async createOfficialRequest(params: {
    actor: UserRecord;
    title: string;
    description: string;
    categoryId: string;
    tags: string[];
    budgetAmountMinor: number;
    minorSafe: boolean;
  }) {
    requirePermission(new Set(params.actor.roles || []), Permission.REQUESTS_OFFICIAL);
    const req = await this.repo.createRequest({
      requester_id: params.actor.telegram_id,
      kind: "task",
      title: params.title.trim(),
      description: params.description.trim(),
      expected_result: "Выполнить по инструкции JobFinder Official",
      category_id: params.categoryId,
      tags: params.tags,
      budget_amount_minor: params.budgetAmountMinor,
      budget_max_minor: params.budgetAmountMinor,
      currency: "UZS",
      budget_mode: params.budgetAmountMinor === 0 ? "learning_xp" : "fixed",
      estimated_hours: 2,
      max_responses: 25,
      status: "published",
      risk_score: 0,
      risk_reasons: [],
      minor_safe: params.minorSafe,
      allowed_age_bands: params.minorSafe ? ["adult_18_plus", "teen_16_17"] : ["adult_18_plus"],
      language: "ru",
      is_official: true,
      moderation_note: "JobFinder Official",
      search_text: normalizeSearchTokens(`${params.title} ${params.description} ${params.categoryId} ${params.tags.join(" ")}`),
    });
    await this.repo.appendAuditLog(params.actor.telegram_id, "admin", "request.create_official", "request", req.id, "official");
    return req;
  }

  async toggleFlag(actor: UserRecord, key: string, enabled: boolean, reason = "") {
    const roles = new Set(actor.roles || []);
    if (key.startsWith("kill_switch_")) requirePermission(roles, Permission.KILL_SWITCH);
    else requirePermission(roles, Permission.FLAGS_MANAGE);
    const res = await this.repo.setFeatureFlag(key, enabled, actor.telegram_id);
    await this.repo.appendAuditLog(actor.telegram_id, "admin", "feature_flag.update", "feature_flag", key, reason, { enabled });
    return res;
  }

  async setUserTrustOrBan(
    actor: UserRecord,
    targetId: number,
    opts: { trustLevel?: string; isBanned?: boolean; reason?: string },
  ) {
    const roles = new Set(actor.roles || []);
    requirePermission(roles, Permission.USERS_VIEW_MASKED);
    if (opts.isBanned === true) requirePermission(roles, Permission.USERS_BAN_PERM);
    const patch: Partial<UserRecord> = {};
    if (opts.trustLevel) patch.trust_level = opts.trustLevel;
    if (opts.isBanned !== undefined) {
      patch.is_banned = opts.isBanned;
      patch.ban_reason = opts.reason || "";
    }
    const upd = await this.repo.updateUser(targetId, patch);
    await this.repo.appendAuditLog(actor.telegram_id, "admin", "user.update", "user", String(targetId), opts.reason || "", patch);
    return maskUserPii(upd);
  }

  async breakGlassUnmask(actor: UserRecord, targetId: number, reason: string) {
    requirePermission(new Set(actor.roles || []), Permission.USERS_UNMASK_PII);
    if (reason.trim().length < 8) {
      throw new DomainError(ErrorCode.VALIDATION_ERROR, 400, "err.validation", "Reason (min 8 chars) required for break-glass unmask");
    }
    const u = await this.repo.getUser(targetId);
    if (!u) throw new DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found");
    if (u.age_band !== "adult_18_plus") {
      throw new DomainError(ErrorCode.AGE_POLICY_BLOCKED, 403, "err.age_policy_blocked", "Unmasking/exporting minor PII is prohibited");
    }
    await this.repo.appendAuditLog(actor.telegram_id, "owner", "user.break_glass_unmask", "user", String(targetId), reason);
    return u;
  }
}
