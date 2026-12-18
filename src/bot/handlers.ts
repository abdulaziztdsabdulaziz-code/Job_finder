import type { Settings } from "../config.js";
import { scanTextSafety } from "../domain/safety.js";
import type { InMemoryRepo, UserRecord } from "../repositories/memory.js";
import { computeEarnPath } from "../services/platform.js";
import type { RequestsService } from "../services/requestsService.js";
import type { TelegramBotClient } from "./api.js";
import { type BotLang, bt, escapeBotHtml, progressDots } from "./i18n.js";
import { BOT_ICONS } from "./icons.js";
import {
  cb,
  type InlineKeyboard,
  langKeyboard,
  mainMenuKeyboard,
  onboardingKeyboard,
  roleKeyboard,
  supportKeyboard,
} from "./keyboards.js";

interface FsmState {
  step:
    | "idle"
    | "check_wait"
    | "apply_wait"
    | "req_title"
    | "req_cat"
    | "req_desc"
    | "req_preview"
    | "sup_report_wait";
  expiresAt: number;
  applyReqId?: string;
  applyDraft?: string;
  reqDraft?: {
    title?: string;
    categoryId?: string;
    description?: string;
    budget?: number;
  };
}

const FSM_TTL_MS = 30 * 60 * 1000;

export class TelegramBotRouter {
  private readonly fsm = new Map<number, FsmState>();
  // Short ID map for UUID requests so callback_data stays well under 64 bytes
  private readonly shortReqIds = new Map<string, string>();
  private shortSeq = 1;

  constructor(
    private readonly deps: {
      settings: Settings;
      repo: InMemoryRepo;
      requestsSvc: RequestsService;
      botApi: TelegramBotClient;
    },
  ) {}

  private shortIdFor(uuid: string): string {
    for (const [k, v] of this.shortReqIds.entries()) {
      if (v === uuid) return k;
    }
    const key = String(this.shortSeq++);
    this.shortReqIds.set(key, uuid);
    return key;
  }

  private resolveReqId(token: string): string {
    return this.shortReqIds.get(token) || token;
  }

  private getFsm(userId: number): FsmState | null {
    const st = this.fsm.get(userId);
    if (!st) return null;
    if (Date.now() > st.expiresAt) {
      this.fsm.delete(userId);
      return null;
    }
    return st;
  }

  private setFsm(userId: number, next: Omit<FsmState, "expiresAt">): void {
    this.fsm.set(userId, { ...next, expiresAt: Date.now() + FSM_TTL_MS });
  }

  private clearFsm(userId: number): void {
    this.fsm.delete(userId);
  }

  private miniAppUrl(): string | undefined {
    const base = this.deps.settings.publicBaseUrl;
    return base ? `${base}/app/` : undefined;
  }

  private async sendOrEdit(
    chatId: number,
    messageId: number | undefined,
    text: string,
    keyboard?: InlineKeyboard,
  ): Promise<void> {
    const payload: Record<string, unknown> = {
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    };
    if (keyboard) payload.reply_markup = { inline_keyboard: keyboard };
    if (messageId) {
      await this.deps.botApi.call("editMessageText", { ...payload, message_id: messageId });
    } else {
      await this.deps.botApi.call("sendMessage", payload);
    }
  }

  private async getUserLang(user: UserRecord): Promise<BotLang> {
    return user.language_code === "uz" ? "uz" : "ru";
  }

  async handleUpdate(update: Record<string, unknown>): Promise<void> {
    if (update.message && typeof update.message === "object") {
      await this.handleMessage(update.message as Record<string, unknown>);
      return;
    }
    if (update.callback_query && typeof update.callback_query === "object") {
      await this.handleCallback(update.callback_query as Record<string, unknown>);
    }
  }

  private async handleMessage(msg: Record<string, unknown>): Promise<void> {
    const from = msg.from as Record<string, unknown> | undefined;
    const chat = msg.chat as Record<string, unknown> | undefined;
    if (!from || !chat || chat.type !== "private") return;

    const userId = Number(from.id);
    const chatId = Number(chat.id);
    const text = typeof msg.text === "string" ? msg.text.trim() : "";
    const user = await this.deps.repo.touchUser(
      userId,
      typeof from.language_code === "string" ? from.language_code : null,
      typeof from.first_name === "string" ? from.first_name : null,
    );
    const lang = await this.getUserLang(user);

    if (text.startsWith("/")) {
      const cmd = text.split(/\s+/)[0].split("@")[0].toLowerCase();
      this.clearFsm(userId);
      if (cmd === "/start") {
        if (this.deps.settings.publicBaseUrl) {
          const bannerUrl = `${this.deps.settings.publicBaseUrl}/brand-export/banner-wide-${lang}.png`;
          await this.deps.botApi.call("sendPhoto", { chat_id: chatId, photo: bannerUrl }).catch(() => {});
        }
        await this.sendOrEdit(chatId, undefined, `${bt(lang, "welcome")}\n\n${bt(lang, "choose_lang")}`, langKeyboard(userId));
        return;
      }
      if (cmd === "/menu") {
        await this.sendOrEdit(chatId, undefined, bt(lang, "menu_title"), mainMenuKeyboard(userId, lang, this.miniAppUrl()));
        return;
      }
      if (cmd === "/requests") {
        await this.renderBoard(chatId, undefined, user, 0);
        return;
      }
      if (cmd === "/request") {
        this.setFsm(userId, { step: "req_title", reqDraft: {} });
        await this.sendOrEdit(chatId, undefined, bt(lang, "req_step_1"), [
          [{ text: bt(lang, "btn_cancel"), callback_data: cb(userId, "menu") }],
        ]);
        return;
      }
      if (cmd === "/myrequests") {
        await this.renderMyRequests(chatId, undefined, user);
        return;
      }
      if (cmd === "/check") {
        this.setFsm(userId, { step: "check_wait" });
        await this.sendOrEdit(chatId, undefined, bt(lang, "check_prompt"), [
          [{ text: bt(lang, "btn_back"), callback_data: cb(userId, "menu") }],
        ]);
        return;
      }
      if (cmd === "/path") {
        await this.renderPath(chatId, undefined, user);
        return;
      }
      if (cmd === "/help") {
        await this.renderSupport(chatId, undefined, userId, lang);
        return;
      }
    }

    const st = this.getFsm(userId);
    if (!st) {
      await this.sendOrEdit(chatId, undefined, bt(lang, "menu_title"), mainMenuKeyboard(userId, lang, this.miniAppUrl()));
      return;
    }

    if (st.step === "check_wait") {
      await this.handleCheckText(chatId, userId, lang, text);
      return;
    }

    if (st.step === "apply_wait" && st.applyReqId) {
      if (text.length < 10) {
        this.setFsm(userId, { ...st, applyDraft: text });
        await this.sendOrEdit(chatId, undefined, bt(lang, "apply_err"), [
          [{ text: bt(lang, "btn_back"), callback_data: cb(userId, "board", "0") }],
        ]);
        return;
      }
      try {
        await this.deps.requestsSvc.submitResponse({
          requestId: st.applyReqId,
          worker: user,
          message: text,
          priceAmountMinor: 0,
          etaDays: 3,
        });
        this.clearFsm(userId);
        await this.sendOrEdit(chatId, undefined, bt(lang, "apply_ok"), [
          [{ text: bt(lang, "btn_menu"), callback_data: cb(userId, "menu") }],
        ]);
      } catch (err) {
        const msgErr = err instanceof Error ? escapeBotHtml(err.message) : "";
        await this.sendOrEdit(chatId, undefined, `${bt(lang, "apply_err")}\n\n<i>${msgErr}</i>`, [
          [{ text: bt(lang, "btn_back"), callback_data: cb(userId, "board", "0") }],
        ]);
      }
      return;
    }

    if (st.step === "req_title") {
      if (text.length < 4 || text.length > 120) {
        await this.sendOrEdit(chatId, undefined, bt(lang, "req_step_1"), [
          [{ text: bt(lang, "btn_cancel"), callback_data: cb(userId, "menu") }],
        ]);
        return;
      }
      this.setFsm(userId, { step: "req_cat", reqDraft: { ...(st.reqDraft || {}), title: text } });
      await this.renderReqCategoryStep(chatId, undefined, userId, lang);
      return;
    }

    if (st.step === "req_desc") {
      const parts = text.split("\n").filter(Boolean);
      const maybeBudget = parts.length > 1 && /^\d[\d\s]{2,}$/.test(parts[parts.length - 1])
        ? Number(parts.pop()!.replace(/\s+/g, ""))
        : 0;
      const desc = parts.join("\n").trim();
      if (desc.length < 10) {
        await this.sendOrEdit(chatId, undefined, bt(lang, "req_step_3"), [
          [{ text: bt(lang, "btn_back"), callback_data: cb(userId, "req_step", "2") }],
        ]);
        return;
      }
      const draft = { ...(st.reqDraft || {}), description: desc, budget: maybeBudget };
      this.setFsm(userId, { step: "req_preview", reqDraft: draft });
      const preview = `${bt(lang, "req_step_4")}\n\n<b>${escapeBotHtml(draft.title)}</b>\n${escapeBotHtml(desc.slice(0, 260))}\n${lang === "uz" ? "Budjet" : "Бюджет"}: ${maybeBudget > 0 ? maybeBudget.toLocaleString("ru-RU") + " UZS" : (lang === "uz" ? "Kelishilgan" : "По договорённости")}`;
      await this.sendOrEdit(chatId, undefined, preview, [
        [
          { text: lang === "uz" ? "Yuborish" : "Отправить", callback_data: cb(userId, "req_pub") },
          { text: bt(lang, "btn_back"), callback_data: cb(userId, "req_step", "3") },
        ],
      ]);
      return;
    }

    if (st.step === "sup_report_wait") {
      const clean = escapeBotHtml(text.slice(0, 500));
      this.clearFsm(userId);
      const template = lang === "uz"
        ? `<b>Tayyor murojaat matni</b>\n\nQuyidagi matnni ${escapeBotHtml(this.deps.settings.supportTelegramHandle)} ga yuboring:\n\n<code>Xavfli taklif (ID ${userId}): ${clean}</code>`
        : `<b>Готовый текст для администратора</b>\n\nПерешли сообщение в ${escapeBotHtml(this.deps.settings.supportTelegramHandle)}:\n\n<code>Опасное предложение (ID ${userId}): ${clean}</code>`;
      await this.sendOrEdit(chatId, undefined, template, [
        [{ text: lang === "uz" ? "Telegramga yozish" : "Написать в Telegram", url: this.deps.settings.supportTelegramUrl }],
        [{ text: bt(lang, "btn_menu"), callback_data: cb(userId, "menu") }],
      ]);
    }
  }

  private async handleCallback(cq: Record<string, unknown>): Promise<void> {
    const id = String(cq.id || "");
    const from = cq.from as Record<string, unknown> | undefined;
    const msg = cq.message as Record<string, unknown> | undefined;
    const data = String(cq.data || "");

    await this.deps.botApi.call("answerCallbackQuery", { callback_query_id: id });
    if (!from || !msg) return;

    const userId = Number(from.id);
    const chatId = Number((msg.chat as Record<string, unknown>)?.id);
    const messageId = Number(msg.message_id);

    const user = await this.deps.repo.touchUser(
      userId,
      typeof from.language_code === "string" ? from.language_code : null,
      typeof from.first_name === "string" ? from.first_name : null,
    );
    let lang = await this.getUserLang(user);

    // Enforce user token binding
    if (!data.startsWith(`u${userId}:`)) {
      await this.sendOrEdit(chatId, messageId, bt(lang, "lost_fsm"), mainMenuKeyboard(userId, lang, this.miniAppUrl()));
      return;
    }

    const parts = data.slice(`u${userId}:`.length).split(":");
    const action = parts[0];
    const arg = parts.slice(1).join(":");

    if (action === "menu") {
      this.clearFsm(userId);
      await this.sendOrEdit(chatId, messageId, bt(lang, "menu_title"), mainMenuKeyboard(userId, lang, this.miniAppUrl()));
      return;
    }

    if (action === "setlang") {
      const nextLang: BotLang = arg === "uz" ? "uz" : "ru";
      await this.deps.repo.updateUser(userId, { language_code: nextLang });
      lang = nextLang;
      await this.sendOrEdit(chatId, messageId, bt(lang, "choose_role"), roleKeyboard(userId, lang));
      return;
    }

    if (action === "setrole") {
      const role = arg === "employer" ? "employer" : "worker";
      await this.deps.repo.updateUser(userId, { active_role: role });
      await this.sendOrEdit(chatId, messageId, bt(lang, "onb_1"), onboardingKeyboard(userId, lang, 1));
      return;
    }

    if (action === "onb") {
      const stepNum = Number(arg) || 2;
      const key = stepNum === 2 ? "onb_2" : "onb_3";
      await this.sendOrEdit(chatId, messageId, bt(lang, key), onboardingKeyboard(userId, lang, stepNum));
      return;
    }

    if (action === "interests") {
      await this.renderInterests(chatId, messageId, user);
      return;
    }

    if (action === "togint") {
      const current = new Set(user.interests || []);
      if (current.has(arg)) current.delete(arg);
      else if (current.size < 3) current.add(arg);
      const updated = await this.deps.repo.updateUser(userId, { interests: Array.from(current) });
      await this.renderInterests(chatId, messageId, updated);
      return;
    }

    if (action === "saveint") {
      await this.deps.repo.updateUser(userId, { onboarding_done: true });
      await this.sendOrEdit(chatId, messageId, bt(lang, "menu_title"), mainMenuKeyboard(userId, lang, this.miniAppUrl()));
      return;
    }

    if (action === "board") {
      await this.renderBoard(chatId, messageId, user, Number(arg) || 0);
      return;
    }

    if (action === "req") {
      const reqId = this.resolveReqId(arg);
      await this.renderRequestCard(chatId, messageId, user, reqId);
      return;
    }

    if (action === "apply") {
      const reqId = this.resolveReqId(arg);
      this.setFsm(userId, { step: "apply_wait", applyReqId: reqId });
      await this.sendOrEdit(chatId, messageId, bt(lang, "apply_prompt"), [
        [{ text: bt(lang, "btn_back"), callback_data: cb(userId, "board", "0") }],
      ]);
      return;
    }

    if (action === "rep") {
      const reqId = this.resolveReqId(arg);
      await this.deps.repo.createReport({
        reporter_id: userId,
        target_type: "request",
        target_id: reqId,
        reason_code: "suspicious_request",
        details: "Reported from Telegram Bot",
        severity: "high",
      });
      const txt = lang === "uz" ? "Shikoyat moderatorlarga yuborildi." : "Жалоба отправлена модераторам.";
      await this.sendOrEdit(chatId, messageId, txt, [[{ text: bt(lang, "btn_back"), callback_data: cb(userId, "board", "0") }]]);
      return;
    }

    if (action === "newreq") {
      this.setFsm(userId, { step: "req_title", reqDraft: {} });
      await this.sendOrEdit(chatId, messageId, bt(lang, "req_step_1"), [
        [{ text: bt(lang, "btn_cancel"), callback_data: cb(userId, "menu") }],
      ]);
      return;
    }

    if (action === "req_step") {
      const st = this.getFsm(userId);
      if (!st) {
        await this.sendOrEdit(chatId, messageId, bt(lang, "lost_fsm"), mainMenuKeyboard(userId, lang, this.miniAppUrl()));
        return;
      }
      if (arg === "2") {
        this.setFsm(userId, { ...st, step: "req_cat" });
        await this.renderReqCategoryStep(chatId, messageId, userId, lang);
      } else if (arg === "3") {
        this.setFsm(userId, { ...st, step: "req_desc" });
        await this.sendOrEdit(chatId, messageId, bt(lang, "req_step_3"), [
          [{ text: bt(lang, "btn_back"), callback_data: cb(userId, "req_step", "2") }],
        ]);
      }
      return;
    }

    if (action === "req_cat") {
      const st = this.getFsm(userId);
      if (!st) {
        await this.sendOrEdit(chatId, messageId, bt(lang, "lost_fsm"), mainMenuKeyboard(userId, lang, this.miniAppUrl()));
        return;
      }
      this.setFsm(userId, { step: "req_desc", reqDraft: { ...(st.reqDraft || {}), categoryId: arg } });
      await this.sendOrEdit(chatId, messageId, bt(lang, "req_step_3"), [
        [{ text: bt(lang, "btn_back"), callback_data: cb(userId, "req_step", "2") }],
      ]);
      return;
    }

    if (action === "req_pub") {
      const st = this.getFsm(userId);
      if (!st?.reqDraft?.title || !st.reqDraft.description) {
        await this.sendOrEdit(chatId, messageId, bt(lang, "lost_fsm"), mainMenuKeyboard(userId, lang, this.miniAppUrl()));
        return;
      }
      await this.deps.requestsSvc.createRequest({
        user,
        kind: "request",
        title: st.reqDraft.title,
        description: st.reqDraft.description,
        expectedResult: "",
        categoryId: st.reqDraft.categoryId || "dev",
        tags: [st.reqDraft.categoryId || "dev"],
        budgetAmountMinor: st.reqDraft.budget || 0,
        budgetMaxMinor: st.reqDraft.budget || 0,
        budgetMode: st.reqDraft.budget ? "fixed" : "discuss",
        estimatedHours: 4,
        maxResponses: 10,
        submitNow: true,
      });
      this.clearFsm(userId);
      await this.sendOrEdit(chatId, messageId, bt(lang, "req_created"), [
        [{ text: bt(lang, "btn_menu"), callback_data: cb(userId, "menu") }],
      ]);
      return;
    }

    if (action === "check") {
      this.setFsm(userId, { step: "check_wait" });
      await this.sendOrEdit(chatId, messageId, bt(lang, "check_prompt"), [
        [{ text: bt(lang, "btn_back"), callback_data: cb(userId, "menu") }],
      ]);
      return;
    }

    if (action === "path") {
      await this.renderPath(chatId, messageId, user);
      return;
    }

    if (action === "profile") {
      await this.renderProfile(chatId, messageId, user);
      return;
    }

    if (action === "pause") {
      const updated = await this.deps.repo.updateUser(userId, { study_pause: !user.study_pause });
      await this.renderProfile(chatId, messageId, updated);
      return;
    }

    if (action === "support") {
      await this.renderSupport(chatId, messageId, userId, lang);
      return;
    }

    if (action === "sup_rep") {
      this.setFsm(userId, { step: "sup_report_wait" });
      await this.sendOrEdit(chatId, messageId, bt(lang, "report_prompt"), [
        [{ text: bt(lang, "btn_cancel"), callback_data: cb(userId, "support") }],
      ]);
    }
  }

  private async renderInterests(chatId: number, messageId: number, user: UserRecord): Promise<void> {
    const lang = await this.getUserLang(user);
    const cats = await this.deps.repo.listCategories();
    const sel = new Set(user.interests || []);
    const kb: InlineKeyboard = [];
    for (let i = 0; i < cats.length; i += 2) {
      const pair = cats.slice(i, i + 2).map((c) => {
        const mark = sel.has(c.id) ? "✓ " : "";
        const label = (lang === "uz" ? c.name_uz : c.name_ru).slice(0, 20);
        return { text: `${mark}${label}`, callback_data: cb(user.telegram_id, "togint", c.id) };
      });
      kb.push(pair);
    }
    kb.push([
      { text: bt(lang, "btn_next"), callback_data: cb(user.telegram_id, "saveint") },
      { text: bt(lang, "btn_skip"), callback_data: cb(user.telegram_id, "menu") },
    ]);
    await this.sendOrEdit(chatId, messageId, bt(lang, "choose_interests"), kb);
  }

  private async renderReqCategoryStep(chatId: number, messageId: number | undefined, userId: number, lang: BotLang): Promise<void> {
    const cats = await this.deps.repo.listCategories();
    const kb: InlineKeyboard = [];
    for (let i = 0; i < cats.length; i += 2) {
      kb.push(
        cats.slice(i, i + 2).map((c) => ({
          text: (lang === "uz" ? c.name_uz : c.name_ru).slice(0, 22),
          callback_data: cb(userId, "req_cat", c.id),
        })),
      );
    }
    kb.push([{ text: bt(lang, "btn_cancel"), callback_data: cb(userId, "menu") }]);
    await this.sendOrEdit(chatId, messageId, bt(lang, "req_step_2"), kb);
  }

  private async renderBoard(chatId: number, messageId: number | undefined, user: UserRecord, offset: number): Promise<void> {
    const lang = await this.getUserLang(user);
    const items = await this.deps.requestsSvc.listFeed({ user, limit: 1, offset });
    if (!items.length) {
      await this.sendOrEdit(chatId, messageId, bt(lang, "board_empty"), [
        [{ text: bt(lang, "btn_menu"), callback_data: cb(user.telegram_id, "menu") }],
      ]);
      return;
    }
    const r = items[0];
    const sid = this.shortIdFor(r.id);
    const budget = r.budget_amount_minor > 0
      ? `${Number(r.budget_amount_minor).toLocaleString("ru-RU").replace(/\s/g, "\u00A0")} ${escapeBotHtml(r.currency || "UZS")}`
      : (lang === "uz" ? "Kelishilgan" : "По договорённости");
    const respLine = `${Number(r.responses_count || 0)}/${Number(r.max_responses || 10)} ${lang === "uz" ? "taklif" : "откл."}`;
    const txt = `${BOT_ICONS.board} <b>${escapeBotHtml(r.title)}</b>\n\n${budget} · ~${r.estimated_hours} ч · ${respLine}\n\n${escapeBotHtml(r.description.slice(0, 220))}`;
    const navRow: { text: string; callback_data: string }[] = [];
    if (offset > 0) navRow.push({ text: "←", callback_data: cb(user.telegram_id, "board", String(offset - 1)) });
    navRow.push({ text: lang === "uz" ? "Keyingi →" : "Показать ещё →", callback_data: cb(user.telegram_id, "board", String(offset + 1)) });

    const kb: InlineKeyboard = [
      [
        { text: lang === "uz" ? "Taklif berish" : "Откликнуться", callback_data: cb(user.telegram_id, "apply", sid) },
        { text: lang === "uz" ? "Batafsil" : "Подробнее", callback_data: cb(user.telegram_id, "req", sid) },
      ],
      navRow,
      [
        { text: lang === "uz" ? "Shikoyat" : "Пожаловаться", callback_data: cb(user.telegram_id, "rep", sid) },
        { text: bt(lang, "btn_menu"), callback_data: cb(user.telegram_id, "menu") },
      ],
    ];
    await this.sendOrEdit(chatId, messageId, txt, kb);
  }

  private async renderRequestCard(chatId: number, messageId: number, user: UserRecord, reqId: string): Promise<void> {
    const lang = await this.getUserLang(user);
    const r = await this.deps.repo.getRequest(reqId);
    if (!r) {
      await this.sendOrEdit(chatId, messageId, bt(lang, "board_empty"), [[{ text: bt(lang, "btn_menu"), callback_data: cb(user.telegram_id, "menu") }]]);
      return;
    }
    const sid = this.shortIdFor(r.id);
    const txt = `<b>${escapeBotHtml(r.title)}</b>\n\n${escapeBotHtml(r.description.slice(0, 420))}`;
    await this.sendOrEdit(chatId, messageId, txt, [
      [
        { text: lang === "uz" ? "Taklif berish" : "Откликнуться", callback_data: cb(user.telegram_id, "apply", sid) },
        { text: bt(lang, "btn_back"), callback_data: cb(user.telegram_id, "board", "0") },
      ],
    ]);
  }

  private async renderMyRequests(chatId: number, messageId: number | undefined, user: UserRecord): Promise<void> {
    const lang = await this.getUserLang(user);
    const mine = await this.deps.repo.listRequests({ requesterId: user.telegram_id, limit: 5 });
    const lines = mine.length
      ? mine.map((r) => `• <b>${escapeBotHtml(r.title)}</b> (${escapeBotHtml(r.status)})`).join("\n")
      : (lang === "uz" ? "Sizda hali joylashtirilgan buyurtmalar yoʻq." : "У тебя пока нет размещённых заказов.");
    await this.sendOrEdit(chatId, messageId, `<b>${lang === "uz" ? "Mening buyurtmalarim" : "Мои заказы"}</b>\n\n${lines}`, [
      [{ text: bt(lang, "btn_menu"), callback_data: cb(user.telegram_id, "menu") }],
    ]);
  }

  private async handleCheckText(chatId: number, userId: number, lang: BotLang, text: string): Promise<void> {
    this.clearFsm(userId);
    const res = scanTextSafety(text, "offer");
    const badge = res.riskScore >= 60 ? BOT_ICONS.riskHigh : res.riskScore >= 25 ? BOT_ICONS.riskMed : BOT_ICONS.riskLow;
    const reasons = (lang === "uz" ? res.reasonsUz : res.reasonsRu).slice(0, 3);
    const reasonText = reasons.length ? reasons.map((r) => `• ${escapeBotHtml(r)}`).join("\n") : (lang === "uz" ? "Ochiq xavf belgilari topilmadi." : "Явных признаков мошенничества не найдено.");
    const hint = lang === "uz"
      ? "<i>Bu maslahat, kafolat emas.</i>"
      : "<i>Это подсказка, а не гарантия.</i>";
    await this.sendOrEdit(
      chatId,
      undefined,
      `${badge} <b>${lang === "uz" ? "Tekshiruv natijasi" : "Результат проверки"}: ${res.riskScore}/100</b>\n\n${reasonText}\n\n${hint}`,
      [
        [
          { text: lang === "uz" ? "Shikoyat qilish" : "Пожаловаться", callback_data: cb(userId, "sup_rep") },
          { text: bt(lang, "btn_menu"), callback_data: cb(userId, "menu") },
        ],
      ],
    );
  }

  private async renderPath(chatId: number, messageId: number | undefined, user: UserRecord): Promise<void> {
    const lang = await this.getUserLang(user);
    const questsDone = await this.deps.repo.getCompletedQuests(user.telegram_id);
    const deals = await this.deps.repo.listDealsForUser(user.telegram_id);
    const reviews = await this.deps.repo.listReviewsForUser(user.telegram_id);
    const ep = computeEarnPath(user, questsDone, deals, reviews);
    const dots = progressDots(Math.max(1, ep.completed), ep.total, lang);
    const list = ep.steps
      .map((s) => `${s.done ? "✓" : "○"} ${escapeBotHtml(lang === "uz" ? s.label_uz : s.label_ru)}`)
      .join("\n");
    await this.sendOrEdit(chatId, messageId, `${bt(lang, "path_title")}\n${dots}\n\n${list}`, [
      [{ text: bt(lang, "btn_menu"), callback_data: cb(user.telegram_id, "menu") }],
    ]);
  }

  private async renderProfile(chatId: number, messageId: number | undefined, user: UserRecord): Promise<void> {
    const lang = await this.getUserLang(user);
    const pauseLbl = user.study_pause
      ? (lang === "uz" ? "Faoliyatni tiklash" : "Возобновить приём")
      : (lang === "uz" ? "Tanaffus rejimi" : "Пауза в поиске");
    const txt = `${bt(lang, "profile_title")}\n\n${escapeBotHtml(user.display_name)} · ${escapeBotHtml(user.active_role)}\nXP: ${user.xp} · ${lang === "uz" ? "Til" : "Язык"}: ${lang.toUpperCase()}`;
    await this.sendOrEdit(chatId, messageId, txt, [
      [
        { text: pauseLbl, callback_data: cb(user.telegram_id, "pause") },
        { text: "RU / UZ", callback_data: cb(user.telegram_id, "setlang", lang === "ru" ? "uz" : "ru") },
      ],
      [{ text: bt(lang, "btn_menu"), callback_data: cb(user.telegram_id, "menu") }],
    ]);
  }

  private async renderSupport(chatId: number, messageId: number | undefined, userId: number, lang: BotLang): Promise<void> {
    const { supportTelegramUrl, supportEmail } = this.deps.settings;
    await this.sendOrEdit(
      chatId,
      messageId,
      `${bt(lang, "support_title")}\n\nEmail: ${escapeBotHtml(supportEmail)}`,
      supportKeyboard(userId, lang, supportTelegramUrl, supportEmail),
    );
  }
}
