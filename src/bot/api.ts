import { BOT_COMMANDS_RU, BOT_COMMANDS_UZ, BOT_TEXTS } from "./i18n.js";

export interface TelegramApiCall {
  method: string;
  payload: Record<string, unknown>;
}

export class TelegramBotClient {
  private readonly token: string;
  public readonly sentLog: TelegramApiCall[] = [];

  constructor(token: string) {
    this.token = token;
  }

  async call(method: string, payload: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    this.sentLog.push({ method, payload });
    if (!this.token) {
      return { ok: true, dry_run: true };
    }
    const url = `https://api.telegram.org/bot${this.token}/${method}`;
    const maxAttempts = 2;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (res.status === 429 && attempt < maxAttempts) {
          const retryAfter = Number((data.parameters as Record<string, unknown> | undefined)?.retry_after || 1);
          await new Promise((r) => setTimeout(r, Math.min(3, retryAfter) * 1000));
          continue;
        }
        return data;
      } catch {
        if (attempt === maxAttempts) return null;
      }
    }
    return null;
  }

  async setupProfile(publicBaseUrl: string): Promise<void> {
    if (!this.token) return;
    await this.call("setMyName", { name: BOT_TEXTS.ru.bot_name });
    await this.call("setMyShortDescription", { short_description: BOT_TEXTS.ru.short_desc, language_code: "ru" });
    await this.call("setMyShortDescription", { short_description: BOT_TEXTS.uz.short_desc, language_code: "uz" });
    await this.call("setMyDescription", { description: BOT_TEXTS.ru.full_desc, language_code: "ru" });
    await this.call("setMyDescription", { description: BOT_TEXTS.uz.full_desc, language_code: "uz" });
    await this.call("setMyCommands", { commands: BOT_COMMANDS_RU, language_code: "ru" });
    await this.call("setMyCommands", { commands: BOT_COMMANDS_UZ, language_code: "uz" });
    if (publicBaseUrl) {
      await this.call("setChatMenuButton", {
        menu_button: {
          type: "web_app",
          text: "JobFinder",
          web_app: { url: `${publicBaseUrl}/app/` },
        },
      });
    }
  }
}
