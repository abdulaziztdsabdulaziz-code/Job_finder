# ADR-0003: Supabase PostgreSQL Server-Side Access & RLS Lockdown

- **Context**: Supabase exposes a PostgREST Data API (`anon`/`authenticated`) by default.
- **Decision**: Enable Row-Level Security (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY`) with ZERO policies on all tables and `REVOKE ALL FROM anon, authenticated`. The backend connects exclusively over SSL via `DATABASE_URL` (Session/Transaction pooler with `statement_cache_size=0`).
- **Consequences**: User data, minors' safety flags, and audit logs cannot be accessed via Supabase public keys even if leaked.
