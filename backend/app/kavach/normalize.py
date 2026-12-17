"""
Deterministic, server-side interpretation of what a member typed or said.

The language model (live mode) only ever hands the server *raw expressions*
— "dedh hazaar", "kal", "800 nahi 850 tha" — and this module turns them into
typed values. That keeps money and dates out of the model's hands entirely:
a model cannot invent an amount or a calendar date, it can only quote what
the member said, and the server decides what that means (or asks).

Covers: Hindi (Devanagari) numerals and number words, Roman Hinglish number
words ("dedh hazaar", "dhai sau", "saadhe teen hazaar"), shorthand ("1.5k"),
Indian digit grouping ("1,50,000"), spoken corrections ("800 nahi, 850 tha"),
and relative dates anchored to Asia/Kolkata with explicit ambiguity for
"kal"/"parso" (which mean either yesterday or tomorrow).
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation
from typing import Dict, List, Optional, Tuple

from app.domain.models import ClaimCategory

# ── Limits ───────────────────────────────────────────────────────────────────

# Anything above this is almost certainly a mis-hearing for an OPD claim
# ("pandrah lakh" for "pandrah sau"); the engine's own limits are far lower.
MAX_REASONABLE_AMOUNT = Decimal("1000000")
MIN_AMOUNT = Decimal("1")
TWO_PLACES = Decimal("0.01")

# ── Script normalisation ─────────────────────────────────────────────────────

_DEVANAGARI_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")

# Devanagari words we interpret, mapped onto the Roman Hinglish vocabulary
# below so there is a single interpretation table.
_DEVANAGARI_WORDS: Dict[str, str] = {
    "हजार": "hazaar", "हज़ार": "hazaar", "सौ": "sau", "लाख": "lakh",
    "डेढ़": "dedh", "डेढ": "dedh", "ढाई": "dhai", "साढ़े": "saadhe", "साढे": "saadhe",
    "सवा": "sava", "पौने": "paune",
    "एक": "ek", "दो": "do", "तीन": "teen", "चार": "chaar", "पांच": "paanch", "पाँच": "paanch",
    "छह": "chhe", "छः": "chhe", "सात": "saat", "आठ": "aath", "नौ": "nau", "दस": "das",
    "बीस": "bees", "पचास": "pachaas",
    "नहीं": "nahi", "नही": "nahi", "रुपये": "rupaye", "रुपए": "rupaye", "रूपये": "rupaye",
    "कल": "kal", "आज": "aaj", "परसों": "parso", "दिन": "din", "पहले": "pehle",
    "हाँ": "haan", "हां": "haan", "सही": "sahi", "गलत": "galat", "ग़लत": "galat",
    # Tense cues, so "कल ... दिए" resolves like "kal ... diye".
    "दिए": "diye", "दिये": "diye", "दिया": "diya", "गया": "gaya", "गई": "gayi", "गए": "gaye",
    "था": "tha", "थी": "thi", "हुआ": "hua", "दिखाया": "dikhaya", "कराया": "karaya", "लिया": "liya",
    "जाऊंगा": "jaunga", "जाऊँगा": "jaunga", "करूंगा": "karunga", "करूँगा": "karunga", "होगा": "hoga",
    # Intent cues (status, questions, resume, review) in Devanagari.
    "कितना": "kitna", "कितने": "kitne", "कटा": "kata", "कटे": "kata", "कटौती": "katauti", "क्यों": "kyun",
    "क्या": "kya", "कवर": "covered", "है": "hai", "मेरा": "mera", "जारी": "jaari", "वापस": "wapas",
    "क्लेम": "claim", "सबमिट": "submit", "रिव्यू": "review", "भेज": "bhej", "नया": "naya",
}

_UNITS: Dict[str, Decimal] = {
    # Hinglish
    "ek": Decimal(1), "do": Decimal(2), "teen": Decimal(3), "char": Decimal(4), "chaar": Decimal(4),
    "paanch": Decimal(5), "panch": Decimal(5), "chhe": Decimal(6), "chhah": Decimal(6), "che": Decimal(6),
    "saat": Decimal(7), "aath": Decimal(8), "nau": Decimal(9), "das": Decimal(10),
    "gyarah": Decimal(11), "barah": Decimal(12), "baarah": Decimal(12), "terah": Decimal(13),
    "chaudah": Decimal(14), "pandrah": Decimal(15), "solah": Decimal(16), "satrah": Decimal(17),
    "atharah": Decimal(18), "unnis": Decimal(19), "bees": Decimal(20), "pachees": Decimal(25),
    "tees": Decimal(30), "chalees": Decimal(40), "pachaas": Decimal(50), "pachas": Decimal(50),
    "saath": Decimal(60), "sattar": Decimal(70), "assi": Decimal(80), "nabbe": Decimal(90),
    # English
    "one": Decimal(1), "two": Decimal(2), "three": Decimal(3), "four": Decimal(4), "five": Decimal(5),
    "six": Decimal(6), "seven": Decimal(7), "eight": Decimal(8), "nine": Decimal(9), "ten": Decimal(10),
    "eleven": Decimal(11), "twelve": Decimal(12), "thirteen": Decimal(13), "fourteen": Decimal(14),
    "fifteen": Decimal(15), "sixteen": Decimal(16), "seventeen": Decimal(17), "eighteen": Decimal(18),
    "nineteen": Decimal(19), "twenty": Decimal(20), "thirty": Decimal(30), "forty": Decimal(40),
    "fifty": Decimal(50), "sixty": Decimal(60), "seventy": Decimal(70), "eighty": Decimal(80),
    "ninety": Decimal(90),
}
# "dedh hazaar" = 1.5 x 1000; "dhai sau" = 2.5 x 100. These stand alone as
# a quantity, unlike saadhe/sava/paune which modify the following number.
_FRACTIONAL_UNITS: Dict[str, Decimal] = {"dedh": Decimal("1.5"), "dhai": Decimal("2.5"), "adhai": Decimal("2.5")}
_MODIFIERS: Dict[str, Decimal] = {
    "saadhe": Decimal("0.5"), "sadhe": Decimal("0.5"), "sava": Decimal("0.25"), "paune": Decimal("-0.25"),
}
_MULTIPLIERS: Dict[str, Decimal] = {
    "sau": Decimal(100), "hundred": Decimal(100),
    "hazaar": Decimal(1000), "hazar": Decimal(1000), "hajar": Decimal(1000), "hazaar.": Decimal(1000),
    "thousand": Decimal(1000), "k": Decimal(1000),
    "lakh": Decimal(100000), "lac": Decimal(100000), "lakhs": Decimal(100000),
}
_CURRENCY_WORDS = {"rs", "rs.", "inr", "rupaye", "rupay", "rupees", "rupee", "rupaiye", "rupya", "rupiya", "₹"}
_CORRECTION_WORDS = {"nahi", "nahin", "nai", "not", "no", "galat", "actually", "sorry", "matlab", "balki"}
# Tokens right after a number that mean it is NOT money.
_NON_MONEY_UNITS = {
    "mg", "ml", "gm", "g", "kg", "din", "days", "day", "hafte", "week", "weeks", "mahine", "month",
    "months", "saal", "years", "year", "tablet", "tablets", "goli", "baje", "am", "pm", "st", "nd",
    "rd", "th", "sessions", "session", "baar", "times", "%", "percent",
}

_MONTHS: Dict[str, int] = {
    "jan": 1, "january": 1, "feb": 2, "february": 2, "mar": 3, "march": 3, "apr": 4, "april": 4,
    "may": 5, "jun": 6, "june": 6, "jul": 7, "july": 7, "aug": 8, "august": 8, "sep": 9, "sept": 9,
    "september": 9, "oct": 10, "october": 10, "nov": 11, "november": 11, "dec": 12, "december": 12,
}


def normalize_text(text: str) -> str:
    """Lower-case, Devanagari digits -> ASCII, known Devanagari words -> Roman."""
    out = text.translate(_DEVANAGARI_DIGITS)
    for dev, roman in sorted(_DEVANAGARI_WORDS.items(), key=lambda kv: -len(kv[0])):
        out = out.replace(dev, f" {roman} ")
    out = out.replace("₹", " ₹ ")
    return re.sub(r"\s+", " ", out.lower()).strip()


# ── Amounts ──────────────────────────────────────────────────────────────────


@dataclass
class AmountParse:
    value: Optional[Decimal] = None
    error: Optional[str] = None  # "not_found" | "ambiguous" | "zero" | "negative" | "too_large" | "invalid"
    candidates: List[Decimal] = field(default_factory=list)
    corrected: bool = False


_DATE_PATTERNS = [
    r"\b\d{4}-\d{1,2}-\d{1,2}\b",
    r"\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b",
    r"\b\d{1,2}\.\d{1,2}\.\d{2,4}\b",
    r"\b\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:" + "|".join(_MONTHS) + r")\b(?:\s+\d{4})?",
    r"\b(?:" + "|".join(_MONTHS) + r")\s+\d{1,2}(?:st|nd|rd|th)?\b(?:,?\s+\d{4})?",
    r"\b\d+\s*(?:din|days?|hafte|weeks?)\s*(?:pehle|pahle|ago|purana)?\b",
]


def _strip_dates(text: str) -> str:
    for pattern in _DATE_PATTERNS:
        text = re.sub(pattern, " ", text)
    return text


_TOKEN_RE = re.compile(r"-?\d[\d,]*(?:\.\d+)?|₹|[a-zऀ-ॿ.]+")


def _numeric_token(token: str) -> Optional[Decimal]:
    cleaned = token.replace(",", "")
    try:
        return Decimal(cleaned)
    except InvalidOperation:
        return None


def _phrase_value(tokens: List[str]) -> Optional[Decimal]:
    """Interpret one contiguous run of number tokens, e.g. ['saadhe','teen','hazaar']."""
    total = Decimal(0)
    current: Optional[Decimal] = None
    modifier = Decimal(0)
    for tok in tokens:
        if tok in _MODIFIERS:
            modifier = _MODIFIERS[tok]
            continue
        if tok in _MULTIPLIERS:
            base = current if current is not None else Decimal(1)
            base = base + modifier
            modifier = Decimal(0)
            mult = _MULTIPLIERS[tok]
            if mult >= 1000:
                total += base * mult
                current = None
            else:
                current = base * mult
            continue
        value = _UNITS.get(tok) or _FRACTIONAL_UNITS.get(tok)
        if value is None:
            value = _numeric_token(tok)
        if value is None:
            return None
        if current is not None and tok in _UNITS and current >= 100 and value < 100:
            current = current + value  # "aath sau pachaas" = 850
        elif current is not None and tok in _UNITS and current < 100 and current % 10 == 0 and value < 10:
            current = current + value  # "twenty five"
        else:
            if current is not None:
                total += current
            current = value
    if current is not None:
        total += current + (modifier if modifier and current < 10 else 0)
    return total if total != 0 or tokens else None


def _is_number_token(tok: str) -> bool:
    return (
        tok in _UNITS or tok in _FRACTIONAL_UNITS or tok in _MODIFIERS or tok in _MULTIPLIERS
        or _numeric_token(tok) is not None
    )


@dataclass
class _Mention:
    value: Decimal
    start: int  # token index
    end: int
    currency_adjacent: bool
    negative: bool


def _find_mentions(text: str) -> Tuple[List[_Mention], List[str]]:
    tokens = _TOKEN_RE.findall(_strip_dates(normalize_text(text)))
    mentions: List[_Mention] = []
    i = 0
    while i < len(tokens):
        tok = tokens[i]
        if not _is_number_token(tok) or tok in _MULTIPLIERS:
            i += 1
            continue
        # "do" (= two) is also an everyday Hinglish verb ("bhej do"); only
        # treat it as a number when a multiplier follows.
        if tok in {"do", "ek"} and not (i + 1 < len(tokens) and tokens[i + 1] in _MULTIPLIERS):
            i += 1
            continue
        j = i
        run: List[str] = []
        while j < len(tokens) and _is_number_token(tokens[j]):
            run.append(tokens[j])
            j += 1
        if j < len(tokens) and tokens[j] in _NON_MONEY_UNITS:
            i = j + 1
            continue
        negative = run[0].startswith("-")
        if negative:
            run[0] = run[0][1:]
        value = _phrase_value(run)
        if value is None:
            i = j
            continue
        before = tokens[i - 1] if i > 0 else ""
        after = tokens[j] if j < len(tokens) else ""
        currency_adjacent = before in _CURRENCY_WORDS or after in _CURRENCY_WORDS
        mentions.append(_Mention(value, i, j, currency_adjacent, negative))
        i = j
    return mentions, tokens


def parse_amount(text: str) -> AmountParse:
    """Interpret a spoken/typed money expression. Never guesses between two
    unrelated amounts — that comes back as `ambiguous` so the server asks."""
    if not text or not text.strip():
        return AmountParse(error="not_found")
    mentions, tokens = _find_mentions(text)
    if not mentions:
        return AmountParse(error="not_found")

    chosen: _Mention
    corrected = False
    if len(mentions) == 1:
        chosen = mentions[0]
    else:
        between = set(tokens[mentions[0].end : mentions[-1].start])
        if between & _CORRECTION_WORDS:
            chosen, corrected = mentions[-1], True
        else:
            currency = [m for m in mentions if m.currency_adjacent]
            if len(currency) == 1:
                chosen = currency[0]
            else:
                return AmountParse(error="ambiguous", candidates=[m.value for m in mentions])

    return _validated(chosen.value, negative=chosen.negative, corrected=corrected)


def parse_amount_string(raw: str) -> AmountParse:
    """Strict parser for a decimal string from a form field (review edits).
    Accepts '850', '850.00', '1,500', '₹1,50,000'."""
    cleaned = (raw or "").replace(",", "").replace("₹", "").strip()
    if not cleaned:
        return AmountParse(error="not_found")
    try:
        value = Decimal(cleaned)
    except InvalidOperation:
        return AmountParse(error="invalid")
    if not value.is_finite():
        return AmountParse(error="invalid")
    return _validated(abs(value), negative=value < 0, corrected=False)


def _validated(value: Decimal, *, negative: bool, corrected: bool) -> AmountParse:
    if negative:
        return AmountParse(error="negative")
    if not value.is_finite():
        return AmountParse(error="invalid")
    if value <= 0:
        return AmountParse(error="zero")
    if value < MIN_AMOUNT:
        return AmountParse(error="zero")
    if value > MAX_REASONABLE_AMOUNT:
        return AmountParse(error="too_large", candidates=[value])
    return AmountParse(value=value.quantize(TWO_PLACES), corrected=corrected)


def format_inr(amount: Optional[Decimal]) -> str:
    """₹1,50,000 / ₹850 / ₹1,234.50 — Indian digit grouping."""
    if amount is None:
        return "—"
    q = Decimal(amount).quantize(TWO_PLACES)
    negative = q < 0
    q = abs(q)
    whole, frac = f"{q:.2f}".split(".")
    if len(whole) > 3:
        head, tail = whole[:-3], whole[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        whole = ",".join(groups + [tail])
    text = f"₹{whole}" + (f".{frac}" if frac != "00" else "")
    return f"-{text}" if negative else text


# ── Dates ────────────────────────────────────────────────────────────────────

_PAST_MARKERS = {
    "diye", "diya", "di", "gaya", "gayi", "gaye", "gya", "tha", "thi", "the", "hua", "hui", "huye",
    "dikhaya", "dikhaaya", "dikhayi", "kiya", "kiye", "karaya", "karwaya", "liya", "liye", "li",
    "paid", "went", "visited", "had", "was", "consulted", "spent", "bought", "kharidi", "kharida",
    "aaya", "aayi", "lagaya", "lage", "lagi", "lag", "chukaya", "bhara", "bhare",
}
_FUTURE_MARKERS = {
    "jaunga", "jaungi", "jaenge", "jayenge", "jaayenge", "karunga", "karungi", "karenge", "hoga",
    "hogi", "honge", "will", "dikhaunga", "dikhaungi", "lunga", "lungi", "going", "tomorrow's",
}
_WEEKDAYS = {"monday": 0, "tuesday": 1, "wednesday": 2, "thursday": 3, "friday": 4, "saturday": 5, "sunday": 6}


@dataclass
class DateParse:
    value: Optional[date] = None
    expression: Optional[str] = None
    # When "kal"/"parso" is ambiguous: the two calendar dates it could mean.
    options: List[date] = field(default_factory=list)
    error: Optional[str] = None  # "not_found" | "ambiguous" | "future" | "invalid"


def detect_tense(text: str) -> str:
    tokens = set(re.findall(r"[a-z']+", normalize_text(text)))
    past, future = bool(tokens & _PAST_MARKERS), bool(tokens & _FUTURE_MARKERS)
    if past and not future:
        return "past"
    if future and not past:
        return "future"
    return "unclear"


def parse_date(text: str, *, today: date, tense: Optional[str] = None) -> DateParse:
    """Resolve a date expression against `today` (Asia/Kolkata).

    `tense` may be supplied by the caller (the model's reading of the whole
    utterance); when absent it is inferred from the same text. A claim is
    always for a past treatment, so a future date is an error, not a guess.
    """
    if not text or not text.strip():
        return DateParse(error="not_found")
    norm = normalize_text(text)
    tense = tense if tense in {"past", "future"} else detect_tense(norm)

    def _result(d: date, expr: str) -> DateParse:
        if d > today:
            return DateParse(value=d, expression=expr, error="future")
        return DateParse(value=d, expression=expr)

    # ISO / numeric dates (dd/mm/yyyy — Indian order).
    m = re.search(r"\b(\d{4})-(\d{1,2})-(\d{1,2})\b", norm)
    if m:
        return _safe_date(int(m.group(1)), int(m.group(2)), int(m.group(3)), m.group(0), today)
    m = re.search(r"\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b", norm) or re.search(
        r"\b(\d{1,2})\.(\d{1,2})\.(\d{2,4})\b", norm
    )
    if m:
        year = int(m.group(3)) if m.group(3) else None
        if year is not None and year < 100:
            year += 2000
        return _safe_date(year, int(m.group(2)), int(m.group(1)), m.group(0), today)
    month_alt = "|".join(sorted(_MONTHS, key=len, reverse=True))
    m = re.search(rf"\b(\d{{1,2}})(?:st|nd|rd|th)?\s+(?:of\s+)?({month_alt})\b(?:\s+(\d{{4}}))?", norm)
    if m:
        year = int(m.group(3)) if m.group(3) else None
        return _safe_date(year, _MONTHS[m.group(2)], int(m.group(1)), m.group(0), today)
    m = re.search(rf"\b({month_alt})\s+(\d{{1,2}})(?:st|nd|rd|th)?\b(?:,?\s+(\d{{4}}))?", norm)
    if m:
        year = int(m.group(3)) if m.group(3) else None
        return _safe_date(year, _MONTHS[m.group(1)], int(m.group(2)), m.group(0), today)

    m = re.search(r"\b(\d+)\s*(din|days?|hafte|weeks?)\s*(pehle|pahle|ago)\b", norm)
    if m:
        n = int(m.group(1)) * (7 if m.group(2).startswith(("hafte", "week")) else 1)
        return _result(today - timedelta(days=n), m.group(0))

    if re.search(r"\bday before yesterday\b", norm):
        return _result(today - timedelta(days=2), "day before yesterday")
    if re.search(r"\byesterday\b", norm):
        return _result(today - timedelta(days=1), "yesterday")
    if re.search(r"\b(today|aaj|abhi)\b", norm):
        return _result(today, "today")
    if re.search(r"\btomorrow\b", norm):
        return DateParse(value=today + timedelta(days=1), expression="tomorrow", error="future")

    for word, days in (("parso", 2), ("parson", 2), ("parsoon", 2), ("kal", 1), ("kl", 1)):
        if re.search(rf"\b{word}\b", norm):
            past, future = today - timedelta(days=days), today + timedelta(days=days)
            if tense == "past":
                return _result(past, word)
            if tense == "future":
                return DateParse(value=future, expression=word, error="future")
            return DateParse(expression=word, options=[past, future], error="ambiguous")

    m = re.search(r"\b(?:last|pichle|pichhle)\s+(" + "|".join(_WEEKDAYS) + r")\b", norm)
    if m:
        target = _WEEKDAYS[m.group(1)]
        delta = (today.weekday() - target) % 7 or 7
        return _result(today - timedelta(days=delta), m.group(0))

    return DateParse(error="not_found")


def _safe_date(year: Optional[int], month: int, day: int, expr: str, today: date) -> DateParse:
    try:
        candidate = date(year or today.year, month, day)
    except ValueError:
        return DateParse(expression=expr, error="invalid")
    if year is None and candidate > today:
        # "16 Dec" said in January means last December, not next.
        try:
            candidate = date(today.year - 1, month, day)
        except ValueError:
            return DateParse(expression=expr, error="invalid")
    if candidate > today:
        return DateParse(value=candidate, expression=expr, error="future")
    return DateParse(value=candidate, expression=expr)


# ── Language ─────────────────────────────────────────────────────────────────

_HINGLISH_MARKERS = {
    "hai", "hain", "kya", "karo", "karna", "karni", "kal", "aaj", "mera", "meri", "mere", "mujhe",
    "nahi", "nahin", "rupaye", "rupay", "diye", "diya", "tha", "thi", "bhi", "aur", "ka", "ki", "ke",
    "ko", "wapas", "chahiye", "kitna", "kitne", "kyun", "kyon", "haan", "theek", "dawai", "dawa",
    "daant", "hua", "hui", "gaya", "dikhaya", "kaise", "batao", "bataiye", "hazaar", "sau", "dedh",
    "dhai", "parso", "abhi", "wala", "wali", "liye", "kar", "do", "raha", "rahi", "hoga", "karein",
}
_HINGLISH_STRONG = _HINGLISH_MARKERS - {"do", "ka", "ki", "ke", "ko", "kar"}


def detect_language(text: str) -> str:
    """'hi' for Devanagari, 'hinglish' for Romanised Hindi, else 'en'."""
    letters = [c for c in text if c.isalpha()]
    if letters:
        devanagari = sum(1 for c in letters if "ऀ" <= c <= "ॿ")
        if devanagari / len(letters) > 0.3:
            return "hi"
    tokens = set(re.findall(r"[a-z]+", text.lower()))
    strong = tokens & _HINGLISH_STRONG
    weak = tokens & (_HINGLISH_MARKERS - _HINGLISH_STRONG)
    if strong or len(weak) >= 2:
        return "hinglish"
    return "en"


# ── Categories ───────────────────────────────────────────────────────────────

CATEGORY_KEYWORDS: Dict[ClaimCategory, List[str]] = {
    ClaimCategory.CONSULTATION: [
        "doctor", "dr", "doc", "consultation", "consult", "opd", "physician", "dikhaya", "dikhane",
        "checkup", "check-up", "clinic", "डॉक्टर", "डाक्टर", "परामर्श",
    ],
    ClaimCategory.PHARMACY: [
        "medicine", "medicines", "dawai", "dawa", "dawaai", "pharmacy", "chemist", "tablet",
        "tablets", "दवा", "दवाई", "दवाइयां", "दवाइयाँ",
    ],
    ClaimCategory.DIAGNOSTIC: [
        "test", "tests", "lab", "blood test", "x-ray", "xray", "mri", "ct scan", "scan", "diagnostic",
        "janch", "jaanch", "जांच", "टेस्ट",
    ],
    ClaimCategory.DENTAL: ["dental", "dentist", "daant", "dant", "teeth", "tooth", "दांत", "दाँत"],
    ClaimCategory.VISION: [
        "eye", "eyes", "aankh", "ankh", "chashma", "glasses", "spectacles", "vision", "lens", "lenses",
        "आंख", "आँख", "चश्मा",
    ],
    ClaimCategory.ALTERNATIVE_MEDICINE: [
        "ayurveda", "ayurvedic", "homeopathy", "homeopathic", "unani", "siddha", "naturopathy",
        "panchakarma", "ayush", "alternative medicine", "आयुर्वेद", "आयुष",
    ],
}


def detect_categories(text: str) -> List[ClaimCategory]:
    """Categories mentioned, in order of first appearance."""
    lowered = text.lower()
    found: List[Tuple[int, ClaimCategory]] = []
    for category, words in CATEGORY_KEYWORDS.items():
        positions = []
        for w in words:
            pattern = rf"(?<![a-z]){re.escape(w)}(?![a-z])" if w.isascii() else re.escape(w)
            m = re.search(pattern, lowered)
            if m:
                positions.append(m.start())
        if positions:
            found.append((min(positions), category))
    return [c for _, c in sorted(found, key=lambda t: t[0])]


# ── Yes / No ─────────────────────────────────────────────────────────────────

_YES = {"haan", "han", "ha", "haa", "yes", "yeah", "yep", "sahi", "theek", "thik", "correct", "right",
        "bilkul", "ok", "okay", "ji", "hmm", "confirm", "sure"}
_NO = {"nahi", "nahin", "nai", "na", "no", "nope", "galat", "wrong", "mat"}


def detect_yes_no(text: str) -> Optional[str]:
    tokens = re.findall(r"[a-z]+", normalize_text(text))
    if not tokens or len(tokens) > 8:
        return None
    yes, no = any(t in _YES for t in tokens), any(t in _NO for t in tokens)
    if yes and not no:
        return "yes"
    if no and not yes:
        return "no"
    return None
