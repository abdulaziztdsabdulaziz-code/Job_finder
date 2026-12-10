-- JobFinder: стартовая схема. Выполнить в Supabase → SQL Editor (или через supabase db push).
create table if not exists public.app_users (
  telegram_id   bigint primary key,
  language_code text        not null default 'ru',
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now()
);

-- Бот ходит в базу напрямую серверной ролью. Data API Supabase (anon/authenticated ключи)
-- к этой таблице доступа иметь не должен: RLS включён, политик нет.
alter table public.app_users enable row level security;
revoke all on table public.app_users from anon, authenticated;
