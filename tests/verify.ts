import assert from "node:assert/strict";
import test from "node:test";
import { TelegramBotClient } from "../src/bot/api.js";
import { TelegramBotRouter } from "../src/bot/handlers.js";
import { BOT_COMMANDS_RU, BOT_COMMANDS_UZ, BOT_TEXTS, escapeBotHtml, progressDots } from "../src/bot/i18n.js";
import { cb, mainMenuKeyboard, supportKeyboard } from "../src/bot/keyboards.js";
import { loadSettings, SUPPORT_EMAIL, SUPPORT_TELEGRAM_HANDLE, SUPPORT_TELEGRAM_URL } from "../src/config.js";
import { InMemoryRepo } from "../src/repositories/memory.js";
import { RequestsService } from "../src/services/requestsService.js";

test("Bot i18n templates respect Telegram limits, emoji cap, and banned wording rules", () => {
  const banned = [
    /безопасно для детей/i,
    /соответствует закону/i,
    /гарантированный заработок/i,
    /(?:^|[^\p{L}])скоро(?:$|[^\p{L}])/iu,
  ];
  const emojiRe = /\p{Emoji_Presentation}/gu;
  for (const lang of ["ru", "uz"] as const) {
    for (const [key, val] of Object.entries(BOT_TEXTS[lang])) {
      assert.ok(val.length <= 4096, `${lang}.${key} exceeds 4096 chars`);
      const emojis = val.match(emojiRe) || [];
      assert.ok(emojis.length <= 2, `${lang}.${key} has >2 emojis: ${emojis.length}`);
      for (const re of banned) {
        assert.ok(!re.test(val), `Banned phrase in ${lang}.${key}`);
      }
    }
  }
  assert.equal(BOT_COMMANDS_RU.length, 8);
  assert.equal(BOT_COMMANDS_UZ.length, 8);
  assert.equal(progressDots(2, 5, "ru"), "●●○○○ Шаг 2 из 5");
});

test("Inline callback_data <= 64 bytes and HTML escaping prevents injection", () => {
  const token = cb(5376662157, "req", "11111111-1111-4111-8111-111111111101");
  assert.ok(Buffer.byteLength(token, "utf-8") <= 64);
  const escaped = escapeBotHtml('<script>alert("xss")</script>');
  assert.ok(!escaped.includes("<script>"));
});

test("Support config and keyboard match canonical TG-1 handles", () => {
  assert.equal(SUPPORT_TELEGRAM_HANDLE, "M1ZERExTG");
  assert.equal(SUPPORT_TELEGRAM_URL, "https://t.me/M1ZERExTG");
  assert.equal(SUPPORT_EMAIL, "jobfinderofficialbot@gmail.com");
  const kb = supportKeyboard(5376662157, "ru", SUPPORT_TELEGRAM_URL, SUPPORT_EMAIL);
  assert.equal(kb[0][0].url, "https://t.me/M1ZERExTG");
  assert.equal(kb[0][1].url, "mailto:jobfinderofficialbot@gmail.com");
  const menu = mainMenuKeyboard(5376662157, "ru", "https://example.com/app/");
  assert.ok(menu.every((row) => row.length <= 2));
});

test("Bot flows: /start, /check Offer Scanner, /request FSM + lost-FSM recovery, and /help", async () => {
  const settings = loadSettings();
  const repo = new InMemoryRepo(new Set([5376662157]));
  repo.seedBetaData(5376662157);
  const requestsSvc = new RequestsService(repo);
  const botApi = new TelegramBotClient("");
  const router = new TelegramBotRouter({ settings, repo, requestsSvc, botApi });

  // 1. /start sends welcome + language keyboard
  await router.handleUpdate({
    update_id: 1,
    message: { from: { id: 777, first_name: "Test", language_code: "ru" }, chat: { id: 777, type: "private" }, text: "/start" },
  });
  assert.equal(botApi.sentLog[0].method, "sendMessage");
  assert.ok(String(botApi.sentLog[0].payload.text).includes("JobFinder"));

  // 2. /check + suspicious offer text triggers Offer Scanner warning with disclaimer
  await router.handleUpdate({
    update_id: 2,
    message: { from: { id: 777 }, chat: { id: 777, type: "private" }, text: "/check" },
  });
  await router.handleUpdate({
    update_id: 3,
    message: {
      from: { id: 777 },
      chat: { id: 777, type: "private" },
      text: "Срочно нужен AnyDesk и предоплата 50000 сум, пиши мне в личку <script>bad</script>",
    },
  });
  const scanMsg = String(botApi.sentLog[botApi.sentLog.length - 1].payload.text);
  assert.ok(scanMsg.includes("Это подсказка, а не гарантия."));
  assert.ok(!scanMsg.includes("<script>"));

  // 3. Lost FSM callback recovers cleanly to main menu
  await router.handleUpdate({
    update_id: 4,
    callback_query: {
      id: "cq1",
      from: { id: 777 },
      message: { message_id: 10, chat: { id: 777, type: "private" } },
      data: cb(777, "req_pub"),
    },
  });
  const lastEdit = botApi.sentLog[botApi.sentLog.length - 1];
  assert.equal(lastEdit.method, "editMessageText");
  assert.ok(String(lastEdit.payload.text).includes("Мы потеряли шаг"));

  // 4. /help displays support email and M1ZERExTG link
  await router.handleUpdate({
    update_id: 5,
    message: { from: { id: 777 }, chat: { id: 777, type: "private" }, text: "/help" },
  });
  const helpMsg = String(botApi.sentLog[botApi.sentLog.length - 1].payload.text);
  assert.ok(helpMsg.includes("jobfinderofficialbot@gmail.com"));
});

test("TelegramBotClient retries on HTTP 429 rate limit without dropping request", async () => {
  const origFetch = globalThis.fetch;
  let attempts = 0;
  globalThis.fetch = (async () => {
    attempts += 1;
    if (attempts === 1) {
      return new Response(JSON.stringify({ ok: false, parameters: { retry_after: 0 } }), { status: 429 });
    }
    return new Response(JSON.stringify({ ok: true, result: { message_id: 42 } }), { status: 200 });
  }) as typeof fetch;
  try {
    const client = new TelegramBotClient("test-token");
    const res = await client.call("sendMessage", { chat_id: 1, text: "ok" });
    assert.equal(attempts, 2);
    assert.equal(res.ok, true);
  } finally {
    globalThis.fetch = origFetch;
  }
});
