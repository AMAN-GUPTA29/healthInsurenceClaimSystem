"""
KavachRepository — persistence for Kavach sessions, messages, draft
versions, attachments and submissions.

Every read is scoped by (session_id, owner_hash): a session that exists but
belongs to someone else is indistinguishable from one that doesn't exist.
Each method opens and closes its own short transaction (same pattern as
ClaimRepository), so no transaction is ever held open across a model call
or the claims pipeline.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple
from uuid import uuid4

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError

from app.repositories.database import get_session
from app.repositories.kavach_models import (
    KavachAttachmentORM,
    KavachDraftVersionORM,
    KavachMessageORM,
    KavachSessionORM,
    KavachSubmissionORM,
)


def aware(dt: Optional[datetime]) -> Optional[datetime]:
    """SQLite drops tzinfo on read; everything Kavach stores is UTC."""
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid4().hex}"


class KavachRepository:
    # ── Sessions ─────────────────────────────────────────────────────────────

    async def create_session(
        self,
        *,
        owner_hash: str,
        member_id: str,
        policy_id: str,
        state: Dict[str, Any],
        now: datetime,
        expires_at: datetime,
    ) -> KavachSessionORM:
        row = KavachSessionORM(
            session_id=new_id("ks"),
            owner_hash=owner_hash,
            member_id=member_id,
            policy_id=policy_id,
            status="active",
            state_json=state,
            row_version=1,
            created_at=now,
            updated_at=now,
            expires_at=expires_at,
        )
        async with get_session() as session:
            session.add(row)
        return row

    async def get_session(self, session_id: str, owner_hash: str) -> Optional[KavachSessionORM]:
        async with get_session() as session:
            row = await session.get(KavachSessionORM, session_id)
            if row is None or row.owner_hash != owner_hash or row.status in {"cleared", "expired"}:
                return None
            return row

    async def latest_session(self, owner_hash: str, *, now: datetime) -> Optional[KavachSessionORM]:
        async with get_session() as session:
            stmt = (
                select(KavachSessionORM)
                .where(KavachSessionORM.owner_hash == owner_hash)
                .where(KavachSessionORM.status.in_(["active", "submitted"]))
                .order_by(KavachSessionORM.updated_at.desc())
                .limit(1)
            )
            row = (await session.execute(stmt)).scalars().first()
            if row is None or aware(row.expires_at) < now:
                return None
            return row

    async def save_state(
        self,
        *,
        session_id: str,
        expected_row_version: int,
        state: Dict[str, Any],
        now: datetime,
        expires_at: datetime,
        status: Optional[str] = None,
    ) -> bool:
        """Optimistic concurrency: only writes if nobody else wrote since we read."""
        values: Dict[str, Any] = {
            "state_json": state,
            "row_version": expected_row_version + 1,
            "updated_at": now,
            "expires_at": expires_at,
        }
        if status is not None:
            values["status"] = status
        async with get_session() as session:
            result = await session.execute(
                update(KavachSessionORM)
                .where(KavachSessionORM.session_id == session_id)
                .where(KavachSessionORM.row_version == expected_row_version)
                .values(**values)
            )
            return result.rowcount == 1

    async def set_status(self, session_id: str, status: str, now: datetime) -> None:
        async with get_session() as session:
            await session.execute(
                update(KavachSessionORM)
                .where(KavachSessionORM.session_id == session_id)
                .values(status=status, updated_at=now)
            )

    async def expired_sessions(self, now: datetime, limit: int = 50) -> List[KavachSessionORM]:
        async with get_session() as session:
            stmt = (
                select(KavachSessionORM)
                .where(KavachSessionORM.expires_at < now)
                .where(KavachSessionORM.status.in_(["active", "submitted", "cleared"]))
                .limit(limit)
            )
            return list((await session.execute(stmt)).scalars().all())

    # ── Messages ─────────────────────────────────────────────────────────────

    async def add_message(
        self,
        *,
        session_id: str,
        role: str,
        text: str,
        language: Optional[str],
        kind: str,
        facts: Optional[List[Dict[str, Any]]],
        client_message_id: Optional[str],
        now: datetime,
    ) -> Tuple[KavachMessageORM, bool]:
        """Returns (message, created). A duplicate client_message_id for the
        same role returns the existing row instead of inserting a second one."""
        row = KavachMessageORM(
            message_id=new_id("km"),
            session_id=session_id,
            role=role,
            text=text,
            language=language,
            kind=kind,
            facts_json=facts,
            client_message_id=client_message_id,
            created_at=now,
        )
        try:
            async with get_session() as session:
                session.add(row)
            return row, True
        except IntegrityError:
            existing = await self.find_message(session_id, role, client_message_id)
            if existing is None:
                raise
            return existing, False

    async def find_message(
        self, session_id: str, role: str, client_message_id: Optional[str]
    ) -> Optional[KavachMessageORM]:
        if client_message_id is None:
            return None
        async with get_session() as session:
            stmt = select(KavachMessageORM).where(
                KavachMessageORM.session_id == session_id,
                KavachMessageORM.role == role,
                KavachMessageORM.client_message_id == client_message_id,
            )
            return (await session.execute(stmt)).scalars().first()

    async def list_messages(self, session_id: str, limit: int = 200) -> List[KavachMessageORM]:
        async with get_session() as session:
            stmt = (
                select(KavachMessageORM)
                .where(KavachMessageORM.session_id == session_id)
                .order_by(KavachMessageORM.seq.desc())
                .limit(limit)
            )
            return list(reversed((await session.execute(stmt)).scalars().all()))

    # ── Draft versions ───────────────────────────────────────────────────────

    async def snapshot_draft(self, session_id: str, version: int, draft: Dict[str, Any], now: datetime) -> None:
        try:
            async with get_session() as session:
                session.add(
                    KavachDraftVersionORM(session_id=session_id, version=version, draft_json=draft, created_at=now)
                )
        except IntegrityError:
            pass  # this version was already snapshotted (retry) — snapshots are append-only

    # ── Attachments ──────────────────────────────────────────────────────────

    async def add_attachment(self, row: KavachAttachmentORM) -> None:
        async with get_session() as session:
            session.add(row)

    async def list_attachments(self, session_id: str, *, include_removed: bool = False) -> List[KavachAttachmentORM]:
        async with get_session() as session:
            stmt = select(KavachAttachmentORM).where(KavachAttachmentORM.session_id == session_id)
            if not include_removed:
                stmt = stmt.where(KavachAttachmentORM.removed.is_(False))
            stmt = stmt.order_by(KavachAttachmentORM.created_at.asc())
            return list((await session.execute(stmt)).scalars().all())

    async def update_attachment(self, file_id: str, **values: Any) -> None:
        async with get_session() as session:
            await session.execute(
                update(KavachAttachmentORM).where(KavachAttachmentORM.file_id == file_id).values(**values)
            )

    # ── Submissions ──────────────────────────────────────────────────────────

    async def create_submission(
        self,
        *,
        session_id: str,
        owner_hash: str,
        draft_version: int,
        idempotency_key: str,
        claim_id: str,
        now: datetime,
    ) -> Tuple[KavachSubmissionORM, bool]:
        """Atomic claim of the right to submit this draft version. Returns
        (row, created); created=False means another request (a double-click,
        a retry, a parallel tab) already holds it — the caller reconciles
        with that row instead of creating a second claim."""
        row = KavachSubmissionORM(
            submission_id=new_id("ksub"),
            session_id=session_id,
            owner_hash=owner_hash,
            draft_version=draft_version,
            idempotency_key=idempotency_key,
            claim_id=claim_id,
            status="processing",
            created_at=now,
            updated_at=now,
        )
        try:
            async with get_session() as session:
                session.add(row)
            return row, True
        except IntegrityError:
            existing = await self.find_submission(session_id=session_id, draft_version=draft_version)
            if existing is None:
                existing = await self.find_submission_by_key(idempotency_key)
            if existing is None:
                raise
            return existing, False

    async def find_submission(self, *, session_id: str, draft_version: int) -> Optional[KavachSubmissionORM]:
        async with get_session() as session:
            stmt = select(KavachSubmissionORM).where(
                KavachSubmissionORM.session_id == session_id,
                KavachSubmissionORM.draft_version == draft_version,
            )
            return (await session.execute(stmt)).scalars().first()

    async def find_submission_by_key(self, idempotency_key: str) -> Optional[KavachSubmissionORM]:
        async with get_session() as session:
            stmt = select(KavachSubmissionORM).where(KavachSubmissionORM.idempotency_key == idempotency_key)
            return (await session.execute(stmt)).scalars().first()

    async def latest_submission(self, session_id: str) -> Optional[KavachSubmissionORM]:
        async with get_session() as session:
            stmt = (
                select(KavachSubmissionORM)
                .where(KavachSubmissionORM.session_id == session_id)
                .order_by(KavachSubmissionORM.created_at.desc())
                .limit(1)
            )
            return (await session.execute(stmt)).scalars().first()

    async def owner_submissions(self, owner_hash: str, limit: int = 20) -> List[KavachSubmissionORM]:
        async with get_session() as session:
            stmt = (
                select(KavachSubmissionORM)
                .where(KavachSubmissionORM.owner_hash == owner_hash)
                .order_by(KavachSubmissionORM.created_at.desc())
                .limit(limit)
            )
            return list((await session.execute(stmt)).scalars().all())

    async def update_submission(self, submission_id: str, **values: Any) -> None:
        async with get_session() as session:
            await session.execute(
                update(KavachSubmissionORM)
                .where(KavachSubmissionORM.submission_id == submission_id)
                .values(**values)
            )
