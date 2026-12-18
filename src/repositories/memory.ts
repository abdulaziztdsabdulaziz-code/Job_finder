import crypto from "node:crypto";
import { DomainError, ErrorCode } from "../domain/errors.js";
import { normalizeSearchTokens } from "../domain/translit.js";

function nowIso(): string {
  return new Date().toISOString();
}

function addDaysIso(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString();
}

export interface UserRecord {
  telegram_id: number;
  language_code: string;
  display_name: string;
  active_role: string;
  roles: string[];
  jurisdiction_code: string;
  age_band: string;
  trust_level: string;
  risk_score: number;
  skills: string[];
  interests: string[];
  bio: string;
  xp: number;
  level: number;
  study_pause: boolean;
  quiet_start_hour: number;
  quiet_end_hour: number;
  weekly_hour_limit: number;
  onboarding_done: boolean;
  is_banned: boolean;
  ban_reason: string | null;
  bot_reachable: boolean;
  referral_code: string;
  created_at: string;
  last_seen_at: string;
  anonymized_at?: string;
}

export interface RequestRecord {
  id: string;
  requester_id: number;
  kind: string;
  title: string;
  description: string;
  expected_result: string;
  category_id: string;
  tags: string[];
  budget_amount_minor: number;
  budget_max_minor: number;
  currency: string;
  budget_mode: string;
  estimated_hours: number;
  max_responses: number;
  responses_count: number;
  status: string;
  risk_score: number;
  risk_reasons: string[];
  minor_safe: boolean;
  allowed_age_bands: string[];
  language: string;
  is_official: boolean;
  moderation_note: string;
  search_text: string;
  version: number;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  expires_at: string;
}

export interface ResponseRecord {
  id: string;
  request_id: string;
  responder_id: number;
  message: string;
  price_amount_minor: number;
  currency: string;
  eta_days: number;
  portfolio_note: string;
  quality_score: number;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface DealRecord {
  id: string;
  request_id: string;
  response_id: string;
  employer_id: number;
  worker_id: number;
  title: string;
  amount_minor: number;
  currency: string;
  status: string;
  max_revisions: number;
  revisions_used: number;
  acceptance_items: { label: string; done: boolean }[];
  submission_note: string;
  submission_url: string;
  submission_ver: number;
  safety_frozen: boolean;
  version: number;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface DealMessageRecord {
  id: string;
  deal_id: string;
  sender_id: number;
  body: string;
  is_system: boolean;
  blocked_reason?: string;
  risk_flags?: string[];
  created_at: string;
}

export class InMemoryRepo {
  private readonly owners: Set<number>;
  private readonly moderators: Set<number>;

  public users = new Map<number, UserRecord>();
  public quests = new Map<number, Set<string>>();
  public requests = new Map<string, RequestRecord>();
  public requestHistory: Record<string, unknown>[] = [];
  public responses = new Map<string, ResponseRecord>();
  public savedRequests = new Set<string>();
  public subscriptions = new Map<number, Record<string, unknown>>();
  public deals = new Map<string, DealRecord>();
  public dealMessages = new Map<string, DealMessageRecord[]>();
  public reviews: Record<string, unknown>[] = [];
  public reports = new Map<string, Record<string, unknown>>();
  public supportTickets = new Map<string, Record<string, unknown>>();
  public guardianLinks = new Map<string, Record<string, unknown>>();
  public adminTotp = new Map<number, { telegram_id: number; secret_b32: string; enabled: boolean }>();
  public auditLogs: Record<string, unknown>[] = [];
  public idempotency = new Map<string, { response_code: number; response_body: Record<string, unknown> }>();
  public outbox: Record<string, unknown>[] = [];

  public featureFlags: Record<string, { key: string; enabled: boolean; description: string; updated_by?: number; updated_at?: string }> = {
    requests_board: { key: "requests_board", enabled: true, description: "Requests Board" },
    teen_mode_learning: { key: "teen_mode_learning", enabled: false, description: "L1 Teen learning mode" },
    guardian_panel: { key: "guardian_panel", enabled: false, description: "Guardian oversight panel" },
    payments_enabled: { key: "payments_enabled", enabled: false, description: "Paid deals" },
    ai_assistant: { key: "ai_assistant", enabled: false, description: "External AI" },
    mentor_mode: { key: "mentor_mode", enabled: false, description: "Collab/mentor for minors" },
    motion_lite_default: { key: "motion_lite_default", enabled: false, description: "Lite motion default" },
    kill_switch_freeze_publishing: { key: "kill_switch_freeze_publishing", enabled: false, description: "Freeze publishing" },
    kill_switch_freeze_responses: { key: "kill_switch_freeze_responses", enabled: false, description: "Freeze responses" },
    kill_switch_freeze_chats: { key: "kill_switch_freeze_chats", enabled: false, description: "Freeze chats" },
  };

  public jurisdictions: Record<string, Record<string, unknown>> = {
    UZ: {
      country_code: "UZ",
      enabled: true,
      min_age_work: null,
      age_bands: {
        adult_18_plus: { min_age: 18, max_hours_week: 45, quiet_hours: false, guardian_required: false },
        teen_16_17: { min_age: 16, max_hours_week: 18, quiet_hours: true, guardian_required: true, requires_legal_approval: true },
      },
      guardian_consent_required: true,
      payments_allowed_for_minors: false,
      legal_review_status: "not_started",
      version: 1,
    },
  };

  public categories = [
    { id: "design", name_ru: "Дизайн и баннеры", name_uz: "Dizayn va bannerlar", minor_safe: true },
    { id: "video", name_ru: "Монтаж и субтитры", name_uz: "Video montaj va subtitrlar", minor_safe: true },
    { id: "dev", name_ru: "Код, боты и вёрстка", name_uz: "Kod, botlar va verstka", minor_safe: true },
    { id: "texts", name_ru: "Тексты и переводы", name_uz: "Matnlar va tarjimalar", minor_safe: true },
    { id: "smm", name_ru: "SMM и оформление", name_uz: "SMM va bezak", minor_safe: true },
    { id: "education", name_ru: "Объяснение тем и помощь", name_uz: "Mavzularni tushuntirish", minor_safe: true },
  ];

  public tags = [
    { slug: "design", label_ru: "Дизайн", label_uz: "Dizayn", synonyms: ["dizayn", "banner", "logo"] },
    { slug: "bot", label_ru: "Telegram-бот", label_uz: "Telegram-bot", synonyms: ["telegram", "aiogram", "python"] },
    { slug: "video", label_ru: "Монтаж видео", label_uz: "Video montaj", synonyms: ["reels", "shorts"] },
    { slug: "translate", label_ru: "Перевод RU/UZ", label_uz: "Tarjima RU/UZ", synonyms: ["tarjima", "uzbek"] },
    { slug: "web", label_ru: "Сайт и вёрстка", label_uz: "Sayt va verstka", synonyms: ["html", "css"] },
    { slug: "smm", label_ru: "SMM-посты", label_uz: "SMM-postlar", synonyms: ["smm", "kontent"] },
  ];

  constructor(owners?: Set<number>, moderators?: Set<number>) {
    this.owners = owners || new Set();
    this.moderators = moderators || new Set();
  }

  async healthcheck(): Promise<boolean> {
    return true;
  }

  async touchUser(telegramId: number, languageCode?: string | null, displayName?: string | null): Promise<UserRecord> {
    const lang = (languageCode || "").toLowerCase().startsWith("uz") ? "uz" : "ru";
    let user = this.users.get(telegramId);
    if (!user) {
      const roles = ["worker", "employer"];
      if (this.owners.has(telegramId)) roles.push("owner", "admin");
      else if (this.moderators.has(telegramId)) roles.push("moderator_content", "moderator_safety");
      const tail = String(telegramId).slice(-4);
      const refNum = String(Math.abs(telegramId) % 1_000_000).padStart(6, "0");
      user = {
        telegram_id: telegramId,
        language_code: lang,
        display_name: displayName || `User #${tail}`,
        active_role: "worker",
        roles: Array.from(new Set(roles)),
        jurisdiction_code: "UZ",
        age_band: "adult_18_plus",
        trust_level: this.owners.has(telegramId) ? "verified" : "new",
        risk_score: 0,
        skills: [],
        interests: [],
        bio: "",
        xp: 0,
        level: 1,
        study_pause: false,
        quiet_start_hour: 22,
        quiet_end_hour: 8,
        weekly_hour_limit: 20,
        onboarding_done: false,
        is_banned: false,
        ban_reason: null,
        bot_reachable: true,
        referral_code: `JF${refNum}`,
        created_at: nowIso(),
        last_seen_at: nowIso(),
      };
      this.users.set(telegramId, user);
    } else {
      user.last_seen_at = nowIso();
      if (languageCode) user.language_code = lang;
    }
    return { ...user };
  }

  async getUser(telegramId: number): Promise<UserRecord | null> {
    const u = this.users.get(telegramId);
    return u ? { ...u } : null;
  }

  async updateUser(telegramId: number, patch: Partial<UserRecord>): Promise<UserRecord> {
    const u = this.users.get(telegramId);
    if (!u) throw new DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found");
    Object.assign(u, patch);
    return { ...u };
  }

  async listUsers(limit = 50): Promise<UserRecord[]> {
    return Array.from(this.users.values()).slice(0, limit).map((u) => ({ ...u }));
  }

  async anonymizeUser(telegramId: number): Promise<boolean> {
    const u = this.users.get(telegramId);
    if (!u) return false;
    u.display_name = "Deleted User";
    u.bio = "";
    u.skills = [];
    u.interests = [];
    u.anonymized_at = nowIso();
    for (const r of this.requests.values()) {
      if (r.requester_id === telegramId && ["published", "in_discussion", "pending_moderation"].includes(r.status)) {
        r.status = "closed";
      }
    }
    return true;
  }

  async exportUserData(telegramId: number): Promise<Record<string, unknown>> {
    return {
      user: this.users.get(telegramId) || null,
      requests: Array.from(this.requests.values()).filter((r) => r.requester_id === telegramId),
      responses: Array.from(this.responses.values()).filter((resp) => resp.responder_id === telegramId),
      deals: Array.from(this.deals.values()).filter((d) => d.employer_id === telegramId || d.worker_id === telegramId),
    };
  }

  async completeQuest(telegramId: number, questId: string, xpReward: number): Promise<string[]> {
    let done = this.quests.get(telegramId);
    if (!done) {
      done = new Set<string>();
      this.quests.set(telegramId, done);
    }
    if (!done.has(questId)) {
      done.add(questId);
      const u = this.users.get(telegramId);
      if (u) {
        u.xp = Number(u.xp) + xpReward;
        u.level = Math.max(1, 1 + Math.floor(u.xp / 100));
      }
    }
    return Array.from(done).sort();
  }

  async getCompletedQuests(telegramId: number): Promise<string[]> {
    return Array.from(this.quests.get(telegramId) || []).sort();
  }

  async getFeatureFlags(): Promise<Record<string, { key: string; enabled: boolean; description: string }>> {
    const out: Record<string, { key: string; enabled: boolean; description: string }> = {};
    for (const [k, v] of Object.entries(this.featureFlags)) {
      out[k] = { ...v };
    }
    return out;
  }

  async setFeatureFlag(key: string, enabled: boolean, updatedBy: number): Promise<Record<string, unknown>> {
    const item = this.featureFlags[key] || { key, enabled, description: key };
    item.enabled = enabled;
    item.updated_by = updatedBy;
    item.updated_at = nowIso();
    this.featureFlags[key] = item;
    return { ...item };
  }

  async getJurisdiction(countryCode: string): Promise<Record<string, unknown> | null> {
    const j = this.jurisdictions[countryCode.toUpperCase()];
    return j ? { ...j } : null;
  }

  async updateJurisdiction(countryCode: string, patch: Record<string, unknown>): Promise<Record<string, unknown>> {
    const code = countryCode.toUpperCase();
    const j = this.jurisdictions[code];
    if (!j) throw new DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found");
    Object.assign(j, patch);
    j.version = Number(j.version || 1) + 1;
    j.updated_at = nowIso();
    return { ...j };
  }

  async listCategories() {
    return [...this.categories];
  }

  async listTags() {
    return [...this.tags];
  }

  async createRequest(data: Omit<RequestRecord, "id" | "responses_count" | "version" | "created_at" | "updated_at" | "published_at" | "expires_at">): Promise<RequestRecord> {
    const rid = crypto.randomUUID();
    const now = nowIso();
    const req: RequestRecord = {
      ...data,
      id: rid,
      responses_count: 0,
      version: 1,
      created_at: now,
      updated_at: now,
      published_at: data.status === "published" ? now : null,
      expires_at: addDaysIso(14),
    };
    this.requests.set(rid, req);
    return { ...req };
  }

  async getRequest(requestId: string): Promise<RequestRecord | null> {
    const r = this.requests.get(requestId);
    return r ? { ...r } : null;
  }

  async transitionRequest(
    requestId: string,
    toStatus: string,
    actorId: number | null,
    actorRole: string,
    reason = "",
    extraPatch?: Partial<RequestRecord>,
  ): Promise<RequestRecord | null> {
    const r = this.requests.get(requestId);
    if (!r) return null;
    const old = r.status;
    r.status = toStatus;
    if (extraPatch) Object.assign(r, extraPatch);
    if (toStatus === "published" && !r.published_at) r.published_at = nowIso();
    r.version += 1;
    r.updated_at = nowIso();
    this.requestHistory.push({
      request_id: requestId,
      from_status: old,
      to_status: toStatus,
      actor_id: actorId,
      actor_role: actorRole,
      reason,
      created_at: nowIso(),
    });
    return { ...r };
  }

  async listRequests(opts: {
    statuses?: string[];
    requesterId?: number;
    categoryId?: string;
    kind?: string;
    minorOnly?: boolean;
    searchQuery?: string;
    limit?: number;
    offset?: number;
  } = {}): Promise<RequestRecord[]> {
    let items = Array.from(this.requests.values());
    if (opts.statuses?.length) {
      const sSet = new Set(opts.statuses);
      items = items.filter((x) => sSet.has(x.status));
    }
    if (opts.requesterId !== undefined) {
      items = items.filter((x) => x.requester_id === opts.requesterId);
    }
    if (opts.categoryId) {
      items = items.filter((x) => x.category_id === opts.categoryId);
    }
    if (opts.kind) {
      items = items.filter((x) => x.kind === opts.kind);
    }
    if (opts.minorOnly) {
      items = items.filter((x) => x.minor_safe === true);
    }
    if (opts.searchQuery && opts.searchQuery.trim()) {
      const qTokens = new Set(normalizeSearchTokens(opts.searchQuery).split(/\s+/).filter(Boolean));
      items = items.filter((x) => {
        const sTokens = (x.search_text || "").split(/\s+/);
        return sTokens.some((t) => qTokens.has(t));
      });
    }
    items.sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
    const offset = opts.offset ?? 0;
    const limit = opts.limit ?? 20;
    return items.slice(offset, offset + limit).map((x) => ({ ...x }));
  }

  async toggleSavedRequest(userId: number, requestId: string): Promise<boolean> {
    const key = `${userId}:${requestId}`;
    if (this.savedRequests.has(key)) {
      this.savedRequests.delete(key);
      return false;
    }
    this.savedRequests.add(key);
    return true;
  }

  async listSavedRequestIds(userId: number): Promise<string[]> {
    const prefix = `${userId}:`;
    const ids: string[] = [];
    for (const k of this.savedRequests) {
      if (k.startsWith(prefix)) ids.push(k.slice(prefix.length));
    }
    return ids;
  }

  async upsertSubscription(userId: number, tags: string[], categories: string[], digestMode: string) {
    const sub = { user_id: userId, tags, categories, digest_mode: digestMode, updated_at: nowIso() };
    this.subscriptions.set(userId, sub);
    return { ...sub };
  }

  async createResponse(data: Omit<ResponseRecord, "id" | "status" | "created_at" | "updated_at">): Promise<ResponseRecord> {
    const req = this.requests.get(data.request_id);
    if (!req) throw new DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found", "Request not found");
    if (req.responses_count >= req.max_responses) {
      throw new DomainError(ErrorCode.CONFLICT, 409, "err.conflict", "Response limit reached");
    }
    for (const existing of this.responses.values()) {
      if (
        existing.request_id === data.request_id &&
        existing.responder_id === data.responder_id &&
        existing.status !== "withdrawn"
      ) {
        throw new DomainError(ErrorCode.CONFLICT, 409, "err.conflict", "Already responded");
      }
    }
    const rid = crypto.randomUUID();
    const now = nowIso();
    const resp: ResponseRecord = { ...data, id: rid, status: "sent", created_at: now, updated_at: now };
    this.responses.set(rid, resp);
    req.responses_count += 1;
    return { ...resp };
  }

  async getResponse(responseId: string): Promise<ResponseRecord | null> {
    const r = this.responses.get(responseId);
    return r ? { ...r } : null;
  }

  async listResponsesForRequest(requestId: string): Promise<ResponseRecord[]> {
    return Array.from(this.responses.values())
      .filter((r) => r.request_id === requestId)
      .map((r) => ({ ...r }));
  }

  async countActiveResponsesByWorker(workerId: number): Promise<number> {
    let count = 0;
    for (const r of this.responses.values()) {
      if (r.responder_id === workerId && ["sent", "viewed", "shortlisted"].includes(r.status)) {
        count += 1;
      }
    }
    return count;
  }

  async updateResponseStatus(responseId: string, status: string): Promise<ResponseRecord | null> {
    const r = this.responses.get(responseId);
    if (!r) return null;
    r.status = status;
    r.updated_at = nowIso();
    return { ...r };
  }

  async acceptResponseAtomic(
    requestId: string,
    responseId: string,
    employerId: number,
  ): Promise<[DealRecord, ResponseRecord]> {
    const req = this.requests.get(requestId);
    const resp = this.responses.get(responseId);
    if (!req || !resp || resp.request_id !== requestId) {
      throw new DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found");
    }
    if (req.requester_id !== employerId) {
      throw new DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role");
    }
    if (!["published", "in_discussion"].includes(req.status)) {
      throw new DomainError(ErrorCode.INVALID_TRANSITION, 409, "err.invalid_transition", "Request already converted or closed");
    }
    if (!["sent", "viewed", "shortlisted"].includes(resp.status)) {
      throw new DomainError(ErrorCode.INVALID_TRANSITION, 409, "err.invalid_transition", "Response is not selectable");
    }
    for (const other of this.responses.values()) {
      if (other.request_id === requestId && other.status === "accepted") {
        throw new DomainError(ErrorCode.CONFLICT, 409, "err.conflict", "Executor already selected");
      }
    }

    const now = nowIso();
    resp.status = "accepted";
    resp.updated_at = now;
    req.status = "converted_to_deal";
    req.version += 1;
    const dealId = crypto.randomUUID();
    const deal: DealRecord = {
      id: dealId,
      request_id: requestId,
      response_id: responseId,
      employer_id: employerId,
      worker_id: resp.responder_id,
      title: req.title,
      amount_minor: resp.price_amount_minor || req.budget_amount_minor || 0,
      currency: req.currency || "UZS",
      status: "active",
      max_revisions: 2,
      revisions_used: 0,
      acceptance_items: [{ label: req.expected_result || "Выполнить по ТЗ", done: false }],
      submission_note: "",
      submission_url: "",
      submission_ver: 0,
      safety_frozen: false,
      version: 1,
      created_at: now,
      updated_at: now,
      completed_at: null,
    };
    this.deals.set(dealId, deal);
    this.dealMessages.set(dealId, [
      {
        id: crypto.randomUUID(),
        deal_id: dealId,
        sender_id: employerId,
        body: "Сделка создана. Общайтесь только внутри платформы.",
        is_system: true,
        blocked_reason: "",
        risk_flags: [],
        created_at: now,
      },
    ]);
    return [{ ...deal }, { ...resp }];
  }

  async getDeal(dealId: string): Promise<DealRecord | null> {
    const d = this.deals.get(dealId);
    return d ? { ...d } : null;
  }

  async listDealsForUser(userId: number): Promise<DealRecord[]> {
    return Array.from(this.deals.values())
      .filter((d) => d.employer_id === userId || d.worker_id === userId)
      .map((d) => ({ ...d }));
  }

  async updateDeal(dealId: string, patch: Partial<DealRecord>): Promise<DealRecord | null> {
    const d = this.deals.get(dealId);
    if (!d) return null;
    Object.assign(d, patch);
    d.version += 1;
    d.updated_at = nowIso();
    return { ...d };
  }

  async addDealMessage(data: Omit<DealMessageRecord, "id" | "created_at">): Promise<DealMessageRecord> {
    const msg: DealMessageRecord = { ...data, id: crypto.randomUUID(), created_at: nowIso() };
    const list = this.dealMessages.get(data.deal_id) || [];
    list.push(msg);
    this.dealMessages.set(data.deal_id, list);
    return { ...msg };
  }

  async listDealMessages(dealId: string): Promise<DealMessageRecord[]> {
    return (this.dealMessages.get(dealId) || []).map((m) => ({ ...m }));
  }

  async createReview(data: Record<string, unknown>): Promise<Record<string, unknown>> {
    for (const rev of this.reviews) {
      if (rev.deal_id === data.deal_id && rev.author_id === data.author_id) {
        throw new DomainError(ErrorCode.CONFLICT, 409, "err.conflict", "Review already submitted");
      }
    }
    const item = { id: crypto.randomUUID(), created_at: nowIso(), ...data };
    this.reviews.push(item);
    return { ...item };
  }

  async listReviewsForUser(targetId: number): Promise<Record<string, unknown>[]> {
    return this.reviews.filter((r) => r.target_id === targetId).map((r) => ({ ...r }));
  }

  async createReport(data: Record<string, unknown>): Promise<Record<string, unknown>> {
    const rid = crypto.randomUUID();
    const item = { id: rid, status: "open", created_at: nowIso(), updated_at: nowIso(), ...data };
    this.reports.set(rid, item);
    return { ...item };
  }

  async listReports(status?: string): Promise<Record<string, unknown>[]> {
    let items = Array.from(this.reports.values());
    if (status) items = items.filter((r) => r.status === status);
    return items.map((r) => ({ ...r }));
  }

  async updateReport(reportId: string, patch: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    const r = this.reports.get(reportId);
    if (!r) return null;
    Object.assign(r, patch);
    r.updated_at = nowIso();
    return { ...r };
  }

  async createSupportTicket(data: Record<string, unknown>): Promise<Record<string, unknown>> {
    const tid = crypto.randomUUID();
    const tno = `JF-${this.supportTickets.size + 1001}`;
    const item = { id: tid, ticket_no: tno, status: "open", reply_text: "", created_at: nowIso(), ...data };
    this.supportTickets.set(tid, item);
    return { ...item };
  }

  async listSupportTickets(userId?: number): Promise<Record<string, unknown>[]> {
    let items = Array.from(this.supportTickets.values());
    if (userId !== undefined) items = items.filter((t) => t.user_id === userId);
    return items.map((t) => ({ ...t }));
  }

  async createGuardianLink(minorId: number, inviteHash: string): Promise<Record<string, unknown>> {
    const lid = crypto.randomUUID();
    const link = {
      id: lid,
      minor_id: minorId,
      guardian_id: null,
      invite_hash: inviteHash,
      status: "pending",
      paused_by_guard: false,
      created_at: nowIso(),
    };
    this.guardianLinks.set(lid, link);
    return { ...link };
  }

  async confirmGuardianLink(inviteHash: string, guardianId: number): Promise<Record<string, unknown> | null> {
    for (const link of this.guardianLinks.values()) {
      if (link.invite_hash === inviteHash && link.status === "pending") {
        link.guardian_id = guardianId;
        link.status = "active";
        link.confirmed_at = nowIso();
        return { ...link };
      }
    }
    return null;
  }

  async getGuardianLinksForUser(userId: number): Promise<Record<string, unknown>[]> {
    return Array.from(this.guardianLinks.values())
      .filter((x) => x.minor_id === userId || x.guardian_id === userId)
      .map((x) => ({ ...x }));
  }

  async setGuardianPause(minorId: number, guardianId: number, paused: boolean): Promise<Record<string, unknown> | null> {
    for (const link of this.guardianLinks.values()) {
      if (link.minor_id === minorId && link.guardian_id === guardianId && link.status === "active") {
        link.paused_by_guard = paused;
        return { ...link };
      }
    }
    return null;
  }

  async getAdminTotp(telegramId: number) {
    const rec = this.adminTotp.get(telegramId);
    return rec ? { ...rec } : null;
  }

  async saveAdminTotp(telegramId: number, secretB32: string, enabled: boolean): Promise<void> {
    this.adminTotp.set(telegramId, { telegram_id: telegramId, secret_b32: secretB32, enabled });
  }

  async appendAuditLog(
    actorId: number,
    actorRole: string,
    action: string,
    targetType: string,
    targetId: string,
    reason = "",
    diffJson: Record<string, unknown> = {},
  ): Promise<Record<string, unknown>> {
    const prevHash = this.auditLogs.length ? String(this.auditLogs[this.auditLogs.length - 1].entry_hash) : "GENESIS";
    const seq = this.auditLogs.length + 1;
    const payloadObj = {
      action,
      actor_id: actorId,
      actor_role: actorRole,
      diff: diffJson,
      prev_hash: prevHash,
      reason,
      seq,
      target_id: targetId,
      target_type: targetType,
    };
    const entryHash = crypto.createHash("sha256").update(JSON.stringify(payloadObj), "utf-8").digest("hex");
    const entry = {
      seq,
      actor_id: actorId,
      actor_role: actorRole,
      action,
      target_type: targetType,
      target_id: targetId,
      reason,
      diff_json: diffJson,
      prev_hash: prevHash,
      entry_hash: entryHash,
      created_at: nowIso(),
    };
    this.auditLogs.push(entry);
    return { ...entry };
  }

  async listAuditLogs(limit = 100): Promise<Record<string, unknown>[]> {
    return this.auditLogs.slice(-limit).reverse().map((x) => ({ ...x }));
  }

  async getIdempotency(key: string, userId: number) {
    return this.idempotency.get(`${key}:${userId}`) || null;
  }

  async saveIdempotency(key: string, userId: number, responseCode: number, responseBody: Record<string, unknown>): Promise<void> {
    this.idempotency.set(`${key}:${userId}`, { response_code: responseCode, response_body: responseBody });
  }

  async enqueueOutbox(eventType: string, recipientId: number | null, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const ev = {
      id: crypto.randomUUID(),
      event_type: eventType,
      recipient_id: recipientId,
      payload,
      status: "pending",
      attempts: 0,
      last_error: "",
      created_at: nowIso(),
    };
    this.outbox.push(ev);
    return { ...ev };
  }

  async getAnalyticsSummary(): Promise<Record<string, number>> {
    const reqs = Array.from(this.requests.values());
    const deals = Array.from(this.deals.values());
    const reps = Array.from(this.reports.values());
    return {
      total_users: this.users.size,
      total_requests: reqs.length,
      pending_moderation: reqs.filter((r) => r.status === "pending_moderation").length,
      published_requests: reqs.filter((r) => r.status === "published").length,
      total_responses: this.responses.size,
      active_deals: deals.filter((d) => ["active", "submitted", "revision_requested"].includes(d.status)).length,
      completed_deals: deals.filter((d) => d.status === "completed").length,
      open_reports: reps.filter((r) => ["open", "escalated"].includes(String(r.status))).length,
    };
  }

  seedBetaData(primaryOwnerId = 5376662157): void {
    if (this.requests.size > 0) return;
    const now = nowIso();
    const demoUsers: Array<{ id: number; name: string; role: string; skills: string[]; bio: string }> = [
      { id: 9001001, name: "MedClinic Tashkent", role: "employer", skills: ["healthcare", "crm"], bio: "Сеть многопрофильных клиник в Ташкенте." },
      { id: 9001002, name: "SilkRoad Logistics", role: "employer", skills: ["logistics", "b2b"], bio: "Международные грузоперевозки по СНГ и Центральной Азии." },
      { id: 9001003, name: "Alisher Karimov", role: "employer", skills: ["ecommerce", "retail"], bio: "Предприниматель, развитие магазинов на Uzum Market." },
      { id: 9001004, name: "Dilnoza Rakhimova", role: "worker", skills: ["figma", "ui-ux", "prototyping"], bio: "Продуктовый дизайнер с опытом 4 года (SaaS и финтех)." },
      { id: 9001005, name: "UzTech Retail", role: "employer", skills: ["marketing", "analytics"], bio: "Розничная сеть цифровой техники." },
      { id: primaryOwnerId, name: "Abdulaziz (Owner)", role: "worker", skills: ["python", "telegram-bots", "fastapi"], bio: "Основатель платформы JobFinder, разработка ботов и веб-сервисов." },
    ];

    for (const du of demoUsers) {
      const roles = ["worker", "employer"];
      if (this.owners.has(du.id) || du.id === primaryOwnerId) roles.push("owner", "admin");
      this.users.set(du.id, {
        telegram_id: du.id,
        language_code: "ru",
        display_name: du.name,
        active_role: du.role,
        roles: Array.from(new Set(roles)),
        jurisdiction_code: "UZ",
        age_band: "adult_18_plus",
        trust_level: "verified",
        risk_score: 0,
        skills: du.skills,
        interests: [],
        bio: du.bio,
        xp: du.id === primaryOwnerId ? 180 : 120,
        level: 2,
        study_pause: false,
        quiet_start_hour: 22,
        quiet_end_hour: 8,
        weekly_hour_limit: 40,
        onboarding_done: true,
        is_banned: false,
        ban_reason: null,
        bot_reachable: true,
        referral_code: `JF${String(du.id).slice(-6)}`,
        created_at: now,
        last_seen_at: now,
      });
    }

    const betaOrders = [
      {
        id: "11111111-1111-4111-8111-111111111101",
        requester_id: 9001001,
        title: "Telegram-бот для записи пациентов в клинику (aiogram 3 + PostgreSQL)",
        description: "Требуется бот с выбором филиала, специалиста, свободного времени и автоматическим напоминанием за 2 часа до приёма. Нужна админ-выгрузка записей.",
        expected_result: "Репозиторий с кодом, инструкция запуска и развёрнутый тестовый бот.",
        category_id: "dev",
        tags: ["bot", "python", "dev"],
        budget_amount_minor: 2400000,
        estimated_hours: 18,
        responses_count: 4,
        is_official: true,
      },
      {
        id: "11111111-1111-4111-8111-111111111102",
        requester_id: 9001002,
        title: "Редизайн корпоративного лендинга для логистической компании",
        description: "Разработать чистый B2B-дизайн главной страницы в Figma (десктоп + мобильная версия): калькулятор доставки, тарифная сетка, кейсы перевозок по СНГ.",
        expected_result: "Макет в Figma с UI-китом и адаптивом для передачи в разработку.",
        category_id: "design",
        tags: ["design", "web"],
        budget_amount_minor: 1800000,
        estimated_hours: 14,
        responses_count: 6,
        is_official: false,
      },
      {
        id: "11111111-1111-4111-8111-111111111103",
        requester_id: 9001005,
        title: "Интеграция AmoCRM с Google Таблицами и Telegram-уведомлениями",
        description: "При переходе сделки на этап оплаты данные клиента должны автоматически попадать в отчётную таблицу и отправляться руководителю отдела продаж.",
        expected_result: "Рабочий webhook-сервис и документация по настройке.",
        category_id: "dev",
        tags: ["bot", "dev"],
        budget_amount_minor: 1100000,
        estimated_hours: 8,
        responses_count: 3,
        is_official: true,
      },
      {
        id: "11111111-1111-4111-8111-111111111104",
        requester_id: 9001003,
        title: "Инфографика карточек товаров для Uzum Market (10 слайдов)",
        description: "Линейка бытовой техники: выдержанный коммерческий стиль, акцент на характеристиках, сравнительные таблицы и читаемая типографика на RU и UZ.",
        expected_result: "10 слайдов PNG 1080x1440 и редактируемые исходники.",
        category_id: "design",
        tags: ["design", "smm"],
        budget_amount_minor: 650000,
        estimated_hours: 6,
        responses_count: 5,
        is_official: false,
      },
      {
        id: "11111111-1111-4111-8111-111111111105",
        requester_id: 9001002,
        title: "Юридический и деловой перевод договора поставки (RU → UZ, 14 стр.)",
        description: "Необходим точный перевод коммерческого контракта на узбекский язык (латиница) с сохранением терминологии и табличного форматирования в DOCX.",
        expected_result: "Вычитанный документ DOCX и глоссарий ключевых терминов.",
        category_id: "texts",
        tags: ["translate", "texts"],
        budget_amount_minor: 520000,
        estimated_hours: 5,
        responses_count: 2,
        is_official: false,
      },
      {
        id: "11111111-1111-4111-8111-111111111106",
        requester_id: 9001005,
        title: "Настройка таргетированной рекламы для автосервиса в Ташкенте",
        description: "Запуск лидогенерации в Instagram/Meta: сегментация по районам города, 4 рекламных креатива, настройка передачи заявок в CRM.",
        expected_result: "Запущенная рекламная кампания и отчёт по первым 7 дням.",
        category_id: "smm",
        tags: ["smm"],
        budget_amount_minor: 1500000,
        estimated_hours: 10,
        responses_count: 4,
        is_official: true,
      },
      {
        id: "11111111-1111-4111-8111-111111111107",
        requester_id: 9001001,
        title: "Монтаж 6 экспертных Reels для медицинского центра",
        description: "Исходники сняты на студийную камеру: требуется динамичный монтаж, чистая цветокоррекция, субтитры на русском и узбекском языках.",
        expected_result: "6 готовых вертикальных роликов 1080x1920 в MP4.",
        category_id: "video",
        tags: ["video", "smm"],
        budget_amount_minor: 900000,
        estimated_hours: 8,
        responses_count: 3,
        is_official: false,
      },
      {
        id: "11111111-1111-4111-8111-111111111108",
        requester_id: 9001003,
        title: "Аудит юзабилити и скорости загрузки интернет-магазина",
        description: "Провести технический и UX-аудит витрины: выявить узкие места в воронке оформления заказа и подготовить список приоритетных улучшений.",
        expected_result: "Отчёт в PDF/Notion с конкретными рекомендациями.",
        category_id: "education",
        tags: ["web"],
        budget_amount_minor: 750000,
        estimated_hours: 6,
        responses_count: 2,
        is_official: false,
      },
    ];

    betaOrders.forEach((o, idx) => {
      const created = new Date(Date.now() - (idx + 1) * 3_600_000).toISOString();
      this.requests.set(o.id, {
        id: o.id,
        requester_id: o.requester_id,
        kind: "request",
        title: o.title,
        description: o.description,
        expected_result: o.expected_result,
        category_id: o.category_id,
        tags: o.tags,
        budget_amount_minor: o.budget_amount_minor,
        budget_max_minor: o.budget_amount_minor,
        currency: "UZS",
        budget_mode: "fixed",
        estimated_hours: o.estimated_hours,
        max_responses: 10,
        responses_count: o.responses_count,
        status: "published",
        risk_score: 0,
        risk_reasons: [],
        minor_safe: true,
        allowed_age_bands: ["adult_18_plus"],
        language: "ru",
        is_official: o.is_official,
        moderation_note: "Approved beta order",
        search_text: normalizeSearchTokens(`${o.title} ${o.description} ${o.tags.join(" ")}`),
        version: 1,
        created_at: created,
        updated_at: created,
        published_at: created,
        expires_at: addDaysIso(14),
      });
    });

    // Seed 3 realistic deals linked to primaryOwnerId across active, submitted, completed states
    const dealSpecs = [
      {
        reqId: "22222222-2222-4222-8222-222222222201",
        respId: "33333333-3333-4333-8333-333333333301",
        dealId: "44444444-4444-4444-8444-444444444401",
        employerId: 9001001,
        workerId: primaryOwnerId,
        title: "Интеграция AmoCRM + Telegram-уведомления для отдела продаж",
        amount: 1100000,
        status: "active",
        items: [
          { label: "Подключение webhook AmoCRM", done: true },
          { label: "Форматирование отчёта в Google Sheets", done: true },
          { label: "Тестирование уведомлений и передача доступа", done: false },
        ],
        submissionNote: "",
        msgs: [
          { sender: 0, sys: true, body: "Сделка зафиксирована. Переписка и приёмка результата проходят внутри JobFinder." },
          { sender: 9001001, sys: false, body: "Здравствуйте! Доступ к тестовой воронке AmoCRM выдали, ждём первый тест вебхука." },
          { sender: primaryOwnerId, sys: false, body: "Принял в работу. Авторизацию настроил, сегодня к 18:00 покажу тестовую выгрузку в таблицу." },
        ],
      },
      {
        reqId: "22222222-2222-4222-8222-222222222202",
        respId: "33333333-3333-4333-8333-333333333302",
        dealId: "44444444-4444-4444-8444-444444444402",
        employerId: primaryOwnerId,
        workerId: 9001004,
        title: "UI/UX аудит и прототип личного кабинета B2B-клиента",
        amount: 1650000,
        status: "submitted",
        items: [
          { label: "Анализ текущего пользовательского пути", done: true },
          { label: "Прототип ключевых экранов в Figma", done: true },
          { label: "Финальное согласование заказчиком", done: false },
        ],
        submissionNote: "Подготовлен интерактивный прототип (8 экранов) и перечень из 14 рекомендаций по повышению конверсии.",
        msgs: [
          { sender: 0, sys: true, body: "Сделка открыта. Исполнитель приступил к аудиту." },
          { sender: 9001004, sys: false, body: "Отправила интерактивный прототип и отчёт по UX на финальную проверку." },
        ],
      },
      {
        reqId: "22222222-2222-4222-8222-222222222203",
        respId: "33333333-3333-4333-8333-333333333303",
        dealId: "44444444-4444-4444-8444-444444444403",
        employerId: 9001003,
        workerId: primaryOwnerId,
        title: "Автоматизация прайс-листов и парсинг остатков (Python)",
        amount: 850000,
        status: "completed",
        items: [
          { label: "Сбор данных от поставщиков", done: true },
          { label: "Выгрузка в формат маркетплейса", done: true },
        ],
        submissionNote: "Скрипт сдан и протестирован на 1 400 товарных позициях.",
        msgs: [
          { sender: 0, sys: true, body: "Сделка успешно завершена. Заказчик подтвердил выполнение всех этапов." },
        ],
      },
    ];

    for (const ds of dealSpecs) {
      this.requests.set(ds.reqId, {
        id: ds.reqId,
        requester_id: ds.employerId,
        kind: "request",
        title: ds.title,
        description: ds.title,
        expected_result: "Сдача результата по чек-листу",
        category_id: "dev",
        tags: ["dev"],
        budget_amount_minor: ds.amount,
        budget_max_minor: ds.amount,
        currency: "UZS",
        budget_mode: "fixed",
        estimated_hours: 8,
        max_responses: 10,
        responses_count: 1,
        status: "converted_to_deal",
        risk_score: 0,
        risk_reasons: [],
        minor_safe: true,
        allowed_age_bands: ["adult_18_plus"],
        language: "ru",
        is_official: false,
        moderation_note: "",
        search_text: normalizeSearchTokens(ds.title),
        version: 2,
        created_at: now,
        updated_at: now,
        published_at: now,
        expires_at: addDaysIso(14),
      });
      this.responses.set(ds.respId, {
        id: ds.respId,
        request_id: ds.reqId,
        responder_id: ds.workerId,
        message: "Готов выполнить задачу в указанный срок с фиксацией этапов.",
        price_amount_minor: ds.amount,
        currency: "UZS",
        eta_days: 3,
        portfolio_note: "",
        quality_score: 90,
        status: "accepted",
        created_at: now,
        updated_at: now,
      });
      this.deals.set(ds.dealId, {
        id: ds.dealId,
        request_id: ds.reqId,
        response_id: ds.respId,
        employer_id: ds.employerId,
        worker_id: ds.workerId,
        title: ds.title,
        amount_minor: ds.amount,
        currency: "UZS",
        status: ds.status,
        max_revisions: 2,
        revisions_used: 0,
        acceptance_items: ds.items,
        submission_note: ds.submissionNote,
        submission_url: "",
        submission_ver: ds.status === "active" ? 0 : 1,
        safety_frozen: false,
        version: 1,
        created_at: now,
        updated_at: now,
        completed_at: ds.status === "completed" ? now : null,
      });
      this.dealMessages.set(
        ds.dealId,
        ds.msgs.map((m) => ({
          id: crypto.randomUUID(),
          deal_id: ds.dealId,
          sender_id: m.sender || ds.employerId,
          body: m.body,
          is_system: m.sys,
          blocked_reason: "",
          risk_flags: [],
          created_at: now,
        })),
      );
    }
  }
}
