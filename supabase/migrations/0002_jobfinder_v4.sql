-- JobFinder v4.0 Complete PostgreSQL Schema for Supabase
-- Run in Supabase SQL Editor OR automatically on startup (protected by pg_advisory_lock).
-- Every table enables Row-Level Security with ZERO policies for anon/authenticated,
-- so Supabase Data API cannot read or mutate application tables.

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- Migration tracking table
create table if not exists public.schema_migrations (
  version     text primary key,
  applied_at  timestamptz not null default now()
);

-- Extend app_users while staying backward compatible with 0001_init.sql
alter table public.app_users
  add column if not exists display_name          text not null default 'User',
  add column if not exists active_role           text not null default 'worker',
  add column if not exists roles                 text[] not null default array['worker'],
  add column if not exists jurisdiction_code     text not null default 'UZ',
  add column if not exists age_band              text not null default 'adult_18_plus',
  add column if not exists trust_level           text not null default 'new',
  add column if not exists risk_score            integer not null default 0 check (risk_score between 0 and 100),
  add column if not exists skills                text[] not null default array[]::text[],
  add column if not exists interests             text[] not null default array[]::text[],
  add column if not exists bio                   text not null default '',
  add column if not exists xp                    integer not null default 0 check (xp >= 0),
  add column if not exists level                 integer not null default 1 check (level >= 1),
  add column if not exists study_pause           boolean not null default false,
  add column if not exists quiet_start_hour      integer not null default 22 check (quiet_start_hour between 0 and 23),
  add column if not exists quiet_end_hour        integer not null default 8 check (quiet_end_hour between 0 and 23),
  add column if not exists weekly_hour_limit     integer not null default 20 check (weekly_hour_limit between 1 and 60),
  add column if not exists onboarding_done       boolean not null default false,
  add column if not exists is_banned             boolean not null default false,
  add column if not exists ban_reason            text,
  add column if not exists bot_reachable         boolean not null default true,
  add column if not exists deletion_requested_at timestamptz,
  add column if not exists anonymized_at         timestamptz,
  add column if not exists referral_code         text,
  add column if not exists referred_by           bigint;

create unique index if not exists idx_app_users_referral_code
  on public.app_users (referral_code) where referral_code is not null;

-- Jurisdiction Policies (Section 51)
create table if not exists public.jurisdiction_policies (
  country_code              text primary key,
  enabled                   boolean not null default false,
  min_age_work              integer,
  age_bands                 jsonb not null default '{}'::jsonb,
  guardian_consent_required boolean not null default true,
  payments_allowed_for_minors boolean not null default false,
  data_residency_required   boolean not null default false,
  data_residency_region     text not null default 'global',
  tax_regime_notes          text not null default '',
  legal_review_status       text not null default 'not_started'
    check (legal_review_status in ('not_started', 'in_progress', 'approved')),
  reviewer_name             text not null default '',
  version                   integer not null default 1,
  updated_at                timestamptz not null default now()
);

-- Feature Flags & Kill Switches (Section 74.3)
create table if not exists public.feature_flags (
  key           text primary key,
  enabled       boolean not null default false,
  rollout_pct   integer not null default 100 check (rollout_pct between 0 and 100),
  description   text not null default '',
  owner_note    text not null default '',
  updated_by    bigint,
  updated_at    timestamptz not null default now()
);

-- Categories & Tags with RU/UZ synonyms
create table if not exists public.categories (
  id            text primary key,
  name_ru       text not null,
  name_uz       text not null,
  minor_safe    boolean not null default true,
  sort_order    integer not null default 0,
  active        boolean not null default true
);

create table if not exists public.tags (
  slug          text primary key,
  label_ru      text not null,
  label_uz      text not null,
  synonyms      text[] not null default array[]::text[],
  active        boolean not null default true
);

-- Requests Board & Tasks (Section 73 + Section 8)
create table if not exists public.requests (
  id                  uuid primary key default gen_random_uuid(),
  requester_id        bigint not null references public.app_users(telegram_id),
  kind                text not null default 'request'
    check (kind in ('request', 'task', 'help', 'collab', 'mentor', 'feedback', 'idea')),
  title               text not null check (char_length(title) between 4 and 120),
  description         text not null check (char_length(description) between 10 and 4000),
  expected_result     text not null default '',
  category_id         text not null,
  tags                text[] not null default array[]::text[],
  budget_amount_minor bigint not null default 0 check (budget_amount_minor >= 0),
  budget_max_minor    bigint not null default 0 check (budget_max_minor >= budget_amount_minor),
  currency            char(3) not null default 'UZS',
  budget_mode         text not null default 'fixed' check (budget_mode in ('fixed', 'range', 'discuss', 'learning_xp')),
  estimated_hours     integer not null default 2 check (estimated_hours between 1 and 200),
  max_responses       integer not null default 10 check (max_responses between 1 and 50),
  max_assignees       integer not null default 1 check (max_assignees between 1 and 10),
  responses_count     integer not null default 0 check (responses_count >= 0),
  status              text not null default 'draft'
    check (status in (
      'draft', 'pending_moderation', 'changes_requested', 'published',
      'in_discussion', 'converted_to_deal', 'paused', 'closed', 'expired',
      'rejected', 'removed', 'archived'
    )),
  risk_score          integer not null default 0 check (risk_score between 0 and 100),
  risk_reasons        jsonb not null default '[]'::jsonb,
  minor_safe          boolean not null default false,
  allowed_age_bands   text[] not null default array['adult_18_plus'],
  language            text not null default 'ru',
  is_official         boolean not null default false,
  moderation_note     text not null default '',
  search_text         text not null default '',
  version             integer not null default 1,
  expires_at          timestamptz,
  published_at        timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index if not exists idx_requests_status_published on public.requests (status, published_at desc);
create index if not exists idx_requests_requester on public.requests (requester_id, created_at desc);
create index if not exists idx_requests_search_trgm on public.requests using gin (search_text gin_trgm_ops);
create index if not exists idx_requests_tags_gin on public.requests using gin (tags);

create table if not exists public.request_status_history (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null references public.requests(id) on delete cascade,
  from_status text,
  to_status   text not null,
  actor_id    bigint,
  actor_role  text not null default 'system',
  reason      text not null default '',
  created_at  timestamptz not null default now()
);

-- Responses / Applications (Section 73.7 + 53.4)
create table if not exists public.request_responses (
  id                 uuid primary key default gen_random_uuid(),
  request_id         uuid not null references public.requests(id) on delete cascade,
  responder_id       bigint not null references public.app_users(telegram_id),
  message            text not null check (char_length(message) between 10 and 2000),
  price_amount_minor bigint not null default 0 check (price_amount_minor >= 0),
  currency           char(3) not null default 'UZS',
  eta_days           integer not null default 3 check (eta_days between 1 and 90),
  portfolio_note     text not null default '',
  status             text not null default 'sent'
    check (status in ('sent', 'viewed', 'shortlisted', 'rejected', 'accepted', 'withdrawn', 'expired')),
  quality_score      integer not null default 50 check (quality_score between 0 and 100),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- Prevent duplicate active responses per user/request
create unique index if not exists idx_unique_active_response
  on public.request_responses (request_id, responder_id)
  where status <> 'withdrawn';

create unique index if not exists idx_unique_accepted_response_per_request
  on public.request_responses (request_id)
  where status = 'accepted';

-- Saved requests & tag subscriptions
create table if not exists public.request_saved (
  user_id     bigint not null references public.app_users(telegram_id) on delete cascade,
  request_id  uuid not null references public.requests(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, request_id)
);

create table if not exists public.request_subscriptions (
  user_id     bigint primary key references public.app_users(telegram_id) on delete cascade,
  tags        text[] not null default array[]::text[],
  categories  text[] not null default array[]::text[],
  digest_mode text not null default 'daily' check (digest_mode in ('off', 'daily', 'instant')),
  updated_at  timestamptz not null default now()
);

-- Deals & Milestones & Safe Chat (Section 11, 12, 52)
create table if not exists public.deals (
  id                uuid primary key default gen_random_uuid(),
  request_id        uuid not null references public.requests(id),
  response_id       uuid not null references public.request_responses(id),
  employer_id       bigint not null references public.app_users(telegram_id),
  worker_id         bigint not null references public.app_users(telegram_id),
  title             text not null,
  amount_minor      bigint not null default 0 check (amount_minor >= 0),
  currency          char(3) not null default 'UZS',
  status            text not null default 'active'
    check (status in (
      'created', 'awaiting_confirmation', 'active', 'submitted',
      'revision_requested', 'accepted', 'completed', 'paused',
      'cancelled', 'disputed', 'resolved', 'expired'
    )),
  max_revisions     integer not null default 2 check (max_revisions between 0 and 10),
  revisions_used    integer not null default 0 check (revisions_used >= 0),
  acceptance_items  jsonb not null default '[]'::jsonb,
  submission_note   text not null default '',
  submission_url    text not null default '',
  submission_ver    integer not null default 0,
  safety_frozen     boolean not null default false,
  version           integer not null default 1,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  completed_at      timestamptz
);

create unique index if not exists idx_deals_idempotent_pair
  on public.deals (request_id, response_id);

create table if not exists public.deal_messages (
  id              uuid primary key default gen_random_uuid(),
  deal_id         uuid not null references public.deals(id) on delete cascade,
  sender_id       bigint not null references public.app_users(telegram_id),
  body            text not null check (char_length(body) between 1 and 2000),
  is_system       boolean not null default false,
  blocked_reason  text not null default '',
  risk_flags      jsonb not null default '[]'::jsonb,
  legal_hold      boolean not null default false,
  created_at      timestamptz not null default now()
);

create index if not exists idx_deal_messages_deal on public.deal_messages (deal_id, created_at asc);

create table if not exists public.reviews (
  id             uuid primary key default gen_random_uuid(),
  deal_id        uuid not null references public.deals(id) on delete cascade,
  author_id      bigint not null references public.app_users(telegram_id),
  target_id      bigint not null references public.app_users(telegram_id),
  rating         integer not null check (rating between 1 and 5),
  quality_score  integer not null default 5 check (quality_score between 1 and 5),
  timely_score   integer not null default 5 check (timely_score between 1 and 5),
  comm_score     integer not null default 5 check (comm_score between 1 and 5),
  comment        text not null default '' check (char_length(comment) <= 1000),
  created_at     timestamptz not null default now(),
  unique (deal_id, author_id)
);

-- Reports, Safety Escalations & Support Tickets
create table if not exists public.safety_reports (
  id           uuid primary key default gen_random_uuid(),
  reporter_id  bigint not null references public.app_users(telegram_id),
  target_type  text not null check (target_type in ('request', 'deal', 'user', 'message')),
  target_id    text not null,
  reason_code  text not null,
  details      text not null default '',
  severity     text not null default 'medium' check (severity in ('low', 'medium', 'high', 'critical')),
  status       text not null default 'open'
    check (status in ('open', 'reviewing', 'waiting_for_user', 'escalated', 'resolved', 'rejected')),
  assigned_to  bigint,
  resolution   text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.support_tickets (
  id          uuid primary key default gen_random_uuid(),
  ticket_no   text not null unique,
  user_id     bigint not null references public.app_users(telegram_id),
  category    text not null,
  message     text not null,
  status      text not null default 'open' check (status in ('open', 'in_progress', 'resolved', 'closed')),
  reply_text  text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Guardian Links & Consents (Section 4.3, 71.5)
create table if not exists public.guardian_links (
  id             uuid primary key default gen_random_uuid(),
  minor_id       bigint not null references public.app_users(telegram_id) on delete cascade,
  guardian_id    bigint references public.app_users(telegram_id) on delete set null,
  invite_hash    text not null unique,
  status         text not null default 'pending' check (status in ('pending', 'active', 'revoked')),
  paused_by_guard boolean not null default false,
  consent_ver    text not null default 'v1',
  created_at     timestamptz not null default now(),
  confirmed_at   timestamptz
);

create table if not exists public.consent_log (
  id           uuid primary key default gen_random_uuid(),
  user_id      bigint not null references public.app_users(telegram_id) on delete cascade,
  doc_type     text not null,
  doc_version  text not null,
  accepted_at  timestamptz not null default now()
);

-- Quests & Portfolio (Teen-First Earn Path)
create table if not exists public.user_quest_progress (
  user_id       bigint not null references public.app_users(telegram_id) on delete cascade,
  quest_id      text not null,
  completed_at  timestamptz not null default now(),
  primary key (user_id, quest_id)
);

-- Admin 2FA, Audit Log (Append-Only Hash Chain), Outbox, Idempotency
create table if not exists public.admin_totp (
  telegram_id  bigint primary key references public.app_users(telegram_id) on delete cascade,
  secret_b32   text not null,
  enabled      boolean not null default false,
  created_at   timestamptz not null default now()
);

create table if not exists public.audit_logs (
  seq         bigserial primary key,
  actor_id    bigint not null,
  actor_role  text not null,
  action      text not null,
  target_type text not null,
  target_id   text not null,
  reason      text not null default '',
  diff_json   jsonb not null default '{}'::jsonb,
  prev_hash   text not null,
  entry_hash  text not null unique,
  created_at  timestamptz not null default now()
);

create table if not exists public.outbox_events (
  id           uuid primary key default gen_random_uuid(),
  event_type   text not null,
  recipient_id bigint,
  payload      jsonb not null default '{}'::jsonb,
  status       text not null default 'pending' check (status in ('pending', 'sent', 'dlq')),
  attempts     integer not null default 0,
  last_error   text not null default '',
  next_retry_at timestamptz not null default now(),
  created_at   timestamptz not null default now()
);

create table if not exists public.idempotency_keys (
  key           text primary key,
  user_id       bigint not null,
  response_code integer not null,
  response_body jsonb not null,
  expires_at    timestamptz not null
);

-- Enable RLS with ZERO policies on all tables (Section 74 / ADR-0003)
do $$
declare
  t text;
begin
  for t in
    select tablename from pg_tables where schemaname = 'public'
  loop
    execute format('alter table public.%I enable row level security;', t);
    execute format('revoke all on table public.%I from anon, authenticated;', t);
  end loop;
end $$;

-- Seed baseline configuration (safe defaults: L0 ON, Teen & Payments OFF)
insert into public.jurisdiction_policies (
  country_code, enabled, min_age_work, age_bands, guardian_consent_required,
  payments_allowed_for_minors, legal_review_status, tax_regime_notes
) values (
  'UZ', true, null,
  '{
    "adult_18_plus": {"min_age": 18, "max_hours_week": 45, "quiet_hours": false, "guardian_required": false},
    "teen_16_17": {"min_age": 16, "max_hours_week": 18, "quiet_hours": true, "guardian_required": true, "requires_legal_approval": true}
  }'::jsonb,
  true, false, 'not_started',
  'Tax and minor labor parameters require local legal review before activating L2 payments.'
) on conflict (country_code) do nothing;

insert into public.feature_flags (key, enabled, description) values
  ('requests_board', true, 'Requests Board (Доска запросов)'),
  ('teen_mode_learning', false, 'L1 Teen learning mode without money'),
  ('guardian_panel', false, 'Guardian oversight panel'),
  ('payments_enabled', false, 'Paid deals and payouts (disabled until legal review)'),
  ('ai_assistant', false, 'External AI assistant'),
  ('mentor_mode', false, 'Collab/mentor mode for minors'),
  ('motion_lite_default', false, 'Force lite motion mode for all clients'),
  ('kill_switch_freeze_publishing', false, 'Emergency freeze on new request submissions'),
  ('kill_switch_freeze_responses', false, 'Emergency freeze on new responses'),
  ('kill_switch_freeze_chats', false, 'Emergency freeze on deal chats')
on conflict (key) do nothing;

insert into public.categories (id, name_ru, name_uz, minor_safe, sort_order) values
  ('design', 'Дизайн и баннеры', 'Dizayn va bannerlar', true, 1),
  ('video', 'Монтаж и субтитры', 'Video montaj va subtitrlar', true, 2),
  ('dev', 'Код, боты и вёрстка', 'Kod, botlar va verstka', true, 3),
  ('texts', 'Тексты и переводы', 'Matnlar va tarjimalar', true, 4),
  ('smm', 'SMM и оформление', 'SMM va bezak', true, 5),
  ('education', 'Объяснение тем и помощь', 'Mavzularni tushuntirish', true, 6)
on conflict (id) do nothing;

insert into public.tags (slug, label_ru, label_uz, synonyms) values
  ('design', 'Дизайн', 'Dizayn', array['dizayn', 'dizain', 'banner', 'баннер', 'logo', 'логотип']),
  ('bot', 'Telegram-бот', 'Telegram-bot', array['telegram', 'aiogram', 'python', 'бот']),
  ('video', 'Монтаж видео', 'Video montaj', array['reels', 'shorts', 'capcut', 'монтаж']),
  ('translate', 'Перевод RU/UZ', 'Tarjima RU/UZ', array['tarjima', 'перевод', 'uzbek', 'узбекский']),
  ('web', 'Сайт и вёрстка', 'Sayt va verstka', array['html', 'css', 'landing', 'лендинг', 'верстка']),
  ('smm', 'SMM-посты', 'SMM-postlar', array['smm', 'контент', 'пост', 'instagram'])
on conflict (slug) do nothing;

insert into public.schema_migrations (version) values ('0002_jobfinder_v4')
on conflict (version) do nothing;
