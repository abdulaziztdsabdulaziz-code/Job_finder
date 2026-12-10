from __future__ import annotations

from app.bot import build_bot_router, main_menu_kb


def test_bot_router_and_callback_data_limits() -> None:
    router = build_bot_router()
    assert len(router.message.handlers) >= 12
    assert len(router.callback_query.handlers) >= 3

    for lang in ("ru", "uz"):
        kb = main_menu_kb("https://example.up.railway.app", lang)
        for row in kb.inline_keyboard:
            for btn in row:
                if btn.callback_data:
                    assert len(btn.callback_data.encode("utf-8")) <= 64
