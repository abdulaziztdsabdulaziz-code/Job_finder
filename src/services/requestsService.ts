import { DomainError, ErrorCode } from "../domain/errors.js";
import { estimateFairPrice, scoreRequestForWorker } from "../domain/matching.js";
import { scanTextSafety, validateSafeUrl } from "../domain/safety.js";
import { validateTransition } from "../domain/stateMachines.js";
import { normalizeSearchTokens } from "../domain/translit.js";
import type { InMemoryRepo, RequestRecord, UserRecord } from "../repositories/memory.js";

export class RequestsService {
  constructor(private readonly repo: InMemoryRepo) {}

  private async requireFlagOff(flagKey: string): Promise<void> {
    const flags = await this.repo.getFeatureFlags();
    if (flags[flagKey]?.enabled === true) {
      throw new DomainError(ErrorCode.FEATURE_DISABLED, 503, "err.feature_disabled", `Temporarily paused by ${flagKey}`);
    }
  }

  private async isMinorAllowed(user: UserRecord): Promise<[boolean, boolean]> {
    const isMinor = (user.age_band || "adult_18_plus") !== "adult_18_plus";
    if (!isMinor) return [false, false];
    const flags = await this.repo.getFeatureFlags();
    const jur = await this.repo.getJurisdiction(user.jurisdiction_code || "UZ");
    const teenOn = flags.teen_mode_learning?.enabled === true;
    const legalOk = jur !== null && jur.legal_review_status === "approved";
    return [true, teenOn || legalOk];
  }

  async createRequest(params: {
    user: UserRecord;
    kind: string;
    title: string;
    description: string;
    expectedResult: string;
    categoryId: string;
    tags: string[];
    budgetAmountMinor: number;
    budgetMaxMinor: number;
    budgetMode: string;
    estimatedHours: number;
    maxResponses: number;
    submitNow?: boolean;
  }): Promise<RequestRecord> {
    await this.requireFlagOff("kill_switch_freeze_publishing");
    const { user } = params;
    if (user.is_banned) {
      throw new DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role", "Account restricted");
    }
    const [isMinor] = await this.isMinorAllowed(user);
    if (isMinor) {
      throw new DomainError(ErrorCode.AGE_POLICY_BLOCKED, 403, "err.age_policy_blocked", "Minors cannot publish employer requests");
    }

    const budgetMaxMinor = Math.max(params.budgetAmountMinor, params.budgetMaxMinor);

    if (user.trust_level === "new") {
      const existing = await this.repo.listRequests({ requesterId: user.telegram_id, limit: 20 });
      if (existing.length >= 5) {
        throw new DomainError(ErrorCode.RATE_LIMITED, 429, "err.rate_limited", "New accounts have a daily/active request limit");
      }
    }

    const fullText = `${params.title} ${params.description} ${params.expectedResult}`;
    const scan = scanTextSafety(fullText, "request");
    const searchText = normalizeSearchTokens(`${params.title} ${params.description} ${params.categoryId} ${params.tags.join(" ")}`);

    const submitNow = params.submitNow ?? true;
    let status = "draft";
    if (submitNow) {
      if (scan.blocked) status = "removed";
      else if (user.trust_level === "trusted" && scan.riskScore === 0) status = "published";
      else status = "pending_moderation";
    }

    const req = await this.repo.createRequest({
      requester_id: user.telegram_id,
      kind: params.kind,
      title: params.title.trim(),
      description: params.description.trim(),
      expected_result: params.expectedResult.trim(),
      category_id: params.categoryId,
      tags: params.tags.slice(0, 8).map((t) => t.trim().toLowerCase()).filter(Boolean),
      budget_amount_minor: params.budgetAmountMinor,
      budget_max_minor: budgetMaxMinor,
      currency: "UZS",
      budget_mode: params.budgetMode,
      estimated_hours: params.estimatedHours,
      max_responses: params.maxResponses,
      status,
      risk_score: scan.riskScore,
      risk_reasons: user.language_code === "uz" ? scan.reasonsUz : scan.reasonsRu,
      minor_safe: false,
      allowed_age_bands: ["adult_18_plus"],
      language: user.language_code || "ru",
      is_official: false,
      moderation_note: scan.blocked ? scan.reasonsRu.join("; ") : "",
      search_text: searchText,
    });

    if (scan.blocked) {
      await this.repo.createReport({
        reporter_id: user.telegram_id,
        target_type: "request",
        target_id: req.id,
        reason_code: scan.triggers.join(",") || "auto_safety_block",
        details: "Auto-blocked by safety pre-check on request submission",
        severity: scan.riskScore < 80 ? "high" : "critical",
      });
    } else if (status === "pending_moderation") {
      await this.repo.enqueueOutbox("moderation.new_request", null, { request_id: req.id, risk_score: scan.riskScore });
    }

    return req;
  }

  async listFeed(params: {
    user: UserRecord;
    categoryId?: string;
    kind?: string;
    search?: string;
    limit?: number;
    offset?: number;
  }) {
    const flags = await this.repo.getFeatureFlags();
    if (!(flags.requests_board?.enabled ?? true)) return [];

    const [isMinor, teenOk] = await this.isMinorAllowed(params.user);
    if (isMinor && !teenOk) return [];

    const rows = await this.repo.listRequests({
      statuses: ["published"],
      categoryId: params.categoryId,
      kind: params.kind,
      minorOnly: isMinor,
      searchQuery: params.search || "",
      limit: Math.min(params.limit ?? 20, 50),
      offset: Math.max(params.offset ?? 0, 0),
    });

    const savedIds = new Set(await this.repo.listSavedRequestIds(params.user.telegram_id));
    const wSkills = new Set((params.user.skills || []).map((s) => s.toLowerCase()));
    const wInterests = new Set((params.user.interests || []).map((i) => i.toLowerCase()));
    const lang = params.user.language_code || "ru";

    const enriched = [];
    for (const r of rows) {
      const requester = await this.repo.getUser(r.requester_id);
      const trust = requester?.trust_level || "new";
      const exp = scoreRequestForWorker({
        workerSkills: wSkills,
        workerInterests: wInterests,
        workerLang: lang,
        requestTags: new Set((r.tags || []).map((t) => t.toLowerCase())),
        requestCategory: r.category_id || "",
        requestLang: r.language || "ru",
        responsesCount: r.responses_count || 0,
        maxResponses: r.max_responses || 10,
        isOfficial: Boolean(r.is_official),
        trustLevel: trust,
      });
      enriched.push({
        ...r,
        saved: savedIds.has(r.id),
        match_score: exp.score,
        why_seen: lang.startsWith("uz") ? exp.reasonsUz : exp.reasonsRu,
        fair_price: estimateFairPrice(r.category_id || "design", Number(r.estimated_hours || 2)),
        employer_safety: {
          display_name: r.is_official ? "JobFinder Official" : requester?.display_name || "Заказчик",
          trust_level: trust,
          is_official: Boolean(r.is_official),
        },
      });
    }

    enriched.sort((a, b) => {
      if (b.match_score !== a.match_score) return b.match_score - a.match_score;
      return a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0;
    });
    return enriched;
  }

  async changeRequestStatus(requestId: string, toStatus: string, actor: UserRecord, reason = ""): Promise<RequestRecord> {
    const req = await this.repo.getRequest(requestId);
    if (!req) throw new DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found");
    const actorRoles = new Set(actor.roles || []);
    const isStaff = ["admin", "owner", "moderator_content", "moderator_safety"].some((r) => actorRoles.has(r));
    if (req.requester_id !== actor.telegram_id && !isStaff) {
      throw new DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role");
    }
    validateTransition("request", req.status, toStatus, actorRoles);
    const updated = await this.repo.transitionRequest(requestId, toStatus, actor.telegram_id, actor.active_role || "employer", reason);
    if (!updated) throw new DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found");
    return updated;
  }

  async submitResponse(params: {
    requestId: string;
    worker: UserRecord;
    message: string;
    priceAmountMinor: number;
    etaDays: number;
    portfolioNote?: string;
  }) {
    await this.requireFlagOff("kill_switch_freeze_responses");
    const { worker } = params;
    if (worker.is_banned || worker.study_pause) {
      throw new DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role", "Account paused or restricted");
    }

    const req = await this.repo.getRequest(params.requestId);
    if (!req) throw new DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found");
    if (req.requester_id === worker.telegram_id) {
      throw new DomainError(ErrorCode.VALIDATION_ERROR, 400, "err.validation", "Cannot respond to your own request");
    }
    if (!["published", "in_discussion"].includes(req.status)) {
      throw new DomainError(ErrorCode.INVALID_TRANSITION, 409, "err.invalid_transition", "Request is not accepting responses");
    }

    const [isMinor, teenOk] = await this.isMinorAllowed(worker);
    if (isMinor) {
      if (!teenOk || !req.minor_safe) {
        throw new DomainError(ErrorCode.AGE_POLICY_BLOCKED, 403, "err.age_policy_blocked", "Request is not marked safe for minors");
      }
      const employer = await this.repo.getUser(req.requester_id);
      if (!req.is_official && !["verified", "trusted"].includes(employer?.trust_level || "")) {
        throw new DomainError(ErrorCode.AGE_POLICY_BLOCKED, 403, "err.age_policy_blocked", "Employer must be verified for minor responses");
      }
    }

    const activeCount = await this.repo.countActiveResponsesByWorker(worker.telegram_id);
    if (activeCount >= 15) {
      throw new DomainError(ErrorCode.RATE_LIMITED, 429, "err.rate_limited", "Too many active responses");
    }

    const portfolioNote = params.portfolioNote || "";
    const scan = scanTextSafety(`${params.message} ${portfolioNote}`, "offer");
    if (scan.blocked) {
      throw new DomainError(ErrorCode.SAFETY_BLOCKED, 422, "err.safety_blocked", scan.reasonsRu.join("; "));
    }

    if (portfolioNote.startsWith("http")) {
      const [ok, why] = validateSafeUrl(portfolioNote);
      if (!ok) throw new DomainError(ErrorCode.VALIDATION_ERROR, 400, "err.validation", why);
    }

    const quality = Math.min(
      100,
      40 + (params.message.trim().length >= 40 ? 20 : 0) + (portfolioNote ? 20 : 0) + (worker.skills?.length ? 20 : 0),
    );
    const resp = await this.repo.createResponse({
      request_id: params.requestId,
      responder_id: worker.telegram_id,
      message: params.message.trim(),
      price_amount_minor: Math.max(0, params.priceAmountMinor),
      currency: req.currency || "UZS",
      eta_days: params.etaDays,
      portfolio_note: portfolioNote.trim(),
      quality_score: quality,
    });
    await this.repo.enqueueOutbox("request.new_response", req.requester_id, {
      request_id: params.requestId,
      title: req.title,
      response_id: resp.id,
    });
    return resp;
  }

  async listResponses(requestId: string, actor: UserRecord) {
    const req = await this.repo.getRequest(requestId);
    if (!req) throw new DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found");
    const roles = new Set(actor.roles || []);
    const isMod = ["admin", "owner", "moderator_safety"].some((r) => roles.has(r));
    if (req.requester_id !== actor.telegram_id && !isMod) {
      throw new DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role");
    }
    const rows = await this.repo.listResponsesForRequest(requestId);
    const out = [];
    for (const r of rows) {
      const responder = await this.repo.getUser(r.responder_id);
      out.push({
        ...r,
        worker_card: {
          display_name: responder?.display_name || "Исполнитель",
          skills: responder?.skills || [],
          level: responder?.level || 1,
          trust_level: responder?.trust_level || "new",
        },
      });
    }
    return out;
  }

  async updateResponseAction(requestId: string, responseId: string, action: string, employer: UserRecord) {
    const req = await this.repo.getRequest(requestId);
    const resp = await this.repo.getResponse(responseId);
    if (!req || !resp || resp.request_id !== requestId) {
      throw new DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found");
    }
    if (req.requester_id !== employer.telegram_id) {
      throw new DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role");
    }

    if (action === "accept") {
      const [deal, updResp] = await this.repo.acceptResponseAtomic(requestId, responseId, employer.telegram_id);
      await this.repo.enqueueOutbox("deal.created", deal.worker_id, { deal_id: deal.id, title: deal.title });
      return { deal, response: updResp };
    }

    const targetMap: Record<string, string> = { shortlist: "shortlisted", reject: "rejected" };
    const target = targetMap[action];
    if (!target) {
      throw new DomainError(ErrorCode.VALIDATION_ERROR, 400, "err.validation", "Unknown response action");
    }
    validateTransition("response", resp.status, target, new Set(employer.roles || []));
    const upd = await this.repo.updateResponseStatus(responseId, target);
    return { response: upd };
  }
}
