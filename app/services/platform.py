from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from app.domain.errors import DomainError, ErrorCode
from app.domain.safety import scan_text_safety

QUESTS_CATALOG: list[dict[str, Any]] = [
    {"id": "q1_profile", "day": 1, "xp": 30, "title_ru": "Заполни профиль и выбери 3 навыка", "title_uz": "Profilni toʻldir va 3 ta koʻnikma tanla"},
    {"id": "q2_safety", "day": 2, "xp": 40, "title_ru": "Пройди чек-лист безопасности Offer Scanner", "title_uz": "Offer Scanner xavfsizlik tekshiruvini oʻt"},
    {"id": "q3_academy", "day": 3, "xp": 30, "title_ru": "Прочитай урок «Как написать сильный отклик»", "title_uz": "«Qanday kuchli javob yozish» darsini oʻqi"},
    {"id": "q4_save", "day": 4, "xp": 20, "title_ru": "Сохрани 2 интересных запроса в избранное", "title_uz": "2 ta qiziq soʻrovni saqlab qoʻy"},
    {"id": "q5_apply", "day": 5, "xp": 50, "title_ru": "Отправь свой первый осмысленный отклик", "title_uz": "Birinchi mazmunli javobingni yubor"},
    {"id": "q6_portfolio", "day": 6, "xp": 40, "title_ru": "Опиши 1 учебный проект в разделе «О себе»", "title_uz": "«Oʻzim haqimda» boʻlimida 1 oʻquv loyihani yoz"},
    {"id": "q7_study", "day": 7, "xp": 40, "title_ru": "Настрой тихие часы «Учёба прежде всего»", "title_uz": "«Avvalo oʻqish» tinch soatlarini sozla"},
]

ACADEMY_LESSONS: list[dict[str, Any]] = [
    {
        "id": "safe_start",
        "title_ru": "Как распознать мошенников за 30 секунд",
        "title_uz": "Firibgarlarni 30 soniyada qanday aniqlash mumkin",
        "summary_ru": "Никакой предоплаты, никакого AnyDesk/TeamViewer, и общение только внутри JobFinder.",
        "summary_uz": "Oldindan toʻlov yoʻq, AnyDesk/TeamViewer yoʻq, muloqot esa faqat JobFinder ichida.",
        "minutes": 2,
    },
    {
        "id": "strong_pitch",
        "title_ru": "Как написать отклик, на который отвечают",
        "title_uz": "Javob olish uchun taklifni qanday yozish kerak",
        "summary_ru": "3 части: что именно сделаешь, за какой срок и ссылка на похожий учебный пример.",
        "summary_uz": "3 qism: aynan nima qilasiz, qancha muddatda va oʻxshash oʻquv misol.",
        "minutes": 3,
    },
    {
        "id": "fair_pricing",
        "title_ru": "Как оценить свою работу и не работать бесплатно",
        "title_uz": "Ishingizni qanday baholash va bepul ishlamaslik",
        "summary_ru": "Считай часы, проверяй диапазон «Справедливая цена» и не делай крупные тестовые задания бесплатно.",
        "summary_uz": "Soatlarni hisoblang, «Adolatli narx» oraligʻini tekshiring va katta test topshiriqlarini bepul qilmang.",
        "minutes": 3,
    },
]


class PaymentProvider:
    name: str = "mock"

    async def create_intent(self, deal_id: str, amount_minor: int, currency: str) -> dict[str, Any]:
        raise NotImplementedError


class MockPaymentProvider(PaymentProvider):
    name = "mock"

    async def create_intent(self, deal_id: str, amount_minor: int, currency: str) -> dict[str, Any]:
        return {"provider": "mock", "deal_id": deal_id, "amount_minor": amount_minor, "currency": currency, "status": "disabled_in_mvp"}


class AIAssistantService:
    """Prompt-injection resistant optional AI helper with strict rule-based fallback."""

    def __init__(self, enabled: bool = False):
        self.enabled = enabled

    async def improve_pitch_hint(self, draft_text: str, user_age_band: str, locale: str) -> dict[str, Any]:
        # Minors never have data sent to external AI by default (Section 57)
        if user_age_band != "adult_18_plus" or not self.enabled:
            scan = scan_text_safety(draft_text, context="offer")
            tips_ru = [
                "Укажи конкретный результат, который получит заказчик.",
                "Добавь реалистичный срок в днях и пример своей работы.",
            ]
            tips_uz = [
                "Buyurtmachi oladigan aniq natijani koʻrsating.",
                "Kunlarda aniq muddat va oʻxshash ish namunasini qoʻshing.",
            ]
            return {
                "mode": "local_rules",
                "ai_generated": False,
                "safety": {"score": scan.risk_score, "level": scan.risk_level},
                "tips": tips_uz if locale.startswith("uz") else tips_ru,
            }
        raise DomainError(ErrorCode.FEATURE_DISABLED, 503, "err.feature_disabled", "External AI endpoint not configured")


@dataclass
class EarnPathSummary:
    steps: list[dict[str, Any]]
    completed_count: int
    total_count: int


def compute_earn_path(user: dict[str, Any], quests_done: list[str], deals: list[dict[str, Any]], reviews: list[dict[str, Any]]) -> dict[str, Any]:
    has_profile = bool(user.get("skills")) and bool(user.get("onboarding_done"))
    has_skill = len(user.get("skills", [])) >= 2
    has_quest = len(quests_done) >= 2
    has_deal = len(deals) >= 1
    has_review = len(reviews) >= 1 or any(d.get("status") == "completed" for d in deals)
    steps = [
        {"id": "profile", "done": has_profile, "label_ru": "Профиль", "label_uz": "Profil"},
        {"id": "skill", "done": has_skill, "label_ru": "Навыки", "label_uz": "Koʻnikma"},
        {"id": "quest", "done": has_quest, "label_ru": "Квест-практика", "label_uz": "Kvest-amaliyot"},
        {"id": "deal", "done": has_deal, "label_ru": "Первое задание", "label_uz": "Birinchi vazifa"},
        {"id": "review", "done": has_review, "label_ru": "Отзыв и портфолио", "label_uz": "Sharh va portfolio"},
    ]
    return {"steps": steps, "completed": sum(1 for s in steps if s["done"]), "total": len(steps)}
