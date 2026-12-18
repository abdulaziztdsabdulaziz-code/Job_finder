import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

function loadDotEnvIfExists(): void {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  try {
    const content = fs.readFileSync(envPath, "utf-8");
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eqIdx = line.indexOf("=");
      if (eqIdx === -1) continue;
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore malformed .env
  }
}

loadDotEnvIfExists();

function parseIdSet(raw: string): Set<number> {
  const set = new Set<number>();
  for (const part of raw.replace(/\s+/g, "").split(",")) {
    if (/^\d+$/.test(part)) {
      set.add(Number(part));
    }
  }
  return set;
}

export interface Settings {
  port: number;
  environment: string;
  logLevel: string;
  botToken: string;
  webhookSecret: string;
  publicBaseUrl: string;
  adminBaseUrl: string;
  owners: Set<number>;
  moderators: Set<number>;
  sessionSecret: string;
  adminTotpIssuer: string;
  adminTotpBootstrapSecret: string;
  initdataMaxAge: number;
  defaultLocale: string;
  defaultCurrency: string;
  timezone: string;
  defaultJurisdiction: string;
  aiEnabled: boolean;
  paymentsEnabled: boolean;
  supportTelegramHandle: string;
  supportTelegramUrl: string;
  supportEmail: string;
}

export const SUPPORT_TELEGRAM_HANDLE = "M1ZERExTG";
export const SUPPORT_TELEGRAM_URL = "https://t.me/M1ZERExTG";
export const SUPPORT_EMAIL = "jobfinderofficialbot@gmail.com";

export function loadSettings(): Settings {
  const botToken = process.env.BOT_TOKEN || "";
  const webhookSecret = process.env.WEBHOOK_SECRET || "";
  const environment = process.env.ENVIRONMENT || "development";
  let sessionSecret = process.env.SESSION_SECRET || "";
  if (!sessionSecret) {
    if (webhookSecret && botToken) {
      sessionSecret = crypto
        .createHmac("sha256", webhookSecret)
        .update(`jf-session:${botToken}`)
        .digest("hex");
    } else {
      sessionSecret = crypto.randomBytes(32).toString("hex");
    }
  }

  return {
    port: 3000,
    environment,
    logLevel: process.env.LOG_LEVEL || "INFO",
    botToken,
    webhookSecret,
    publicBaseUrl: (process.env.PUBLIC_BASE_URL || "").replace(/\/+$/, ""),
    adminBaseUrl: (process.env.ADMIN_BASE_URL || "").replace(/\/+$/, ""),
    owners: parseIdSet(process.env.OWNER_TELEGRAM_IDS || ""),
    moderators: parseIdSet(process.env.MODERATOR_TELEGRAM_IDS || ""),
    sessionSecret,
    adminTotpIssuer: process.env.ADMIN_TOTP_ISSUER || "JobFinderAdmin",
    adminTotpBootstrapSecret: process.env.ADMIN_TOTP_BOOTSTRAP_SECRET || "",
    initdataMaxAge: Number(process.env.INITDATA_MAX_AGE) || 3600,
    defaultLocale: process.env.DEFAULT_LOCALE || "ru",
    defaultCurrency: process.env.DEFAULT_CURRENCY || "UZS",
    timezone: process.env.TIMEZONE || "Asia/Tashkent",
    defaultJurisdiction: process.env.DEFAULT_JURISDICTION || "UZ",
    aiEnabled: process.env.AI_ENABLED === "true",
    paymentsEnabled: process.env.PAYMENTS_ENABLED === "true",
    supportTelegramHandle: process.env.SUPPORT_TELEGRAM_HANDLE || SUPPORT_TELEGRAM_HANDLE,
    supportTelegramUrl: process.env.SUPPORT_TELEGRAM_URL || SUPPORT_TELEGRAM_URL,
    supportEmail: process.env.SUPPORT_EMAIL || SUPPORT_EMAIL,
  };
}
