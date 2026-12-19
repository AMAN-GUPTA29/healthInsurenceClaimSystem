"""Unit tests for the member claims summary / year-to-date rules (app/services/claims_summary.py)."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from app.domain.models import ClaimCategory, DecisionType
from app.services.claims_summary import (
    MemberClaimRecord,
    build_summary,
    policy_year_bounds,
    summary_for_ai,
    year_to_date_used,
)

POLICY_START = date(2024, 4, 1)


def rec(cid, d, decision, approved=None, claimed="1500", category=ClaimCategory.CONSULTATION, status="DECIDED"):
    return MemberClaimRecord(
        claim_id=cid, treatment_date=d, category=category, claimed_amount=Decimal(claimed), status=status,
        decision=decision, approved_amount=Decimal(approved) if approved is not None else None,
    )


class TestPolicyYear:
    def test_year_runs_from_1_april(self):
        assert policy_year_bounds(date(2024, 11, 1), POLICY_START) == (date(2024, 4, 1), date(2025, 3, 31))
        assert policy_year_bounds(date(2025, 2, 10), POLICY_START) == (date(2024, 4, 1), date(2025, 3, 31))
        assert policy_year_bounds(date(2026, 12, 19), POLICY_START) == (date(2026, 4, 1), date(2027, 3, 31))

    def test_boundaries(self):
        assert policy_year_bounds(date(2025, 4, 1), POLICY_START)[0] == date(2025, 4, 1)
        assert policy_year_bounds(date(2025, 3, 31), POLICY_START)[0] == date(2024, 4, 1)


class TestYearToDate:
    def test_only_approved_and_partial_in_the_same_policy_year_count(self):
        history = [
            rec("A", date(2024, 10, 10), DecisionType.APPROVED, "1350"),
            rec("B", date(2025, 1, 5), DecisionType.PARTIAL, "8000"),
            rec("C", date(2024, 11, 2), DecisionType.MANUAL_REVIEW, "900"),   # pending — not used
            rec("D", date(2024, 11, 3), DecisionType.REJECTED, "0"),
            rec("E", date(2024, 11, 4), None, status="BLOCKED"),             # stopped — not used
            rec("F", date(2024, 3, 20), DecisionType.APPROVED, "4000"),       # previous policy year
            rec("G", date(2025, 4, 2), DecisionType.APPROVED, "2000"),        # next policy year
        ]
        assert year_to_date_used(history, date(2024, 11, 1), POLICY_START) == Decimal("9350")
        assert year_to_date_used(history, date(2025, 6, 1), POLICY_START) == Decimal("2000")
        assert year_to_date_used([], date(2024, 11, 1), POLICY_START) == Decimal("0")


class TestSummary:
    def build(self, records, today=date(2024, 12, 1)):
        return build_summary(
            member_id="EMP001", records=records, policy_start=POLICY_START, annual_limit=Decimal("50000"),
            per_claim_limit=Decimal("5000"),
            sub_limits={ClaimCategory.CONSULTATION: Decimal("2000"), ClaimCategory.DENTAL: Decimal("10000")},
            today=today,
        )

    def test_counts_used_pending_and_remaining(self):
        s = self.build([
            rec("A", date(2024, 11, 1), DecisionType.APPROVED, "1350"),
            rec("B", date(2024, 10, 15), DecisionType.PARTIAL, "8000", claimed="12000", category=ClaimCategory.DENTAL),
            rec("C", date(2024, 11, 2), DecisionType.MANUAL_REVIEW, "900", claimed="1000"),
            rec("D", date(2024, 11, 3), DecisionType.REJECTED, "0", claimed="7500"),
            rec("E", date(2024, 11, 4), None, status="BLOCKED"),
        ])
        assert (s.total_claims, s.approved, s.partially_approved, s.under_review, s.rejected, s.stopped) == (5, 1, 1, 1, 1, 1)
        assert s.total_claimed == Decimal("23500")
        assert s.total_approved == Decimal("9350")
        assert s.current_year.policy_year == "2024–25"
        assert s.current_year.used == Decimal("9350")
        assert s.current_year.pending_review == Decimal("900")
        assert s.current_year.remaining == Decimal("40650")
        dental = next(c for c in s.current_year_by_category if c.category == ClaimCategory.DENTAL)
        assert (dental.claims, dental.used, dental.sub_limit) == (1, Decimal("8000"), Decimal("10000"))
        assert [c.claim_id for c in s.recent_claims][:2] == ["E", "D"]  # newest treatment date first

    def test_claims_from_an_earlier_policy_year_are_reported_separately(self):
        s = self.build([rec("A", date(2024, 11, 1), DecisionType.APPROVED, "1350")], today=date(2026, 12, 19))
        assert s.current_year.policy_year == "2026–27"
        assert s.current_year.used == Decimal("0") and s.current_year.remaining == Decimal("50000")
        assert [(y.policy_year, y.used) for y in s.years_with_claims] == [("2024–25", Decimal("1350"))]

    def test_remaining_never_goes_negative(self):
        s = self.build([rec("A", date(2024, 11, 1), DecisionType.APPROVED, "60000", claimed="60000")])
        assert s.current_year.remaining == Decimal("0")

    def test_ai_version_has_no_member_or_claim_ids(self):
        data = summary_for_ai(self.build([rec("CLM-SECRET1", date(2024, 11, 1), DecisionType.APPROVED, "1350")]))
        text = str(data)
        assert "EMP001" not in text and "CLM-SECRET1" not in text
        assert data["current_year"]["used"] == "1350"
