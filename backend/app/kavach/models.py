"""
Typed state and API contracts for Kavach.

Structured state (the draft) is deliberately independent of chat text: the
server is the only writer of `SessionState`, and every change goes through
`ConversationService`/`ToolDispatcher`, never through free text. Amounts are
`Decimal` internally and decimal *strings* on the wire.
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

from app.domain.models import ClaimCategory, DocumentQuality, DocumentType

Language = Literal["en", "hi", "hinglish"]
EditableField = Literal["claim_category", "claimed_amount", "treatment_date", "provider_name"]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


# ── Persisted session state ─────────────────────────────────────────────────


class Conflict(_Strict):
    """A disagreement between what the member said and what a document shows."""

    id: str
    field: Literal["claimed_amount", "treatment_date", "patient_name"]
    user_value: Optional[str] = None
    document_value: Optional[str] = None
    file_id: str
    status: Literal["open", "resolved"] = "open"
    resolution: Optional[str] = None


class DraftState(_Strict):
    claim_category: Optional[ClaimCategory] = None
    claimed_amount: Optional[Decimal] = None
    treatment_date: Optional[date] = None
    provider_name: Optional[str] = None
    # Where each value came from: "user", "user_edit", "document:<file_id>".
    provenance: dict[str, str] = Field(default_factory=dict)
    date_expression: Optional[str] = None
    conflicts: List[Conflict] = Field(default_factory=list)

    def open_conflicts(self) -> List[Conflict]:
        return [c for c in self.conflicts if c.status == "open"]


class PendingQuestion(_Strict):
    kind: Literal["confirm_date", "choose_amount"]
    field: EditableField
    options: List[str] = Field(default_factory=list)  # ISO dates / decimal strings
    expression: Optional[str] = None


class QueuedDraft(_Strict):
    """A second expense mentioned in the same breath — kept separate, offered
    after the current claim, never silently added to it."""

    claim_category: ClaimCategory
    claimed_amount: Optional[Decimal] = None


class ReviewState(_Strict):
    status: Literal["none", "issued", "used"] = "none"
    reviewed_version: Optional[int] = None
    token_hash: Optional[str] = None
    expires_at: Optional[datetime] = None


class PolicyFact(_Strict):
    """A verified fact read from the policy repository — shown in the UI
    separately from generated prose, always with its source field."""

    label: str
    value: str
    source: str


class DeductionView(_Strict):
    label: str
    amount: str


class SubmissionView(_Strict):
    submission_id: str
    status: Literal["processing", "completed", "failed"]
    claim_id: Optional[str] = None
    engine_status: Optional[str] = None
    decision: Optional[str] = None
    claimed_amount: Optional[str] = None
    approved_amount: Optional[str] = None
    deductions: List[DeductionView] = Field(default_factory=list)
    reasons: List[str] = Field(default_factory=list)
    member_message: Optional[str] = None
    next_action: Optional[str] = None
    manual_review: bool = False
    stopped_reason: Optional[str] = None
    detail_path: Optional[str] = None
    notice: str = (
        "Processed by the local demo claims engine only. This is not a claim filed with a real "
        "insurer, and no money will move."
    )


class SessionState(_Strict):
    draft: DraftState = Field(default_factory=DraftState)
    draft_version: int = 1
    language: Language = "en"
    language_locked: bool = False
    active_topic: Literal["draft", "policy", "status", "none"] = "none"
    pending: Optional[PendingQuestion] = None
    queued_drafts: List[QueuedDraft] = Field(default_factory=list)
    review: ReviewState = Field(default_factory=ReviewState)
    review_requested: bool = False
    submission: Optional[SubmissionView] = None
    last_facts: List[PolicyFact] = Field(default_factory=list)
    previous_submissions: List[str] = Field(default_factory=list)  # claim_ids, this owner only


# ── API views ────────────────────────────────────────────────────────────────


class MessageView(BaseModel):
    id: str
    role: Literal["user", "assistant"]
    text: str
    language: Optional[Language] = None
    kind: Literal["normal", "error", "notice", "result"] = "normal"
    facts: List[PolicyFact] = Field(default_factory=list)
    client_message_id: Optional[str] = None
    created_at: datetime


class DraftView(BaseModel):
    claim_category: Optional[ClaimCategory] = None
    claimed_amount: Optional[str] = None
    claimed_amount_display: Optional[str] = None
    treatment_date: Optional[date] = None
    treatment_date_display: Optional[str] = None
    date_expression: Optional[str] = None
    provider_name: Optional[str] = None
    provenance: dict[str, str] = Field(default_factory=dict)


class MissingItem(BaseModel):
    code: str
    label: str
    detail: Optional[str] = None


class AttachmentView(BaseModel):
    file_id: str
    file_name: str
    mime_type: str
    size_bytes: int
    status: Literal["checking", "ok", "unreadable", "wrong_type", "duplicate", "failed", "unsupported"]
    detected_type: Optional[DocumentType] = None
    quality: Optional[DocumentQuality] = None
    patient_matches_member: Optional[bool] = None
    document_amount: Optional[str] = None
    document_date: Optional[date] = None
    notes: List[str] = Field(default_factory=list)


class PreviewView(BaseModel):
    available: bool
    estimate: Optional[str] = None
    estimate_display: Optional[str] = None
    steps: List[str] = Field(default_factory=list)
    reason_unavailable: Optional[str] = None
    policy_conditions: List[PolicyFact] = Field(default_factory=list)
    label: str = "Estimate only — the claims engine decides the final amount when it processes the claim."


class ReviewView(BaseModel):
    draft_version: int
    draft: DraftView
    documents: List[AttachmentView]
    preview: PreviewView
    confirmation_token: Optional[str] = None
    expires_at: Optional[datetime] = None


class QueuedDraftView(BaseModel):
    claim_category: ClaimCategory
    claimed_amount: Optional[str] = None


class MemberView(BaseModel):
    member_id: str
    name: str
    policy_id: str
    policy_name: str
    insurer: str
    synthetic: bool = True


class KavachSessionView(BaseModel):
    session_id: str
    mode: Literal["live", "offline_demo"]
    mode_label: str
    assistant_available: bool
    assistant_unavailable_reason: Optional[str] = None
    language: Language
    member: MemberView
    messages: List[MessageView]
    draft: DraftView
    draft_version: int
    missing: List[MissingItem]
    documents: List[AttachmentView]
    pending_question: Optional[PendingQuestion] = None
    ready_for_review: bool
    review_requested: bool = False
    submission: Optional[SubmissionView] = None
    queued_drafts: List[QueuedDraftView] = Field(default_factory=list)
    verified_facts: List[PolicyFact] = Field(default_factory=list)
    supported_actions: List[str]
    notices: List[str] = Field(default_factory=list)


class KavachStatusView(BaseModel):
    mode: Literal["live", "offline_demo"]
    mode_label: str
    assistant_available: bool
    reason: Optional[str] = None
    provider: Optional[str] = None
    policy_id: str
    synthetic_demo: bool = True
    processing_notice: str


class CatalogDocument(BaseModel):
    type: DocumentType
    label: str


class CatalogCategory(BaseModel):
    """One claim category exactly as the active policy defines it."""

    category: ClaimCategory
    label: str
    covered: bool
    required_documents: List[CatalogDocument]
    optional_documents: List[CatalogDocument]
    sub_limit: Optional[str] = None
    copay_percent: float = 0.0
    start_message: str  # what a "start this claim" button sends, in the requested language
    source: str


class KavachCatalogView(BaseModel):
    """Everything the UI shows about categories and documents, read from the
    policy at request time — the frontend hardcodes none of it."""

    policy_id: str
    policy_name: str
    language: Language
    categories: List[CatalogCategory]
    document_labels: dict[str, str]


# ── API requests ─────────────────────────────────────────────────────────────


class CreateSessionRequest(_Strict):
    new: bool = False
    language: Optional[Language] = None


class MessageRequest(_Strict):
    client_message_id: str = Field(min_length=8, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
    text: str = Field(min_length=1, max_length=5000)
    language: Optional[Language] = None


class PreferencesRequest(_Strict):
    language: Language


class DraftEditRequest(_Strict):
    draft_version: int
    claim_category: Optional[ClaimCategory] = None
    claimed_amount: Optional[str] = Field(default=None, max_length=32)
    treatment_date: Optional[date] = None
    provider_name: Optional[str] = Field(default=None, max_length=120)


class ReviewRequest(_Strict):
    draft_version: int


class ConfirmRequest(_Strict):
    draft_version: int
    confirmation_token: str = Field(min_length=16, max_length=128)
    idempotency_key: str = Field(min_length=8, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
