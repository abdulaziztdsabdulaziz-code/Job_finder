import { DomainError, ErrorCode } from "../domain/errors.js";
import { scanTextSafety, validateSafeUrl } from "../domain/safety.js";
import { validateTransition } from "../domain/stateMachines.js";
import type { DealRecord, InMemoryRepo, UserRecord } from "../repositories/memory.js";

export class DealsService {
  constructor(private readonly repo: InMemoryRepo) {}

  async getDealChecked(dealId: string, actor: UserRecord): Promise<DealRecord> {
    const deal = await this.repo.getDeal(dealId);
    if (!deal) throw new DomainError(ErrorCode.NOT_FOUND, 404, "err.not_found");
    const uid = actor.telegram_id;
    const roles = new Set(actor.roles || []);
    const isStaff = ["moderator_safety", "admin", "owner"].some((r) => roles.has(r));
    if (uid !== deal.employer_id && uid !== deal.worker_id && !isStaff) {
      throw new DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role");
    }
    return deal;
  }

  async submitWork(dealId: string, worker: UserRecord, note: string, linkUrl = ""): Promise<DealRecord> {
    const deal = await this.getDealChecked(dealId, worker);
    if (deal.worker_id !== worker.telegram_id) {
      throw new DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role");
    }
    if (deal.safety_frozen) {
      throw new DomainError(ErrorCode.SAFETY_BLOCKED, 423, "err.safety_blocked", "Deal is frozen for safety review");
    }
    const [ok, err] = validateSafeUrl(linkUrl);
    if (!ok) throw new DomainError(ErrorCode.VALIDATION_ERROR, 400, "err.validation", err);
    validateTransition("deal", deal.status, "submitted", new Set(["worker"]));

    const nextVer = Number(deal.submission_ver || 0) + 1;
    const upd = await this.repo.updateDeal(dealId, {
      status: "submitted",
      submission_note: note.trim(),
      submission_url: linkUrl.trim(),
      submission_ver: nextVer,
    });
    await this.repo.addDealMessage({
      deal_id: dealId,
      sender_id: worker.telegram_id,
      body: `Работа сдана (версия ${nextVer}): ${note.trim().slice(0, 200)}`,
      is_system: true,
    });
    await this.repo.enqueueOutbox("deal.submitted", deal.employer_id, { deal_id: dealId, title: deal.title });
    return upd!;
  }

  async requestRevision(dealId: string, employer: UserRecord, reason: string): Promise<DealRecord> {
    const deal = await this.getDealChecked(dealId, employer);
    if (deal.employer_id !== employer.telegram_id) {
      throw new DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role");
    }
    if (Number(deal.revisions_used || 0) >= Number(deal.max_revisions || 2)) {
      throw new DomainError(ErrorCode.CONFLICT, 409, "err.conflict", "Maximum revisions reached; open a dispute if needed");
    }
    validateTransition("deal", deal.status, "revision_requested", new Set(["employer"]));
    const upd = await this.repo.updateDeal(dealId, {
      status: "revision_requested",
      revisions_used: Number(deal.revisions_used || 0) + 1,
    });
    await this.repo.addDealMessage({
      deal_id: dealId,
      sender_id: employer.telegram_id,
      body: `Запрошена доработка: ${reason.trim().slice(0, 300)}`,
      is_system: true,
    });
    await this.repo.enqueueOutbox("deal.revision", deal.worker_id, { deal_id: dealId, title: deal.title });
    return upd!;
  }

  async completeDeal(dealId: string, employer: UserRecord): Promise<DealRecord> {
    const deal = await this.getDealChecked(dealId, employer);
    if (deal.employer_id !== employer.telegram_id) {
      throw new DomainError(ErrorCode.FORBIDDEN_ROLE, 403, "err.forbidden_role");
    }
    validateTransition("deal", deal.status, "accepted", new Set(["employer"]));
    validateTransition("deal", "accepted", "completed", new Set(["employer"]));
    const upd = await this.repo.updateDeal(dealId, {
      status: "completed",
      completed_at: new Date().toISOString(),
    });
    const worker = await this.repo.getUser(deal.worker_id);
    if (worker) {
      const newXp = Number(worker.xp || 0) + 100;
      await this.repo.updateUser(worker.telegram_id, { xp: newXp, level: Math.max(1, 1 + Math.floor(newXp / 100)) });
    }
    await this.repo.enqueueOutbox("deal.completed", deal.worker_id, { deal_id: dealId, title: deal.title });
    return upd!;
  }

  async sendMessage(dealId: string, sender: UserRecord, body: string) {
    const flags = await this.repo.getFeatureFlags();
    if (flags.kill_switch_freeze_chats?.enabled === true) {
      throw new DomainError(ErrorCode.FEATURE_DISABLED, 503, "err.feature_disabled", "Chats temporarily paused");
    }
    const deal = await this.getDealChecked(dealId, sender);
    if (deal.safety_frozen) {
      throw new DomainError(ErrorCode.SAFETY_BLOCKED, 423, "err.safety_blocked", "Chat is frozen for safety review");
    }
    const scan = scanTextSafety(body, "chat");
    if (scan.blocked) {
      await this.repo.createReport({
        reporter_id: sender.telegram_id,
        target_type: "deal",
        target_id: dealId,
        reason_code: scan.triggers.join(",") || "chat_safety_violation",
        details: "Auto-flagged chat message",
        severity: scan.riskScore < 80 ? "high" : "critical",
      });
      if (scan.riskScore >= 80) {
        await this.repo.updateDeal(dealId, { safety_frozen: true });
      }
      throw new DomainError(ErrorCode.SAFETY_BLOCKED, 422, "err.safety_blocked", scan.reasonsRu.join("; "));
    }
    const msg = await this.repo.addDealMessage({
      deal_id: dealId,
      sender_id: sender.telegram_id,
      body: body.trim(),
      is_system: false,
      blocked_reason: "",
      risk_flags: scan.triggers,
    });
    const recipient = sender.telegram_id === deal.employer_id ? deal.worker_id : deal.employer_id;
    await this.repo.enqueueOutbox("deal.new_message", recipient, { deal_id: dealId, title: deal.title });
    return msg;
  }

  async triggerUncomfortable(dealId: string, actor: UserRecord) {
    await this.getDealChecked(dealId, actor);
    await this.repo.updateDeal(dealId, { safety_frozen: true });
    const report = await this.repo.createReport({
      reporter_id: actor.telegram_id,
      target_type: "deal",
      target_id: dealId,
      reason_code: "uncomfortable_panic",
      details: "User pressed 'Мне некомфортно' safety button",
      severity: "critical",
    });
    await this.repo.addDealMessage({
      deal_id: dealId,
      sender_id: actor.telegram_id,
      body: "Диалог временно приостановлен проверкой безопасности.",
      is_system: true,
    });
    await this.repo.enqueueOutbox("safety.panic_alert", null, { deal_id: dealId, report_id: report.id });
    return { frozen: true, report_id: report.id };
  }

  async submitReview(dealId: string, author: UserRecord, rating: number, comment = "") {
    const deal = await this.getDealChecked(dealId, author);
    if (deal.status !== "completed") {
      throw new DomainError(ErrorCode.INVALID_TRANSITION, 409, "err.invalid_transition", "Review allowed only after completion");
    }
    const targetId = author.telegram_id === deal.employer_id ? deal.worker_id : deal.employer_id;
    return this.repo.createReview({
      deal_id: dealId,
      author_id: author.telegram_id,
      target_id: targetId,
      rating,
      quality_score: rating,
      timely_score: rating,
      comm_score: rating,
      comment: comment.trim(),
    });
  }
}
