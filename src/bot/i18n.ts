import { BOT_ICONS } from "./icons.js";

export type BotLang = "ru" | "uz";

export function escapeBotHtml(text: unknown): string {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function progressDots(step: number, total: number, lang: BotLang): string {
  const safeStep = Math.max(1, Math.min(total, step));
  const dots = "●".repeat(safeStep) + "○".repeat(Math.max(0, total - safeStep));
  return lang === "uz"
    ? `${dots} ${total} dan ${safeStep}-qadam`
    : `${dots} Шаг ${safeStep} из ${total}`;
}

export const BOT_COMMANDS_RU = [
  { command: "start", description: "Запуск и настройка профиля" },
  { command: "menu", description: "Главное меню" },
  { command: "requests", description: "Доска заказов" },
  { command: "request", description: "Разместить заказ" },
  { command: "myrequests", description: "Мои заказы и отклики" },
  { command: "check", description: "Проверь предложение" },
  { command: "path", description: "Карта прогресса" },
  { command: "help", description: "Поддержка и помощь" },
];

export const BOT_COMMANDS_UZ = [
  { command: "start", description: "Boshlash va profil sozlash" },
  { command: "menu", description: "Asosiy menyu" },
  { command: "requests", description: "Buyurtmalar taxtasi" },
  { command: "request", description: "Buyurtma joylashtirish" },
  { command: "myrequests", description: "Mening buyurtmalarim" },
  { command: "check", description: "Taklifni tekshirish" },
  { command: "path", description: "Rivojlanish xaritasi" },
  { command: "help", description: "Yordam va qoʻllab-quvvatlash" },
];

export const BOT_TEXTS: Record<BotLang, Record<string, string>> = {
  ru: {
    bot_name: "JobFinder",
    short_desc: "Найди работу. Начни карьеру. Биржа небольших заказов и сделок в Telegram.",
    full_desc:
      "JobFinder — биржа небольших заказов и сделок в Telegram с модерацией и проверкой предложений. Каждый заказ проходит модерацию до публикации, а этапы приёмки фиксируются в сделке.",
    welcome:
      `<b>JobFinder</b> — Найди работу. Начни карьеру.\n\nБиржа небольших заказов и сделок в Telegram с модерацией и проверкой предложений.`,
    choose_lang: `<b>Выбор языка</b>\n\nВыбери удобный язык интерфейса:`,
    choose_role: `<b>Основная роль</b>\n\nСейчас — закрытая бета для 18+. Подростковые функции включаются по ступеням, по мере готовности.`,
    onb_1: `<b>Найди</b>\n\nВыбирай задачи по навыкам: каждый заказ проходит модерацию до публикации.`,
    onb_2: `<b>Откликнись</b>\n\nОбщение только внутри платформы — без предоплаты и передачи личных контактов.`,
    onb_3: `<b>Расти</b>\n\nЭтапы приёмки фиксируются в сделке, а отзывы формируют твоё портфолио.`,
    choose_interests: `<b>Направления работы</b>\n\nОтметь до 3 категорий для точной ленты:`,
    menu_title: `<b>Что сделаем сейчас?</b>\n\nСейчас — закрытая бета для 18+. Подростковые функции включаются по ступеням, по мере готовности.`,
    lost_fsm: `${BOT_ICONS.board} Мы потеряли шаг. Вернули тебя в главное меню.`,
    board_empty: `<b>Доска заказов</b>\n\nПо этому фильтру открытых задач нет. Попробуй сбросить фильтр или создать свой заказ.`,
    check_prompt: `<b>${BOT_ICONS.shield} Проверь предложение</b>\n\nПришли текст вакансии, переписки или ссылку — проверим признаки предоплаты, AnyDesk и увода из платформы.\n\n<i>Это подсказка, а не гарантия.</i>`,
    apply_prompt: `<b>Отклик на заказ</b>\n\nНапиши одним сообщением: что сделаешь, за какой срок и почему именно ты.`,
    apply_ok: `<b>Отклик отправлен</b>\n\nЗаказчик получит уведомление. Когда тебя выберут, сделка появится в разделе «Сделки».`,
    apply_err: `Не получилось отправить отклик. Проверь интернет и текст (от 10 символов) — черновик сохранён.`,
    req_step_1: `<b>Новый заказ</b>\n${progressDots(1, 4, "ru")}\n\nНапиши короткий заголовок задачи (от 4 до 120 символов).`,
    req_step_2: `<b>Категория</b>\n${progressDots(2, 4, "ru")}\n\nВыбери направление заказа:`,
    req_step_3: `<b>Описание и бюджет</b>\n${progressDots(3, 4, "ru")}\n\nОпиши задачу и укажи бюджет в UZS (или 0 для договорной цены).`,
    req_step_4: `<b>Предпросмотр заказа</b>\n${progressDots(4, 4, "ru")}\n\nПроверь детали перед отправкой на модерацию:`,
    req_created: `<b>Заказ отправлен на модерацию</b>\n\nПосле проверки он появится на доске и станет доступен исполнителям.`,
    path_title: `<b>${BOT_ICONS.path} Карта заработка</b>`,
    profile_title: `<b>${BOT_ICONS.profile} Профиль и настройки</b>`,
    support_title:
      `<b>${BOT_ICONS.support} Поддержка</b>\n\nПоможем разобраться с заказами, сделками и проверкой предложений.\n\n<i>Не присылай пароли, коды из SMS, фото документов и данные карты.</i>`,
    report_prompt:
      `<b>Сообщить об опасном предложении</b>\n\nОпиши проблему одним сообщением (до 500 символов). Мы подготовим готовый текст для отправки администратору.`,
    btn_back: "← Назад",
    btn_menu: "В меню",
    btn_next: "Дальше →",
    btn_skip: "Пропустить",
    btn_cancel: "Отмена",
  },
  uz: {
    bot_name: "JobFinder",
    short_desc: "Ish top. Karyerangni boshla. Telegramda moderatsiyadan oʻtgan buyurtmalar birjasi.",
    full_desc:
      "JobFinder — Telegramdagi kichik buyurtmalar va kelishuvlar birjasi — moderatsiya va takliflar tekshiruvi bilan. Har bir buyurtma nashrdan oldin moderatsiyadan oʻtadi.",
    welcome:
      `<b>JobFinder</b> — Ish top. Karyerangni boshla.\n\nTelegramdagi kichik buyurtmalar va kelishuvlar birjasi — moderatsiya va takliflar tekshiruvi bilan.`,
    choose_lang: `<b>Tilni tanlash</b>\n\nQulay interfeys tilini tanlang:`,
    choose_role: `<b>Asosiy rol</b>\n\nHozir — 18+ uchun yopiq beta. Oʻsmirlar uchun imkoniyatlar tayyor boʻlishiga qarab bosqichma-bosqich yoqiladi.`,
    onb_1: `<b>Toping</b>\n\nKoʻnikmangizga mos vazifalarni tanlang: har bir buyurtma nashrdan oldin moderatsiyadan oʻtadi.`,
    onb_2: `<b>Javob bering</b>\n\nMuloqot faqat platforma ichida — oldindan toʻlovsiz va shaxsiy kontaktlarsiz.`,
    onb_3: `<b>Oʻsing</b>\n\nQabul bosqichlari kelishuvda qayd etiladi va sharhlar portfoliongizni yaratadi.`,
    choose_interests: `<b>Ish yoʻnalishlari</b>\n\nAniq lenta uchun 3 tagacha toifani belgilang:`,
    menu_title: `<b>Hozir nima qilamiz?</b>\n\nHozir — 18+ uchun yopiq beta. Oʻsmirlar uchun imkoniyatlar tayyor boʻlishiga qarab bosqichma-bosqich yoqiladi.`,
    lost_fsm: `${BOT_ICONS.board} Qadam yoʻqoldi. Sizni asosiy menyuga qaytardik.`,
    board_empty: `<b>Buyurtmalar taxtasi</b>\n\nUshbu filtr boʻyicha ochiq vazifalar yoʻq. Filtrni tozalang yoki yangi buyurtma yarating.`,
    check_prompt: `<b>${BOT_ICONS.shield} Taklifni tekshirish</b>\n\nVakansiya matni, yozishma yoki havolani yuboring — oldindan toʻlov va AnyDesk xavfini tekshiramiz.\n\n<i>Bu maslahat, kafolat emas.</i>`,
    apply_prompt: `<b>Buyurtmaga javob</b>\n\nBitta xabarda yozing: nima qilasiz, qancha muddatda va nega aynan siz.`,
    apply_ok: `<b>Taklif yuborildi</b>\n\nBuyurtmachi bildirishnoma oladi. Sizni tanlashganda kelishuv «Kelishuvlar» boʻlimida ochiladi.`,
    apply_err: `Taklifni yuborib boʻlmadi. Internet va matnni (kamida 10 belgi) tekshiring — qoralama saqlandi.`,
    req_step_1: `<b>Yangi buyurtma</b>\n${progressDots(1, 4, "uz")}\n\nVazifa uchun qisqa sarlavha yozing (4–120 belgi).`,
    req_step_2: `<b>Toifa</b>\n${progressDots(2, 4, "uz")}\n\nBuyurtma yoʻnalishini tanlang:`,
    req_step_3: `<b>Tavsif va budjet</b>\n${progressDots(3, 4, "uz")}\n\nVazifani yozing va budjetni UZS da kiriting (yoki kelishilgan narx uchun 0).`,
    req_step_4: `<b>Oldindan koʻrish</b>\n${progressDots(4, 4, "uz")}\n\nModeratsiyaga yuborishdan oldin tekshiring:`,
    req_created: `<b>Buyurtma moderatsiyaga yuborildi</b>\n\nTekshiruvdan soʻng u taxtada koʻrinadi.`,
    path_title: `<b>${BOT_ICONS.path} Rivojlanish xaritasi</b>`,
    profile_title: `<b>${BOT_ICONS.profile} Profil va sozlamalar</b>`,
    support_title:
      `<b>${BOT_ICONS.support} Qoʻllab-quvvatlash</b>\n\nBuyurtmalar, kelishuvlar va takliflarni tekshirishda yordam beramiz.\n\n<i>Parollar, SMS kodlar, hujjat suratlari va karta maʼlumotlarini yubormang.</i>`,
    report_prompt:
      `<b>Xavfli taklif haqida xabar berish</b>\n\nMuammoni bitta xabarda yozing (500 belgigacha). Administratorga yuborish uchun tayyor matn tuzib beramiz.`,
    btn_back: "← Orqaga",
    btn_menu: "Menyuga",
    btn_next: "Keyingi →",
    btn_skip: "Oʻtkazib yuborish",
    btn_cancel: "Bekor qilish",
  },
};

export function bt(lang: BotLang, key: string): string {
  return BOT_TEXTS[lang][key] || BOT_TEXTS.ru[key] || key;
}
