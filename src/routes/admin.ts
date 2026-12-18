import crypto from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import type { Settings } from "../config.js";
import { DomainError, ErrorCode } from "../domain/errors.js";
import { Permission, requirePermission } from "../domain/rbac.js";
import { scanTextSafety } from "../domain/safety.js";
import type { DistributedGuard } from "../guards.js";
import type { InMemoryRepo, UserRecord } from "../repositories/memory.js";
import {
  generateTotpSecret,
  InitDataError,
  signAdminSession,
  totpProvisioningUri,
  verifyAdminSession,
  verifyInitData,
  verifyTotpCode,
} from "../security.js";
import { AdminService, maskUserPii } from "../services/adminService.js";

const STAFF_ROLES = new Set([
  "owner",
  "admin",
  "moderator_content",
  "moderator_safety",
  "support",
  "analyst",
  "translator",
  "legal_viewer",
]);

function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

export function createAdminRouter(deps: {
  settings: Settings;
  repo: InMemoryRepo;
  guard: DistributedGuard;
  adminSvc: AdminService;
}): Router {
  const { settings, repo, guard, adminSvc } = deps;
  const router = Router();

  async function requireAdminSession(req: Request): Promise<UserRecord> {
    const cookieToken = String(req.cookies?.jf_admin_session || "");
    const sess = verifyAdminSession(cookieToken, settings.sessionSecret);
    if (!sess || !sess.totp_ok) {
      throw new DomainError(ErrorCode.UNAUTHORIZED, 401, "err.unauthorized", "Admin 2FA session required");
    }
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      const xCsrf = req.header("x-csrf-token") || "";
      const sessCsrf = String(sess.csrf || "");
      const a = Buffer.from(xCsrf, "utf-8");
      const b = Buffer.from(sessCsrf, "utf-8");
      if (!xCsrf || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        throw new DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role", "Invalid CSRF token");
      }
    }
    const user = await repo.getUser(Number(sess.uid));
    if (!user || !user.roles.some((r) => STAFF_ROLES.has(r))) {
      throw new DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role");
    }
    return user;
  }

  router.post(
    "/auth/telegram",
    asyncHandler(async (req, res) => {
      const initData = String(req.body?.init_data || "");
      let info;
      try {
        info = verifyInitData(initData, settings.botToken, settings.initdataMaxAge);
      } catch (e) {
        if (e instanceof InitDataError) {
          throw new DomainError(ErrorCode.UNAUTHORIZED, 401, "err.unauthorized");
        }
        throw e;
      }

      const uid = Number(info.user.id);
      const user = await repo.touchUser(
        uid,
        typeof info.user.language_code === "string" ? info.user.language_code : null,
        typeof info.user.first_name === "string" ? info.user.first_name : null,
      );
      if (!user.roles.some((r) => STAFF_ROLES.has(r))) {
        throw new DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role", "Not an authorized staff member");
      }

      const totpRec = await repo.getAdminTotp(uid);
      let provisioningUri = "";
      let secret = "";
      let totpEnabled = false;
      if (!totpRec) {
        secret = settings.adminTotpBootstrapSecret || generateTotpSecret();
        await repo.saveAdminTotp(uid, secret, false);
        provisioningUri = totpProvisioningUri(secret, `tg-${uid}`, settings.adminTotpIssuer);
      } else {
        totpEnabled = Boolean(totpRec.enabled);
        secret = totpRec.secret_b32;
        if (!totpEnabled) {
          provisioningUri = totpProvisioningUri(secret, `tg-${uid}`, settings.adminTotpIssuer);
        }
      }

      const preToken = signAdminSession({ uid, totp_ok: false }, settings.sessionSecret, 300);
      res.cookie("jf_admin_pre", preToken, {
        httpOnly: true,
        sameSite: "strict",
        secure: settings.environment === "production",
        maxAge: 300 * 1000,
      });
      res.json({
        totp_enrolled: totpEnabled,
        provisioning_uri: provisioningUri,
        manual_secret: !totpEnabled ? secret : "",
      });
    }),
  );

  router.post(
    "/auth/verify-2fa",
    asyncHandler(async (req, res) => {
      const preToken = String(req.cookies?.jf_admin_pre || "");
      const pre = verifyAdminSession(preToken, settings.sessionSecret);
      if (!pre) {
        throw new DomainError(ErrorCode.UNAUTHORIZED, 401, "err.unauthorized", "Start Telegram auth first");
      }
      const uid = Number(pre.uid);
      if (!guard.allowRate("admin_2fa", uid, 6, 300)) {
        throw new DomainError(ErrorCode.RATE_LIMITED, 429, "err.rate_limited");
      }
      const code = String(req.body?.code || "");
      const totpRec = await repo.getAdminTotp(uid);
      if (!totpRec || !verifyTotpCode(totpRec.secret_b32, code)) {
        throw new DomainError(ErrorCode.TWO_FA_REQUIRED, 401, "err.two_fa_required", "Invalid 2FA code");
      }
      if (!totpRec.enabled) {
        await repo.saveAdminTotp(uid, totpRec.secret_b32, true);
      }

      const csrf = crypto.randomBytes(24).toString("base64url");
      const sessToken = signAdminSession({ uid, totp_ok: true, csrf }, settings.sessionSecret, 1800);
      await repo.appendAuditLog(uid, "admin", "admin.login_2fa", "session", String(uid), "2FA verified");
      res.clearCookie("jf_admin_pre");
      res.cookie("jf_admin_session", sessToken, {
        httpOnly: true,
        sameSite: "strict",
        secure: settings.environment === "production",
        maxAge: 1800 * 1000,
      });
      res.json({ ok: true, csrf_token: csrf });
    }),
  );

  router.post("/auth/logout", (_req, res) => {
    res.clearCookie("jf_admin_session");
    res.json({ ok: true });
  });

  router.get(
    "/me",
    asyncHandler(async (req, res) => {
      const actor = await requireAdminSession(req);
      res.json({ admin: maskUserPii(actor) });
    }),
  );

  router.get(
    "/analytics",
    asyncHandler(async (req, res) => {
      const actor = await requireAdminSession(req);
      requirePermission(new Set(actor.roles), Permission.ANALYTICS_READ);
      res.json({ summary: await repo.getAnalyticsSummary() });
    }),
  );

  router.get(
    "/requests/queue",
    asyncHandler(async (req, res) => {
      const actor = await requireAdminSession(req);
      res.json({ items: await adminSvc.getModerationQueue(actor) });
    }),
  );

  router.post(
    "/requests/:requestId/moderate",
    asyncHandler(async (req, res) => {
      const actor = await requireAdminSession(req);
      const updated = await adminSvc.moderateRequest({
        requestId: String(req.params.requestId),
        action: String(req.body?.action || ""),
        actor,
        reason: String(req.body?.reason || ""),
        minorSafe: Boolean(req.body?.minor_safe),
      });
      res.json({ request: updated });
    }),
  );

  router.post(
    "/requests/official",
    asyncHandler(async (req, res) => {
      const actor = await requireAdminSession(req);
      const b = (req.body || {}) as Record<string, unknown>;
      const created = await adminSvc.createOfficialRequest({
        actor,
        title: String(b.title || ""),
        description: String(b.description || ""),
        categoryId: String(b.category_id || "design"),
        tags: Array.isArray(b.tags) ? b.tags.map(String) : [],
        budgetAmountMinor: Number(b.budget_amount_minor || 0),
        minorSafe: b.minor_safe === undefined ? true : Boolean(b.minor_safe),
      });
      res.json({ request: created });
    }),
  );

  router.get(
    "/reports",
    asyncHandler(async (req, res) => {
      const actor = await requireAdminSession(req);
      requirePermission(new Set(actor.roles), Permission.SAFETY_VIEW);
      res.json({ items: await repo.listReports() });
    }),
  );

  router.post(
    "/reports/:reportId/resolve",
    asyncHandler(async (req, res) => {
      const actor = await requireAdminSession(req);
      requirePermission(new Set(actor.roles), Permission.SAFETY_RESOLVE);
      const reportId = String(req.params.reportId);
      const rep = await repo.updateReport(reportId, { status: "resolved", assigned_to: actor.telegram_id });
      await repo.appendAuditLog(actor.telegram_id, "admin", "report.resolve", "report", reportId);
      res.json({ report: rep });
    }),
  );

  router.get(
    "/users",
    asyncHandler(async (req, res) => {
      const actor = await requireAdminSession(req);
      requirePermission(new Set(actor.roles), Permission.USERS_VIEW_MASKED);
      const users = await repo.listUsers(100);
      res.json({ items: users.map(maskUserPii) });
    }),
  );

  router.post(
    "/users/:targetId/update",
    asyncHandler(async (req, res) => {
      const actor = await requireAdminSession(req);
      const targetId = Number(req.params.targetId);
      const u = await adminSvc.setUserTrustOrBan(actor, targetId, {
        trustLevel: req.body?.trust_level ? String(req.body.trust_level) : undefined,
        isBanned: typeof req.body?.is_banned === "boolean" ? req.body.is_banned : undefined,
        reason: String(req.body?.reason || ""),
      });
      res.json({ user: u });
    }),
  );

  router.post(
    "/users/:targetId/unmask",
    asyncHandler(async (req, res) => {
      const actor = await requireAdminSession(req);
      const targetId = Number(req.params.targetId);
      res.json({ user: await adminSvc.breakGlassUnmask(actor, targetId, String(req.body?.reason || "")) });
    }),
  );

  router.get(
    "/flags",
    asyncHandler(async (req, res) => {
      const actor = await requireAdminSession(req);
      requirePermission(new Set(actor.roles), Permission.FLAGS_MANAGE);
      res.json({ flags: await repo.getFeatureFlags() });
    }),
  );

  router.post(
    "/flags/:key",
    asyncHandler(async (req, res) => {
      const actor = await requireAdminSession(req);
      const flag = await adminSvc.toggleFlag(actor, String(req.params.key), Boolean(req.body?.enabled), String(req.body?.reason || ""));
      res.json({ flag });
    }),
  );

  router.get(
    "/jurisdictions/:code",
    asyncHandler(async (req, res) => {
      const actor = await requireAdminSession(req);
      requirePermission(new Set(actor.roles), Permission.JURISDICTION_EDIT);
      res.json({ jurisdiction: await repo.getJurisdiction(String(req.params.code)) });
    }),
  );

  router.patch(
    "/jurisdictions/:code",
    asyncHandler(async (req, res) => {
      const actor = await requireAdminSession(req);
      const roles = new Set(actor.roles);
      requirePermission(roles, Permission.JURISDICTION_EDIT);
      if (req.body?.legal_review_status === "approved") {
        requirePermission(roles, Permission.JURISDICTION_APPROVE);
      }
      const patch: Record<string, unknown> = {};
      if (typeof req.body?.enabled === "boolean") patch.enabled = req.body.enabled;
      if (typeof req.body?.legal_review_status === "string") patch.legal_review_status = req.body.legal_review_status;
      if (typeof req.body?.reviewer_name === "string") patch.reviewer_name = req.body.reviewer_name;
      if (typeof req.body?.payments_allowed_for_minors === "boolean") {
        patch.payments_allowed_for_minors = req.body.payments_allowed_for_minors;
      }
      const code = String(req.params.code);
      const jur = await repo.updateJurisdiction(code, patch);
      await repo.appendAuditLog(actor.telegram_id, "admin", "jurisdiction.update", "jurisdiction", code, "", patch);
      res.json({ jurisdiction: jur });
    }),
  );

  router.get(
    "/audit-logs",
    asyncHandler(async (req, res) => {
      const actor = await requireAdminSession(req);
      requirePermission(new Set(actor.roles), Permission.AUDIT_READ);
      res.json({ items: await repo.listAuditLogs(100) });
    }),
  );

  router.post(
    "/safety/dry-run",
    asyncHandler(async (req, res) => {
      const actor = await requireAdminSession(req);
      requirePermission(new Set(actor.roles), Permission.SAFETY_VIEW);
      const scan = scanTextSafety(String(req.body?.text || ""), "request");
      res.json({ risk_score: scan.riskScore, risk_level: scan.riskLevel, triggers: scan.triggers, blocked: scan.blocked });
    }),
  );

  return router;
}
