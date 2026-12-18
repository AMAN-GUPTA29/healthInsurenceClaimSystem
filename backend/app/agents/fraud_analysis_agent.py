"""
FraudAnalysisAgent — Phase 2C, pipeline stage 7.

Answers "are there fraud/manual-review signals for this claim?" — using
deterministic thresholds from policy_terms.json's fraud_thresholds
(PolicyRepository), which remain authoritative. Never itself decides
APPROVED/PARTIAL/REJECTED/MANUAL_REVIEW (DecisionGenerationAgent, Phase 2D)
— only flags signals for that later stage to weigh.

No AI call in this phase (ai_provider=None, like ClaimValidationAgent/
CrossDocumentValidationAgent/PolicyEngine) — the assignment brief allows an
AI-assisted signal as an *optional* addition, but every threshold this
phase needs (same-day/monthly claim counts, high-value, auto-manual-review)
is explicitly numeric and policy-defined, so a deterministic-only
implementation is both sufficient and the more conservative, more
explainable choice.
If an AI-assisted signal is added later, `FraudAnalysisResult.ai_risk_score`
is the reserved, deliberately-separate field for it (see
app/domain/fraud.py) — it must never be merged into
`deterministic_thresholds_triggered`.

Treatment-date cross-check (uses Stage 4's extracted bill dates):
- TREATMENT_DATE_MISMATCH: the claimed treatment_date matches no date on any
  bill (hospital / pharmacy / dental bill, discharge summary). Prescriptions
  are not used — they are often dated before the visit. Exact match; a
  bill's admission–discharge span also counts as matching. Forces manual
  review (a typo shouldn't hard-block a claim; a person sorts it out).
- When the dates differ, same-day / monthly claim counts are also taken on
  the bill's date and the higher count is used, so a wrong claimed date
  can't hide a same-day pattern.
- No bill date extracted (no bill, unreadable, or no extraction stage, as
  in the fixture-driven evaluation): nothing to compare, no flag.
"""

from __future__ import annotations

from datetime import date, timedelta
from typing import List, Optional, Set, Tuple

from app.agents.base_agent import BaseAgent
from app.domain.errors import ComponentFailureError
from app.domain.fraud import FraudAnalysisResult, FraudFlag, FraudRiskLevel
from app.domain.models import Claim, ClaimHistoryItem, DocumentType
from app.policy.policy_repository import FraudThresholds, PolicyRepository
from app.repositories.claim_repository import ClaimRepository


# Documents whose date is the date the money was spent (prescriptions excluded).
_BILL_TYPES = {
    DocumentType.HOSPITAL_BILL,
    DocumentType.PHARMACY_BILL,
    DocumentType.DENTAL_REPORT,
    DocumentType.DISCHARGE_SUMMARY,
}


class FraudAnalysisAgent(BaseAgent):
    def __init__(
        self,
        *,
        policy_repository: PolicyRepository,
        claim_repository: Optional[ClaimRepository] = None,
        agent_name: Optional[str] = None,
    ) -> None:
        super().__init__(ai_provider=None, agent_name=agent_name)
        self._policy_repository = policy_repository
        self._claim_repository = claim_repository

    async def run(self, claim: Claim) -> FraudAnalysisResult:
        """
        Raises ComponentFailureError (recoverable=True) when
        `claim.submission.simulate_component_failure` is set — the
        assignment's own explicit resilience-testing hook
        (ClaimSubmission.simulate_component_failure has existed on the
        domain model since Phase 0, unused until now). ClaimsPipeline
        catches this and degrades gracefully (see its "soft-fail" handling
        for Phase 2C stages) rather than crashing the claim.
        """
        if claim.submission.simulate_component_failure:
            raise ComponentFailureError(
                "FraudAnalysisAgent", "simulated component failure (simulate_component_failure=True)"
            )

        thresholds = self._policy_repository.fraud_thresholds
        submission = claim.submission
        history = await self._resolve_history(claim)

        flags: List[FraudFlag] = []
        triggered: List[str] = []

        # Treatment-date cross-check against the extracted bill dates.
        bills = self._bill_dates(claim)
        date_mismatch = bool(bills) and not any(submission.treatment_date in accepted for _, _, accepted in bills)
        if date_mismatch:
            flags.append(FraudFlag(
                code="TREATMENT_DATE_MISMATCH",
                message=(
                    f"Claimed treatment date {submission.treatment_date} matches no bill date: "
                    + "; ".join(f"{name} is dated {primary}" for name, primary, _ in bills)
                    + "."
                ),
                evidence={
                    "claimed_treatment_date": str(submission.treatment_date),
                    "bill_dates": {name: str(primary) for name, primary, _ in bills},
                },
            ))
            triggered.append("TREATMENT_DATE_MISMATCH")

        # Count on the claimed date — and, if it differs from the bills, on
        # each bill's date too, keeping the highest count.
        count_dates = [submission.treatment_date]
        if date_mismatch:
            count_dates += sorted({primary for _, primary, _ in bills})
        same_day_count, same_day_on = max(
            ((self._count_matching(history, d, same_day=True) + 1, d) for d in count_dates), key=lambda t: t[0]
        )
        monthly_count, monthly_on = max(
            ((self._count_matching(history, d, same_day=False) + 1, d) for d in count_dates), key=lambda t: t[0]
        )

        if same_day_count > thresholds.same_day_claims_limit:
            flags.append(FraudFlag(
                code="SAME_DAY_CLAIMS_LIMIT_EXCEEDED",
                message=(
                    f"{same_day_count} claim(s) for this member on {same_day_on} "
                    f"exceeds same_day_claims_limit ({thresholds.same_day_claims_limit})."
                    + (" (date taken from the bill)" if same_day_on != submission.treatment_date else "")
                ),
                evidence={"same_day_claim_count": same_day_count, "limit": thresholds.same_day_claims_limit,
                          "date": str(same_day_on)},
            ))
            triggered.append("SAME_DAY_CLAIMS_LIMIT_EXCEEDED")

        if monthly_count > thresholds.monthly_claims_limit:
            flags.append(FraudFlag(
                code="MONTHLY_CLAIMS_LIMIT_EXCEEDED",
                message=(
                    f"{monthly_count} claim(s) for this member in "
                    f"{monthly_on.strftime('%Y-%m')} exceeds monthly_claims_limit "
                    f"({thresholds.monthly_claims_limit})."
                    + (" (month taken from the bill)" if monthly_on != submission.treatment_date else "")
                ),
                evidence={"monthly_claim_count": monthly_count, "limit": thresholds.monthly_claims_limit,
                          "month": monthly_on.strftime('%Y-%m')},
            ))
            triggered.append("MONTHLY_CLAIMS_LIMIT_EXCEEDED")

        is_high_value = submission.claimed_amount >= thresholds.high_value_claim_threshold
        if is_high_value:
            flags.append(FraudFlag(
                code="HIGH_VALUE_CLAIM",
                message=(
                    f"Claimed amount {submission.claimed_amount} meets/exceeds "
                    f"high_value_claim_threshold ({thresholds.high_value_claim_threshold})."
                ),
                evidence={"claimed_amount": str(submission.claimed_amount)},
            ))
            triggered.append("HIGH_VALUE_CLAIM")

        auto_manual_review = submission.claimed_amount > thresholds.auto_manual_review_above
        if auto_manual_review:
            flags.append(FraudFlag(
                code="AUTO_MANUAL_REVIEW_THRESHOLD_EXCEEDED",
                message=(
                    f"Claimed amount {submission.claimed_amount} exceeds auto_manual_review_above "
                    f"({thresholds.auto_manual_review_above})."
                ),
                evidence={"claimed_amount": str(submission.claimed_amount)},
            ))
            triggered.append("AUTO_MANUAL_REVIEW_THRESHOLD_EXCEEDED")

        # Manual review is warranted for a same-day/monthly pattern
        # breach or crossing auto_manual_review_above — NOT merely for
        # is_high_value alone (high-value is a softer, MEDIUM-risk signal;
        # see _compute_risk_level).
        requires_manual_review = (
            same_day_count > thresholds.same_day_claims_limit
            or monthly_count > thresholds.monthly_claims_limit
            or auto_manual_review
            or date_mismatch
        )

        risk_level = self._compute_risk_level(requires_manual_review, is_high_value)

        return FraudAnalysisResult(
            risk_level=risk_level,
            flags=flags,
            deterministic_thresholds_triggered=triggered,
            same_day_claim_count=same_day_count,
            monthly_claim_count=monthly_count,
            is_high_value=is_high_value,
            requires_manual_review=requires_manual_review,
            ai_risk_score=None,
            confidence=1.0,
        )

    # ── Internal ─────────────────────────────────────────────────────────────

    async def _resolve_history(self, claim: Claim) -> List[ClaimHistoryItem]:
        """
        Two sources, one shape — same "fixture ground truth vs. real
        query" pattern DocumentInputAdapter established for Phase 2A
        (Decision 17): `submission.claims_history` (explicitly supplied,
        e.g. by the evaluation runner from test_cases.json — TC009's
        `claims_history` block) takes priority when present; otherwise the
        real persisted history is queried via ClaimRepository (the real
        API path). Never fabricates history — an empty result from either
        source just means "no prior claims found."
        """
        if claim.submission.claims_history:
            return claim.submission.claims_history
        if self._claim_repository is not None:
            return await self._claim_repository.list_by_member(
                claim.submission.member_id, exclude_claim_id=claim.claim_id
            )
        return []

    @staticmethod
    def _bill_dates(claim: Claim) -> List[Tuple[str, date, Set[date]]]:
        """(file name, the bill's date, every date that counts as matching) for
        each extracted bill that carries a date. Admission–discharge spans count
        as matching on any day within them."""
        if claim.extraction_result is None:
            return []
        names = {d.file_id: d.file_name for d in claim.submission.documents}
        out: List[Tuple[str, date, Set[date]]] = []
        for ex in claim.extraction_result.extractions:
            if ex.document_type not in _BILL_TYPES:
                continue
            payload = ex.extraction
            accepted: Set[date] = set()
            for field in ("bill_date", "date_on_document", "admission_date", "discharge_date"):
                value = getattr(payload, field, None)
                if isinstance(value, date):
                    accepted.add(value)
            if ex.document_date:
                accepted.add(ex.document_date)
            start, end = getattr(payload, "admission_date", None), getattr(payload, "discharge_date", None)
            if isinstance(start, date) and isinstance(end, date) and start <= end and (end - start).days <= 60:
                accepted.update(start + timedelta(days=i) for i in range((end - start).days + 1))
            if not accepted:
                continue
            primary = ex.document_date or min(accepted)
            out.append((names.get(ex.file_id, ex.file_id), primary, accepted))
        return out

    @staticmethod
    def _count_matching(history: List[ClaimHistoryItem], treatment_date: date, *, same_day: bool) -> int:
        if same_day:
            return sum(1 for h in history if h.date == treatment_date)
        return sum(1 for h in history if h.date.year == treatment_date.year and h.date.month == treatment_date.month)

    @staticmethod
    def _compute_risk_level(requires_manual_review: bool, is_high_value: bool) -> FraudRiskLevel:
        if requires_manual_review:
            return FraudRiskLevel.HIGH
        if is_high_value:
            return FraudRiskLevel.MEDIUM
        return FraudRiskLevel.LOW
