#!/usr/bin/env python3
"""Ручная настройка webhook (обычно не нужна: приложение ставит его само при старте).
  python scripts/set_webhook.py            поставить
  python scripts/set_webhook.py --info     показать состояние (последняя ошибка Telegram и т.п.)
  python scripts/set_webhook.py --delete   снять (например, перед локальной отладкой через polling)
Читает BOT_TOKEN, WEBHOOK_SECRET, PUBLIC_BASE_URL из окружения. Токен нигде не печатается."""
import json
import os
import sys
import urllib.parse
import urllib.request

token = os.environ.get("BOT_TOKEN", "")
if not token:
    sys.exit("BOT_TOKEN не задан")

def call(method, **params):
    data = urllib.parse.urlencode(params).encode()
    try:
        with urllib.request.urlopen(f"https://api.telegram.org/bot{token}/{method}", data, timeout=15) as r:
            return json.load(r)
    except Exception as e:                       # не показываем URL: в нём токен
        sys.exit(f"{method}: запрос не удался ({type(e).__name__})")

arg = sys.argv[1] if len(sys.argv) > 1 else ""
if arg == "--info":
    print(json.dumps(call("getWebhookInfo"), ensure_ascii=False, indent=2))
elif arg == "--delete":
    print(call("deleteWebhook"))
else:
    base, secret = os.environ.get("PUBLIC_BASE_URL", "").rstrip("/"), os.environ.get("WEBHOOK_SECRET", "")
    if not base.startswith("https://") or not secret:
        sys.exit("нужны PUBLIC_BASE_URL (https://...) и WEBHOOK_SECRET")
    print(call("setWebhook", url=f"{base}/telegram/webhook", secret_token=secret,
               allowed_updates=json.dumps(["message", "callback_query"]), max_connections=40))
