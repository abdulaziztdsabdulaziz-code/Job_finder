# Security Controls Matrix (OWASP ASVS / API Security Top 10)

| Control Area | Implementation | Status |
|---|---|---|
| Broken Object Level Authorization (API1) | Server-derived `telegram_id`, ownership check in service/repo for every request/response/deal/ticket | Implemented & Tested |
| Broken Authentication (API2) | Telegram `initData` HMAC-SHA256 + 1h expiry + duplicate key check; Admin TOTP 2FA + `HttpOnly` cookie + CSRF | Implemented & Tested |
| Broken Object Property Level Authorization (API3) | Explicit Pydantic input/output schemas, masked PII in Admin, hidden fields for minors | Implemented & Tested |
| Unrestricted Resource Consumption (API4) | Sliding-window rate limiters (bot 20/10s, API 60/60s, body <= 1MB), cursor pagination | Implemented & Tested |
| Broken Function Level Authorization (API5) | RBAC permission guard on every `/admin/v1/*` endpoint + dual-control / step-up 2FA | Implemented & Tested |
| Server-Side Request Forgery (API7) | No unvalidated server-side URL fetching; domain allowlist + private IP rejection in link validator | Implemented & Tested |
| Security Misconfiguration (API8) | `docs_url=None` in production, non-root Docker user, security headers, Supabase RLS with 0 public policies | Implemented & Tested |
| Unsafe Consumption of APIs (API10) | Constant-time Telegram webhook secret check, `update_id` deduplication, bounded AI Pydantic output | Implemented & Tested |
| Append-Only Tamper-Evident Audit | `audit_logs` stores SHA-256 `prev_hash` -> `entry_hash` chain verified by integrity check | Implemented & Tested |
