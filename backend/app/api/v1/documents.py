"""
Document pre-read endpoint.

POST /api/v1/documents/extract — reads the treatment date and amount from
uploaded documents BEFORE a claim is submitted. Used by the conversational
assistant only when the member hasn't given the date and/or amount.

Read-only by design:
- Files are validated exactly like a claim upload (type, size, real file
  signature) and held in memory for this request only — nothing is written
  to disk or to the database, and no claim is created.
- It reuses the pipeline's own DocumentVerificationAgent (type, quality,
  patient name) and DocumentExtractionAgent (dates, totals), so it reads a
  document the same way stage 2 and stage 4 will when the claim is filed.

The suggested date/amount are only suggestions for the member's form; the
real claim still goes through POST /api/v1/claims and the full pipeline.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Dict, List, Optional

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app.agents.document_extraction_agent import DocumentExtractionAgent
from app.agents.document_verification_agent import DocumentVerificationAgent
from app.api.deps import AIProviderDep, PolicyRepositoryDep, SettingsDep
from app.domain.errors import AIProviderError, ExtractionError
from app.domain.extraction import (
    SUPPORTED_EXTRACTION_TYPES,
    DentalReportExtraction,
    DischargeSummaryExtraction,
    DocumentExtractionResult,
    HospitalBillExtraction,
    PharmacyBillExtraction,
)
from app.domain.models import ClaimCategory, DocumentMetadata, DocumentQuality, DocumentType
from app.storage.document_storage import DocumentStorage, validate_upload

router = APIRouter()

MAX_FILES = 10
_UNREADABLE = {DocumentQuality.UNREADABLE, DocumentQuality.PARTIAL}
_BILL_TYPES = {
    DocumentType.HOSPITAL_BILL,
    DocumentType.PHARMACY_BILL,
    DocumentType.DENTAL_REPORT,
    DocumentType.DISCHARGE_SUMMARY,
}


class _RequestScopedStorage(DocumentStorage):
    """Holds this request's bytes in memory so the existing agents can read
    them by reference. Dropped when the request ends — nothing persists."""

    def __init__(self) -> None:
        self._files: Dict[str, bytes] = {}

    async def save(self, *, claim_id: str, filename: str, content: bytes) -> str:
        ref = f"mem-{len(self._files) + 1}"
        self._files[ref] = content
        return ref

    async def read(self, storage_reference: str) -> bytes:
        if storage_reference not in self._files:
            raise FileNotFoundError(storage_reference)
        return self._files[storage_reference]


class ExtractedDocument(BaseModel):
    file_name: str
    document_type: DocumentType
    quality: DocumentQuality
    readable: bool
    patient_name: Optional[str] = None
    document_date: Optional[date] = None
    amount: Optional[Decimal] = None
    details_read: bool = False


class DocumentExtractResponse(BaseModel):
    documents: List[ExtractedDocument]
    unreadable_files: List[str]
    treatment_date: Optional[date] = None
    treatment_date_source: Optional[str] = None
    claimed_amount: Optional[Decimal] = None
    claimed_amount_sources: List[str] = []


def _bill_amount(extraction: DocumentExtractionResult) -> Optional[Decimal]:
    payload = extraction.extraction
    if isinstance(payload, (HospitalBillExtraction, PharmacyBillExtraction)):
        if payload.total is not None:
            return payload.total
        items = payload.line_items if isinstance(payload, HospitalBillExtraction) else payload.items
        amounts = [i.amount for i in items if i.amount is not None]
        return sum(amounts, Decimal("0")) if amounts else None
    if isinstance(payload, DentalReportExtraction):
        return payload.amount
    if isinstance(payload, DischargeSummaryExtraction):
        return payload.total_amount
    return None


@router.post(
    "/documents/extract",
    response_model=DocumentExtractResponse,
    summary="Read Date and Amount from Documents",
    description=(
        "Reads document type, readability, treatment date and amount from uploaded documents "
        "without creating a claim or storing anything. Used to pre-fill a claim."
    ),
    tags=["Documents"],
)
async def extract_documents(
    ai_provider: AIProviderDep,
    policy_repository: PolicyRepositoryDep,
    settings: SettingsDep,
    documents: List[UploadFile] = File(...),
    claim_category: Optional[str] = Form(None),
):
    if len(documents) > MAX_FILES:
        raise HTTPException(status_code=422, detail=f"Upload at most {MAX_FILES} documents at a time.")
    try:
        category = ClaimCategory(claim_category) if claim_category else ClaimCategory.CONSULTATION
    except ValueError:
        raise HTTPException(status_code=422, detail=f"Invalid claim_category: '{claim_category}'.")

    storage = _RequestScopedStorage()
    metadata: List[DocumentMetadata] = []
    for index, upload in enumerate(documents, start=1):
        content = await upload.read(settings.max_upload_bytes + 1)
        name = upload.filename or f"document-{index}"
        # Same checks as a real claim upload; raises a structured 422 on a bad file.
        media_type = validate_upload(
            filename=name, content_type=upload.content_type, content=content,
            max_bytes=settings.max_upload_bytes,
        )
        ref = await storage.save(claim_id="extract", filename=name, content=content)
        metadata.append(DocumentMetadata(
            file_id=f"doc{index}", file_name=name, mime_type=media_type.value,
            size_bytes=len(content), storage_reference=ref,
        ))

    verifier = DocumentVerificationAgent(
        ai_provider=ai_provider, policy_repository=policy_repository, document_storage=storage
    )
    try:
        verification = await verifier.run(claim_category=category, documents=metadata, classifications={})
    except (AIProviderError, ExtractionError) as exc:
        return JSONResponse(
            status_code=502,
            content={"error": "DOCUMENT_READ_FAILED",
                     "message": "We couldn't read your documents right now. Please try again.",
                     "detail": exc.message if hasattr(exc, "message") else str(exc)},
        )

    by_id = {c.file_id: c for c in verification.classifications}
    readable_supported: List[DocumentMetadata] = []
    for meta in metadata:
        c = by_id[meta.file_id]
        meta.detected_type = c.document_type
        meta.quality = c.quality
        if c.quality not in _UNREADABLE and c.document_type in SUPPORTED_EXTRACTION_TYPES:
            readable_supported.append(meta)

    # Never raises: one document failing to extract is recorded, not fatal.
    extraction = await DocumentExtractionAgent(ai_provider=ai_provider, document_storage=storage).run(
        documents=readable_supported
    )
    extracted = {e.file_id: e for e in extraction.extractions}

    results: List[ExtractedDocument] = []
    for meta in metadata:
        c = by_id[meta.file_id]
        e = extracted.get(meta.file_id)
        results.append(ExtractedDocument(
            file_name=meta.file_name,
            document_type=c.document_type,
            quality=c.quality,
            readable=c.quality not in _UNREADABLE,
            patient_name=c.patient_name,
            document_date=e.document_date if e else None,
            amount=_bill_amount(e) if e else None,
            details_read=e is not None,
        ))

    # Date: a bill's date first (it is when the money was paid), then any other
    # readable document's date. Amount: total across readable bills.
    dated_bills = [r for r in results if r.document_type in _BILL_TYPES and r.document_date]
    dated_other = [r for r in results if r.document_type not in _BILL_TYPES and r.document_date]
    date_from = (dated_bills or dated_other or [None])[0]
    billed = [r for r in results if r.document_type in _BILL_TYPES and r.amount is not None]

    return DocumentExtractResponse(
        documents=results,
        unreadable_files=[r.file_name for r in results if not r.readable],
        treatment_date=date_from.document_date if date_from else None,
        treatment_date_source=date_from.file_name if date_from else None,
        claimed_amount=sum((r.amount for r in billed), Decimal("0")) if billed else None,
        claimed_amount_sources=[r.file_name for r in billed],
    )
