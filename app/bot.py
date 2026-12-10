from __future__ import annotations

import logging
import secrets
from collections.abc import Awaitable, Callable
from typing import Any

from aiogram import BaseMiddleware, F, Router
from aiogram.filters import Command, CommandObject, CommandStart
from aiogram.fsm.context import FSMContext
from aiogram.fsm.state import State, StatesGroup
from aiogram.types import CallbackQuery, InlineKeyboardButton, InlineKeyboardMarkup, Message, WebAppInfo

from app.domain.errors import DomainError
from app.domain.money import Money
from app.domain.safety import scan_text_safety
from app.i18n import t
from app.security import hash_invite_code
from app.services.platform import ACADEMY_LESSONS

log = logging.getLogger("jobfinder.bot")
def build_bot_router() -> Router:
    """Create a fresh Router instance per Dispatcher so create_app() can be instantiated cleanly."""
    router = Router(name="main")
    router.message.filter(F.chat.type == "private")
    router.callback_query.filter(F.message.chat.type == "private")
    _register_handlers(router)
    return router


def _register_handlers(router: Router) -> None:
    router.message.register(on_cancel, Command("cancel"))
    router.message.register(on_start, CommandStart())
    router.message.register(on_help, Command("help"))
    router.message.register(on_privacy, Command("privacy"))
    router.message.register(on_lang, Command("lang"))
    router.callback_query.register(cb_lang, F.data.startswith("jf:lang:"))
    router.message.register(on_requests, Command("requests"))
    router.callback_query.register(cb_reqs, F.data == "jf:reqs")
    router.message.register(on_my_requests, Command("myrequests"))
    router.message.register(on_my_deals, Command("mydeals"))
    router.message.register(on_academy, Command("academy"))
    router.message.register(on_scan, Command("scan"))
    router.callback_query.register(cb_scan, F.data == "jf:scan")
    router.message.register(on_scan_text, ScanWizard.waiting_text)
    router.message.register(on_request_start, Command("request"))
    router.message.register(on_request_title, RequestWizard.title)
    router.callback_query.register(on_request_cat, RequestWizard.category, F.data.startswith("jf:cat:"))
    router.message.register(on_request_desc, RequestWizard.description)
    router.message.register(on_request_budget, RequestWizard.budget)
    router.message.register(on_guardian, Command("guardian"))
    router.message.register(on_support, Command("support"))
    router.message.register(on_support_text, SupportWizard.waiting_text)
    router.message.register(on_delete_me, Command("delete_me"))
    router.message.register(on_delete_confirm, DeleteWizard.waiting_confirm)
    router.message.register(on_other)


# Keep module-level reference for backward compatibility without pre-registering handlers
router = Router(name="compat")


class RequestWizard(StatesGroup):
    title = State()
    category = State()
    description = State()
    budget = State()


class ScanWizard(StatesGroup):
    waiting_text = State()


class SupportWizard(StatesGroup):
    waiting_text = State()


class DeleteWizard(StatesGroup):
    waiting_confirm = State()


def main_menu_kb(base_url: str, lang: str) -> InlineKeyboardMarkup:
    rows: list[list[InlineKeyboardButton]] = []
    if base_url:
        rows.append([
            InlineKeyboardButton(text=t("bot.open_app", lang), web_app=WebAppInfo(url=f"{base_url}/app/"))
        ])
    rows.append([
        InlineKeyboardButton(
            text="📋 Запросы" if lang == "ru" else "📋 Soʻrovlar",
            callback_data="jf:reqs",
        ),
        InlineKeyboardButton(
            text="🛡 Offer Scanner",
            callback_data="jf:scan",
        ),
    ])
    rows.append([
        InlineKeyboardButton(text="🇷🇺 Русский", callback_data="jf:lang:ru"),
        InlineKeyboardButton(text="🇺🇿 Oʻzbekcha", callback_data="jf:lang:uz"),
    ])
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def _get_user(repo: Any, message_or_cb: Any) -> dict[str, Any]:
    u = message_or_cb.from_user
    if not u:
        return {"telegram_id": 0, "language_code": "ru", "display_name": "Guest"}
    return await repo.touch_user(u.id, None, u.first_name)


async def on_cancel(message: Message, state: FSMContext, repo: Any, base_url: str) -> None:
    await state.clear()
    user = await _get_user(repo, message)
    await message.answer(t("bot.cancelled", user["language_code"]), reply_markup=main_menu_kb(base_url, user["language_code"]))


async def on_start(message: Message, command: CommandObject, state: FSMContext, repo: Any, base_url: str, settings: Any) -> None:
    await state.clear()
    if not message.from_user:
        return
    user = await repo.touch_user(message.from_user.id, message.from_user.language_code, message.from_user.first_name)
    lang = user.get("language_code", "ru")
    payload = (command.args or "").strip()

    if payload.startswith("req_") and base_url:
        req_id = payload[4:]
        kb = InlineKeyboardMarkup(inline_keyboard=[[
            InlineKeyboardButton(
                text=t("bot.open_app", lang),
                web_app=WebAppInfo(url=f"{base_url}/app/?startapp=req_{req_id}"),
            )
        ]])
        await message.answer(t("bot.start", lang, name=user.get("display_name", "друг")), reply_markup=kb)
        return

    if payload.startswith("guard_"):
        code_hash = hash_invite_code(payload[6:].upper(), settings.session_secret)
        link = await repo.confirm_guardian_link(code_hash, user["telegram_id"])
        msg = "Связь родителя подтверждена." if link else "Код приглашения недействителен или уже использован."
        await message.answer(msg, reply_markup=main_menu_kb(base_url, lang))
        return

    await message.answer(t("bot.start", lang, name=user.get("display_name", "друг")), reply_markup=main_menu_kb(base_url, lang))


async def on_help(message: Message, repo: Any) -> None:
    user = await _get_user(repo, message)
    await message.answer(t("bot.help", user["language_code"]))


async def on_privacy(message: Message, repo: Any) -> None:
    user = await _get_user(repo, message)
    await message.answer(t("bot.privacy", user["language_code"]))


async def on_lang(message: Message, repo: Any, base_url: str) -> None:
    user = await _get_user(repo, message)
    new_lang = "uz" if user["language_code"] == "ru" else "ru"
    await repo.update_user(user["telegram_id"], {"language_code": new_lang})
    await message.answer(t("bot.lang_switched", new_lang), reply_markup=main_menu_kb(base_url, new_lang))


async def cb_lang(cb: CallbackQuery, repo: Any, base_url: str) -> None:
    lang_code = (cb.data or "").split(":")[-1]
    if lang_code not in {"ru", "uz"} or not cb.from_user:
        await cb.answer("OK")
        return
    await repo.touch_user(cb.from_user.id, None, cb.from_user.first_name)
    await repo.update_user(cb.from_user.id, {"language_code": lang_code})
    await cb.answer(t("bot.lang_switched", lang_code))
    if cb.message:
        await cb.message.answer(t("bot.lang_switched", lang_code), reply_markup=main_menu_kb(base_url, lang_code))


async def _send_requests_feed(target_msg: Message, repo: Any, requests_svc: Any, user: dict[str, Any], base_url: str) -> None:
    lang = user.get("language_code", "ru")
    items = await requests_svc.list_feed(user=user, limit=5)
    if not items:
        await target_msg.answer(t("bot.no_requests", lang), reply_markup=main_menu_kb(base_url, lang))
        return
    lines: list[str] = []
    buttons: list[list[InlineKeyboardButton]] = []
    for r in items:
        budget = Money(int(r.get("budget_amount_minor", 0)), r.get("currency", "UZS")).format(lang)
        badge = "⭐ Official | " if r.get("is_official") else ""
        lines.append(f"• {badge}{r['title']} — {budget} ({r.get('responses_count', 0)}/{r.get('max_responses', 10)})")
        if base_url:
            buttons.append([InlineKeyboardButton(
                text=f"Открыть: {r['title'][:28]}",
                web_app=WebAppInfo(url=f"{base_url}/app/?startapp=req_{r['id']}"),
            )])
    kb = InlineKeyboardMarkup(inline_keyboard=buttons) if buttons else main_menu_kb(base_url, lang)
    await target_msg.answer("\n".join(lines), reply_markup=kb)


async def on_requests(message: Message, repo: Any, requests_svc: Any, base_url: str) -> None:
    user = await _get_user(repo, message)
    await _send_requests_feed(message, repo, requests_svc, user, base_url)


async def cb_reqs(cb: CallbackQuery, repo: Any, requests_svc: Any, base_url: str) -> None:
    await cb.answer()
    if cb.message and cb.from_user:
        user = await repo.touch_user(cb.from_user.id, None, cb.from_user.first_name)
        await _send_requests_feed(cb.message, repo, requests_svc, user, base_url)


async def on_my_requests(message: Message, repo: Any) -> None:
    user = await _get_user(repo, message)
    items = await repo.list_requests(requester_id=user["telegram_id"], limit=10)
    if not items:
        await message.answer(t("bot.no_requests", user["language_code"]))
        return
    text = "\n".join(f"• {r['title']} [{r['status']}] — {r['responses_count']} откл." for r in items)
    await message.answer(text)


async def on_my_deals(message: Message, repo: Any) -> None:
    user = await _get_user(repo, message)
    deals = await repo.list_deals_for_user(user["telegram_id"])
    if not deals:
        await message.answer("Активных сделок пока нет." if user["language_code"] == "ru" else "Hozircha faol kelishuvlar yoʻq.")
        return
    await message.answer("\n".join(f"• {d['title']} [{d['status']}]" for d in deals[:10]))


async def on_academy(message: Message, repo: Any) -> None:
    user = await _get_user(repo, message)
    uz = user["language_code"].startswith("uz")
    lines = ["🎓 JobFinder Academy:\n"]
    for les in ACADEMY_LESSONS:
        title = les["title_uz"] if uz else les["title_ru"]
        summary = les["summary_uz"] if uz else les["summary_ru"]
        lines.append(f"• {title} ({les['minutes']} мин)\n  {summary}")
    await message.answer("\n".join(lines))


async def on_scan(message: Message, state: FSMContext, repo: Any) -> None:
    user = await _get_user(repo, message)
    await state.set_state(ScanWizard.waiting_text)
    await message.answer(t("bot.scan_prompt", user["language_code"]))


async def cb_scan(cb: CallbackQuery, state: FSMContext, repo: Any) -> None:
    await cb.answer()
    if cb.message and cb.from_user:
        user = await repo.touch_user(cb.from_user.id, None, cb.from_user.first_name)
        await state.set_state(ScanWizard.waiting_text)
        await cb.message.answer(t("bot.scan_prompt", user["language_code"]))


async def on_scan_text(message: Message, state: FSMContext, repo: Any) -> None:
    user = await _get_user(repo, message)
    lang = user["language_code"]
    scan = scan_text_safety(message.text or "", context="offer")
    await state.clear()
    if scan.risk_score == 0:
        await message.answer(t("bot.scan_safe", lang, score=scan.risk_score))
        return
    reasons = scan.reasons_uz if lang.startswith("uz") else scan.reasons_ru
    await message.answer(t("bot.scan_warn", lang, score=scan.risk_score, level=scan.risk_level, reasons="\n".join(f"- {r}" for r in reasons)))


async def on_request_start(message: Message, state: FSMContext, repo: Any) -> None:
    user = await _get_user(repo, message)
    await state.set_state(RequestWizard.title)
    await message.answer(t("bot.request_step_title", user["language_code"]))


async def on_request_title(message: Message, state: FSMContext, repo: Any) -> None:
    user = await _get_user(repo, message)
    title = (message.text or "").strip()
    if len(title) < 5 or len(title) > 80:
        await message.answer("От 5 до 80 символов." if user["language_code"] == "ru" else "5 dan 80 belgigacha.")
        return
    await state.update_data(title=title)
    await state.set_state(RequestWizard.category)
    cats = await repo.list_categories()
    kb = InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=c["name_uz"] if user["language_code"].startswith("uz") else c["name_ru"], callback_data=f"jf:cat:{c['id']}")]
        for c in cats[:6]
    ])
    await message.answer(t("bot.request_step_cat", user["language_code"]), reply_markup=kb)


async def on_request_cat(cb: CallbackQuery, state: FSMContext, repo: Any) -> None:
    await cb.answer()
    cat_id = (cb.data or "").split(":")[-1]
    await state.update_data(category_id=cat_id)
    await state.set_state(RequestWizard.description)
    if cb.message and cb.from_user:
        user = await repo.touch_user(cb.from_user.id, None, cb.from_user.first_name)
        await cb.message.answer(t("bot.request_step_desc", user["language_code"]))


async def on_request_desc(message: Message, state: FSMContext, repo: Any) -> None:
    user = await _get_user(repo, message)
    desc = (message.text or "").strip()
    if len(desc) < 15:
        await message.answer("Минимум 15 символов." if user["language_code"] == "ru" else "Kamida 15 belgi.")
        return
    await state.update_data(description=desc)
    await state.set_state(RequestWizard.budget)
    await message.answer(t("bot.request_step_budget", user["language_code"]))


async def on_request_budget(message: Message, state: FSMContext, repo: Any, requests_svc: Any, base_url: str) -> None:
    user = await _get_user(repo, message)
    lang = user["language_code"]
    raw = (message.text or "").strip().replace(" ", "")
    if not raw.isdigit():
        await message.answer("Введи целое число в UZS (например 100000)." if lang == "ru" else "Butun son kiriting (masalan 100000).")
        return
    data = await state.get_data()
    await state.clear()
    amount = int(raw)
    try:
        req = await requests_svc.create_request(
            user=user,
            kind="request",
            title=data["title"],
            description=data["description"],
            expected_result="",
            category_id=data["category_id"],
            tags=[data["category_id"]],
            budget_amount_minor=amount,
            budget_max_minor=amount,
            budget_mode="discuss" if amount == 0 else "fixed",
            estimated_hours=2,
            max_responses=10,
            submit_now=True,
        )
    except DomainError as exc:
        await message.answer(t(exc.i18n_key, lang))
        return

    if req["status"] == "removed":
        reasons = "\n".join(f"- {r}" for r in req.get("risk_reasons", []))
        await message.answer(t("bot.request_blocked", lang, reasons=reasons), reply_markup=main_menu_kb(base_url, lang))
    else:
        await message.answer(t("bot.request_created", lang, short_id=req["id"][:8], score=req["risk_score"]), reply_markup=main_menu_kb(base_url, lang))


async def on_guardian(message: Message, repo: Any, settings: Any) -> None:
    user = await _get_user(repo, message)
    raw_code = secrets.token_urlsafe(6).upper()[:8]
    code_hash = hash_invite_code(raw_code, settings.session_secret)
    await repo.create_guardian_link(user["telegram_id"], code_hash)
    await message.answer(f"Одноразовый код приглашения родителя/опекуна: {raw_code}\nОтправь его взрослому для привязки через Mini App или /start guard_{raw_code}")


async def on_support(message: Message, state: FSMContext, repo: Any) -> None:
    user = await _get_user(repo, message)
    await state.set_state(SupportWizard.waiting_text)
    await message.answer(t("bot.support_prompt", user["language_code"]))


async def on_support_text(message: Message, state: FSMContext, repo: Any) -> None:
    user = await _get_user(repo, message)
    text = (message.text or "").strip()
    if len(text) < 10:
        await message.answer("Опиши проблему подробнее (минимум 10 символов).")
        return
    await state.clear()
    ticket = await repo.create_support_ticket({"user_id": user["telegram_id"], "category": "general", "message": text})
    await message.answer(t("bot.support_created", user["language_code"], ticket_no=ticket["ticket_no"]))


async def on_delete_me(message: Message, state: FSMContext, repo: Any) -> None:
    user = await _get_user(repo, message)
    await state.set_state(DeleteWizard.waiting_confirm)
    await message.answer(t("bot.delete_confirm", user["language_code"]))


async def on_delete_confirm(message: Message, state: FSMContext, repo: Any) -> None:
    user = await _get_user(repo, message)
    await state.clear()
    if (message.text or "").strip() == "УДАЛИТЬ ПРОФИЛЬ":
        await repo.anonymize_user(user["telegram_id"])
        await message.answer(t("bot.delete_done", user["language_code"]))
    else:
        await message.answer(t("bot.cancelled", user["language_code"]))


async def on_other(message: Message, repo: Any, base_url: str) -> None:
    user = await _get_user(repo, message)
    await message.answer(t("bot.unknown", user["language_code"]), reply_markup=main_menu_kb(base_url, user["language_code"]))


class RateLimitMiddleware(BaseMiddleware):
    """Per-user sliding-window / Redis rate limiter for bot updates."""

    def __init__(self, guard: Any, limit: int = 20, window: int = 10):
        self.guard = guard
        self.limit = limit
        self.window = window

    async def __call__(self, handler: Callable[[Any, dict], Awaitable[Any]], event: Any, data: dict) -> Any:
        user = data.get("event_from_user")
        if user is not None and not await self.guard.allow_rate("bot", user.id, limit=self.limit, window=self.window):
            log.info("rate limit dropped bot update")
            return None
        return await handler(event, data)
