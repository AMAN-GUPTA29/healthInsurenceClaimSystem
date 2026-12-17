"""
Injected clock for Kavach.

Every "today"/"kal"/"yesterday" interpretation goes through a Clock so the
conversation logic is deterministic under test and always anchored to
Asia/Kolkata, regardless of the server's own timezone.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Protocol

# India has no DST, so a fixed +05:30 offset is exact and avoids depending
# on the OS tz database (often missing on Windows without `tzdata`).
IST = timezone(timedelta(hours=5, minutes=30), name="Asia/Kolkata")


class Clock(Protocol):
    def now(self) -> datetime: ...

    def today(self) -> date: ...


class SystemClock:
    """Wall-clock time in Asia/Kolkata."""

    def now(self) -> datetime:
        return datetime.now(tz=IST)

    def today(self) -> date:
        return self.now().date()


class FixedClock:
    """Deterministic clock for tests."""

    def __init__(self, at: datetime) -> None:
        self._at = at if at.tzinfo else at.replace(tzinfo=IST)

    def now(self) -> datetime:
        return self._at

    def today(self) -> date:
        return self._at.astimezone(IST).date()
