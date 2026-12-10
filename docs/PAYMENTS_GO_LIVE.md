# Payments Go-Live Checklist (Currently Disabled)

`PAYMENTS_ENABLED=false` and `feature_flags.payments_enabled=false` by default.
Before enabling real payments:
1. Legal classification and Uzbekistan tax/self-employment guidance approved in `docs/LEGAL_CHECKLIST.md`.
2. Contract & sandbox verification with licensed local provider (Payme / Click / Uzum).
3. Telegram Mini App digital goods policy verified and recorded in `docs/adr/`.
4. Double-entry ledger reconciliation job tested (`payment_events` vs provider daily report).
5. Refund, dispute hold, and rollback procedures rehearsed in staging.
6. Support & moderation teams trained on financial disputes.
