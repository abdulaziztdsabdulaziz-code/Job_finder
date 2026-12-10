# Pilot Launch Plan (L0 -> L3) & Stop Criteria

## Phases
- **Phase 0 (Internal QA)**: Team accounts, `make verify` + `make smoke` green.
- **Phase 1 (L0 Public/Closed Beta — 18+ Only)**: 20–50 workers, 5–10 verified employers. Mandatory pre-moderation on all requests. Daily incident review.
- **Phase 2 (L1 Teen Learning Preview)**: Enabled ONLY after owner sets `teen_mode_learning = true`; zero money, Academy + XP + starter quests only.
- **Phase 3 (L2 Paid Teen Mode)**: Enabled ONLY after `JurisdictionPolicy.legal_review_status == 'approved'`, Guardian consent workflow verified, and `docs/PAYMENTS_GO_LIVE.md` completed.

## Automatic Pilot Stop Criteria
Halt new registrations and activate Kill Switch if ANY occurs:
1. Unresolved critical safety incident involving a minor.
2. Moderator safety SLA breach (> 4 hours on high-priority "Мне некомфортно" alerts).
3. Regulatory/legal cease notice.
4. Safety report rate exceeds 2% of active deals.
