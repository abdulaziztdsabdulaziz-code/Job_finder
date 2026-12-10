from __future__ import annotations

import logging
from datetime import UTC, datetime

from aiogram import Bot
from aiogram.exceptions import TelegramForbiddenError

from app.domain.safety import is_quiet_hours
from app.repositories import Repository

log = logging.getLogger("jobfinder.outbox")


async def process_outbox_batch(repo: Repository, bot: Bot | None, tz_name: str = "Asia/Tashkent") -> int:
    """Deliver pending outbox notifications safely (respects quiet hours for minors and Forbidden errors)."""
    events = await repo.fetch_pending_outbox(limit=25)
    processed = 0
    for ev in events:
        recipient_id = ev.get("recipient_id")
        try:
            if recipient_id and bot is not None:
                user = await repo.get_user(int(recipient_id))
                if user and not user.get("bot_reachable", True):
                    await repo.mark_outbox_sent(ev["id"])
                    continue
                if (
                    user
                    and user.get("age_band", "adult_18_plus") != "adult_18_plus"
                    and is_quiet_hours(
                        datetime.now(UTC),
                        tz_name,
                        int(user.get("quiet_start_hour", 22)),
                        int(user.get("quiet_end_hour", 8)),
                    )
                ):
                    continue  # Wait until morning for minors
                msg = _format_event_message(ev, (user or {}).get("language_code", "ru"))
                if msg:
                    await bot.send_message(int(recipient_id), msg)
            await repo.mark_outbox_sent(ev["id"])
            processed += 1
        except TelegramForbiddenError:
            if recipient_id:
                await repo.update_user(int(recipient_id), {"bot_reachable": False})
            await repo.mark_outbox_sent(ev["id"])
        except Exception as exc:
            await repo.mark_outbox_retry(ev["id"], str(exc))
            log.warning("outbox delivery retry", extra={"operation": ev["event_type"], "status": "retry"})
    return processed


def _format_event_message(ev: dict, lang: str) -> str:
    etype = ev.get("event_type", "")
    p = ev.get("payload", {})
    title = p.get("title", "")
    if lang.startswith("uz"):
        return {
            "request.moderated": f"Soʻrovingiz «{title}» holati yangilandi: {p.get('status')}",
            "request.new_response": f"«{title}» soʻrovingizga yangi javob keldi!",
            "deal.created": f"Sizning javobingiz qabul qilindi! Yangi kelishuv: «{title}»",
            "deal.submitted": f"«{title}» boʻyicha ish topshirildi. Mini App da tekshiring.",
            "deal.revision": f"«{title}» boʻyicha qayta ishlash soʻraldi.",
            "deal.completed": f"Tabriklaymiz! «{title}» kelishuvi yakunlandi (+100 XP).",
            "deal.new_message": f"«{title}» kelishuvida yangi xabar bor.",
        }.get(etype, "")
    return {
        "request.moderated": f"Статус вашего запроса «{title}» обновлён: {p.get('status')}",
        "request.new_response": f"Новый отклик на запрос «{title}»!",
        "deal.created": f"Ваш отклик принят! Создана сделка «{title}».",
        "deal.submitted": f"Исполнитель сдал работу по сделке «{title}». Проверьте в Mini App.",
        "deal.revision": f"По сделке «{title}» запрошена доработка.",
        "deal.completed": f"Поздравляем! Сделка «{title}» завершена (+100 XP).",
        "deal.new_message": f"Новое сообщение в сделке «{title}».",
    }.get(etype, "")
