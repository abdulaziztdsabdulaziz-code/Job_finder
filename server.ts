import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cookieParser from "cookie-parser";
import express, { type NextFunction, type Request, type Response } from "express";
import { TelegramBotClient } from "./src/bot/api.js";
import { TelegramBotRouter } from "./src/bot/handlers.js";
import { loadSettings } from "./src/config.js";
import { DomainError, translateError } from "./src/domain/errors.js";
import { DistributedGuard } from "./src/guards.js";
import { InMemoryRepo } from "./src/repositories/memory.js";
import { createAdminRouter } from "./src/routes/admin.js";
import { createPublicRouter } from "./src/routes/public.js";
import { createV1Router } from "./src/routes/v1.js";
import { checkWebhookSecret } from "./src/security.js";
import { AdminService } from "./src/services/adminService.js";
import { DealsService } from "./src/services/dealsService.js";
import { RequestsService } from "./src/services/requestsService.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MINIAPP_DIR = path.resolve(__dirname, "miniapp");
const ADMIN_DIR = path.resolve(__dirname, "admin");

const settings = loadSettings();
const repo = new InMemoryRepo(settings.owners, settings.moderators);
const firstOwner = Array.from(settings.owners)[0] || 5376662157;
repo.seedBetaData(firstOwner);
const guard = new DistributedGuard();
const requestsSvc = new RequestsService(repo);
const dealsSvc = new DealsService(repo);
const adminSvc = new AdminService(repo);
const botApi = new TelegramBotClient(settings.botToken);
const botRouter = new TelegramBotRouter({ settings, repo, requestsSvc, botApi });
if (settings.botToken) {
  botApi.setupProfile(settings.publicBaseUrl).catch(() => {});
}

const app = express();
app.set("trust proxy", true);

app.use((req: Request, res: Response, next: NextFunction) => {
  const cid = req.header("x-correlation-id") || crypto.randomBytes(6).toString("hex");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Correlation-ID", cid);
  if (req.path.startsWith("/admin")) {
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' https://telegram.org; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
    );
  } else {
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' 'unsafe-inline' https://telegram.org; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'",
    );
  }
  next();
});

app.use(cookieParser());
app.use(express.json({ limit: "1mb" }));

app.get("/healthz", (_req, res) => res.json({ ok: true }));
app.get("/health/live", (_req, res) => res.json({ ok: true }));
app.get("/health/ready", async (_req, res) => {
  const ok = await repo.healthcheck();
  res.status(ok ? 200 : 503).json({ ok });
});

app.post("/telegram/webhook", async (req, res, next) => {
  try {
    const secretHeader = req.header("x-telegram-bot-api-secret-token");
    if (!checkWebhookSecret(secretHeader, settings.webhookSecret)) {
      res.status(403).json({ detail: "Forbidden" });
      return;
    }
    const updateId = Number(req.body?.update_id);
    if (!Number.isInteger(updateId)) {
      res.status(400).json({ detail: "Invalid update_id" });
      return;
    }
    if (guard.markUpdateSeen(updateId)) {
      await botRouter.handleUpdate(req.body as Record<string, unknown>);
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.use(createPublicRouter(repo, settings));
app.use(createV1Router({ settings, repo, guard, requestsSvc, dealsSvc }));
app.use("/admin/v1", createAdminRouter({ settings, repo, guard, adminSvc }));

app.use("/assets", express.static(path.resolve(__dirname, "public/assets")));
app.use("/brand-export", express.static(path.resolve(__dirname, "docs/brand-export")));
app.use("/app", express.static(MINIAPP_DIR, { index: "index.html" }));
app.use("/admin", express.static(ADMIN_DIR, { index: "index.html" }));

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof DomainError) {
    res.status(err.httpStatus).json({
      error: {
        code: err.code,
        message: translateError(err.i18nKey),
        detail: err.detail,
      },
    });
    return;
  }
  console.error("[JobFinder] Unhandled error:", err);
  res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: translateError("err.internal"),
      detail: "",
    },
  });
});

const PORT = 3000;
app.listen(PORT, "0.0.0.0", () => {
  console.log(`JobFinder server listening on http://0.0.0.0:${PORT}`);
});
