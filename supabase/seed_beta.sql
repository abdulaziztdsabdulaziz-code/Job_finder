-- JobFinder Beta Presentation Seed for Supabase PostgreSQL
-- Run this once in Supabase -> SQL Editor to populate realistic adult beta orders, responses, and deals.
-- Safe to re-run (uses ON CONFLICT DO NOTHING).

insert into public.app_users (
  telegram_id, language_code, display_name, active_role, roles,
  jurisdiction_code, age_band, trust_level, skills, bio, xp, level, onboarding_done
) values
  (5376662157, 'ru', 'Abdulaziz', 'worker', array['worker','employer','owner','admin'], 'UZ', 'adult_18_plus', 'verified', array['python','telegram-bots','fastapi'], 'Основатель JobFinder. Разработка Telegram-ботов и автоматизация бизнес-процессов.', 180, 2, true),
  (9001001, 'ru', 'MedClinic Tashkent', 'employer', array['employer','worker'], 'UZ', 'adult_18_plus', 'verified', array['healthcare','crm'], 'Сеть многопрофильных медицинских клиник в Ташкенте.', 120, 2, true),
  (9001002, 'ru', 'SilkRoad Logistics', 'employer', array['employer','worker'], 'UZ', 'adult_18_plus', 'verified', array['logistics','b2b'], 'Международная транспортно-логистическая компания.', 120, 2, true),
  (9001003, 'ru', 'Alisher Karimov', 'employer', array['employer','worker'], 'UZ', 'adult_18_plus', 'verified', array['ecommerce','retail'], 'Владелец магазинов электроники и бытовой техники на маркетплейсах.', 140, 2, true),
  (9001004, 'ru', 'Dilnoza Rakhimova', 'worker', array['worker','employer'], 'UZ', 'adult_18_plus', 'verified', array['figma','ui-ux','prototyping'], 'Продуктовый UI/UX дизайнер, 4 года опыта в B2B и финтех-проектах.', 220, 3, true),
  (9001005, 'ru', 'UzTech Retail', 'employer', array['employer','worker'], 'UZ', 'adult_18_plus', 'verified', array['marketing','analytics'], 'Розничная сеть цифровой техники и сервисных центров.', 110, 2, true)
on conflict (telegram_id) do nothing;

-- 8 Published Beta Requests on the Marketplace Board
insert into public.requests (
  id, requester_id, kind, title, description, expected_result, category_id, tags,
  budget_amount_minor, budget_max_minor, currency, budget_mode, estimated_hours,
  max_responses, responses_count, status, risk_score, minor_safe, allowed_age_bands,
  language, is_official, moderation_note, search_text, published_at, expires_at
) values
  (
    '11111111-1111-4111-8111-111111111101', 9001001, 'request',
    'Telegram-бот для записи пациентов в клинику (aiogram 3 + PostgreSQL)',
    'Требуется бот с выбором филиала, врача, свободного слота времени и автоматическим напоминанием за 2 часа до визита. Нужна выгрузка расписания для администратора.',
    'Исходный код, инструкция по деплою и настроенный тестовый бот.',
    'dev', array['bot','dev'], 2400000, 2400000, 'UZS', 'fixed', 18, 10, 4,
    'published', 0, true, array['adult_18_plus'], 'ru', true, 'Beta seed approved',
    'telegram бот запись клиника aiogram postgresql python dev bot',
    now() - interval '2 hours', now() + interval '14 days'
  ),
  (
    '11111111-1111-4111-8111-111111111102', 9001002, 'request',
    'Редизайн корпоративного лендинга для логистической компании',
    'Разработать чистый B2B-дизайн главной страницы в Figma (десктоп + мобильная версия): калькулятор доставки, тарифная сетка, кейсы перевозок по СНГ.',
    'Макет в Figma с UI-китом и компонентами для передачи в разработку.',
    'design', array['design','web'], 1800000, 1800000, 'UZS', 'fixed', 14, 10, 6,
    'published', 0, true, array['adult_18_plus'], 'ru', false, 'Beta seed approved',
    'редизайн корпоративный лендинг логистика figma дизайн web design',
    now() - interval '3 hours', now() + interval '14 days'
  ),
  (
    '11111111-1111-4111-8111-111111111103', 9001005, 'request',
    'Интеграция AmoCRM с Google Таблицами и Telegram-уведомлениями',
    'При переходе сделки на этап оплаты данные клиента должны автоматически попадать в отчётную таблицу и отправляться руководителю отдела продаж.',
    'Рабочий webhook-сервис и документация по настройке.',
    'dev', array['bot','dev'], 1100000, 1100000, 'UZS', 'fixed', 8, 8, 3,
    'published', 0, true, array['adult_18_plus'], 'ru', true, 'Beta seed approved',
    'интеграция amocrm google таблицы telegram уведомления python webhook dev',
    now() - interval '4 hours', now() + interval '14 days'
  ),
  (
    '11111111-1111-4111-8111-111111111104', 9001003, 'request',
    'Инфографика карточек товаров для Uzum Market (10 слайдов)',
    'Линейка бытовой техники: выдержанный коммерческий стиль, акцент на характеристиках, сравнительные таблицы и читаемая типографика на русском и узбекском.',
    '10 готовых слайдов PNG 1080x1440 и редактируемые исходники.',
    'design', array['design','smm'], 650000, 650000, 'UZS', 'fixed', 6, 12, 5,
    'published', 0, true, array['adult_18_plus'], 'ru', false, 'Beta seed approved',
    'инфографика карточки товаров uzum market дизайн баннеры design smm',
    now() - interval '5 hours', now() + interval '14 days'
  ),
  (
    '11111111-1111-4111-8111-111111111105', 9001002, 'request',
    'Юридический и деловой перевод договора поставки (RU -> UZ, 14 стр.)',
    'Необходим точный перевод коммерческого контракта на узбекский язык (латиница) с сохранением терминологии и табличного форматирования в DOCX.',
    'Вычитанный документ DOCX и глоссарий ключевых терминов.',
    'texts', array['translate'], 520000, 520000, 'UZS', 'fixed', 5, 10, 2,
    'published', 0, true, array['adult_18_plus'], 'ru', false, 'Beta seed approved',
    'юридический деловой перевод договор поставки ru uz tarjima тексты translate',
    now() - interval '6 hours', now() + interval '14 days'
  ),
  (
    '11111111-1111-4111-8111-111111111106', 9001005, 'request',
    'Настройка таргетированной рекламы для автосервиса в Ташкенте',
    'Запуск лидогенерации в Instagram/Meta: сегментация по районам города, 4 рекламных объявления и передача заявок в CRM.',
    'Настроенный рекламный кабинет и отчёт по первым 7 дням.',
    'smm', array['smm'], 1500000, 1500000, 'UZS', 'fixed', 10, 10, 4,
    'published', 0, true, array['adult_18_plus'], 'ru', true, 'Beta seed approved',
    'настройка таргетированной рекламы ташкент instagram smm маркетинг',
    now() - interval '7 hours', now() + interval '14 days'
  ),
  (
    '11111111-1111-4111-8111-111111111107', 9001001, 'request',
    'Монтаж 6 экспертных Reels для медицинского центра',
    'Исходники сняты на студийную камеру: требуется динамичный монтаж, чистая цветокоррекция, субтитры на русском и узбекском языках.',
    '6 готовых вертикальных роликов 1080x1920 в формате MP4.',
    'video', array['video','smm'], 900000, 900000, 'UZS', 'fixed', 8, 10, 3,
    'published', 0, true, array['adult_18_plus'], 'ru', false, 'Beta seed approved',
    'монтаж видео reels субтитры цветокоррекция video montaj',
    now() - interval '8 hours', now() + interval '14 days'
  ),
  (
    '11111111-1111-4111-8111-111111111108', 9001003, 'request',
    'Аудит юзабилити и скорости загрузки интернет-магазина',
    'Провести технический и UX-аудит витрины: выявить узкие места в воронке оформления заказа и подготовить список приоритетных улучшений.',
    'Отчёт в PDF с приоритизированным списком рекомендаций.',
    'education', array['web'], 750000, 750000, 'UZS', 'fixed', 6, 10, 2,
    'published', 0, true, array['adult_18_plus'], 'ru', false, 'Beta seed approved',
    'аудит юзабилити скорость загрузки сайт ux консультация web',
    now() - interval '9 hours', now() + interval '14 days'
  )
on conflict (id) do nothing;

-- 3 Converted Requests + Accepted Responses + Deals for Owner (5376662157)
insert into public.requests (
  id, requester_id, kind, title, description, expected_result, category_id, tags,
  budget_amount_minor, budget_max_minor, currency, budget_mode, estimated_hours,
  max_responses, responses_count, status, risk_score, minor_safe, allowed_age_bands,
  language, is_official, search_text, published_at, expires_at
) values
  (
    '22222222-2222-4222-8222-222222222201', 9001001, 'request',
    'Интеграция AmoCRM + Telegram-уведомления для отдела продаж',
    'Настроить передачу заявок из AmoCRM в Google Таблицы и уведомления руководителю в Telegram.',
    'Рабочий сервис и проверка на тестовой воронке.',
    'dev', array['dev','bot'], 1100000, 1100000, 'UZS', 'fixed', 8, 10, 1,
    'converted_to_deal', 0, true, array['adult_18_plus'], 'ru', true, 'amocrm telegram интеграция',
    now() - interval '2 days', now() + interval '12 days'
  ),
  (
    '22222222-2222-4222-8222-222222222202', 5376662157, 'request',
    'UI/UX аудит и прототип личного кабинета B2B-клиента',
    'Проработать интерактивный прототип личного кабинета на 8 экранов в Figma с рекомендациями по конверсии.',
    'Прототип в Figma и UX-отчёт.',
    'design', array['design'], 1650000, 1650000, 'UZS', 'fixed', 12, 10, 1,
    'converted_to_deal', 0, true, array['adult_18_plus'], 'ru', false, 'ui ux аудит прототип figma',
    now() - interval '3 days', now() + interval '11 days'
  ),
  (
    '22222222-2222-4222-8222-222222222203', 9001003, 'request',
    'Автоматизация прайс-листов и парсинг остатков (Python)',
    'Синхронизация остатков поставщиков и генерация таблицы выгрузки для маркетплейса.',
    'Python-скрипт и инструкция запуска.',
    'dev', array['dev'], 850000, 850000, 'UZS', 'fixed', 6, 10, 1,
    'converted_to_deal', 0, true, array['adult_18_plus'], 'ru', false, 'автоматизация прайс python',
    now() - interval '5 days', now() + interval '9 days'
  )
on conflict (id) do nothing;

insert into public.request_responses (
  id, request_id, responder_id, message, price_amount_minor, currency, eta_days, quality_score, status
) values
  (
    '33333333-3333-4333-8333-333333333301', '22222222-2222-4222-8222-222222222201', 5376662157,
    'Реализую интеграцию AmoCRM по webhook с надёжной очередью и форматированием отчёта за 3 дня.',
    1100000, 'UZS', 3, 92, 'accepted'
  ),
  (
    '33333333-3333-4333-8333-333333333302', '22222222-2222-4222-8222-222222222202', 9001004,
    'Проведу аудит сценариев пользователя и соберу кликабельный прототип в Figma с дизайн-токенами.',
    1650000, 'UZS', 4, 95, 'accepted'
  ),
  (
    '33333333-3333-4333-8333-333333333303', '22222222-2222-4222-8222-222222222203', 5376662157,
    'Настрою парсер и автоматическую выгрузку прайсов в CSV/XLSX под требования площадки.',
    850000, 'UZS', 2, 90, 'accepted'
  )
on conflict (id) do nothing;

insert into public.deals (
  id, request_id, response_id, employer_id, worker_id, title,
  amount_minor, currency, status, acceptance_items, submission_note, submission_ver, safety_frozen, completed_at
) values
  (
    '44444444-4444-4444-8444-444444444401',
    '22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333301',
    9001001, 5376662157,
    'Интеграция AmoCRM + Telegram-уведомления для отдела продаж',
    1100000, 'UZS', 'active',
    '[{"label":"Подключение webhook AmoCRM","done":true},{"label":"Форматирование отчёта в Google Sheets","done":true},{"label":"Тестирование уведомлений и передача доступа","done":false}]'::jsonb,
    '', 0, false, null
  ),
  (
    '44444444-4444-4444-8444-444444444402',
    '22222222-2222-4222-8222-222222222202', '33333333-3333-4333-8333-333333333302',
    5376662157, 9001004,
    'UI/UX аудит и прототип личного кабинета B2B-клиента',
    1650000, 'UZS', 'submitted',
    '[{"label":"Анализ текущего пользовательского пути","done":true},{"label":"Прототип ключевых экранов в Figma","done":true},{"label":"Финальное согласование заказчиком","done":false}]'::jsonb,
    'Подготовлен интерактивный прототип (8 экранов) и список из 14 точек роста конверсии.',
    1, false, null
  ),
  (
    '44444444-4444-4444-8444-444444444403',
    '22222222-2222-4222-8222-222222222203', '33333333-3333-4333-8333-333333333303',
    9001003, 5376662157,
    'Автоматизация прайс-листов и парсинг остатков (Python)',
    850000, 'UZS', 'completed',
    '[{"label":"Сбор данных от поставщиков","done":true},{"label":"Выгрузка в формат маркетплейса","done":true}]'::jsonb,
    'Скрипт сдан и протестирован на 1 400 товарных позициях.',
    1, false, now() - interval '1 day'
  )
on conflict (id) do nothing;

insert into public.deal_messages (id, deal_id, sender_id, body, is_system) values
  ('55555555-5555-4555-8555-555555555501', '44444444-4444-4444-8444-444444444401', 9001001, 'Сделка зафиксирована. Вся переписка и сдача результата проходят внутри JobFinder.', true),
  ('55555555-5555-4555-8555-555555555502', '44444444-4444-4444-8444-444444444401', 9001001, 'Здравствуйте! Доступ к тестовой воронке AmoCRM выдали, ждём первый тест вебхука.', false),
  ('55555555-5555-4555-8555-555555555503', '44444444-4444-4444-8444-444444444401', 5376662157, 'Принял в работу. Авторизацию настроил, сегодня к 18:00 покажу тестовую выгрузку в таблицу.', false),
  ('55555555-5555-4555-8555-555555555504', '44444444-4444-4444-8444-444444444402', 9001004, 'Отправила интерактивный прототип (8 экранов) и UX-отчёт на финальную приёмку.', false),
  ('55555555-5555-4555-8555-555555555505', '44444444-4444-4444-8444-444444444403', 9001003, 'Сделка завершена успешно. Все этапы выполнены в срок.', true)
on conflict (id) do nothing;

insert into public.reviews (id, deal_id, author_id, target_id, rating, quality_score, timely_score, comm_score, comment) values
  ('66666666-6666-4666-8666-666666666601', '44444444-4444-4444-8444-444444444403', 9001003, 5376662157, 5, 5, 5, 5, 'Чёткая коммуникация, скрипт заработал с первого запуска и сэкономил несколько часов ручной работы в день.')
on conflict (id) do nothing;
