"""
inspect_documents and preview_claim.

Both reuse the claims engine's own components instead of re-implementing
them:
- DocumentVerificationAgent classifies each attachment from its real bytes
  (type, quality, patient name) exactly as stage 2 of the pipeline will.
- DocumentExtractionAgent reads amounts/dates from bills exactly as stage 4
  will.
- PolicyEngine + FinancialCalculationService produce the read-only preview
  estimate exactly as stages 5-6 will — in memory, with nothing persisted,
  so a preview can never create a claim.

Prompt-injection boundary: document *text* never leaves this module. The
conversation model only ever sees the structured, validated fields that
come back (type, quality, amount, date, whether the patient matches) —
never OCR text, never instructions printed on a document.
"""

from __future__ import annotations

import re
from datetime import date
from decimal import Decimal
from typing import Dict, List, Optional, Tuple

from app.agents.document_extraction_agent import DocumentExtractionAgent
from app.agents.document_verification_agent import DocumentVerificationAgent
from app.domain.extraction import (
    SUPPORTED_EXTRACTION_TYPES,
    ClaimExtractionResult,
    DentalReportExtraction,
    DocumentExtractionResult,
    HospitalBillExtraction,
    PharmacyBillExtraction,
)
from app.domain.models import (
    Claim,
    ClaimCategory,
    ClaimSubmission,
    DocumentMetadata,
    DocumentProcessingStatus,
    DocumentQuality,
    DocumentType,
    Member,
)
from app.domain.verification import DocumentClassification
from app.kavach.models import Conflict, DraftState, PolicyFact, PreviewView
from app.kavach.normalize import format_inr
from app.policy.policy_engine import PolicyEngine
from app.policy.policy_repository import PolicyRepository
from app.repositories.kavach_models import KavachAttachmentORM
from app.services.financial_calculation_service import FinancialCalculationService
from app.storage.document_storage import DocumentStorage

BILL_TYPES = {DocumentType.HOSPITAL_BILL, DocumentType.PHARMACY_BILL, DocumentType.DENTAL_REPORT}
_UNREADABLE = {DocumentQuality.UNREADABLE, DocumentQuality.PARTIAL}


def _name_key(name: Optional[str]) -> Optional[str]:
    if not name:
        return None
    cleaned = re.sub(r"\b(mr|mrs|ms|miss|dr|shri|smt|kumari)\.?\s+", "", name.strip().lower())
    return re.sub(r"\s+", " ", cleaned).strip() or None


def to_metadata(att: KavachAttachmentORM) -> DocumentMetadata:
    return DocumentMetadata(
        file_id=att.file_id,
        file_name=att.file_name,
        mime_type=att.mime_type,
        size_bytes=att.size_bytes,
        storage_reference=att.storage_reference,
        detected_type=DocumentType(att.detected_type) if att.detected_type else None,
        quality=DocumentQuality(att.quality) if att.quality else DocumentQuality.UNKNOWN,
        processing_status=(
            DocumentProcessingStatus.PROCESSED if att.detected_type else DocumentProcessingStatus.PENDING
        ),
    )


def document_amount(extraction: DocumentExtractionResult) -> Optional[Decimal]:
    payload = extraction.extraction
    if isinstance(payload, (HospitalBillExtraction, PharmacyBillExtraction)):
        if payload.total is not None:
            return payload.total
        if isinstance(payload, HospitalBillExtraction):
            amounts = [li.amount for li in payload.line_items if li.amount is not None]
        else:
            amounts = [it.amount for it in payload.items if it.amount is not None]
        return sum(amounts, Decimal(0)) if amounts else None
    if isinstance(payload, DentalReportExtraction):
        return payload.amount
    return None


class InspectionOutcome:
    """Per-attachment result of one inspection pass."""

    def __init__(self) -> None:
        self.updates: Dict[str, dict] = {}
        self.ai_failed: List[str] = []


class DocumentInspector:
    def __init__(
        self,
        *,
        ai_provider,
        policy_repository: PolicyRepository,
        storage: DocumentStorage,
    ) -> None:
        self._verifier = DocumentVerificationAgent(
            ai_provider=ai_provider, policy_repository=policy_repository, document_storage=storage
        )
        self._extractor = DocumentExtractionAgent(ai_provider=ai_provider, document_storage=storage)
        self._repo = policy_repository

    async def inspect(
        self,
        *,
        attachments: List[KavachAttachmentORM],
        category: Optional[ClaimCategory],
        member: Member,
    ) -> InspectionOutcome:
        """Classify + extract every attachment not yet checked. Attachments
        already classified reuse their stored result (no second model call)."""
        outcome = InspectionOutcome()
        for att in attachments:
            if att.status not in {"checking", "failed"}:
                continue
            meta = to_metadata(att)
            try:
                result = await self._verifier.run(
                    claim_category=category or ClaimCategory.CONSULTATION,
                    documents=[meta],
                    classifications={},
                )
                classification = result.classifications[0]
            except Exception as exc:  # noqa: BLE001 — surfaced honestly, never guessed
                outcome.ai_failed.append(att.file_id)
                outcome.updates[att.file_id] = {
                    "status": "failed",
                    "notes_json": [f"We couldn't check this file right now ({type(exc).__name__}). "
                                   "Your draft is saved — retry or replace the file."],
                }
                continue

            update = self._classification_update(classification, member)
            meta.detected_type = classification.document_type
            meta.quality = classification.quality
            if classification.document_type in SUPPORTED_EXTRACTION_TYPES and classification.quality not in _UNREADABLE:
                extraction = await self._extractor.run(documents=[meta])
                if extraction.extractions:
                    env = extraction.extractions[0]
                    update["extraction_json"] = env.model_dump(mode="json")
                    update["document_date"] = env.document_date
                    update["document_amount"] = document_amount(env)
                    if update.get("patient_matches_member") is None:
                        update["patient_matches_member"] = self._patient_match(env.patient.name, member)
                elif extraction.failures:
                    update.setdefault("notes_json", []).append(
                        "We could read the document type but not its details; the engine will retry at submission."
                    )
            outcome.updates[att.file_id] = update
        return outcome

    def _classification_update(self, c: DocumentClassification, member: Member) -> dict:
        notes: List[str] = []
        if c.quality in _UNREADABLE:
            status = "unreadable"
            notes.append("This file is hard to read. Please upload a clearer photo or the original PDF.")
        else:
            status = "ok"
        return {
            "status": status,
            "detected_type": c.document_type.value,
            "quality": c.quality.value,
            "patient_matches_member": self._patient_match(c.patient_name, member),
            "classification_json": c.model_dump(mode="json"),
            "notes_json": notes,
        }

    @staticmethod
    def _patient_match(name: Optional[str], member: Member) -> Optional[bool]:
        key = _name_key(name)
        if key is None:
            return None
        return key == _name_key(member.name)


# ── Evidence status, missing items and conflicts ────────────────────────────


def apply_category_rules(
    attachments: List[KavachAttachmentORM], category: Optional[ClaimCategory], repo: PolicyRepository
) -> None:
    """Mark checked documents the category doesn't accept as wrong_type (in
    memory — caller persists). Uses the policy's own document_requirements."""
    if category is None:
        return
    req = repo.get_document_requirements(category)
    allowed = set(req.required) | set(req.optional)
    for att in attachments:
        if att.status in {"ok", "wrong_type"} and att.detected_type:
            att.status = "ok" if DocumentType(att.detected_type) in allowed else "wrong_type"


def missing_documents(
    attachments: List[KavachAttachmentORM], category: Optional[ClaimCategory], repo: PolicyRepository
) -> List[DocumentType]:
    if category is None:
        return []
    received = {DocumentType(a.detected_type) for a in attachments if a.status == "ok" and a.detected_type}
    return [t for t in repo.get_document_requirements(category).required if t not in received]


def compute_conflicts(draft: DraftState, attachments: List[KavachAttachmentORM]) -> List[Conflict]:
    """Re-derived from scratch on every change, so a removed/replaced file
    takes its conflicts with it. A document's amount/date is authoritative:
    the only way to clear a conflict is to match the document, claim *less*
    than the bill (explicitly confirmed), or replace the document."""
    conflicts: List[Conflict] = []
    bills = [a for a in attachments if a.status == "ok" and a.detected_type
             and DocumentType(a.detected_type) in BILL_TYPES]

    bill_amounts = [a.document_amount for a in bills if a.document_amount is not None]
    if draft.claimed_amount is not None and bill_amounts:
        total = sum(bill_amounts, Decimal(0))
        confirmed_lower = draft.provenance.get("claimed_amount") == "user_confirmed_lower"
        if draft.claimed_amount != total and not (confirmed_lower and draft.claimed_amount < total):
            conflicts.append(Conflict(
                id="claimed_amount:bills",
                field="claimed_amount",
                user_value=str(draft.claimed_amount),
                document_value=str(total),
                file_id=bills[0].file_id if len(bills) == 1 else "multiple",
            ))

    if draft.treatment_date is not None:
        for a in bills:
            if a.document_date is not None and a.document_date != draft.treatment_date:
                conflicts.append(Conflict(
                    id=f"treatment_date:{a.file_id}",
                    field="treatment_date",
                    user_value=draft.treatment_date.isoformat(),
                    document_value=a.document_date.isoformat(),
                    file_id=a.file_id,
                ))

    for a in attachments:
        if a.status == "ok" and a.patient_matches_member is False:
            conflicts.append(Conflict(
                id=f"patient_name:{a.file_id}", field="patient_name", file_id=a.file_id,
                document_value=(a.classification_json or {}).get("patient_name"),
            ))
    return conflicts


# ── Preview (read-only) ──────────────────────────────────────────────────────


async def preview_claim(
    *,
    draft: DraftState,
    attachments: List[KavachAttachmentORM],
    member: Member,
    repo: PolicyRepository,
    ytd_claims_amount: Decimal,
    facts: List[PolicyFact],
) -> PreviewView:
    """Run PolicyEngine + FinancialCalculationService on an in-memory Claim.
    Nothing is saved; no claim id is persisted; no model is called."""
    if draft.claim_category is None or draft.claimed_amount is None or draft.treatment_date is None:
        return PreviewView(available=False, reason_unavailable="Category, amount and date are needed first.",
                           policy_conditions=facts)
    usable = [a for a in attachments if a.status == "ok"]
    extractions: List[DocumentExtractionResult] = []
    for a in usable:
        if a.extraction_json:
            try:
                extractions.append(DocumentExtractionResult.model_validate(a.extraction_json))
            except Exception:  # noqa: BLE001
                pass
    if not any(e.document_type in BILL_TYPES for e in extractions):
        return PreviewView(
            available=False,
            reason_unavailable="Estimate unavailable until processing: the bill's details haven't been read yet.",
            policy_conditions=facts,
        )
    try:
        submission = ClaimSubmission(
            member_id=member.member_id,
            policy_id=repo.policy_id,
            claim_category=draft.claim_category,
            treatment_date=draft.treatment_date,
            claimed_amount=draft.claimed_amount,
            hospital_name=draft.provider_name,
            documents=[to_metadata(a) for a in usable],
            ytd_claims_amount=ytd_claims_amount,
        )
        claim = Claim(submission=submission, member=member)
        claim.extraction_result = ClaimExtractionResult(extractions=extractions)
        policy = await PolicyEngine(policy_repository=repo).evaluate(claim)
        breakdown = FinancialCalculationService().calculate(claim, policy)
    except Exception as exc:  # noqa: BLE001
        return PreviewView(available=False, policy_conditions=facts,
                           reason_unavailable=f"Estimate unavailable until processing ({type(exc).__name__}).")

    failed = [f for f in policy.findings if f.status.value == "FAILED"]
    if failed:
        reasons = "; ".join(f.evidence for f in failed[:3])
        return PreviewView(
            available=False,
            policy_conditions=facts,
            reason_unavailable=f"Estimate unavailable: the policy checks flagged an issue the engine will "
            f"weigh when it decides — {reasons}",
        )
    steps = []
    if breakdown.network_discount_amount:
        steps.append(f"Network discount {breakdown.network_discount_percent:g}%: −{format_inr(breakdown.network_discount_amount)}")
    if breakdown.annual_limit_applied:
        steps.append("Capped at your remaining annual OPD limit")
    if breakdown.copay_amount:
        steps.append(f"Co-pay {breakdown.copay_percent:g}%: −{format_inr(breakdown.copay_amount)}")
    if breakdown.eligible_amount != breakdown.claimed_amount:
        steps.insert(0, f"Eligible amount from your documents: {format_inr(breakdown.eligible_amount)}")
    return PreviewView(
        available=True,
        estimate=str(breakdown.payable_amount),
        estimate_display=format_inr(breakdown.payable_amount),
        steps=steps,
        policy_conditions=facts,
    )


def describe_conflict(c: Conflict) -> str:
    if c.field == "claimed_amount":
        return (f"You said {format_inr(Decimal(c.user_value))} but your bill shows "
                f"{format_inr(Decimal(c.document_value))}.")
    if c.field == "treatment_date":
        u, d = date.fromisoformat(c.user_value), date.fromisoformat(c.document_value)
        return f"You said {u:%d %b %Y} but the bill is dated {d:%d %b %Y}."
    return "The patient name on this document doesn't match the member on this policy."


def attachment_amount_date(att: KavachAttachmentORM) -> Tuple[Optional[Decimal], Optional[date]]:
    return att.document_amount, att.document_date
