import { BOT_ICONS } from "./icons.js";
import { type BotLang, bt } from "./i18n.js";

export interface InlineButton {
  text: string;
  callback_data?: string;
  url?: string;
  web_app?: { url: string };
}

export type InlineKeyboard = InlineButton[][];

// Guarantees callback_data <= 64 bytes and binds token to userId
export function cb(userId: number, action: string, arg = ""): string {
  const raw = arg ? `u${userId}:${action}:${arg}` : `u${userId}:${action}`;
  const bytes = Buffer.byteLength(raw, "utf-8");
  if (bytes > 64) {
    return raw.slice(0, 64);
  }
  return raw;
}

export function mainMenuKeyboard(userId: number, lang: BotLang, miniAppUrl?: string): InlineKeyboard {
  const uz = lang === "uz";
  const rows: InlineKeyboard = [
    [
      { text: `${BOT_ICONS.search} ${uz ? "Vazifa va soʻrovlar" : "Заказы и задачи"}`, callback_data: cb(userId, "board", "0") },
      { text: `${BOT_ICONS.board} ${uz ? "Buyurtma berish" : "Создать заказ"}`, callback_data: cb(userId, "newreq") },
    ],
    [
      { text: `${BOT_ICONS.shield} ${uz ? "Taklifni tekshir" : "Проверь отклик"}`, callback_data: cb(userId, "check") },
      { text: `${BOT_ICONS.path} ${uz ? "Rivojlanish" : "Карта пути"}`, callback_data: cb(userId, "path") },
    ],
    [
      { text: `${BOT_ICONS.profile} ${uz ? "Profil" : "Профиль"}`, callback_data: cb(userId, "profile") },
      { text: `${BOT_ICONS.support} ${uz ? "Yordam" : "Поддержка"}`, callback_data: cb(userId, "support") },
    ],
  ];
  if (miniAppUrl) {
    rows.push([{ text: uz ? "Mini App ni ochish" : "Открыть Mini App", web_app: { url: miniAppUrl } }]);
  }
  return rows;
}

export function langKeyboard(userId: number): InlineKeyboard {
  return [
    [
      { text: "🇷🇺 Русский", callback_data: cb(userId, "setlang", "ru") },
      { text: "🇺🇿 Oʻzbekcha", callback_data: cb(userId, "setlang", "uz") },
    ],
  ];
}

export function roleKeyboard(userId: number, lang: BotLang): InlineKeyboard {
  const uz = lang === "uz";
  return [
    [
      { text: uz ? "Buyurtma izlayman" : "Ищу заказы", callback_data: cb(userId, "setrole", "worker") },
      { text: uz ? "Buyurtma beraman" : "Размещаю заказы", callback_data: cb(userId, "setrole", "employer") },
    ],
    [{ text: bt(lang, "btn_back"), callback_data: cb(userId, "menu") }],
  ];
}

export function onboardingKeyboard(userId: number, lang: BotLang, step: number): InlineKeyboard {
  const nextStep = step < 3 ? `onb:${step + 1}` : "interests";
  return [
    [
      { text: bt(lang, "btn_next"), callback_data: cb(userId, nextStep) },
      { text: bt(lang, "btn_skip"), callback_data: cb(userId, "menu") },
    ],
  ];
}

export function supportKeyboard(
  userId: number,
  lang: BotLang,
  supportUrl: string,
  supportEmail: string,
): InlineKeyboard {
  const uz = lang === "uz";
  return [
    [
      { text: uz ? "Telegramga yozish" : "Написать в Telegram", url: supportUrl },
      { text: uz ? "Pochtaga yozish" : "Написать на почту", url: `mailto:${supportEmail}` },
    ],
    [{ text: uz ? "Xavfli taklif haqida xabar" : "Сообщить об опасном оффере", callback_data: cb(userId, "sup_rep") }],
    [{ text: bt(lang, "btn_menu"), callback_data: cb(userId, "menu") }],
  ];
}
