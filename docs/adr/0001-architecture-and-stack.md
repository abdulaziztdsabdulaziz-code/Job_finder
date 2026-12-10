# ADR-0001: Modular Monolith, FastAPI + aiogram 3, and Optional Redis

- **Context**: JobFinder deploys cleanly from GitHub to Railway with Supabase PostgreSQL and Telegram webhook.
- **Decision**: Use a Python 3.12+ modular monolith (`FastAPI` + `aiogram 3.x` + `asyncpg`) with framework-free `app/domain/`, service layer `app/services/`, and optional `REDIS_URL` with safe Postgres/memory fallback.
- **Consequences**: Zero multi-service boilerplate needed to launch Phase 1 on Railway, while cleanly supporting a separate Railway Worker and Redis when scaling.
