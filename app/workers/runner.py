"""Standalone Railway Worker entrypoint: `python -m app.workers.runner`."""
from __future__ import annotations

import asyncio
import contextlib
import logging
import signal

from aiogram import Bot

from app.config import Settings
from app.db import create_pool
from app.logging_setup import configure_logging
from app.repositories.postgres import PostgresRepo
from app.workers.outbox import process_outbox_batch

log = logging.getLogger("jobfinder.worker")


async def main() -> None:
    settings = Settings()
    configure_logging(settings.log_level)
    pool = await create_pool(settings.database_url)
    if pool is None:
        raise RuntimeError("Worker requires DATABASE_URL")
    repo = PostgresRepo(pool, owners=settings.owners, moderators=settings.moderators)
    bot = Bot(settings.bot_token)
    stop_event = asyncio.Event()

    def _stop(*_args: object) -> None:
        stop_event.set()

    for sig in (signal.SIGINT, signal.SIGTERM):
        with contextlib.suppress(NotImplementedError):
            asyncio.get_running_loop().add_signal_handler(sig, _stop)

    log.info("worker started")
    try:
        while not stop_event.is_set():
            await process_outbox_batch(repo, bot, settings.timezone)
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(stop_event.wait(), timeout=3.0)
    finally:
        await bot.session.close()
        await pool.close()
        log.info("worker stopped")


if __name__ == "__main__":
    asyncio.run(main())
