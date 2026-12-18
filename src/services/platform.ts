import type { DealRecord, UserRecord } from "../repositories/memory.js";

export const QUESTS_CATALOG = [
  { id: "q1_profile", day: 1, xp: 30, title_ru: "Заполнить специализацию и 3+ ключевых навыка", title_uz: "Mutaxassislik va 3+ asosiy koʻnikmani koʻrsatish" },
  { id: "q2_safety", day: 2, xp: 40, title_ru: "Проверить тестовое предложение через Offer Scanner", title_uz: "Offer Scanner orqali taklifni tekshirish" },
  { id: "q3_academy", day: 3, xp: 30, title_ru: "Изучить регламент безопасной сделки", title_uz: "Xavfsiz kelishuv reglamentini oʻrganish" },
  { id: "q4_save", day: 4, xp: 20, title_ru: "Отобрать 2 подходящих заказа в избранное", title_uz: "2 ta mos buyurtmani tanlanganlarga qoʻshish" },
  { id: "q5_apply", day: 5, xp: 50, title_ru: "Направить коммерческий отклик с фиксацией сроков", title_uz: "Muddatni koʻrsatib tijorat taklifini yuborish" },
  { id: "q6_portfolio", day: 6, xp: 40, title_ru: "Добавить описание кейсов и опыта в профиль", title_uz: "Profilga tajriba va loyihalar tavsifini qoʻshish" },
  { id: "q7_study", day: 7, xp: 40, title_ru: "Настроить график доступности и уведомлений", title_uz: "Ish jadvali va bildirishnomalarni sozlash" },
];

export const ACADEMY_LESSONS = [
  {
    id: "safe_start",
    title_ru: "Регламент безопасной сделки",
    title_uz: "Xavfsiz kelishuv reglamenti",
    summary_ru: "Переписка, согласование этапов и приёмка результата фиксируются внутри JobFinder без предоплаты и удалённого доступа.",
    summary_uz: "Yozishmalar, bosqichlarni tasdiqlash va natijani qabul qilish oldindan toʻlovsiz JobFinder ichida qayd etiladi.",
    minutes: 2,
  },
  {
    id: "strong_pitch",
    title_ru: "Структура сильного коммерческого отклика",
    title_uz: "Kuchli tijorat taklifi tuzilishi",
    summary_ru: "Укажите конкретный план реализации, точный срок в днях и ссылку на релевантный кейс из вашей практики.",
    summary_uz: "Aniq amalga oshirish rejasi, kunlardagi aniq muddat va tajribangizdagi oʻxshash loyihani koʻrsating.",
    minutes: 3,
  },
  {
    id: "fair_pricing",
    title_ru: "Расчёт стоимости и оценка трудозатрат",
    title_uz: "Ish haqi va vaqt sarfini baholash",
    summary_ru: "Используйте калькулятор рыночной ставки, закладывайте время на правки и фиксируйте критерии приёмки до старта.",
    summary_uz: "Bozor narxi kalkulyatoridan foydalaning, tuzatishlar uchun vaqt ajrating va qabul mezonlarini oldindan kelishing.",
    minutes: 3,
  },
];

export function computeEarnPath(
  user: UserRecord,
  questsDone: string[],
  deals: DealRecord[],
  reviews: Record<string, unknown>[],
) {
  const hasProfile = Boolean(user.skills?.length) && Boolean(user.onboarding_done);
  const hasSkill = (user.skills?.length || 0) >= 2;
  const hasQuest = questsDone.length >= 2;
  const hasDeal = deals.length >= 1;
  const hasReview = reviews.length >= 1 || deals.some((d) => d.status === "completed");
  const steps = [
    { id: "profile", done: hasProfile, label_ru: "Профиль заполнен", label_uz: "Profil toʻldirildi" },
    { id: "skill", done: hasSkill, label_ru: "Указаны навыки", label_uz: "Koʻnikmalar koʻrsatildi" },
    { id: "quest", done: hasQuest, label_ru: "Проверка безопасности", label_uz: "Xavfsizlik tekshiruvi" },
    { id: "deal", done: hasDeal, label_ru: "Первый контракт", label_uz: "Birinchi shartnoma" },
    { id: "review", done: hasReview, label_ru: "Отзыв заказчика", label_uz: "Buyurtmachi sharhi" },
  ];
  return {
    steps,
    completed: steps.filter((s) => s.done).length,
    total: steps.length,
  };
}
