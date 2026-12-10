# AGENTS.md — JobFinder Engineering & Safety Rules

## 1. Project Overview
JobFinder is a micro-freelance & Requests Board ("Доска запросов") platform in Telegram (Bot + Mini App + Web Admin + Public Landing), designed with Teen-First safety defaults and strict Launch Ladder (`L0` -> `L1` -> `L2` -> `L3`).

## 2. Tech Stack
- **Backend**: Python 3.12+, FastAPI, aiogram 3.x (webhook in prod, polling supported locally), Pydantic v2 / pydantic-settings, asyncpg, optional `redis.asyncio` (graceful DB/memory fallback when `REDIS_URL` is unset).
- **Database**: Supabase PostgreSQL (connected server-side via Session/Transaction pooler `DATABASE_URL`; Supabase Data API `anon`/`authenticated` locked down with RLS enabled and zero public policies).
- **Frontend**:
  - `miniapp/` — Mobile-first Telegram Mini App using JobFinder Design Tokens (`css/tokens.css`), Motion Kit v2 (`css/animations.css`, `js/motion.js`), ES modules, RU/UZ i18n (`locales/ru.json`, `locales/uz.json`).
  - `admin/` — Separate Web Admin Panel with Telegram/Admin auth + mandatory TOTP 2FA, CSRF protection, PII masking, RBAC, and Kill Switch.
- **Deployment**: GitHub -> Railway (Dockerfile, non-root user, `/healthz` + `/health/live` + `/health/ready`).

## 3. Non-Negotiable Safety Invariants
1. **Public Bot Safety Default**: Because the Telegram bot is publicly reachable on Telegram, `L0` (18+ pilot) is active by default. Minors modes (`teen_mode_learning`, `guardian_panel`, `payments_enabled`, `mentor_mode`) remain OFF until `JurisdictionPolicy.legal_review_status == 'approved'` and explicitly enabled by the owner.
2. **Never Leak Secrets or PII**: No tokens, passwords, or `initData` in logs or client responses. Sentry/logs strip PII.
3. **Never Trust Client Identity**: Always derive `telegram_id` from server-verified Telegram `initData` (HMAC-SHA256 + `auth_date` freshness + duplicate key check) or admin 2FA session.
4. **Money in Minor Units**: Store all monetary values as integer `amount_minor` (`BIGINT`) + `currency` (`CHAR(3)`). Zero `float` for money.
5. **Pre-Moderation & Anti-Grooming**: All user requests/tasks pass automated safety/Offer-Scanner checks and enter moderation before appearing publicly (for L0/New requesters). Contact-bypass, remote access (AnyDesk/TeamViewer/RDP), prepayment scams, and 18+ tasks are blocked/flagged.
6. **Honest Claims**: Never claim the platform is "safe for children" or "legally compliant" as a legal assertion. State exact implemented technical measures and mark legal review pending.

## 4. Key Commands
- `python -m pytest` — run full test suite
- `python scripts/check_locales.py` — verify RU/UZ key & placeholder parity
- `python scripts/check_assets.py` — verify SVG XML validity, reduced-motion, and accessibility attributes
- `python scripts/audit_ui_actions.py` — verify zero dead buttons/routes across bot, Mini App, and Admin
- `python scripts/export_openapi.py` — validate OpenAPI schema and endpoint RBAC annotations
- `make verify` — run all linters, typechecks, tests, i18n, asset, and UI audits
- `make smoke` — run full end-to-end flow smoke test
