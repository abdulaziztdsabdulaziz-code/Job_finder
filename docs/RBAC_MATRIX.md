# RBAC Permissions Matrix

## Roles
- `worker`: Browse published eligible requests, submit responses, execute deals, safe chat, Offer Scanner, Quests/Academy, self export/delete.
- `employer`: Create/edit/submit/pause/close own requests, review responses on own requests, accept response -> deal, review work, submit disputes.
- `guardian`: View linked dependent active deal metadata, time/safety summaries, trigger emergency account pause. Never reads full private messages by default.
- `moderator_content`: View moderation queue, `approve` / `reject` / `request_changes` / `escalate` requests, manage tags/synonyms. Cannot read private chats outside active escalated case.
- `moderator_safety`: View safety escalations, reports, grooming alerts, disputes; freeze chats/users temporarily. Cannot export minor PII or manage payments.
- `support`: View support tickets, reply with templates, resolve tickets. Cannot permanently ban users.
- `analyst`: Read-only aggregated analytics & funnel metrics. Zero PII access.
- `translator`: Edit RU/UZ localization overrides (`needs_review` workflow).
- `legal_viewer`: Read-only access to `JurisdictionPolicy`, legal docs, and consent logs metadata.
- `admin`: Manage users, flags, settings, official requests, broadcasts. Cannot approve `JurisdictionPolicy` or trigger permanent ban without dual-control / step-up 2FA.
- `owner`: Full administrative authority including Kill Switch, role assignment, and dual-control approval; every action is hash-chained in `audit_logs`.
