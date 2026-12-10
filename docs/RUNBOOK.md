# Incident Response Runbook & Kill Switch

## 1. Emergency Kill Switch
- **Trigger**: Active grooming attempt, scam wave, or security anomaly.
- **How**: Admin Panel (`/admin/`) -> **Feature Flags & Kill Switch** -> toggle `kill_switch_freeze_publishing`, `kill_switch_freeze_responses`, or `kill_switch_freeze_chats` (requires step-up TOTP 2FA).
- **CLI / DB Fallback**: Update `public.feature_flags` directly in Supabase SQL Editor and restart/refresh cache.

## 2. Incident Classes & First 15 Minutes
1. **Suspected Child Exploitation Material (CSAM)**:
   - Immediately freeze account and hide content (`status = 'removed'`, `legal_hold = true`).
   - Do NOT view unblurred media or forward/download to personal devices.
   - Preserve minimal metadata (`id`, `hashes`, `timestamps`) and escalate to Owner + Legal Counsel for statutory reporting.
2. **Admin Account Compromise**:
   - Rotate `SESSION_SECRET`, `WEBHOOK_SECRET`, and Admin TOTP secret.
   - Inspect `audit_logs` hash chain for unauthorized edits.
3. **Database / Supabase Issue**:
   - Check `/health/ready` and Railway logs.
   - Verify Supabase Pooler URI and restore from PITR / encrypted backup (`docs/BACKUP.md`).
4. **Webhook Failures**:
   - Run `python scripts/set_webhook.py --info` to inspect `last_error_message` and `pending_update_count`.
