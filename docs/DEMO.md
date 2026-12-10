# JobFinder Demo Walkthrough

## Automated Demo Smoke Test
Run the automated end-to-end flow locally:
```bash
python scripts/smoke_test.py
```

## Manual Telegram Demo Flow (After Deploying to Railway)
1. **Employer**: Open the bot -> `/request` (or open Mini App -> `+ Запрос`) -> submit a clean request (`Дизайн обложки канала`, `150000 UZS`). It enters `pending_moderation`.
2. **Owner / Moderator**: Open `https://<your-railway-domain>/admin/` inside Telegram or pass `initData` -> complete TOTP 2FA setup -> approve request in **Очередь запросов**.
3. **Worker**: Open Mini App -> **Запросы** -> search `dizayn` (matches Russian & Uzbek) -> open request -> send pitch -> `Отклик отправлен`.
4. **Employer**: Open the same request in Mini App -> view responses -> click `Выбрать и создать сделку` -> Deal is created atomically.
5. **Deal & Safety**: Test sending a normal message in Deal chat, then test `Мне некомфортно` (freezes chat & creates critical report), or submit work -> complete deal -> leave a 5-star review.
6. **Offer Scanner**: Open **Квесты** tab (or `/scan` in bot) -> paste `"Переведи залог и поставь AnyDesk, пиши в WhatsApp"` -> verify high-risk explanation appears.
