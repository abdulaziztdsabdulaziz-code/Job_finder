# Threat Model (STRIDE + Mandatory Abuse Cases)

## Components Covered
Bot (`aiogram`), API (`FastAPI`), Mini App (`miniapp/`), Admin Panel (`admin/`), Worker, Supabase PostgreSQL, Redis (optional), Object Storage (future S3), AI Adapter, Payment Adapter.

## Mandatory Abuse Cases & Controls
| # | Abuse Case | Severity | Mitigations | Automated Test |
|---|---|---|---|---|
| 1 | Adult employer uses Requests Board to reach minors | Critical | L0 default (minors off); `minor_safe=false` default; Trust Ladder Verified required; pre-moderation | `tests/test_security.py` |
| 2 | Age spoofing during registration | High | Age band stored without raw DOB; lowering age post-registration blocked without review; L0/L1 flags | `tests/test_users.py` |
| 3 | Fake guardian confirming minor consent | Critical | One-time hashed invite code with rate limit; legal_review gate; external KYC provider placeholder | `tests/test_guardian.py` |
| 4 | Contact bypass (translit, spaces, homoglyphs, word-digits) | High | Unified `normalize_for_safety()` + phone/messenger/secrecy pattern detector | `tests/test_safety.py` |
| 5 | IDOR on requests, responses, deals, chat, files | Critical | Server-derived `telegram_id` + per-resource ownership/RBAC checks on every endpoint | `tests/test_idor.py` |
| 6 | Forged or replayed Telegram `initData` | Critical | HMAC-SHA256 verification, 1h TTL, duplicate key rejection, future timestamp rejection | `tests/test_security.py` |
| 7 | Stored XSS in request description or chat | High | Strict HTML escaping on client (`escapeHtml`), CSP headers, JSON content types | `tests/test_security.py` |
| 8 | SSRF via link verification | High | Domain allowlist + private/loopback IP block + no server-side arbitrary URL fetch | `tests/test_safety.py` |
| 9 | Malicious file upload / SVG XSS | High | Size/extension/MIME checks, no user SVG execution, static SVG sanitizer | `tests/test_safety.py` |
| 10 | Brute-forcing guardian invite codes | Medium | Cryptographic random codes, hashed storage, Redis/sliding-window rate limits | `tests/test_guardian.py` |
| 11 | Collusion / mutual fake review farming | Medium | Review only per completed deal, one per side, Bayesian/Wilson score, anomaly tracking | `tests/test_deals.py` |
| 12 | Moderator / Admin account compromise | Critical | Separate `/admin/` app, mandatory TOTP 2FA, 30-min idle timeout, step-up 2FA, CSRF, hash-chained audit log | `tests/test_admin_security.py` |
| 13 | Mass bot / fake accounts & response spam | High | Per-user + per-IP rate limits, `Idempotency-Key`, active response cap, Risk Score | `tests/test_concurrency.py` |
| 14 | Prompt injection in request/chat text | High | Untrusted text isolated in data block; structured Pydantic output only; AI cannot ban/pay/publish | `tests/test_ai_safety.py` |
| 15 | PII/secret leak via logs, Sentry, CSV | Critical | Log redaction filter, PII masked by default in Admin, minor data export disabled | `tests/test_security.py` |
| 16 | Forged Telegram or Payment webhook | Critical | Constant-time `X-Telegram-Bot-Api-Secret-Token` check + `update_id` deduplication | `tests/test_security.py` |
| 17 | Replay of `accept` or state transitions | High | `SELECT ... FOR UPDATE` + `Idempotency-Key` + strict state machine transitions | `tests/test_concurrency.py` |
| 18 | DoS via expensive search / AI / exports | Medium | Cursor pagination, bounded query lengths, rate limits, daily AI token budget | `tests/test_security.py` |
