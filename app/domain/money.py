from __future__ import annotations

from dataclasses import dataclass

CURRENCY_EXPONENTS: dict[str, int] = {
    "UZS": 0,
    "USD": 2,
    "EUR": 2,
    "RUB": 2,
}


@dataclass(frozen=True, slots=True)
class Money:
    amount_minor: int
    currency: str = "UZS"

    def __post_init__(self) -> None:
        if not isinstance(self.amount_minor, int) or isinstance(self.amount_minor, bool):
            raise TypeError("amount_minor must be an integer")
        if self.amount_minor < 0:
            raise ValueError("amount_minor cannot be negative")
        if len(self.currency) != 3 or not self.currency.isalpha():
            raise ValueError("currency must be a 3-letter ISO code")

    def format(self, locale: str = "ru") -> str:
        exp = CURRENCY_EXPONENTS.get(self.currency.upper(), 2)
        if exp == 0:
            formatted = f"{self.amount_minor:,}".replace(",", " ")
        else:
            whole, frac = divmod(self.amount_minor, 10**exp)
            whole_s = f"{whole:,}".replace(",", " ")
            formatted = f"{whole_s}.{frac:0{exp}d}"
        cur = self.currency.upper()
        if cur == "UZS":
            unit = "soʻm" if locale.startswith("uz") else "сум"
            return f"{formatted} {unit}"
        return f"{formatted} {cur}"
