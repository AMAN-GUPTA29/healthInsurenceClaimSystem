"""
OfflineDemoProvider — the explicitly selected offline demo mode's stand-in
for a multimodal model. NOT an AI model, and labelled as such everywhere it
surfaces (provider name, model name, trace, UI banner).

It implements the existing AIProvider interface so the *unchanged* claims
pipeline (DocumentVerificationAgent, DocumentExtractionAgent,
ExplanationAgent) can run end to end without credentials:

- analyze_document(): reads the actual uploaded bytes. For a PDF with a
  text layer (such as the synthetic files produced by
  scripts/generate_kavach_demo_files.py) it parses labelled lines
  ("Patient:", "Date:", "Total Amount:" ...) into the same structured shape
  the real extraction prompts request. Images, scans and PDFs without
  readable text come back honestly as UNREADABLE — it never guesses.
- generate_structured()/generate_text(): raise AIProviderError. Agents that
  call these (ExplanationAgent) already fall back to their deterministic
  path on any provider error, exactly as they would in a live outage.

It is selected only when KAVACH_MODE=offline_demo, and only for Kavach;
the original /api/v1/claims endpoint keeps using AI_PROVIDER.
"""

from __future__ import annotations

import base64
import re
import zlib
from datetime import datetime
from typing import Any, Dict, List, Optional

from app.ai.providers.base import AIProvider
from app.ai.schemas.ai_schemas import (
    AIGenerateRequest,
    AIGenerateResponse,
    AIStructuredRequest,
    AIStructuredResponse,
    DocumentAnalysisRequest,
    DocumentAnalysisResponse,
    DocumentContent,
)
from app.domain.errors import AIProviderError

PROVIDER_NAME = "offline-demo"
MODEL_NAME = "deterministic-pdf-text-parser (not an AI model)"


def extract_pdf_text(content: bytes) -> str:
    """Text-show operators from every content stream, one string per line.
    Handles uncompressed and Flate-compressed streams; anything else yields ''."""
    lines: List[str] = []
    for match in re.finditer(rb"<<(.*?)>>\s*stream\r?\n(.*?)\r?\nendstream", content, re.S):
        header, data = match.group(1), match.group(2)
        if b"/FlateDecode" in header:
            try:
                data = zlib.decompress(data)
            except zlib.error:
                continue
        for tm in re.finditer(rb"\((?:\\.|[^\\)])*\)\s*Tj|\[(.*?)\]\s*TJ", data, re.S):
            raw = tm.group(0)
            pieces = re.findall(rb"\(((?:\\.|[^\\)])*)\)", raw)
            text = "".join(_unescape(p) for p in pieces).strip()
            if text:
                lines.append(text)
    return "\n".join(lines)


def _unescape(raw: bytes) -> str:
    out = re.sub(rb"\\([()\\])", rb"\1", raw)
    return out.decode("latin-1", errors="replace")


def _field(text: str, *labels: str) -> str:
    for label in labels:
        m = re.search(rf"^\s*{label}\s*[:\-]\s*(.+?)\s*$", text, re.I | re.M)
        if m:
            return m.group(1).strip()
    return ""


def _iso_date(raw: str) -> str:
    raw = raw.strip()
    for fmt in ("%d-%b-%Y", "%d %b %Y", "%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d %B %Y"):
        try:
            return datetime.strptime(raw, fmt).date().isoformat()
        except ValueError:
            continue
    return ""


def _money(raw: str) -> str:
    m = re.search(r"([\d,]+(?:\.\d{1,2})?)", raw or "")
    return m.group(1).replace(",", "") if m else ""


def classify(text: str) -> Dict[str, Any]:
    if not text.strip():
        return {"document_type": "UNKNOWN", "quality": "UNREADABLE", "patient_name": "", "confidence": 0.2,
                "reasoning": "No readable text layer (offline parser cannot read images or scans)."}
    upper = text.upper()
    if "PHARMACY" in upper and ("BILL" in upper or "INVOICE" in upper):
        doc_type = "PHARMACY_BILL"
    elif "LAB REPORT" in upper or "TEST REPORT" in upper:
        doc_type = "LAB_REPORT"
    elif "PRESCRIPTION" in upper:
        doc_type = "PRESCRIPTION"
    elif "BILL" in upper or "RECEIPT" in upper or "INVOICE" in upper:
        doc_type = "HOSPITAL_BILL"
    else:
        doc_type = "UNKNOWN"
    return {
        "document_type": doc_type,
        "quality": "GOOD",
        "patient_name": _patient(text),
        "confidence": 0.9 if doc_type != "UNKNOWN" else 0.4,
        "reasoning": "Offline demo text parser.",
    }


def _patient(text: str) -> str:
    name = _field(text, "Patient", "Patient Name")
    return re.split(r"\s{2,}|\s+Age\b", name)[0].strip() if name else ""


_LINE_ITEM = re.compile(r"^(.+?)\s+(\d+)\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s*$", re.M)


def _base(warnings: Optional[List[str]] = None) -> Dict[str, Any]:
    return {"confidence": 0.9, "warnings": warnings or ["Parsed offline from the PDF text layer."], "evidence": []}


def extract_prescription(text: str) -> Dict[str, Any]:
    doctor = _field(text, "Doctor")
    return {
        **_base(),
        "patient_name": _patient(text), "patient_age": re.sub(r"\D", "", _field(text, "Age")),
        "patient_gender": _field(text, "Gender"), "patient_date_of_birth": "",
        "prescription_date": _iso_date(_field(text, "Date")),
        "doctor_name": doctor, "doctor_registration_number": _field(text, "Reg. No", "Registration No"),
        "doctor_specialization": _field(text, "Qualification"), "doctor_hospital_or_clinic": _field(text, "Clinic"),
        "diagnosis": _field(text, "Diagnosis"), "treatment": "",
        "medications": [
            {"name": m.strip(), "strength": "", "dosage": "", "frequency": "", "duration": "", "route": "",
             "instructions": ""}
            for m in re.findall(r"^\s*\d+\.\s*(.+)$", text, re.M)
        ],
        "investigations": [], "signature_present": "YES" if "SIGNED" in text.upper() else "UNCLEAR",
        "stamp_present": "UNCLEAR",
    }


def extract_hospital_bill(text: str) -> Dict[str, Any]:
    items = [
        {"description": d.strip(), "quantity": q, "unit_price": r.replace(",", ""), "amount": a.replace(",", "")}
        for d, q, r, a in _LINE_ITEM.findall(text)
    ]
    return {
        **_base(),
        "patient_name": _patient(text), "hospital_name": _field(text, "Clinic", "Hospital"),
        "bill_number": _field(text, "Bill No"), "bill_date": _iso_date(_field(text, "Date")),
        "admission_date": "", "discharge_date": "", "doctor_name": _field(text, "Doctor"),
        "doctor_registration_number": "", "line_items": items,
        "subtotal": _money(_field(text, "Subtotal")), "discount": "", "tax": _money(_field(text, "GST")),
        "total": _money(_field(text, "Total Amount", "Total")), "currency": "INR",
    }


def extract_pharmacy_bill(text: str) -> Dict[str, Any]:
    items = [
        {"medicine_name": d.strip(), "batch_number": "", "expiry_date": "", "quantity": q,
         "mrp": r.replace(",", ""), "discount": "", "amount": a.replace(",", "")}
        for d, q, r, a in _LINE_ITEM.findall(text)
    ]
    return {
        **_base(),
        "patient_name": _patient(text), "pharmacy_name": _field(text, "Pharmacy"),
        "bill_number": _field(text, "Bill No"), "bill_date": _iso_date(_field(text, "Date")),
        "items": items, "subtotal": _money(_field(text, "Subtotal")), "tax": "",
        "total": _money(_field(text, "Net Amount", "Total Amount", "Total")),
    }


class OfflineDemoProvider(AIProvider):
    async def initialize(self) -> None:
        return None

    async def close(self) -> None:
        return None

    @property
    def provider_name(self) -> str:
        return PROVIDER_NAME

    @property
    def model_name(self) -> str:
        return MODEL_NAME

    @property
    def supports_native_pdf(self) -> bool:
        return True

    async def generate_text(self, request: AIGenerateRequest) -> AIGenerateResponse:
        raise AIProviderError("Offline demo mode has no language model.", provider=PROVIDER_NAME)

    async def generate_structured(self, request: AIStructuredRequest) -> AIStructuredResponse:
        raise AIProviderError("Offline demo mode has no language model.", provider=PROVIDER_NAME)

    async def analyze_document(self, request: DocumentAnalysisRequest) -> DocumentAnalysisResponse:
        doc = request.documents[0] if request.documents else None
        text = ""
        if isinstance(doc, DocumentContent):
            try:
                text = extract_pdf_text(base64.b64decode(doc.data))
            except Exception:  # noqa: BLE001 — unreadable is an honest answer
                text = ""
        props = (request.output_schema or {}).get("properties", {})
        if "document_type" in props and "quality" in props:
            data = classify(text)
        elif not text:
            raise AIProviderError("Offline parser found no readable text in this document.", provider=PROVIDER_NAME)
        elif "prescription_date" in props:
            data = extract_prescription(text)
        elif "pharmacy_name" in props:
            data = extract_pharmacy_bill(text)
        elif "bill_number" in props and "hospital_name" in props:
            data = extract_hospital_bill(text)
        else:
            raise AIProviderError("Offline parser cannot extract this document type.", provider=PROVIDER_NAME)
        return DocumentAnalysisResponse(
            structured_data=data, model=MODEL_NAME, provider=PROVIDER_NAME, file_ids=request.file_ids,
        )
