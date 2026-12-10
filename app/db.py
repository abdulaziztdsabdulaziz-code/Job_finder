"""Supabase PostgreSQL connection pool and advisory-locked migration runner."""
from __future__ import annotations

import logging
from pathlib import Path

import asyncpg

log = logging.getLogger("jobfinder.db")
MIGRATIONS_DIR = Path(__file__).resolve().parent.parent / "supabase" / "migrations"
_MIGRATION_LOCK_KEY = 98421077


async def create_pool(dsn: str) -> asyncpg.Pool | None:
    if not dsn:
        log.warning("DATABASE_URL is empty; running without Postgres pool")
        return None
    local = "localhost" in dsn or "127.0.0.1" in dsn
    return await asyncpg.create_pool(
        dsn,
        min_size=1,
        max_size=8,
        command_timeout=15,
        statement_cache_size=0,  # Required for Supabase Transaction/Session pooler
        ssl=None if local else "require",
    )


async def run_migrations(pool: asyncpg.Pool) -> list[str]:
    """Run SQL migrations in order under a Postgres advisory lock."""
    applied_now: list[str] = []
    if not MIGRATIONS_DIR.exists():
        return applied_now
    files = sorted(MIGRATIONS_DIR.glob("*.sql"))
    async with pool.acquire() as conn:
        await conn.execute("select pg_advisory_lock($1)", _MIGRATION_LOCK_KEY)
        try:
            await conn.execute(
                """create table if not exists public.schema_migrations (
                     version text primary key,
                     applied_at timestamptz not null default now()
                   )"""
            )
            existing = {
                row["version"]
                for row in await conn.fetch("select version from public.schema_migrations")
            }
            for f in files:
                ver = f.stem
                if ver in existing:
                    continue
                sql = f.read_text(encoding="utf-8")
                async with conn.transaction():
                    await conn.execute(sql)
                    await conn.execute(
                        "insert into public.schema_migrations (version) values ($1) on conflict do nothing",
                        ver,
                    )
                applied_now.append(ver)
                log.info("migration applied", extra={"operation": f"migrate:{ver}", "status": "ok"})
        finally:
            await conn.execute("select pg_advisory_unlock($1)", _MIGRATION_LOCK_KEY)
    return applied_now
