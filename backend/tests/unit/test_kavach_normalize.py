"""Kavach: server-side interpretation of amounts, dates, language and categories."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

import pytest

from app.domain.models import ClaimCategory
from app.kavach.normalize import (
    detect_categories,
    detect_language,
    detect_yes_no,
    format_inr,
    parse_amount,
    parse_amount_string,
    parse_date,
)

TODAY = date(2026, 12, 17)


@pytest.mark.parametrize(
    "text, expected",
    [
        ("Kal doctor ko 800 rupaye diye. Claim karna hai.", "800.00"),
        ("dedh hazaar", "1500.00"),
        ("dhai sau", "250.00"),
        ("saadhe teen hazaar", "3500.00"),
        ("sava do hazaar", "2250.00"),
        ("do hazaar paanch sau", "2500.00"),
        ("aath sau pachaas", "850.00"),
        ("1.5k", "1500.00"),
        ("₹1,50,000", "150000.00"),
        ("Rs. 1,234.50", "1234.50"),
        ("८०० रुपये", "800.00"),
        ("डेढ़ हजार", "1500.00"),
        ("eight hundred fifty", "850.00"),
        ("16 dec ko 800", "800.00"),
        ("2000 rupaye", "2000.00"),
    ],
)
def test_amounts(text, expected):
    assert parse_amount(text).value == Decimal(expected)


def test_spoken_correction_takes_the_corrected_amount():
    result = parse_amount("800 nahi, 850 tha")
    assert result.value == Decimal("850.00") and result.corrected


@pytest.mark.parametrize(
    "text, error",
    [("0", "zero"), ("-500", "negative"), ("15 lakh", "too_large"), ("Paracetamol 650mg", "not_found"),
     ("bhej do", "not_found"), ("1500 aur 300", "ambiguous")],
)
def test_amount_rejections(text, error):
    assert parse_amount(text).error == error and parse_amount(text).value is None


@pytest.mark.parametrize("raw, error", [("-1", "negative"), ("0", "zero"), ("NaN", "invalid"), ("Infinity", "invalid"),
                                        ("abc", "invalid"), ("9999999", "too_large")])
def test_strict_amount_strings(raw, error):
    assert parse_amount_string(raw).error == error


def test_indian_currency_format():
    assert format_inr(Decimal("150000")) == "₹1,50,000"
    assert format_inr(Decimal("12345678")) == "₹1,23,45,678"
    assert format_inr(Decimal("1234.5")) == "₹1,234.50"
    assert format_inr(Decimal("850")) == "₹850"


@pytest.mark.parametrize(
    "text, expected",
    [
        ("Kal doctor ko 800 rupaye diye", date(2026, 12, 16)),
        ("कल डॉक्टर को 800 रुपये दिए", date(2026, 12, 16)),
        ("yesterday", date(2026, 12, 16)),
        ("parso dikhaya tha", date(2026, 12, 15)),
        ("3 din pehle", date(2026, 12, 14)),
        ("16 dec", date(2026, 12, 16)),
        ("16/12/2026", date(2026, 12, 16)),
        ("aaj", TODAY),
        ("last monday", date(2026, 12, 14)),
        ("20 jan", date(2026, 1, 20)),  # month-day without year never lands in the future
    ],
)
def test_dates(text, expected):
    result = parse_date(text, today=TODAY)
    assert result.error is None and result.value == expected


def test_kal_without_tense_is_ambiguous():
    result = parse_date("kal", today=TODAY)
    assert result.error == "ambiguous" and result.options == [date(2026, 12, 16), date(2026, 12, 18)]


def test_kal_in_future_tense_is_rejected_not_guessed():
    result = parse_date("kal doctor ke paas jaunga", today=TODAY)
    assert result.error == "future"


def test_model_supplied_tense_overrides():
    assert parse_date("kal", today=TODAY, tense="past").value == date(2026, 12, 16)


@pytest.mark.parametrize("text", ["tomorrow", "2026-12-20"])
def test_future_dates(text):
    assert parse_date(text, today=TODAY).error == "future"


def test_impossible_date():
    assert parse_date("31/02/2026", today=TODAY).error == "invalid"


@pytest.mark.parametrize(
    "text, lang",
    [("Dental bhi covered hai kya?", "hinglish"), ("कल डॉक्टर को", "hi"), ("I paid the doctor yesterday", "en"),
     ("Kal doctor ko 800 rupaye diye", "hinglish")],
)
def test_language(text, lang):
    assert detect_language(text) == lang


def test_categories_in_order_and_separate():
    assert detect_categories("doctor ko 800 aur dawai ke 300") == [ClaimCategory.CONSULTATION, ClaimCategory.PHARMACY]
    assert detect_categories("दांत में दर्द") == [ClaimCategory.DENTAL]


def test_yes_no():
    assert detect_yes_no("haan sahi hai") == "yes"
    assert detect_yes_no("nahi") == "no"
    assert detect_yes_no("Mera consultation claim continue karo") is None
