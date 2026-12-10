# JobFinder Handover & First 10 Owner Actions

## What Works & What Is Disabled by Default
- **Working now (L0 Safe Public Bot Mode)**: Telegram Bot (`aiogram 3.x` webhook), Mini App (`/app/`), Web Admin Panel (`/admin/` with TOTP 2FA), Public Landing (`/landing`), SEO request cards (`/r/{id}`), Requests Board, Deals, Safe Chat, Offer Scanner, Quests/Academy, Guardian links, Hash-chained Audit Log, Kill Switch.
- **Disabled by default until owner/legal sign-off**:
  - `teen_mode_learning = false`
  - `guardian_panel = false`
  - `payments_enabled = false` (`PAYMENTS_ENABLED=false`)
  - `ai_assistant = false` (`AI_ENABLED=false`)
  - `JurisdictionPolicy('UZ').legal_review_status = 'not_started'`

## First 10 Actions for the Owner
1. Create Telegram bot in `@BotFather`, get `BOT_TOKEN`, upload `miniapp/brand/logo-square.svg` (640x640 PNG) and set honest description.
2. Create a **private** GitHub repository and push this project.
3. Create a Supabase project, run `supabase/migrations/0001_init.sql` and `0002_jobfinder_v4.sql` (or let `AUTO_MIGRATE=true` run `0002` automatically), copy the **Session pooler** URI (`DATABASE_URL`).
4. Deploy on Railway from GitHub (`Dockerfile`), set `BOT_TOKEN`, `WEBHOOK_SECRET`, `DATABASE_URL`, `OWNER_TELEGRAM_IDS`, `SESSION_SECRET`, `ENVIRONMENT=production`, generate domain, set Healthcheck Path = `/healthz`.
5. Engage local legal counsel to answer `docs/LEGAL_CHECKLIST.md` before enabling teen modes or payments.
6. Provision S3-compatible storage (Cloudflare R2 / AWS S3) before enabling direct user file uploads.
7. Have a native Uzbek speaker review `app/locales/uz.json` and `miniapp/locales/uz.json`.
8. Appoint and onboard trusted moderators (`MODERATOR_TELEGRAM_IDS` + TOTP 2FA).
9. Run L0 closed/public adult pilot per `docs/PILOT_PLAN.md` and seed initial `JobFinder Official` tasks from `/admin/`.
10. Configure monitoring (`SENTRY_DSN`, Railway logs, and Supabase backup verification per `docs/BACKUP.md`).
