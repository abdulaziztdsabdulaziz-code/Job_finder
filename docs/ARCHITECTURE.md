# JobFinder Architecture (`v4.0`)

## Modular Monolith Layers
1. **Transport Layers**:
   - **Telegram Bot (`app/bot/`)**: `aiogram 3.x` router, private-chat filter, rate limit middleware, Redis/Memory FSM, compact `callback_data` (<= 64 bytes), deep links (`req_<id>`, `guard_<code>`, `ref_<code>`).
   - **Public & Mini App API (`app/api/v1.py`)**: FastAPI endpoints under `/api/v1/*` (plus `/api/me` compatibility), Telegram `initData` verification, `Idempotency-Key` support, cursor pagination, OpenAPI contract.
   - **Admin API (`app/api/admin.py`)**: Isolated `/admin/v1/*` with TOTP 2FA session (`HttpOnly`, `SameSite=Strict`), CSRF token, step-up 2FA, RBAC, PII masking, hash-chained `audit_logs`.
   - **Web / SEO Layer (`app/api/public.py`)**: `/healthz`, `/health/live`, `/health/ready`, `/` (public landing RU/UZ), `/r/{id}` (SEO request card for `published` & `minor_safe` requests without PII).
2. **Service Layer (`app/services/`)**:
   - `users.py`, `requests_service.py`, `deals_service.py`, `moderation_service.py`, `guardian_service.py`, `admin_service.py`, `notifications_service.py`, `ai_assistant.py`, `payments/`.
3. **Domain Layer (`app/domain/`)**:
   - Framework-free pure logic: `state_machines.py`, `safety.py` (normalizer, contact/grooming detector, Offer Scanner, quiet hours), `rbac.py`, `money.py`, `translit.py` (UZ Cyrillic <-> Latin), `matching.py` (explainable scoring + Wilson rating + fair price), `errors.py`.
4. **Repository & Storage Layer (`app/repositories/`)**:
   - `Repository` protocol with `PostgresRepo` (production Supabase PostgreSQL via `asyncpg` + advisory lock migrations) and `InMemoryRepo` (test-only harness for deterministic CI/concurrency tests when Postgres is absent).
   - Transactional Outbox (`outbox_events`) + Worker (`app/workers/runner.py`) for notifications, expiration, and dead-letter queue (DLQ).

## Launch Ladder (Feature Flags + `JurisdictionPolicy`)
- **L0 (Default ON)**: 18+ closed/public pilot, pre-moderation, no real payments, minors disabled.
- **L1 (`teen_mode_learning`)**: Educational quests, Academy, XP/certificates without money. Requires owner flag.
- **L2 (`payments_enabled` + `guardian_consent`)**: Paid micro-tasks with guardian consent & licensed payment provider. Blocked until `legal_review_status == 'approved'`.
- **L3**: Expanded age bands & mentor mode upon legal & owner sign-off.
