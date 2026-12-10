# Product & Operational Risk Register

| Risk | Severity | Owner | Indicator / Trigger | Mitigations & Response |
|---|---|---|---|---|
| Harm to minors / grooming via Requests Board | Critical | Owner / Trust & Safety | Any safety report or grooming pattern match | L0 adults-only by default, pre-moderation, contact normalizer, "Мне некомфортно" freeze, Kill Switch |
| Legal uncertainty (child labor / data residency / payments) | Critical | Owner / Legal | Unapproved `JurisdictionPolicy` | `legal_review_status='not_started'` keeps teen mode & payments OFF |
| PII / secret leakage | Critical | Engineering | Log scanner / Sentry alert | Secret redaction, Supabase RLS locked, masked PII in Admin, `RUNBOOK.md` |
| Scam / prepayment / remote access requests | High | Trust & Safety | Offer Scanner score >= 60 | Auto-block AnyDesk/TeamViewer/RDP/prepayment -> `moderator_safety` queue |
| Admin account compromise | Critical | Owner | Failed 2FA / unknown IP | Mandatory TOTP 2FA, step-up, CSRF, append-only hash-chained `audit_logs` |
| Cold start / empty Requests Board | High | Product | Zero responses > 24h | Official platform requests (`is_official=true`), curated starter tasks, cold-start boost |
| Overwork / night pressure on minors | High | Product / Safety | Night-time activity | Quiet hours (`Asia/Tashkent`), weekly limits in `age_bands`, no punishing streaks |
| Animation lag on budget Android devices | Medium | Frontend | `hardwareConcurrency <= 4` or `saveData` | Auto `data-motion="lite"`, `prefers-reduced-motion`, GPU-only `transform`/`opacity` |
| Hosting / DB / Redis outage | Medium | DevOps | `/health/ready` fails | Graceful Redis fallback to memory/DB, Railway healthcheck, Supabase PITR backups |
