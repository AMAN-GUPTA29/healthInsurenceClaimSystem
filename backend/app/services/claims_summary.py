"""
Member claims summary — "how many claims have I made, how much is used, how
much is left?" — computed deterministically from the member's persisted
claims and policy_terms.json. Never AI: the AI chat only reads these numbers.

One rule set, used in two places so they can never disagree:
  - the claims summary (GET /members/{id}/claims-summary, and the AI chat), and
  - the claims API's year-to-date amount (`ytd_claims_amount`), which the
    pipeline uses to cap the payable amount at the remaining annual OPD limit.

Rules (agreed for the demo):
  - Policy year: runs from the policy start's month/day (1 April) for one year.
    A claim belongs to the policy year of its TREATMENT date.
  - "Used" = approved_amount of APPROVED and PARTIAL claims.
  - MANUAL_REVIEW claims are "pending" — shown separately, not deducted.
  - REJECTED claims and claims stopped before a decision (BLOCKED,
    DOCUMENTS_PENDING) don't count toward the limit.
  - Member's own claims only (no family-floater total).
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal, InvalidOperation
from typing import Dict, Iterable, List, Optional, Tuple

from pydantic import BaseModel, Field

from app.domain.models import ClaimCategory, DecisionType

USED_DECISIONS = {DecisionType.APPROVED, DecisionType.PARTIAL}
PENDING_DECISIONS = {DecisionType.MANUAL_REVIEW}


class MemberClaimRecord(BaseModel):
    """One persisted claim, reduced to what the summary needs."""

    claim_id: str
    treatment_date: date
    category: ClaimCategory
    claimed_amount: Decimal
    status: str
    decision: Optional[DecisionType] = None
    approved_amount: Optional[Decimal] = None


def to_decimal(value) -> Optional[Decimal]:
    if value is None or value == "":
        return None
    try:
        return Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None


# ── policy year ──────────────────────────────────────────────────────────────


def policy_year_bounds(on: date, policy_start: date) -> Tuple[date, date]:
    """(first day, last day) of the policy year containing `on`, anchored at
    the policy start's month/day (e.g. 1 April → 1 Apr – 31 Mar)."""
    anchor_this_year = _anchor(on.year, policy_start)
    start_year = on.year if on >= anchor_this_year else on.year - 1
    start = _anchor(start_year, policy_start)
    next_start = _anchor(start_year + 1, policy_start)
    return start, date.fromordinal(next_start.toordinal() - 1)


def _anchor(year: int, policy_start: date) -> date:
    try:
        return date(year, policy_start.month, policy_start.day)
    except ValueError:  # 29 Feb anchor in a non-leap year
        return date(year, policy_start.month, 28)


def policy_year_label(start: date, end: date) -> str:
    return f"{start.year}–{str(end.year)[-2:]}" if start.year != end.year else str(start.year)


# ── amounts ──────────────────────────────────────────────────────────────────


def used_amount(records: Iterable[MemberClaimRecord]) -> Decimal:
    return sum(
        (r.approved_amount for r in records if r.decision in USED_DECISIONS and r.approved_amount is not None),
        Decimal("0"),
    )


def pending_amount(records: Iterable[MemberClaimRecord]) -> Decimal:
    return sum(
        (r.approved_amount for r in records if r.decision in PENDING_DECISIONS and r.approved_amount is not None),
        Decimal("0"),
    )


def in_year(records: Iterable[MemberClaimRecord], start: date, end: date) -> List[MemberClaimRecord]:
    return [r for r in records if start <= r.treatment_date <= end]


def year_to_date_used(records: Iterable[MemberClaimRecord], treatment_date: date, policy_start: date) -> Decimal:
    """Approved amount already used in the policy year of `treatment_date` —
    the claims API passes this to the pipeline as `ytd_claims_amount`."""
    start, end = policy_year_bounds(treatment_date, policy_start)
    return used_amount(in_year(records, start, end))


# ── summary ──────────────────────────────────────────────────────────────────


class YearUsage(BaseModel):
    policy_year: str
    start: date
    end: date
    claims: int
    used: Decimal
    pending_review: Decimal
    annual_limit: Optional[Decimal]
    remaining: Optional[Decimal]


class CategoryUsage(BaseModel):
    category: ClaimCategory
    claims: int
    used: Decimal
    sub_limit: Optional[Decimal]


class RecentClaim(BaseModel):
    claim_id: str
    treatment_date: date
    category: ClaimCategory
    claimed_amount: Decimal
    decision: Optional[DecisionType]
    status: str
    approved_amount: Optional[Decimal]


class MemberClaimsSummary(BaseModel):
    member_id: str
    as_of: date
    total_claims: int
    approved: int
    partially_approved: int
    rejected: int
    under_review: int
    stopped: int = Field(description="Stopped before a decision (document or validation problem).")
    total_claimed: Decimal
    total_approved: Decimal
    current_year: YearUsage
    current_year_by_category: List[CategoryUsage]
    years_with_claims: List[YearUsage]
    recent_claims: List[RecentClaim]
    per_claim_limit: Optional[Decimal]


def build_summary(
    *,
    member_id: str,
    records: List[MemberClaimRecord],
    policy_start: date,
    annual_limit: Optional[Decimal],
    per_claim_limit: Optional[Decimal],
    sub_limits: Dict[ClaimCategory, Optional[Decimal]],
    today: date,
) -> MemberClaimsSummary:
    def year_usage(start: date, end: date) -> YearUsage:
        rows = in_year(records, start, end)
        used = used_amount(rows)
        return YearUsage(
            policy_year=policy_year_label(start, end),
            start=start,
            end=end,
            claims=len(rows),
            used=used,
            pending_review=pending_amount(rows),
            annual_limit=annual_limit,
            remaining=max(annual_limit - used, Decimal("0")) if annual_limit is not None else None,
        )

    cur_start, cur_end = policy_year_bounds(today, policy_start)
    current = year_usage(cur_start, cur_end)
    current_rows = in_year(records, cur_start, cur_end)

    by_category: List[CategoryUsage] = []
    for category in ClaimCategory:
        rows = [r for r in current_rows if r.category == category]
        if rows:
            by_category.append(CategoryUsage(
                category=category, claims=len(rows), used=used_amount(rows), sub_limit=sub_limits.get(category),
            ))

    year_starts = sorted({policy_year_bounds(r.treatment_date, policy_start)[0] for r in records}, reverse=True)
    years = [year_usage(*policy_year_bounds(s, policy_start)) for s in year_starts]

    decisions = [r.decision for r in records]
    recent = sorted(records, key=lambda r: (r.treatment_date, r.claim_id), reverse=True)[:5]
    return MemberClaimsSummary(
        member_id=member_id,
        as_of=today,
        total_claims=len(records),
        approved=decisions.count(DecisionType.APPROVED),
        partially_approved=decisions.count(DecisionType.PARTIAL),
        rejected=decisions.count(DecisionType.REJECTED),
        under_review=decisions.count(DecisionType.MANUAL_REVIEW),
        stopped=sum(1 for d in decisions if d is None),
        total_claimed=sum((r.claimed_amount for r in records), Decimal("0")),
        total_approved=used_amount(records),
        current_year=current,
        current_year_by_category=by_category,
        years_with_claims=years,
        recent_claims=[RecentClaim(**r.model_dump()) for r in recent],
        per_claim_limit=per_claim_limit,
    )


async def load_member_summary(claim_repository, policy_repository, member_id: str, today: date) -> MemberClaimsSummary:
    """Read the member's claims and build their summary (used by the API and the AI chat)."""
    records = await claim_repository.list_member_claims(member_id)
    return build_summary(
        member_id=member_id,
        records=records,
        policy_start=policy_repository.policy_start_date,
        annual_limit=policy_repository.annual_opd_limit,
        per_claim_limit=policy_repository.per_claim_limit,
        sub_limits={c: policy_repository.get_category_terms(c).sub_limit for c in ClaimCategory
                    if policy_repository.has_category(c)},
        today=today,
    )


def summary_for_ai(summary: MemberClaimsSummary) -> dict:
    """The summary as sent to the AI: numbers only — no member ID, no claim IDs."""
    data = summary.model_dump(mode="json")
    data.pop("member_id", None)
    for claim in data.get("recent_claims", []):
        claim.pop("claim_id", None)
    return data
