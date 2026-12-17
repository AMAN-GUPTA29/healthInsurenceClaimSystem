"""
get_policy_details / check_coverage / get_required_documents.

Read-only views over PolicyRepository — the same repository the claims
engine evaluates with, so a fact Kavach states is the fact the engine will
apply. Every fact carries `source`: the policy_id plus the exact JSON field
path it was read from. There are no policy PDFs or page numbers in this
system, so none are ever cited. Unknown topics return an explicit
"can't verify" result rather than a guess.
"""

from __future__ import annotations

from typing import Dict, List, Optional

from app.domain.models import ClaimCategory, DocumentType
from app.kavach.models import PolicyFact
from app.kavach.normalize import format_inr
from app.policy.policy_repository import PolicyRepository

POLICY_TOPICS = (
    "coverage",
    "limits",
    "waiting_periods",
    "exclusions",
    "network_hospitals",
    "submission_rules",
    "documents",
    "pre_authorization",
)

DOC_LABELS: Dict[DocumentType, str] = {
    DocumentType.PRESCRIPTION: "Doctor's prescription",
    DocumentType.HOSPITAL_BILL: "Hospital / clinic bill",
    DocumentType.LAB_REPORT: "Lab report",
    DocumentType.DIAGNOSTIC_REPORT: "Diagnostic report",
    DocumentType.PHARMACY_BILL: "Pharmacy bill",
    DocumentType.DISCHARGE_SUMMARY: "Discharge summary",
    DocumentType.DENTAL_REPORT: "Dental report",
    DocumentType.PRE_AUTH_LETTER: "Pre-authorisation letter",
    DocumentType.UNKNOWN: "Unrecognised document",
}

CATEGORY_LABELS: Dict[ClaimCategory, str] = {
    ClaimCategory.CONSULTATION: "Doctor consultation",
    ClaimCategory.DIAGNOSTIC: "Diagnostic tests",
    ClaimCategory.PHARMACY: "Pharmacy / medicines",
    ClaimCategory.DENTAL: "Dental",
    ClaimCategory.VISION: "Vision / eye care",
    ClaimCategory.ALTERNATIVE_MEDICINE: "Alternative medicine (AYUSH)",
}


def _yes(value: bool) -> str:
    return "Yes" if value else "No"


class PolicyFacts:
    def __init__(self, repo: PolicyRepository) -> None:
        self._repo = repo

    @property
    def policy_id(self) -> str:
        return self._repo.policy_id

    def _src(self, path: str) -> str:
        return f"{self._repo.policy_id} · {path}"

    # ── Documents ────────────────────────────────────────────────────────────

    def required_documents(self, category: ClaimCategory) -> tuple[List[DocumentType], List[DocumentType]]:
        req = self._repo.get_document_requirements(category)
        return list(req.required), list(req.optional)

    def document_facts(self, category: ClaimCategory) -> List[PolicyFact]:
        required, optional = self.required_documents(category)
        facts = [
            PolicyFact(
                label=f"Required for {CATEGORY_LABELS[category].lower()}",
                value=", ".join(DOC_LABELS[t] for t in required) or "None listed",
                source=self._src(f"document_requirements.{category.value}.required"),
            )
        ]
        if optional:
            facts.append(
                PolicyFact(
                    label="Optional",
                    value=", ".join(DOC_LABELS[t] for t in optional),
                    source=self._src(f"document_requirements.{category.value}.optional"),
                )
            )
        return facts

    # ── Coverage ─────────────────────────────────────────────────────────────

    def coverage(self, category: ClaimCategory) -> tuple[bool, List[PolicyFact]]:
        key = category.value.lower()
        base = f"opd_categories.{key}"
        if not self._repo.has_category(category):
            return False, [
                PolicyFact(label=CATEGORY_LABELS[category], value="Not part of this policy", source=self._src(base))
            ]
        terms = self._repo.get_category_terms(category)
        facts: List[PolicyFact] = [
            PolicyFact(label=f"{CATEGORY_LABELS[category]} covered", value=_yes(terms.covered),
                       source=self._src(f"{base}.covered")),
        ]
        if terms.sub_limit is not None:
            facts.append(PolicyFact(label="Yearly sub-limit", value=format_inr(terms.sub_limit),
                                    source=self._src(f"{base}.sub_limit")))
        facts.append(PolicyFact(label="Co-pay", value=f"{terms.copay_percent:g}%", source=self._src(f"{base}.copay_percent")))
        if terms.network_discount_percent:
            facts.append(PolicyFact(label="Network hospital discount", value=f"{terms.network_discount_percent:g}%",
                                    source=self._src(f"{base}.network_discount_percent")))
        if terms.branded_drug_copay_percent is not None:
            facts.append(PolicyFact(label="Branded-drug co-pay", value=f"{terms.branded_drug_copay_percent:g}%",
                                    source=self._src(f"{base}.branded_drug_copay_percent")))
        facts.append(PolicyFact(label="Prescription needed", value=_yes(terms.requires_prescription),
                                source=self._src(f"{base}.requires_prescription")))
        if terms.covered_procedures:
            facts.append(PolicyFact(label="Covered procedures", value=", ".join(terms.covered_procedures),
                                    source=self._src(f"{base}.covered_procedures")))
        if terms.excluded_procedures:
            facts.append(PolicyFact(label="Not covered", value=", ".join(terms.excluded_procedures),
                                    source=self._src(f"{base}.excluded_procedures")))
        if terms.covered_items:
            facts.append(PolicyFact(label="Covered items", value=", ".join(terms.covered_items),
                                    source=self._src(f"{base}.covered_items")))
        if terms.excluded_items:
            facts.append(PolicyFact(label="Not covered", value=", ".join(terms.excluded_items),
                                    source=self._src(f"{base}.excluded_items")))
        if terms.covered_systems:
            facts.append(PolicyFact(label="Covered systems", value=", ".join(terms.covered_systems),
                                    source=self._src(f"{base}.covered_systems")))
        if terms.max_sessions_per_year is not None:
            facts.append(PolicyFact(label="Max sessions / year", value=str(terms.max_sessions_per_year),
                                    source=self._src(f"{base}.max_sessions_per_year")))
        if terms.high_value_tests_requiring_pre_auth:
            facts.append(PolicyFact(
                label="Pre-authorisation needed for",
                value=", ".join(terms.high_value_tests_requiring_pre_auth)
                + (f" (above {format_inr(terms.pre_auth_threshold)})" if terms.pre_auth_threshold else ""),
                source=self._src(f"{base}.high_value_tests_requiring_pre_auth"),
            ))
        facts.append(PolicyFact(label="Per-claim limit", value=format_inr(self._repo.per_claim_limit),
                                source=self._src("coverage.per_claim_limit")))
        return terms.covered, facts

    # ── Other topics ─────────────────────────────────────────────────────────

    def topic(self, topic: str, category: Optional[ClaimCategory] = None) -> Optional[List[PolicyFact]]:
        """Facts for a named topic, or None if this policy has nothing
        verifiable for it (caller must then say "I can't verify that")."""
        if topic == "coverage" and category is not None:
            return self.coverage(category)[1]
        if topic == "documents" and category is not None:
            return self.document_facts(category)
        if topic == "limits":
            return [
                PolicyFact(label="Per-claim limit", value=format_inr(self._repo.per_claim_limit),
                           source=self._src("coverage.per_claim_limit")),
                PolicyFact(label="Annual OPD limit", value=format_inr(self._repo.annual_opd_limit),
                           source=self._src("coverage.annual_opd_limit")),
                PolicyFact(label="Minimum claim amount", value=format_inr(self._repo.minimum_claim_amount),
                           source=self._src("submission_rules.minimum_claim_amount")),
            ]
        if topic == "submission_rules":
            return [
                PolicyFact(label="Submit within", value=f"{self._repo.submission_deadline_days} days of treatment",
                           source=self._src("submission_rules.deadline_days_from_treatment")),
                PolicyFact(label="Minimum claim amount", value=format_inr(self._repo.minimum_claim_amount),
                           source=self._src("submission_rules.minimum_claim_amount")),
            ]
        if topic == "waiting_periods":
            wp = self._repo.waiting_periods
            facts = [
                PolicyFact(label="Initial waiting period", value=f"{wp.initial_waiting_period_days} days",
                           source=self._src("waiting_periods.initial_waiting_period_days")),
                PolicyFact(label="Pre-existing conditions", value=f"{wp.pre_existing_conditions_days} days",
                           source=self._src("waiting_periods.pre_existing_conditions_days")),
            ]
            for condition, days in wp.specific_conditions.items():
                facts.append(PolicyFact(label=condition.replace("_", " ").capitalize(), value=f"{days} days",
                                        source=self._src(f"waiting_periods.specific_conditions.{condition}")))
            return facts
        if topic == "exclusions":
            ex = self._repo.exclusions
            return [
                PolicyFact(label="Not covered", value="; ".join(ex.conditions), source=self._src("exclusions.conditions")),
            ]
        if topic == "network_hospitals":
            return [
                PolicyFact(label="Network hospitals", value=", ".join(self._repo.network_hospitals),
                           source=self._src("network_hospitals")),
            ]
        if topic == "pre_authorization":
            pa = self._repo.pre_authorization
            return [
                PolicyFact(label="Pre-authorisation required for", value="; ".join(pa.required_for),
                           source=self._src("pre_authorization.required_for")),
                PolicyFact(label="Pre-authorisation valid for", value=f"{pa.validity_days} days",
                           source=self._src("pre_authorization.validity_days")),
            ]
        return None
