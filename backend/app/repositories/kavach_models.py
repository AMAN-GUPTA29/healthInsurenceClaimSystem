"""
SQLAlchemy ORM models for Kavach conversation persistence.

Additive only: these are new tables, created by the same idempotent
`Base.metadata.create_all` call in init_database() that creates the claim
and trace tables. Nothing here alters, drops or recreates an existing table,
so an existing claims.db (or PostgreSQL database) simply gains them.

Uniqueness constraints carry the concurrency guarantees the API relies on:
- one user message per (session, client_message_id)  -> retries deduplicate
- one submission per (session, draft_version)        -> at most one claim per reviewed draft
- one submission per idempotency_key                 -> double-clicks/retries reconcile
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any, Dict, List, Optional

from sqlalchemy import JSON, Boolean, Date, DateTime, Integer, Numeric, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.repositories.database import Base


class KavachSessionORM(Base):
    __tablename__ = "kavach_sessions"

    session_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    owner_hash: Mapped[str] = mapped_column(String(64), index=True)
    member_id: Mapped[str] = mapped_column(String(32))
    policy_id: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(16), default="active")
    state_json: Mapped[Dict[str, Any]] = mapped_column(JSON)
    row_version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class KavachMessageORM(Base):
    __tablename__ = "kavach_messages"
    __table_args__ = (UniqueConstraint("session_id", "role", "client_message_id", name="uq_kavach_msg_client"),)

    # Integer key gives a strict insertion order even when two messages
    # share a timestamp; message_id is the opaque id exposed to clients.
    seq: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    message_id: Mapped[str] = mapped_column(String(40), unique=True)
    session_id: Mapped[str] = mapped_column(String(40), index=True)
    role: Mapped[str] = mapped_column(String(16))
    text: Mapped[str] = mapped_column(Text)
    language: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    kind: Mapped[str] = mapped_column(String(16), default="normal")
    facts_json: Mapped[Optional[List[Dict[str, Any]]]] = mapped_column(JSON, nullable=True)
    # For a user message: the client's stable id. For the assistant reply:
    # the same id, so a retried send finds the reply that already exists.
    client_message_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class KavachDraftVersionORM(Base):
    """Append-only snapshot of the draft at each version (audit + recovery)."""

    __tablename__ = "kavach_draft_versions"
    __table_args__ = (UniqueConstraint("session_id", "version", name="uq_kavach_draft_version"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    session_id: Mapped[str] = mapped_column(String(40), index=True)
    version: Mapped[int] = mapped_column(Integer)
    draft_json: Mapped[Dict[str, Any]] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class KavachAttachmentORM(Base):
    """Metadata for a draft attachment. The bytes live in private storage
    under an opaque key; the original file name is kept only as a
    sanitised display label."""

    __tablename__ = "kavach_attachments"

    file_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    session_id: Mapped[str] = mapped_column(String(40), index=True)
    file_name: Mapped[str] = mapped_column(String(120))
    mime_type: Mapped[str] = mapped_column(String(64))
    size_bytes: Mapped[int] = mapped_column(Integer)
    sha256: Mapped[str] = mapped_column(String(64), index=True)
    storage_reference: Mapped[str] = mapped_column(String(255))
    status: Mapped[str] = mapped_column(String(16), default="checking")
    detected_type: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    quality: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    patient_matches_member: Mapped[Optional[bool]] = mapped_column(Boolean, nullable=True)
    document_amount: Mapped[Optional[Decimal]] = mapped_column(Numeric(12, 2, asdecimal=True), nullable=True)
    document_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    classification_json: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSON, nullable=True)
    extraction_json: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSON, nullable=True)
    notes_json: Mapped[Optional[List[str]]] = mapped_column(JSON, nullable=True)
    removed: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class KavachSubmissionORM(Base):
    __tablename__ = "kavach_submissions"
    __table_args__ = (
        UniqueConstraint("session_id", "draft_version", name="uq_kavach_submission_version"),
        UniqueConstraint("idempotency_key", name="uq_kavach_submission_idem"),
    )

    submission_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    session_id: Mapped[str] = mapped_column(String(40), index=True)
    owner_hash: Mapped[str] = mapped_column(String(64), index=True)
    draft_version: Mapped[int] = mapped_column(Integer)
    idempotency_key: Mapped[str] = mapped_column(String(64))
    claim_id: Mapped[str] = mapped_column(String(32))
    status: Mapped[str] = mapped_column(String(16), default="processing")
    result_json: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSON, nullable=True)
    error: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
