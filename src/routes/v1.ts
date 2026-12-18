import crypto from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import type { Settings } from "../config.js";
import { DomainError, ErrorCode } from "../domain/errors.js";
import { estimateFairPrice } from "../domain/matching.js";
import { scanTextSafety } from "../domain/safety.js";
import type { DistributedGuard } from "../guards.js";
import type { InMemoryRepo, UserRecord } from "../repositories/memory.js";
import { hashInviteCode, InitDataError, verifyInitData } from "../security.js";
import type { DealsService } from "../services/dealsService.js";
import { ACADEMY_LESSONS, computeEarnPath, QUESTS_CATALOG } from "../services/platform.js";
import type { RequestsService } from "../services/requestsService.js";

function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

function assertStr(val: unknown, name: string, minLen: number, maxLen: number): string {
  if (typeof val !== "string" || val.length < minLen || val.length > maxLen) {
    throw new DomainError(ErrorCode.VALIDATION_ERROR, 400, "err.validation", `${name} must be ${minLen}-${maxLen} chars`);
  }
  return val;
}

function assertInt(val: unknown, name: string, min: number, max: number, def?: number): number {
  const num = val === undefined || val === null ? def : Number(val);
  if (num === undefined || !Number.isInteger(num) || num < min || num > max) {
    throw new DomainError(ErrorCode.VALIDATION_ERROR, 400, "err.validation", `${name} must be integer ${min}..${max}`);
  }
  return num;
}

export function createV1Router(deps: {
  settings: Settings;
  repo: InMemoryRepo;
  guard: DistributedGuard;
  requestsSvc: RequestsService;
  dealsSvc: DealsService;
}): Router {
  const { settings, repo, guard, requestsSvc, dealsSvc } = deps;
  const router = Router();

  async function getCurrentUser(req: Request): Promise<UserRecord> {
    const auth = req.header("authorization");
    if (!auth || !auth.startsWith("tma ")) {
      throw new DomainError(ErrorCode.UNAUTHORIZED, 401, "err.unauthorized", "Unauthorized");
    }
    let info;
    try {
      info = verifyInitData(auth.slice(4), settings.botToken, settings.initdataMaxAge);
    } catch (e) {
      if (e instanceof InitDataError) {
        throw new DomainError(ErrorCode.UNAUTHORIZED, 401, "err.unauthorized", "Invalid Telegram initData");
      }
      throw e;
    }

    const uid = Number(info.user.id);
    if (!guard.allowRate("api", uid, 60, 60)) {
      throw new DomainError(ErrorCode.RATE_LIMITED, 429, "err.rate_limited");
    }
    const user = await repo.touchUser(
      uid,
      typeof info.user.language_code === "string" ? info.user.language_code : null,
      typeof info.user.first_name === "string" ? info.user.first_name : null,
    );
    if (user.is_banned) {
      throw new DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role", "Account banned");
    }
    return user;
  }

  async function checkIdempotency(req: Request, res: Response, userId: number): Promise<string | null> {
    const key = req.header("idempotency-key") || null;
    if (!key) return null;
    const cached = await repo.getIdempotency(key, userId);
    if (cached) {
      res.status(cached.response_code).json(cached.response_body);
      return "__HIT__";
    }
    return key;
  }

  router.get(
    "/api/me",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      res.json({
        id: user.telegram_id,
        first_name: user.display_name,
        language_code: user.language_code,
      });
    }),
  );

  router.get(
    "/api/v1/bootstrap",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      const flags = await repo.getFeatureFlags();
      const categories = await repo.listCategories();
      const tags = await repo.listTags();
      const questsDone = await repo.getCompletedQuests(user.telegram_id);
      const deals = await repo.listDealsForUser(user.telegram_id);
      const reviews = await repo.listReviewsForUser(user.telegram_id);
      const earnPath = computeEarnPath(user, questsDone, deals, reviews);
      const featureFlags: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(flags)) featureFlags[k] = Boolean(v.enabled);
      res.json({
        user,
        feature_flags: featureFlags,
        categories,
        tags,
        quests: QUESTS_CATALOG,
        quests_done: questsDone,
        academy: ACADEMY_LESSONS,
        earn_path: earnPath,
        saved_request_ids: await repo.listSavedRequestIds(user.telegram_id),
        support: {
          telegram_handle: settings.supportTelegramHandle,
          telegram_url: settings.supportTelegramUrl,
          email: settings.supportEmail,
        },
      });
    }),
  );

  router.patch(
    "/api/v1/profile",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      const body = (req.body || {}) as Record<string, unknown>;
      const patch: Partial<UserRecord> = {};
      if (body.display_name !== undefined && body.display_name !== null) {
        patch.display_name = assertStr(body.display_name, "display_name", 2, 60);
      }
      if (body.language_code !== undefined && body.language_code !== null) {
        if (body.language_code !== "ru" && body.language_code !== "uz") {
          throw new DomainError(ErrorCode.VALIDATION_ERROR, 400, "err.validation", "Invalid language_code");
        }
        patch.language_code = body.language_code;
      }
      if (body.active_role !== undefined && body.active_role !== null) {
        if (!["worker", "employer", "guardian"].includes(String(body.active_role))) {
          throw new DomainError(ErrorCode.VALIDATION_ERROR, 400, "err.validation", "Invalid active_role");
        }
        patch.active_role = String(body.active_role);
      }
      if (Array.isArray(body.skills)) {
        patch.skills = body.skills.slice(0, 15).map((s) => String(s).trim().toLowerCase()).filter(Boolean);
      }
      if (Array.isArray(body.interests)) {
        patch.interests = body.interests.slice(0, 10).map((i) => String(i).trim().toLowerCase()).filter(Boolean);
      }
      if (body.bio !== undefined && body.bio !== null) {
        patch.bio = assertStr(body.bio, "bio", 0, 600);
      }
      if (typeof body.study_pause === "boolean") patch.study_pause = body.study_pause;
      if (body.quiet_start_hour !== undefined) patch.quiet_start_hour = assertInt(body.quiet_start_hour, "quiet_start_hour", 0, 23);
      if (body.quiet_end_hour !== undefined) patch.quiet_end_hour = assertInt(body.quiet_end_hour, "quiet_end_hour", 0, 23);
      if (typeof body.onboarding_done === "boolean") patch.onboarding_done = body.onboarding_done;

      const updated = await repo.updateUser(user.telegram_id, patch);
      res.json({ user: updated });
    }),
  );

  router.post(
    "/api/v1/quests/:questId/complete",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      const quest = QUESTS_CATALOG.find((q) => q.id === req.params.questId);
      if (!quest) throw new DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found");
      const done = await repo.completeQuest(user.telegram_id, quest.id, quest.xp);
      const updated = await repo.getUser(user.telegram_id);
      res.json({ quests_done: done, user: updated });
    }),
  );

  router.post(
    "/api/v1/offer-scanner",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      const text = assertStr(req.body?.text, "text", 4, 4000);
      const result = scanTextSafety(text, "offer");
      const lang = user.language_code || "ru";
      res.json({
        risk_score: result.riskScore,
        risk_level: result.riskLevel,
        triggers: result.triggers,
        reasons: lang.startsWith("uz") ? result.reasonsUz : result.reasonsRu,
        safe_advice: lang.startsWith("uz")
          ? "Hech qachon oldindan toʻlov qilmang va muloqotni platformadan tashqariga olib chiqmang."
          : "Никогда не вноси предоплату, не давай удалённый доступ и общайся только внутри JobFinder.",
      });
    }),
  );

  router.get("/api/v1/fair-price", (req, res) => {
    const categoryId = String(req.query.category_id || "design");
    const hours = Math.max(1, Math.min(200, Number(req.query.hours || 3) || 3));
    res.json(estimateFairPrice(categoryId, hours));
  });

  router.get(
    "/api/v1/requests",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      const mine = String(req.query.mine || "false") === "true";
      const limit = Math.max(1, Math.min(50, Number(req.query.limit || 20) || 20));
      const offset = Math.max(0, Number(req.query.offset || 0) || 0);
      if (mine) {
        const rows = await repo.listRequests({ requesterId: user.telegram_id, limit, offset });
        res.json({ items: rows });
        return;
      }
      const items = await requestsSvc.listFeed({
        user,
        categoryId: req.query.category_id ? String(req.query.category_id) : undefined,
        kind: req.query.kind ? String(req.query.kind) : undefined,
        search: String(req.query.q || "").slice(0, 120),
        limit,
        offset,
      });
      res.json({ items });
    }),
  );

  router.post(
    "/api/v1/requests",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      const idempKey = await checkIdempotency(req, res, user.telegram_id);
      if (idempKey === "__HIT__") return;

      const b = (req.body || {}) as Record<string, unknown>;
      const kind = String(b.kind || "request");
      if (!["request", "task", "help", "collab", "mentor", "feedback", "idea"].includes(kind)) {
        throw new DomainError(ErrorCode.VALIDATION_ERROR, 400, "err.validation", "Invalid kind");
      }
      const title = assertStr(b.title, "title", 4, 120);
      const description = assertStr(b.description, "description", 10, 4000);
      const expectedResult = b.expected_result ? assertStr(b.expected_result, "expected_result", 0, 1000) : "";
      const categoryId = assertStr(b.category_id, "category_id", 2, 40);
      const tags = Array.isArray(b.tags) ? b.tags.slice(0, 8).map(String) : [];
      const budgetAmountMinor = assertInt(b.budget_amount_minor, "budget_amount_minor", 0, 500_000_000, 0);
      const budgetMaxMinor = assertInt(b.budget_max_minor, "budget_max_minor", 0, 500_000_000, 0);
      const budgetMode = String(b.budget_mode || "fixed");
      if (!["fixed", "range", "discuss", "learning_xp"].includes(budgetMode)) {
        throw new DomainError(ErrorCode.VALIDATION_ERROR, 400, "err.validation", "Invalid budget_mode");
      }
      const estimatedHours = assertInt(b.estimated_hours, "estimated_hours", 1, 200, 2);
      const maxResponses = assertInt(b.max_responses, "max_responses", 1, 50, 10);
      const submitNow = b.submit_now === undefined ? true : Boolean(b.submit_now);

      const created = await requestsSvc.createRequest({
        user,
        kind,
        title,
        description,
        expectedResult,
        categoryId,
        tags,
        budgetAmountMinor,
        budgetMaxMinor,
        budgetMode,
        estimatedHours,
        maxResponses,
        submitNow,
      });
      const payload = { request: created };
      if (idempKey) await repo.saveIdempotency(idempKey, user.telegram_id, 201, payload);
      res.status(201).json(payload);
    }),
  );

  router.get(
    "/api/v1/requests/:requestId",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      const item = await repo.getRequest(String(req.params.requestId));
      if (!item) throw new DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found");
      const roles = new Set(user.roles || []);
      const isStaff = ["admin", "owner", "moderator_content", "moderator_safety"].some((r) => roles.has(r));
      const publicStatuses = new Set(["published", "in_discussion", "converted_to_deal", "closed", "expired"]);
      if (!publicStatuses.has(item.status) && item.requester_id !== user.telegram_id && !isStaff) {
        throw new DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role");
      }
      res.json({ request: item });
    }),
  );

  router.post(
    "/api/v1/requests/:requestId/save",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      const saved = await repo.toggleSavedRequest(user.telegram_id, String(req.params.requestId));
      res.json({ saved });
    }),
  );

  router.post(
    "/api/v1/requests/:requestId/pause",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      res.json({ request: await requestsSvc.changeRequestStatus(String(req.params.requestId), "paused", user) });
    }),
  );

  router.post(
    "/api/v1/requests/:requestId/close",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      res.json({ request: await requestsSvc.changeRequestStatus(String(req.params.requestId), "closed", user) });
    }),
  );

  router.post(
    "/api/v1/requests/:requestId/responses",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      const idempKey = await checkIdempotency(req, res, user.telegram_id);
      if (idempKey === "__HIT__") return;

      const b = (req.body || {}) as Record<string, unknown>;
      const message = assertStr(b.message, "message", 10, 2000);
      const priceAmountMinor = assertInt(b.price_amount_minor, "price_amount_minor", 0, 500_000_000, 0);
      const etaDays = assertInt(b.eta_days, "eta_days", 1, 90, 3);
      const portfolioNote = b.portfolio_note ? assertStr(b.portfolio_note, "portfolio_note", 0, 400) : "";

      const resp = await requestsSvc.submitResponse({
        requestId: String(req.params.requestId),
        worker: user,
        message,
        priceAmountMinor,
        etaDays,
        portfolioNote,
      });
      const payload = { response: resp };
      if (idempKey) await repo.saveIdempotency(idempKey, user.telegram_id, 201, payload);
      res.status(201).json(payload);
    }),
  );

  router.get(
    "/api/v1/requests/:requestId/responses",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      const items = await requestsSvc.listResponses(String(req.params.requestId), user);
      res.json({ items });
    }),
  );

  router.post(
    "/api/v1/requests/:requestId/responses/:responseId/:action",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      const idempKey = await checkIdempotency(req, res, user.telegram_id);
      if (idempKey === "__HIT__") return;

      const result = await requestsSvc.updateResponseAction(
        String(req.params.requestId),
        String(req.params.responseId),
        String(req.params.action),
        user,
      );
      if (idempKey) await repo.saveIdempotency(idempKey, user.telegram_id, 200, result as Record<string, unknown>);
      res.json(result);
    }),
  );

  router.post(
    "/api/v1/requests/:requestId/report",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      const reasonCode = assertStr(req.body?.reason_code, "reason_code", 2, 60);
      const details = req.body?.details ? assertStr(req.body.details, "details", 0, 1000) : "";
      const rep = await repo.createReport({
        reporter_id: user.telegram_id,
        target_type: "request",
        target_id: String(req.params.requestId),
        reason_code: reasonCode,
        details,
        severity: "high",
      });
      res.json({ report: rep });
    }),
  );

  router.put(
    "/api/v1/request-subscriptions",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      const b = (req.body || {}) as Record<string, unknown>;
      const tags = Array.isArray(b.tags) ? b.tags.slice(0, 15).map(String) : [];
      const categories = Array.isArray(b.categories) ? b.categories.slice(0, 10).map(String) : [];
      const digestMode = String(b.digest_mode || "daily");
      const sub = await repo.upsertSubscription(user.telegram_id, tags, categories, digestMode);
      res.json({ subscription: sub });
    }),
  );

  router.get(
    "/api/v1/deals",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      res.json({ items: await repo.listDealsForUser(user.telegram_id) });
    }),
  );

  router.get(
    "/api/v1/deals/:dealId",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      const dealId = String(req.params.dealId);
      const deal = await dealsSvc.getDealChecked(dealId, user);
      const messages = await repo.listDealMessages(dealId);
      res.json({ deal, messages });
    }),
  );

  router.post(
    "/api/v1/deals/:dealId/submit",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      const note = assertStr(req.body?.note, "note", 5, 2000);
      const linkUrl = req.body?.link_url ? assertStr(req.body.link_url, "link_url", 0, 500) : "";
      res.json({ deal: await dealsSvc.submitWork(String(req.params.dealId), user, note, linkUrl) });
    }),
  );

  router.post(
    "/api/v1/deals/:dealId/revision",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      const reason = assertStr(req.body?.reason, "reason", 5, 1000);
      res.json({ deal: await dealsSvc.requestRevision(String(req.params.dealId), user, reason) });
    }),
  );

  router.post(
    "/api/v1/deals/:dealId/complete",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      res.json({ deal: await dealsSvc.completeDeal(String(req.params.dealId), user) });
    }),
  );

  router.post(
    "/api/v1/deals/:dealId/messages",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      const body = assertStr(req.body?.body, "body", 1, 2000);
      res.json({ message: await dealsSvc.sendMessage(String(req.params.dealId), user, body) });
    }),
  );

  router.post(
    "/api/v1/deals/:dealId/uncomfortable",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      res.json(await dealsSvc.triggerUncomfortable(String(req.params.dealId), user));
    }),
  );

  router.post(
    "/api/v1/deals/:dealId/review",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      const rating = assertInt(req.body?.rating, "rating", 1, 5);
      const comment = req.body?.comment ? assertStr(req.body.comment, "comment", 0, 1000) : "";
      res.json({ review: await dealsSvc.submitReview(String(req.params.dealId), user, rating, comment) });
    }),
  );

  router.post(
    "/api/v1/guardian/invite",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      const rawCode = crypto.randomBytes(6).toString("base64url").toUpperCase().slice(0, 8);
      const codeHash = hashInviteCode(rawCode, settings.sessionSecret);
      await repo.createGuardianLink(user.telegram_id, codeHash);
      res.json({ invite_code: rawCode });
    }),
  );

  router.post(
    "/api/v1/guardian/confirm",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      if (!guard.allowRate("guardian_confirm", user.telegram_id, 5, 600)) {
        throw new DomainError(ErrorCode.RATE_LIMITED, 429, "err.rate_limited");
      }
      const code = assertStr(req.body?.code, "code", 6, 32);
      const codeHash = hashInviteCode(code.trim().toUpperCase(), settings.sessionSecret);
      const link = await repo.confirmGuardianLink(codeHash, user.telegram_id);
      if (!link) throw new DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found", "Invite code invalid or already used");
      res.json({ link });
    }),
  );

  router.get(
    "/api/v1/guardian/overview",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      const links = await repo.getGuardianLinksForUser(user.telegram_id);
      const summaries = [];
      for (const link of links) {
        if (link.guardian_id === user.telegram_id && link.status === "active") {
          const minorId = Number(link.minor_id);
          const deals = await repo.listDealsForUser(minorId);
          summaries.push({
            minor_id: minorId,
            paused_by_guard: Boolean(link.paused_by_guard),
            active_deals_count: deals.filter((d) => ["active", "submitted"].includes(d.status)).length,
            safety_frozen_count: deals.filter((d) => d.safety_frozen).length,
          });
        }
      }
      res.json({ links, dependents: summaries });
    }),
  );

  router.post(
    "/api/v1/guardian/pause",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      const minorId = Number(req.body?.minor_id);
      const paused = Boolean(req.body?.paused);
      const link = await repo.setGuardianPause(minorId, user.telegram_id, paused);
      if (!link) throw new DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role");
      await repo.updateUser(minorId, { study_pause: paused });
      res.json({ link });
    }),
  );

  router.post(
    "/api/v1/support",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      const category = assertStr(req.body?.category, "category", 2, 60);
      const message = assertStr(req.body?.message, "message", 10, 2000);
      const ticket = await repo.createSupportTicket({
        user_id: user.telegram_id,
        category,
        message: message.trim(),
      });
      res.json({ ticket });
    }),
  );

  router.get(
    "/api/v1/support",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      res.json({ items: await repo.listSupportTickets(user.telegram_id) });
    }),
  );

  router.get(
    "/api/v1/me/export",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      res.json(await repo.exportUserData(user.telegram_id));
    }),
  );

  router.post(
    "/api/v1/me/delete",
    asyncHandler(async (req, res) => {
      const user = await getCurrentUser(req);
      const ok = await repo.anonymizeUser(user.telegram_id);
      res.json({ anonymized: ok });
    }),
  );

  return router;
}
