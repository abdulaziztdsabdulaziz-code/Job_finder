from __future__ import annotations

import asyncio
import json
import logging
import os
import uuid
from contextlib import asynccontextmanager, suppress
from pathlib import Path
from typing import Any

from aiogram import Bot, Dispatcher
from aiogram.client.default import DefaultBotProperties
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import BotCommand, BotCommandScopeDefault, MenuButtonWebApp, WebAppInfo
from fastapi import BackgroundTasks, FastAPI, Header, HTTPException, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from app.api import admin as admin_router
from app.api import public as public_router
from app.api import v1 as v1_router
from app.bot import RateLimitMiddleware, build_bot_router
from app.config import Settings
from app.db import create_pool, run_migrations
from app.domain.errors import DomainError
from app.guards import DistributedGuard
from app.i18n import t
from app.logging_setup import configure_logging, correlation_id_var
from app.repositories.memory import InMemoryRepo
from app.repositories.postgres import PostgresRepo
from app.security import check_webhook_secret
from app.services.admin_service import AdminService
from app.services.deals_service import DealsService
from app.services.requests_service import RequestsService
from app.workers.outbox import process_outbox_batch

log = logging.getLogger("jobfinder")
ALLOWED_UPDATES = ["message", "callback_query"]
ROOT_DIR = Path(__file__).resolve().parent.parent
MINIAPP_DIR = ROOT_DIR / "miniapp"
ADMIN_DIR = ROOT_DIR / "admin"


def create_app(
    settings: Settings | None = None,
    *,
    repo_override: Any = None,
    enable_bot_setup: bool = True,
) -> FastAPI:
    cfg = settings or Settings()
    configure_logging(cfg.log_level)

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        pool = None
        redis_client = None
        outbox_task: asyncio.Task[None] | None = None

        if repo_override is not None:
            repo = repo_override
        else:
            if cfg.database_url:
                try:
                    pool = await create_pool(cfg.database_url)
                    if pool is not None and cfg.auto_migrate:
                        await run_migrations(pool)
                except Exception:
                    log.exception("postgres connection or migration failed")
                    if cfg.environment == "production":
                        raise
            if pool is not None:
                repo = PostgresRepo(pool, owners=cfg.owners, moderators=cfg.moderators)
            elif cfg.allow_inmemory_fallback:
                log.warning("using InMemoryRepo fallback (dev/test only)")
                repo = InMemoryRepo(owners=cfg.owners, moderators=cfg.moderators)
            else:
                raise RuntimeError("DATABASE_URL required when allow_inmemory_fallback is false")

        if cfg.redis_url:
            try:
                import redis.asyncio as aioredis
                redis_client = aioredis.from_url(cfg.redis_url, decode_responses=True)
                await redis_client.ping()
            except Exception:
                log.warning("redis connection failed; falling back to local memory")
                redis_client = None

        guard = DistributedGuard(redis_client=redis_client)
        bot = Bot(cfg.bot_token, default=DefaultBotProperties(parse_mode=None))
        dp = Dispatcher(storage=MemoryStorage())
        dp.update.outer_middleware(RateLimitMiddleware(guard, limit=20, window=10))
        dp.include_router(build_bot_router())

        requests_svc = RequestsService(repo)
        deals_svc = DealsService(repo)
        admin_svc = AdminService(repo)

        dp["repo"] = repo
        dp["requests_svc"] = requests_svc
        dp["deals_svc"] = deals_svc
        dp["base_url"] = cfg.base_url
        dp["settings"] = cfg

        application.state.settings = cfg
        application.state.pool = pool
        application.state.redis = redis_client
        application.state.repo = repo
        application.state.guard = guard
        application.state.bot = bot
        application.state.dp = dp
        application.state.requests_svc = requests_svc
        application.state.deals_svc = deals_svc
        application.state.admin_svc = admin_svc

        if enable_bot_setup and cfg.base_url and cfg.bot_mode == "webhook":
            try:
                await bot.set_webhook(
                    url=f"{cfg.base_url}/telegram/webhook",
                    secret_token=cfg.webhook_secret,
                    allowed_updates=ALLOWED_UPDATES,
                    max_connections=40,
                )
                await bot.set_my_commands(
                    [
                        BotCommand(command="start", description="Открыть приложение"),
                        BotCommand(command="requests", description="Доска запросов"),
                        BotCommand(command="request", description="Разместить запрос"),
                        BotCommand(command="scan", description="Проверить предложение"),
                        BotCommand(command="academy", description="JobFinder Academy"),
                        BotCommand(command="lang", description="Сменить язык (RU/UZ)"),
                        BotCommand(command="privacy", description="Приватность и данные"),
                        BotCommand(command="help", description="Справка"),
                    ],
                    scope=BotCommandScopeDefault(),
                    language_code="ru",
                )
                await bot.set_my_commands(
                    [
                        BotCommand(command="start", description="Ilovani ochish"),
                        BotCommand(command="requests", description="Soʻrovlar taxtasi"),
                        BotCommand(command="request", description="Soʻrov joylash"),
                        BotCommand(command="scan", description="Taklifni tekshirish"),
                        BotCommand(command="academy", description="JobFinder Academy"),
                        BotCommand(command="lang", description="Til (RU/UZ)"),
                        BotCommand(command="privacy", description="Maxfiylik"),
                        BotCommand(command="help", description="Yordam"),
                    ],
                    scope=BotCommandScopeDefault(),
                    language_code="uz",
                )
                await bot.set_chat_menu_button(
                    menu_button=MenuButtonWebApp(text="JobFinder", web_app=WebAppInfo(url=f"{cfg.base_url}/app/"))
                )
                log.info("webhook and commands configured")
            except Exception:
                log.exception("failed to configure Telegram webhook")

        async def _outbox_loop() -> None:
            while True:
                try:
                    await process_outbox_batch(repo, bot if cfg.base_url else None, cfg.timezone)
                except Exception:
                    log.exception("outbox batch error")
                await asyncio.sleep(5)

        if enable_bot_setup:
            outbox_task = asyncio.create_task(_outbox_loop())

        yield

        if outbox_task is not None:
            outbox_task.cancel()
            with suppress(asyncio.CancelledError):
                await outbox_task
        if redis_client is not None:
            await redis_client.aclose()
        if pool is not None:
            await pool.close()
        await bot.session.close()

    is_prod = cfg.environment == "production"
    application = FastAPI(
        title="JobFinder API",
        version="4.0.0",
        docs_url=None if is_prod else "/docs",
        redoc_url=None,
        openapi_url=None if is_prod else "/openapi.json",
        lifespan=lifespan,
    )

    @application.middleware("http")
    async def security_and_correlation(request: Request, call_next):
        cid = request.headers.get("X-Correlation-ID") or uuid.uuid4().hex[:12]
        token = correlation_id_var.set(cid)
        try:
            resp = await call_next(request)
            resp.headers["X-Content-Type-Options"] = "nosniff"
            resp.headers["Referrer-Policy"] = "no-referrer"
            resp.headers["X-Correlation-ID"] = cid
            if request.url.path.startswith("/admin"):
                resp.headers["X-Frame-Options"] = "DENY"
                resp.headers["Content-Security-Policy"] = "default-src 'self'; script-src 'self' https://telegram.org; style-src 'self' 'unsafe-inline'; img-src 'self' data:"
            else:
                resp.headers["Content-Security-Policy"] = "default-src 'self'; script-src 'self' 'unsafe-inline' https://telegram.org; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'"
            return resp
        finally:
            correlation_id_var.reset(token)

    @application.exception_handler(DomainError)
    async def domain_error_handler(_request: Request, exc: DomainError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.http_status,
            content={"error": {"code": exc.code.value, "message": t(exc.i18n_key, "ru"), "detail": exc.detail}},
        )

    @application.get("/healthz")
    @application.get("/health/live")
    async def health_live() -> dict[str, bool]:
        return {"ok": True}

    @application.get("/health/ready")
    async def health_ready(request: Request) -> JSONResponse:
        db_ok = await request.app.state.repo.healthcheck()
        status_code = 200 if db_ok else 503
        return JSONResponse(status_code=status_code, content={"ok": db_ok})

    async def _process_update(data: dict[str, Any]) -> None:
        try:
            await application.state.dp.feed_webhook_update(application.state.bot, data)
        except Exception:
            log.exception("webhook update processing failed")

    @application.post("/telegram/webhook")
    async def telegram_webhook(
        request: Request,
        background: BackgroundTasks,
        x_telegram_bot_api_secret_token: str | None = Header(default=None),
    ) -> dict[str, bool]:
        if not check_webhook_secret(x_telegram_bot_api_secret_token, application.state.settings.webhook_secret):
            raise HTTPException(status_code=403)
        body = await request.body()
        if len(body) > 1_000_000:
            raise HTTPException(status_code=413)
        try:
            data = json.loads(body)
            update_id = int(data["update_id"])
        except (ValueError, KeyError, TypeError):
            raise HTTPException(status_code=400) from None
        if not await application.state.guard.mark_update_seen(update_id):
            background.add_task(_process_update, data)
        return {"ok": True}

    application.include_router(public_router.router)
    application.include_router(v1_router.router)
    application.include_router(admin_router.router)

    if MINIAPP_DIR.exists():
        application.mount("/app", StaticFiles(directory=MINIAPP_DIR, html=True), name="miniapp")
    if ADMIN_DIR.exists():
        application.mount("/admin", StaticFiles(directory=ADMIN_DIR, html=True), name="admin")

    return application


# Default ASGI app for `uvicorn app.main:app`
app = create_app() if os.environ.get("BOT_TOKEN") and os.environ.get("WEBHOOK_SECRET") else None
