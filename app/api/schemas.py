from __future__ import annotations

from pydantic import BaseModel, Field


class ProfileUpdateIn(BaseModel):
    display_name: str | None = Field(default=None, min_length=2, max_length=60)
    language_code: str | None = Field(default=None, pattern="^(ru|uz)$")
    active_role: str | None = Field(default=None, pattern="^(worker|employer|guardian)$")
    skills: list[str] | None = Field(default=None, max_length=15)
    interests: list[str] | None = Field(default=None, max_length=10)
    bio: str | None = Field(default=None, max_length=600)
    study_pause: bool | None = None
    quiet_start_hour: int | None = Field(default=None, ge=0, le=23)
    quiet_end_hour: int | None = Field(default=None, ge=0, le=23)
    onboarding_done: bool | None = None


class RequestCreateIn(BaseModel):
    kind: str = Field(default="request", pattern="^(request|task|help|collab|mentor|feedback|idea)$")
    title: str = Field(min_length=4, max_length=120)
    description: str = Field(min_length=10, max_length=4000)
    expected_result: str = Field(default="", max_length=1000)
    category_id: str = Field(min_length=2, max_length=40)
    tags: list[str] = Field(default_factory=list, max_length=8)
    budget_amount_minor: int = Field(default=0, ge=0, le=500_000_000)
    budget_max_minor: int = Field(default=0, ge=0, le=500_000_000)
    budget_mode: str = Field(default="fixed", pattern="^(fixed|range|discuss|learning_xp)$")
    estimated_hours: int = Field(default=2, ge=1, le=200)
    max_responses: int = Field(default=10, ge=1, le=50)
    submit_now: bool = True


class ResponseCreateIn(BaseModel):
    message: str = Field(min_length=10, max_length=2000)
    price_amount_minor: int = Field(default=0, ge=0, le=500_000_000)
    eta_days: int = Field(default=3, ge=1, le=90)
    portfolio_note: str = Field(default="", max_length=400)


class SubscriptionIn(BaseModel):
    tags: list[str] = Field(default_factory=list, max_length=15)
    categories: list[str] = Field(default_factory=list, max_length=10)
    digest_mode: str = Field(default="daily", pattern="^(off|daily|instant)$")


class DealSubmitIn(BaseModel):
    note: str = Field(min_length=5, max_length=2000)
    link_url: str = Field(default="", max_length=500)


class DealRevisionIn(BaseModel):
    reason: str = Field(min_length=5, max_length=1000)


class DealMessageIn(BaseModel):
    body: str = Field(min_length=1, max_length=2000)


class ReviewIn(BaseModel):
    rating: int = Field(ge=1, le=5)
    comment: str = Field(default="", max_length=1000)


class ReportIn(BaseModel):
    reason_code: str = Field(min_length=2, max_length=60)
    details: str = Field(default="", max_length=1000)


class OfferScanIn(BaseModel):
    text: str = Field(min_length=4, max_length=4000)


class SupportTicketIn(BaseModel):
    category: str = Field(min_length=2, max_length=60)
    message: str = Field(min_length=10, max_length=2000)


class GuardianConfirmIn(BaseModel):
    code: str = Field(min_length=6, max_length=32)


class GuardianPauseIn(BaseModel):
    minor_id: int
    paused: bool


class AdminTelegramAuthIn(BaseModel):
    init_data: str = Field(min_length=10, max_length=4096)


class AdminTotpVerifyIn(BaseModel):
    code: str = Field(min_length=6, max_length=8)


class ModerateRequestIn(BaseModel):
    action: str = Field(pattern="^(approve|reject|request_changes|escalate)$")
    reason: str = Field(default="", max_length=500)
    minor_safe: bool = False


class OfficialRequestIn(BaseModel):
    title: str = Field(min_length=4, max_length=120)
    description: str = Field(min_length=10, max_length=4000)
    category_id: str = Field(min_length=2, max_length=40)
    tags: list[str] = Field(default_factory=list, max_length=8)
    budget_amount_minor: int = Field(default=0, ge=0, le=50_000_000)
    minor_safe: bool = True


class FlagUpdateIn(BaseModel):
    enabled: bool
    reason: str = Field(default="", max_length=300)


class UserAdminUpdateIn(BaseModel):
    trust_level: str | None = Field(default=None, pattern="^(new|pending_verification|verified|trusted|restricted|suspended|banned)$")
    is_banned: bool | None = None
    reason: str = Field(default="", max_length=300)


class UnmaskIn(BaseModel):
    reason: str = Field(min_length=8, max_length=300)


class JurisdictionPatchIn(BaseModel):
    enabled: bool | None = None
    legal_review_status: str | None = Field(default=None, pattern="^(not_started|in_progress|approved)$")
    reviewer_name: str | None = Field(default=None, max_length=100)
    payments_allowed_for_minors: bool | None = None
