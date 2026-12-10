from __future__ import annotations

import math
from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class MatchExplanation:
    score: float
    reasons_ru: list[str]
    reasons_uz: list[str]


def score_request_for_worker(
    *,
    worker_skills: set[str],
    worker_interests: set[str],
    worker_lang: str,
    request_tags: set[str],
    request_category: str,
    request_lang: str,
    responses_count: int,
    max_responses: int,
    is_official: bool,
    trust_level: str,
) -> MatchExplanation:
    """Transparent, explainable feed scoring (Section 15 & 73.6)."""
    reasons_ru: list[str] = []
    reasons_uz: list[str] = []
    score = 0.0

    overlap = worker_skills.intersection(request_tags)
    if overlap:
        ratio = len(overlap) / max(len(request_tags), 1)
        score += 40.0 * min(1.0, ratio + 0.3)
        tags_str = ", ".join(sorted(overlap)[:3])
        reasons_ru.append(f"Совпадают навыки: {tags_str}")
        reasons_uz.append(f"Koʻnikmalaringiz mos: {tags_str}")

    if request_category in worker_interests:
        score += 20.0
        reasons_ru.append("Подходит по выбранной категории")
        reasons_uz.append("Tanlangan yoʻnalishingizga mos")

    if request_lang == worker_lang:
        score += 10.0
    if trust_level in {"verified", "trusted"}:
        score += 12.0
        reasons_ru.append("Заказчик прошёл проверку")
        reasons_uz.append("Buyurtmachi tekshiruvdan oʻtgan")
    if is_official:
        score += 10.0
        reasons_ru.append("Официальное задание JobFinder")
        reasons_uz.append("JobFinder rasmiy vazifasi")

    # Encourage distributing responses evenly so every request gets fair attention
    if responses_count < max(2, max_responses // 3):
        score += 10.0
        reasons_ru.append("Мало откликов — высокий шанс быть замеченным")
        reasons_uz.append("Javoblar kam — koʻrinish imkoniyati yuqori")

    if not reasons_ru:
        reasons_ru.append("Свежий запрос в открытой ленте")
        reasons_uz.append("Ochiq lentadagi yangi soʻrov")

    return MatchExplanation(score=round(score, 2), reasons_ru=reasons_ru, reasons_uz=reasons_uz)


def wilson_rating(positive_votes: int, total_votes: int, z: float = 1.96) -> float:
    """Lower bound of Wilson score confidence interval (scaled 0..5)."""
    if total_votes <= 0:
        return 0.0
    p = max(0.0, min(1.0, positive_votes / total_votes))
    denom = 1.0 + z * z / total_votes
    center = p + z * z / (2.0 * total_votes)
    margin = z * math.sqrt((p * (1.0 - p) + z * z / (4.0 * total_votes)) / total_votes)
    lower = max(0.0, (center - margin) / denom)
    return round(lower * 5.0, 2)


_FAIR_PRICE_UZS: dict[str, tuple[int, int]] = {
    "design": (60_000, 300_000),
    "video": (80_000, 400_000),
    "dev": (150_000, 1_200_000),
    "texts": (40_000, 200_000),
    "smm": (70_000, 350_000),
    "education": (50_000, 220_000),
}


def estimate_fair_price(category_id: str, estimated_hours: int) -> dict[str, int | str]:
    base_min, base_max = _FAIR_PRICE_UZS.get(category_id, (50_000, 250_000))
    factor = max(1.0, min(6.0, estimated_hours / 3.0))
    return {
        "min_minor": int(base_min * factor),
        "max_minor": int(base_max * factor),
        "currency": "UZS",
    }
