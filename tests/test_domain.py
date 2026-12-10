from __future__ import annotations

from datetime import UTC, datetime

import pytest
from hypothesis import given
from hypothesis import strategies as st

from app.domain.errors import DomainError
from app.domain.matching import wilson_rating
from app.domain.money import Money
from app.domain.rbac import Permission, has_permission
from app.domain.safety import is_quiet_hours, scan_text_safety
from app.domain.state_machines import (
    DealStatus,
    ReportStatus,
    RequestStatus,
    ResponseStatus,
    allowed_next_states,
    validate_transition,
)
from app.domain.translit import normalize_search_tokens


def test_money_integer_only_and_formatting() -> None:
    m = Money(150_000, "UZS")
    assert m.format("ru") == "150 000 сум"
    assert m.format("uz") == "150 000 soʻm"
    with pytest.raises(TypeError):
        Money(12.5, "UZS")  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        Money(-1, "UZS")


def test_uzbek_translit_and_synonyms() -> None:
    idx = normalize_search_tokens("Нужен дизайн баннера oʻzbekcha")
    for query in ("dizayn", "дизайн", "dizain", "banner", "o'zbekcha"):
        q_toks = set(normalize_search_tokens(query).split())
        assert q_toks.intersection(set(idx.split())), f"Query '{query}' did not match '{idx}'"


def test_safety_detector_and_anti_evasion() -> None:
    # Off-platform messenger + homoglyph evasion ('w' / Cyrillic 'а')
    s1 = scan_text_safety("Нaпиши мне в WhаtsApp +998 90 123 45 67", context="chat")
    assert s1.blocked is True
    assert "off_platform_contact" in s1.triggers
    assert "phone_number" in s1.triggers

    # Spelled-out Uzbek/Russian digits phone evasion
    s2 = scan_text_safety("мой номер девять ноль один два три четыре пять шесть семь пиши в личку", context="chat")
    assert s2.blocked is True

    # Remote access + prepayment
    s3 = scan_text_safety("Установи AnyDesk и внеси залог 50000", context="request")
    assert s3.blocked is True
    assert s3.risk_score >= 80
    assert "remote_access" in s3.triggers

    # Grooming secrecy
    s4 = scan_text_safety("Это наш секрет, не говори родителям", context="chat")
    assert s4.blocked is True
    assert "secrecy_grooming" in s4.triggers

    # Clean request
    s5 = scan_text_safety("Нужно сделать логотип и 3 обложки для канала в Figma", context="request")
    assert s5.blocked is False
    assert s5.risk_score == 0


def test_quiet_hours_tashkent() -> None:
    # 19:00 UTC == 00:00 Asia/Tashkent -> quiet hours (22..08)
    midnight_uz = datetime(2026, 12, 10, 19, 0, tzinfo=UTC)
    assert is_quiet_hours(midnight_uz, "Asia/Tashkent", 22, 8) is True
    # 09:00 UTC == 14:00 Asia/Tashkent -> daytime
    noon_uz = datetime(2026, 12, 10, 9, 0, tzinfo=UTC)
    assert is_quiet_hours(noon_uz, "Asia/Tashkent", 22, 8) is False


def test_rbac_and_wilson_rating() -> None:
    assert has_permission({"moderator_content"}, Permission.REQUESTS_MODERATE)
    assert not has_permission({"moderator_content"}, Permission.KILL_SWITCH)
    assert not has_permission({"worker"}, Permission.REQUESTS_MODERATE)
    assert has_permission({"owner"}, Permission.KILL_SWITCH)

    assert wilson_rating(0, 0) == 0.0
    assert wilson_rating(5, 5) < wilson_rating(50, 50)  # More reviews -> higher confidence


@given(
    machine=st.sampled_from(["request", "response", "deal", "report"]),
    role=st.sampled_from(["worker", "employer", "moderator_content", "moderator_safety", "admin", "owner", "system"]),
)
def test_state_machines_property_all_pairs(machine: str, role: str) -> None:
    states_map = {
        "request": [s.value for s in RequestStatus],
        "response": [s.value for s in ResponseStatus],
        "deal": [s.value for s in DealStatus],
        "report": [s.value for s in ReportStatus],
    }
    states = states_map[machine]
    for s_from in states:
        allowed = set(allowed_next_states(machine, s_from, {role}))
        for s_to in states:
            if s_to in allowed:
                validate_transition(machine, s_from, s_to, {role})
            else:
                with pytest.raises(DomainError):
                    validate_transition(machine, s_from, s_to, {role})
