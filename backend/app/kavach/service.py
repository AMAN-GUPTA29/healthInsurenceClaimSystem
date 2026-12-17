"""
KavachService — conversation, draft state transitions and submission.

Division of responsibility:
- The planner (model or rules) proposes: what the member said, and one
  safe action. It never writes state.
- This service decides: it parses amounts/dates itself (normalize.py),
  validates every proposed action (typed, discriminated), runs it, and is
  the only writer of SessionState. Policy questions can never change the
  draft. Chat text can open the review screen but can never submit.
- Submission happens only via `confirm()`, which requires the exact
  reviewed draft version, a short-lived single-use token from `review()`,
  and an idempotency key — and goes through the same
  run_and_persist_claim() as POST /api/v1/claims.
"""

from __future__ import annotations

import hashlib
import hmac
import re
import secrets
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Dict, List, Optional, Sequence, Tuple

from app.domain.models import (
    Claim,
    ClaimCategory,
    ClaimSubmission,
    DecisionType,
    DocumentMetadata,
    DocumentType,
)
from app.kavach.documents import (
    DocumentInspector,
    apply_category_rules,
    compute_conflicts,
    missing_documents,
    preview_claim,
)
from app.kavach.models import (
    AttachmentView,
    DeductionView,
    DraftEditRequest,
    DraftView,
    KavachSessionView,
    KavachStatusView,
    MemberView,
    MessageRequest,
    MessageView,
    MissingItem,
    PendingQuestion,
    PolicyFact,
    PreviewView,
    QueuedDraft,
    QueuedDraftView,
    ReviewState,
    ReviewView,
    SessionState,
    SubmissionView,
    DraftState,
)
from app.kavach.normalize import (
    detect_language,
    format_inr,
    parse_amount,
    parse_amount_string,
    parse_date,
)
from app.kavach.planner import (
    ModelPlanner,
    PlannerContext,
    PlannerError,
    PlannerOutput,
    ToolResult,
)
from app.kavach.policy_facts import DOC_LABELS
from app.kavach.replies import compose_reply, submission_message, t
from app.kavach.runtime import KavachRuntime
from app.repositories.kavach_models import KavachAttachmentORM, KavachSessionORM
from app.repositories.kavach_repository import aware, new_id
from app.services.claim_submission_service import run_and_persist_claim
from app.storage.document_storage import validate_upload

MAX_TURNS = 4
TOKEN_TTL = timedelta(minutes=10)
STALE_PROCESSING_AFTER = timedelta(minutes=10)
_CORRECTION_HINT = re.compile(r"\b(sorry|galti|actually|nahi nahi|not|matlab|i meant|wrong|galat|instead|balki)\b", re.I)


class KavachError(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def sanitize_filename(name: Optional[str]) -> str:
    base = (name or "document").replace("\\", "/").rsplit("/", 1)[-1]
    base = re.sub(r"[^\w.\- ()]", "_", base, flags=re.ASCII).strip(" .") or "document"
    return base[:100]


@dataclass
class _Loaded:
    row: KavachSessionORM
    state: SessionState
    attachments: List[KavachAttachmentORM]


class KavachService:
    def __init__(self, rt: KavachRuntime) -> None:
        self.rt = rt

    # ── Time helpers ────────────────────────────────────────────────────────

    def _now(self) -> datetime:
        return self.rt.clock.now().astimezone(timezone.utc)

    def _expiry(self) -> datetime:
        return self._now() + timedelta(hours=self.rt.settings.kavach_session_ttl_hours)

    # ── Status ──────────────────────────────────────────────────────────────

    def status(self) -> KavachStatusView:
        provider = getattr(self.rt.ai_provider, "provider_name", None) if self.rt.ai_provider else None
        if self.rt.mode == "live" and provider:
            notice = (f"Your messages (without account identifiers) and the files you attach are sent to the "
                      f"configured AI provider ({provider}) to read them. Use synthetic demo files only.")
        else:
            notice = "Offline demo mode: nothing leaves this computer; no AI model is called."
        return KavachStatusView(
            mode=self.rt.mode, mode_label=self.rt.mode_label, assistant_available=self.rt.available,
            reason=self.rt.unavailable_reason, provider=provider, policy_id=self.rt.policy_repository.policy_id,
            processing_notice=notice,
        )

    def catalog(self, language: str) -> "KavachCatalogView":
        from app.kavach.models import CatalogCategory, CatalogDocument, KavachCatalogView
        from app.kavach.replies import cat_name, doc_name

        lang = language if language in {"en", "hi", "hinglish"} else "en"
        repo = self.rt.policy_repository
        start = {
            "en": "I want to claim for {label}",
            "hinglish": "{label} ka claim karna hai",
            "hi": "{label} का क्लेम करना है",
        }[lang]
        categories = []
        for category in ClaimCategory:
            if not repo.has_category(category):
                continue  # only what this policy actually defines
            terms = repo.get_category_terms(category)
            required, optional = self.rt.facts.required_documents(category)
            label = cat_name(category, lang)
            categories.append(CatalogCategory(
                category=category,
                label=label[:1].upper() + label[1:],
                covered=terms.covered,
                required_documents=[CatalogDocument(type=d, label=doc_name(d, lang)) for d in required],
                optional_documents=[CatalogDocument(type=d, label=doc_name(d, lang)) for d in optional],
                sub_limit=str(terms.sub_limit) if terms.sub_limit is not None else None,
                copay_percent=terms.copay_percent,
                start_message=start.format(label=label),
                source=f"{repo.policy_id} · opd_categories.{category.value.lower()} + "
                       f"document_requirements.{category.value}",
            ))
        return KavachCatalogView(
            policy_id=repo.policy_id,
            policy_name=self._member_view().policy_name,
            language=lang,
            categories=categories,
            document_labels={d.value: doc_name(d, lang) for d in DocumentType},
        )

    # ── Loading / saving ────────────────────────────────────────────────────

    async def _load(self, session_id: str, owner_hash: str) -> _Loaded:
        row = await self.rt.repo.get_session(session_id, owner_hash)
        if row is None or aware(row.expires_at) < self._now():
            raise KavachError(404, "SESSION_NOT_FOUND", "This conversation was not found or has expired.")
        state = SessionState.model_validate(row.state_json)
        attachments = await self.rt.repo.list_attachments(session_id)
        return _Loaded(row=row, state=state, attachments=attachments)

    async def _save(self, loaded: _Loaded, *, status: Optional[str] = None, snapshot: bool = True) -> None:
        old_version = SessionState.model_validate(loaded.row.state_json).draft_version
        ok = await self.rt.repo.save_state(
            session_id=loaded.row.session_id,
            expected_row_version=loaded.row.row_version,
            state=loaded.state.model_dump(mode="json"),
            now=self._now(),
            expires_at=self._expiry(),
            status=status,
        )
        if not ok:
            raise KavachError(409, "STALE_STATE", "Your draft changed in another window. Please retry.")
        loaded.row.row_version += 1
        loaded.row.state_json = loaded.state.model_dump(mode="json")
        if status:
            loaded.row.status = status
        if snapshot and loaded.state.draft_version != old_version:
            await self.rt.repo.snapshot_draft(
                loaded.row.session_id, loaded.state.draft_version, loaded.state.draft.model_dump(mode="json"), self._now()
            )

    def _bump(self, state: SessionState) -> None:
        """Any change to a field or attachment invalidates preview/confirmation."""
        state.draft_version += 1
        state.review = ReviewState()
        state.review_requested = False

    async def _sync(self, loaded: _Loaded) -> None:
        """Re-derive document statuses and conflicts from the policy rules."""
        before = {a.file_id: a.status for a in loaded.attachments}
        apply_category_rules(loaded.attachments, loaded.state.draft.claim_category, self.rt.policy_repository)
        for a in loaded.attachments:
            if a.status != before[a.file_id]:
                await self.rt.repo.update_attachment(a.file_id, status=a.status)
        loaded.state.draft.conflicts = compute_conflicts(loaded.state.draft, loaded.attachments)

    # ── Sessions ────────────────────────────────────────────────────────────

    async def create_or_resume(self, owner_hash: str, *, new: bool, language: Optional[str]) -> KavachSessionView:
        await self.purge_expired()
        if not new:
            row = await self.rt.repo.latest_session(owner_hash, now=self._now())
            if row is not None:
                return await self.view(row.session_id, owner_hash)
        state = SessionState(language=language or "en", language_locked=language is not None)
        row = await self.rt.repo.create_session(
            owner_hash=owner_hash, member_id=self.rt.member.member_id,
            policy_id=self.rt.policy_repository.policy_id, state=state.model_dump(mode="json"),
            now=self._now(), expires_at=self._expiry(),
        )
        await self.rt.repo.snapshot_draft(row.session_id, state.draft_version, state.draft.model_dump(mode="json"), self._now())
        return await self.view(row.session_id, owner_hash)

    async def delete_session(self, session_id: str, owner_hash: str) -> None:
        loaded = await self._load(session_id, owner_hash)
        submitted = loaded.state.submission is not None or bool(loaded.state.previous_submissions)
        for att in loaded.attachments:
            await self._discard_attachment(att, delete_bytes=not submitted)
        await self.rt.repo.set_status(session_id, "cleared", self._now())

    async def purge_expired(self) -> int:
        """Remove expired *unsubmitted* temporary files. A session with any
        submission keeps its files — they back a committed claim record."""
        purged = 0
        for row in await self.rt.repo.expired_sessions(self._now()):
            has_submission = await self.rt.repo.latest_submission(row.session_id) is not None
            for att in await self.rt.repo.list_attachments(row.session_id, include_removed=True):
                if not has_submission:
                    self._delete_bytes(att)
                    await self.rt.repo.update_attachment(att.file_id, removed=True)
            await self.rt.repo.set_status(row.session_id, "expired", self._now())
            purged += 1
        return purged

    def _delete_bytes(self, att: KavachAttachmentORM) -> None:
        delete = getattr(self.rt.storage, "delete", None)
        if delete is not None:
            try:
                delete(att.storage_reference)
            except Exception:  # noqa: BLE001 — best effort; never blocks the user
                pass

    async def _discard_attachment(self, att: KavachAttachmentORM, *, delete_bytes: bool) -> None:
        if delete_bytes:
            self._delete_bytes(att)
        await self.rt.repo.update_attachment(att.file_id, removed=True)

    # ── View ────────────────────────────────────────────────────────────────

    async def view(self, session_id: str, owner_hash: str) -> KavachSessionView:
        loaded = await self._load(session_id, owner_hash)
        await self._reconcile_processing(loaded)
        return await self._view(loaded)

    @staticmethod
    def _att_view(a: KavachAttachmentORM) -> AttachmentView:
        return AttachmentView(
            file_id=a.file_id, file_name=a.file_name, mime_type=a.mime_type, size_bytes=a.size_bytes,
            status=a.status, detected_type=DocumentType(a.detected_type) if a.detected_type else None,
            quality=a.quality, patient_matches_member=a.patient_matches_member,
            document_amount=str(a.document_amount) if a.document_amount is not None else None,
            document_date=a.document_date, notes=list(a.notes_json or []),
        )

    @staticmethod
    def _draft_view(d: DraftState) -> DraftView:
        return DraftView(
            claim_category=d.claim_category,
            claimed_amount=str(d.claimed_amount) if d.claimed_amount is not None else None,
            claimed_amount_display=format_inr(d.claimed_amount) if d.claimed_amount is not None else None,
            treatment_date=d.treatment_date,
            treatment_date_display=d.treatment_date.strftime("%d %b %Y").lstrip("0") if d.treatment_date else None,
            date_expression=d.date_expression,
            provider_name=d.provider_name,
            provenance=dict(d.provenance),
        )

    def _missing(self, state: SessionState, atts: Sequence[KavachAttachmentORM]) -> List[MissingItem]:
        d = state.draft
        items: List[MissingItem] = []
        if state.pending is not None:
            items.append(MissingItem(code=f"pending:{state.pending.kind}", label="Answer the question above"))
        if d.claim_category is None:
            items.append(MissingItem(code="claim_category", label="What the expense was for"))
        if d.claimed_amount is None:
            items.append(MissingItem(code="claimed_amount", label="Amount paid"))
        if d.treatment_date is None:
            items.append(MissingItem(code="treatment_date", label="Treatment date"))
        for a in atts:
            if a.status == "checking":
                items.append(MissingItem(code="documents_checking", label="Checking your documents"))
                break
        for a in atts:
            if a.status == "failed":
                items.append(MissingItem(code=f"retry:{a.file_id}", label=f"Re-check {a.file_name}"))
            elif a.status == "unreadable":
                items.append(MissingItem(code=f"reupload:{a.file_id}", label=f"Clearer copy of {a.file_name}"))
            elif a.status == "wrong_type":
                items.append(MissingItem(code=f"remove:{a.file_id}", label=f"Remove {a.file_name} (not needed)"))
        for doc_type in missing_documents(list(atts), d.claim_category, self.rt.policy_repository):
            items.append(MissingItem(code=f"document:{doc_type.value}", label=DOC_LABELS[doc_type]))
        for c in d.open_conflicts():
            items.append(MissingItem(code=f"conflict:{c.id}", label="Resolve a mismatch with your documents"))
        return items

    def _ready(self, state: SessionState, atts: Sequence[KavachAttachmentORM]) -> bool:
        if state.submission is not None and state.submission.status != "failed":
            return False
        return not self._missing(state, atts) and any(a.status == "ok" for a in atts)

    def _member_view(self) -> MemberView:
        repo = self.rt.policy_repository
        raw = repo._data  # read-only display fields of the synthetic policy
        return MemberView(
            member_id=self.rt.member.member_id, name=self.rt.member.name, policy_id=repo.policy_id,
            policy_name=raw.get("policy_name", repo.policy_id), insurer=raw.get("insurer", ""),
        )

    async def _view(self, loaded: _Loaded, *, extra_notices: Optional[List[str]] = None) -> KavachSessionView:
        state, atts = loaded.state, loaded.attachments
        messages = await self.rt.repo.list_messages(loaded.row.session_id)
        ready = self._ready(state, atts)
        actions = ["send_message", "upload_document", "edit_draft", "clear_draft", "download_summary"]
        if ready:
            actions.append("open_review")
        if (state.review.status == "issued" and state.review.reviewed_version == state.draft_version
                and state.review.expires_at and aware(state.review.expires_at) > self._now()):
            actions.append("confirm")
        if state.submission is not None:
            actions.append("start_new_draft")
        notices = ["Synthetic demo: fictional member and policy. Results come from the local demo claims engine, "
                   "not a real insurer."]
        notices.extend(extra_notices or [])
        return KavachSessionView(
            session_id=loaded.row.session_id, mode=self.rt.mode, mode_label=self.rt.mode_label,
            assistant_available=self.rt.available, assistant_unavailable_reason=self.rt.unavailable_reason,
            language=state.language, member=self._member_view(),
            messages=[
                MessageView(id=m.message_id, role=m.role, text=m.text, language=m.language, kind=m.kind,
                            facts=[PolicyFact.model_validate(f) for f in (m.facts_json or [])],
                            client_message_id=m.client_message_id if m.role == "user" else None,
                            created_at=aware(m.created_at))
                for m in messages
            ],
            draft=self._draft_view(state.draft), draft_version=state.draft_version,
            missing=self._missing(state, atts), documents=[self._att_view(a) for a in atts],
            pending_question=state.pending, ready_for_review=ready, review_requested=state.review_requested and ready,
            submission=state.submission,
            queued_drafts=[QueuedDraftView(claim_category=q.claim_category,
                                           claimed_amount=str(q.claimed_amount) if q.claimed_amount else None)
                           for q in state.queued_drafts],
            verified_facts=state.last_facts, supported_actions=actions, notices=notices,
        )

    # ── Planner context ─────────────────────────────────────────────────────

    def _context(self, loaded: _Loaded, text: str, history: List[Tuple[str, str]]) -> PlannerContext:
        state, atts = loaded.state, loaded.attachments
        return PlannerContext(
            user_text=text, language=state.language, language_locked=state.language_locked,
            today=self.rt.clock.today(), member_first_name=self.rt.member.name.split()[0],
            draft=state.draft, draft_version=state.draft_version, missing=self._missing(state, atts),
            pending=state.pending, attachments=[self._att_view(a) for a in atts],
            conflicts=state.draft.open_conflicts(), submission=state.submission, queued=state.queued_drafts,
            history=history, ready_for_review=self._ready(state, atts),
            min_claim_amount=str(self.rt.policy_repository.minimum_claim_amount),
            permitted_actions=[
                "respond", "get_policy_details", "check_coverage", "get_required_documents", "inspect_documents",
                "preview_claim", "get_claim_status", "open_review", "start_new_draft", "clear_draft", "escalate",
            ],
        )

    def _refresh(self, ctx: PlannerContext, loaded: _Loaded) -> None:
        state, atts = loaded.state, loaded.attachments
        ctx.language = state.language
        ctx.draft, ctx.draft_version = state.draft, state.draft_version
        ctx.missing, ctx.pending = self._missing(state, atts), state.pending
        ctx.attachments = [self._att_view(a) for a in atts]
        ctx.conflicts, ctx.submission, ctx.queued = state.draft.open_conflicts(), state.submission, state.queued_drafts
        ctx.ready_for_review = self._ready(state, atts)

    # ── Messages ────────────────────────────────────────────────────────────

    async def handle_message(self, session_id: str, owner_hash: str, req: MessageRequest) -> KavachSessionView:
        loaded = await self._load(session_id, owner_hash)
        text = req.text.strip()
        if not text:
            raise KavachError(422, "EMPTY_MESSAGE", "Please type or say something.")
        if len(text) > self.rt.settings.kavach_max_message_chars:
            raise KavachError(422, "MESSAGE_TOO_LONG",
                              f"Please keep messages under {self.rt.settings.kavach_max_message_chars} characters.")

        existing_user = await self.rt.repo.find_message(session_id, "user", req.client_message_id)
        if existing_user is not None:
            if await self.rt.repo.find_message(session_id, "assistant", req.client_message_id) is not None:
                return await self._view(loaded)  # duplicate send: answer already exists
        else:
            await self.rt.repo.add_message(session_id=session_id, role="user", text=text, language=None, kind="normal",
                                           facts=None, client_message_id=req.client_message_id, now=self._now())

        state = loaded.state
        if req.language:
            state.language, state.language_locked = req.language, True
        elif not state.language_locked:
            state.language = detect_language(text)

        if not self.rt.available:
            await self._assistant(session_id, t("provider_missing", state.language), state.language, "error",
                                  req.client_message_id)
            await self._save(loaded)
            return await self._view(loaded)

        history = [(m.role, m.text) for m in await self.rt.repo.list_messages(session_id)
                   if m.client_message_id != req.client_message_id or m.role != "user"][-8:]
        await self._sync(loaded)
        ctx = self._context(loaded, text, history)
        reply, kind, facts = await self._run_loop(ctx, loaded, owner_hash)
        if facts:
            state.last_facts = facts
        await self._assistant(session_id, reply, state.language, kind, req.client_message_id, facts=facts)
        await self._save(loaded)
        return await self._view(loaded)

    async def _assistant(self, session_id: str, text: str, language: str, kind: str,
                         client_message_id: Optional[str], facts: Optional[List[PolicyFact]] = None) -> None:
        await self.rt.repo.add_message(
            session_id=session_id, role="assistant", text=text, language=language, kind=kind,
            facts=[f.model_dump() for f in facts] if facts else None, client_message_id=client_message_id,
            now=self._now(),
        )

    async def _run_loop(self, ctx: PlannerContext, loaded: _Loaded,
                        owner_hash: str) -> Tuple[str, str, List[PolicyFact]]:
        planner = self.rt.planner
        seen: set[str] = set()
        facts: List[PolicyFact] = []
        for turn in range(1, MAX_TURNS + 1):
            ctx.turn = turn
            try:
                out = await planner.plan(ctx)
            except PlannerError:
                return t("provider_down", loaded.state.language), "error", facts
            if turn == 1 and not loaded.state.language_locked:
                loaded.state.language = out.language
            changed = await self._apply(out, loaded, ctx)
            if out.action.name != "respond":
                result = await self._dispatch(out, loaded, owner_hash)
                await self._sync(loaded)
                self._refresh(ctx, loaded)
                if result.signature() in seen:
                    break  # repeated identical call — stop looping, answer from what we have
                seen.add(result.signature())
                ctx.tool_results.append(result)
                facts.extend(result.facts)
                continue
            await self._sync(loaded)
            self._refresh(ctx, loaded)
            needs_fresh_reply = changed or not out.reply.strip()
            if needs_fresh_reply and turn < MAX_TURNS:
                continue  # the model wrote its reply before the server applied the change
            if out.reply.strip():
                return out.reply.strip(), "normal", facts
            break
        # Turn budget spent (or a repeated call): answer deterministically
        # from trusted server state only — never a guess.
        return compose_reply(ctx, loaded.state.language), "normal", facts

    # ── Applying a planner step ─────────────────────────────────────────────

    async def _apply(self, out: PlannerOutput, loaded: _Loaded, ctx: PlannerContext) -> bool:
        state, draft, notes = loaded.state, loaded.state.draft, ctx.server_notes
        today = self.rt.clock.today()
        changed = False

        if out.intent == "greeting" and "greeting" not in notes:
            notes.append("greeting")
        if out.intent == "resume_draft" and "resumed" not in notes:
            notes.append("resumed")
            state.active_topic = "draft"
        if out.intent == "policy_question":
            # A policy question must never overwrite the active draft.
            if draft.claim_category is not None and "draft_preserved" not in notes:
                notes.append("draft_preserved")
            state.active_topic = "policy"
            return False

        fields = out.fields
        if state.submission is not None and state.submission.status != "processing" and not fields.is_empty():
            await self._start_new_draft(loaded, notes)
            changed = True
            draft = state.draft

        if state.pending is not None and out.answer_to_pending:
            pending = state.pending
            state.pending = None
            if out.answer_to_pending == "yes" and pending.kind == "confirm_date" and pending.options:
                changed |= self._set_date(state, date.fromisoformat(pending.options[0]), pending.expression,
                                          "user", notes)
            elif out.answer_to_pending == "no":
                notes.append("pending_rejected")

        queued_instead = False
        if fields.claim_category is not None and fields.claim_category != draft.claim_category:
            has_progress = draft.claimed_amount is not None or bool(loaded.attachments)
            if draft.claim_category is None or not has_progress or _CORRECTION_HINT.search(ctx.user_text):
                draft.claim_category = fields.claim_category
                draft.provenance["claim_category"] = "user"
                notes.append(f"category_set:{fields.claim_category.value}")
                state.active_topic = "draft"
                changed = True
            else:
                queued_instead = True
                amount = parse_amount(fields.amount_text).value if fields.amount_text else None
                self._queue(state, fields.claim_category, amount, notes)

        if fields.amount_text and not queued_instead:
            parsed = parse_amount(fields.amount_text)
            if parsed.value is not None:
                if parsed.value != draft.claimed_amount:
                    draft.claimed_amount = parsed.value
                    draft.provenance["claimed_amount"] = "user"
                    notes.append(f"{'amount_corrected' if parsed.corrected else 'amount_set'}:{parsed.value}")
                    changed = True
                if state.pending is not None and state.pending.kind == "choose_amount":
                    state.pending = None
                doc_total = self._bill_total(loaded)
                if doc_total is not None and parsed.value > doc_total:
                    notes.append(f"cannot_claim_more:{doc_total}")
            elif parsed.error == "ambiguous" and parsed.candidates:
                state.pending = PendingQuestion(kind="choose_amount", field="claimed_amount",
                                                options=[str(c) for c in parsed.candidates[:3]])
                notes.append("amount_ambiguous")
            elif parsed.error == "too_large":
                notes.append(f"amount_too_large:{parsed.candidates[0] if parsed.candidates else ''}")
            elif parsed.error in {"zero", "negative", "invalid"}:
                notes.append(f"amount_{parsed.error}")

        if fields.date_text and not queued_instead:
            parsed_date = parse_date(fields.date_text, today=today, tense=fields.date_tense)
            if parsed_date.value is not None and parsed_date.error is None:
                changed |= self._set_date(state, parsed_date.value, parsed_date.expression, "user", notes)
            elif parsed_date.error == "ambiguous" and parsed_date.options:
                # Only the past reading is a valid treatment date; confirm it.
                state.pending = PendingQuestion(kind="confirm_date", field="treatment_date",
                                                options=[parsed_date.options[0].isoformat()],
                                                expression=parsed_date.expression)
                notes.append("date_ambiguous")
            elif parsed_date.error == "future" and parsed_date.value is not None:
                notes.append(f"date_future:{parsed_date.value.isoformat()}")
            elif parsed_date.error == "invalid":
                notes.append("date_invalid")

        if fields.provider_name and not queued_instead:
            name = re.sub(r"\s+", " ", fields.provider_name).strip()[:120]
            if name and name != draft.provider_name:
                draft.provider_name = name
                draft.provenance["provider_name"] = "user"
                notes.append(f"provider_set:{name}")
                changed = True

        if out.conflict_resolution:
            changed |= self._resolve_conflicts(loaded, out.conflict_resolution, notes)

        for extra in out.additional_expenses:
            if extra.claim_category != draft.claim_category:
                amount = parse_amount(extra.amount_text).value if extra.amount_text else None
                self._queue(state, extra.claim_category, amount, notes)

        if changed:
            self._bump(state)
        return changed

    def _set_date(self, state: SessionState, value: date, expression: Optional[str], source: str,
                  notes: List[str]) -> bool:
        state.pending = None if state.pending and state.pending.kind == "confirm_date" else state.pending
        if state.draft.treatment_date == value:
            return False
        state.draft.treatment_date = value
        state.draft.provenance["treatment_date"] = source
        state.draft.date_expression = expression if source == "user" else None
        notes.append(f"date_set:{value.isoformat()}:{expression or ''}")
        return True

    @staticmethod
    def _queue(state: SessionState, category: ClaimCategory, amount: Optional[Decimal], notes: List[str]) -> None:
        if any(q.claim_category == category for q in state.queued_drafts):
            return
        state.queued_drafts.append(QueuedDraft(claim_category=category, claimed_amount=amount))
        notes.append(f"queued:{category.value}:{amount if amount is not None else ''}")

    @staticmethod
    def _bill_total(loaded: _Loaded) -> Optional[Decimal]:
        from app.kavach.documents import BILL_TYPES

        amounts = [a.document_amount for a in loaded.attachments
                   if a.status == "ok" and a.detected_type and DocumentType(a.detected_type) in BILL_TYPES
                   and a.document_amount is not None]
        return sum(amounts, Decimal(0)) if amounts else None

    def _resolve_conflicts(self, loaded: _Loaded, resolution: str, notes: List[str]) -> bool:
        draft = loaded.state.draft
        changed = False
        for c in compute_conflicts(draft, loaded.attachments):
            if c.field == "claimed_amount":
                doc_value = Decimal(c.document_value)
                if resolution == "accept_document_value":
                    draft.claimed_amount = doc_value
                    draft.provenance["claimed_amount"] = f"document:{c.file_id}"
                    notes.append("conflict_resolved")
                    changed = True
                elif draft.claimed_amount is not None and draft.claimed_amount < doc_value:
                    draft.provenance["claimed_amount"] = "user_confirmed_lower"
                    notes.append("conflict_resolved")
                    changed = True
                else:
                    notes.append(f"cannot_claim_more:{doc_value}")
            elif c.field == "treatment_date" and resolution == "accept_document_value":
                draft.treatment_date = date.fromisoformat(c.document_value)
                draft.provenance["treatment_date"] = f"document:{c.file_id}"
                draft.date_expression = None
                notes.append("conflict_resolved")
                changed = True
        return changed

    async def _start_new_draft(self, loaded: _Loaded, notes: List[str]) -> None:
        state = loaded.state
        if state.submission is not None and state.submission.claim_id:
            state.previous_submissions.append(state.submission.claim_id)
        state.submission = None
        next_draft = DraftState()
        if state.queued_drafts:
            q = state.queued_drafts.pop(0)
            next_draft.claim_category, next_draft.claimed_amount = q.claim_category, q.claimed_amount
            next_draft.provenance = {"claim_category": "user", **({"claimed_amount": "user"} if q.claimed_amount else {})}
            notes.append(f"category_set:{q.claim_category.value}")
        state.draft = next_draft
        state.pending = None
        state.active_topic = "draft"
        # Attachments of the previous (submitted) claim stay on disk — they
        # back that claim's record — but are detached from the new draft.
        for att in loaded.attachments:
            await self._discard_attachment(att, delete_bytes=False)
        loaded.attachments = []
        notes.append("new_draft_started")
        self._bump(state)

    # ── Tools ───────────────────────────────────────────────────────────────

    async def _dispatch(self, out: PlannerOutput, loaded: _Loaded, owner_hash: str) -> ToolResult:
        action = out.action
        state = loaded.state
        facts_api = self.rt.facts
        name = action.name
        if name == "check_coverage":
            covered, facts = facts_api.coverage(action.category)
            return ToolResult(name, {"category": action.category.value}, True,
                              {"covered": covered, "category": action.category.value}, facts)
        if name == "get_policy_details":
            facts = facts_api.topic(action.topic, action.category or state.draft.claim_category)
            return ToolResult(name, {"topic": action.topic, "category": action.category.value if action.category else None},
                              True, {"verifiable": facts is not None}, facts or [])
        if name == "get_required_documents":
            category = action.category or state.draft.claim_category
            if category is None:
                return ToolResult(name, {"category": None}, False, {"reason": "category unknown"})
            required, optional = facts_api.required_documents(category)
            missing = (missing_documents(loaded.attachments, category, self.rt.policy_repository)
                       if category == state.draft.claim_category else required)
            return ToolResult(name, {"category": category.value}, True,
                              {"required": [d.value for d in required], "optional": [d.value for d in optional],
                               "still_missing": [d.value for d in missing]},
                              facts_api.document_facts(category))
        if name == "inspect_documents":
            checked = await self._inspect(loaded, [])
            return ToolResult(name, {}, True, {"checked": checked})
        if name == "preview_claim":
            preview = await self._preview(loaded)
            return ToolResult(name, {}, preview.available, preview.model_dump(mode="json"))
        if name == "get_claim_status":
            sub = state.submission
            if sub is None:
                rows = await self.rt.repo.owner_submissions(owner_hash, limit=1)
                if rows and rows[0].result_json:
                    sub = SubmissionView.model_validate(rows[0].result_json)
            state.active_topic = "status"
            return ToolResult(name, {}, sub is not None,
                              {"submission": sub.model_dump(mode="json") if sub else None})
        if name == "open_review":
            await self._sync(loaded)
            if self._ready(state, loaded.attachments):
                state.review_requested = True
                preview = await self._preview(loaded)
                return ToolResult(name, {}, True, {"ready": True, "preview": preview.model_dump(mode="json")},
                                  preview.policy_conditions)
            return ToolResult(name, {}, False, {"ready": False,
                                                "missing": [m.code for m in self._missing(state, loaded.attachments)]})
        if name == "start_new_draft":
            draft = state.draft
            unsubmitted_progress = state.submission is None and bool(
                draft.claim_category or draft.claimed_amount or loaded.attachments)
            if unsubmitted_progress:
                # Never silently drop or merge an unsubmitted draft.
                return ToolResult(name, {}, False, {"reason": "finish or clear the current claim first"})
            await self._start_new_draft(loaded, [])
            return ToolResult(name, {}, True, {"started": True})
        if name == "clear_draft":
            never_submitted = state.submission is None
            for att in loaded.attachments:
                await self._discard_attachment(att, delete_bytes=never_submitted)
            loaded.attachments = []
            if state.submission is not None and state.submission.claim_id:
                state.previous_submissions.append(state.submission.claim_id)
            state.draft, state.pending, state.submission, state.queued_drafts = DraftState(), None, None, []
            self._bump(state)
            return ToolResult(name, {}, True, {"cleared": True})
        if name == "escalate":
            return ToolResult(name, {}, True, {"summary_available": True})
        return ToolResult(name, {}, False, {"reason": "unsupported"})

    async def _preview(self, loaded: _Loaded) -> PreviewView:
        d = loaded.state.draft
        facts = self.rt.facts.coverage(d.claim_category)[1][:5] if d.claim_category else []
        return await preview_claim(
            draft=d, attachments=loaded.attachments, member=self.rt.member, repo=self.rt.policy_repository,
            ytd_claims_amount=await self._ytd(), facts=facts,
        )

    async def _ytd(self) -> Decimal:
        """Year-to-date paid OPD claims for the member, resolved server-side
        from persisted claims within the policy period (never client-supplied)."""
        repo = self.rt.policy_repository
        history = await self.rt.claim_repository.list_by_member(self.rt.member.member_id)
        return sum(
            (h.amount for h in history
             if h.decision in {DecisionType.APPROVED, DecisionType.PARTIAL}
             and repo.policy_start_date <= h.date <= repo.policy_end_date),
            Decimal(0),
        )

    # ── Documents ───────────────────────────────────────────────────────────

    async def _inspect(self, loaded: _Loaded, notes: List[str]) -> int:
        pending = [a for a in loaded.attachments if a.status in {"checking", "failed"}]
        if not pending:
            return 0
        inspector = DocumentInspector(ai_provider=self.rt.ai_provider, policy_repository=self.rt.policy_repository,
                                      storage=self.rt.storage)
        outcome = await inspector.inspect(attachments=pending, category=loaded.state.draft.claim_category,
                                          member=self.rt.member)
        for att in pending:
            update = outcome.updates.get(att.file_id)
            if not update:
                continue
            await self.rt.repo.update_attachment(att.file_id, **update)
            for key, value in update.items():
                setattr(att, key, value)
        await self._sync(loaded)
        self._autofill_from_documents(loaded, notes)
        return len(pending)

    def _autofill_from_documents(self, loaded: _Loaded, notes: List[str]) -> None:
        """Fill fields the member hasn't given yet from a readable bill.
        Never overwrites anything the member said — mismatches become conflicts."""
        from app.kavach.documents import BILL_TYPES

        draft = loaded.state.draft
        bills = [a for a in loaded.attachments if a.status == "ok" and a.detected_type
                 and DocumentType(a.detected_type) in BILL_TYPES]
        total = self._bill_total(loaded)
        if draft.claimed_amount is None and total is not None:
            draft.claimed_amount = total
            draft.provenance["claimed_amount"] = f"document:{bills[0].file_id}"
            notes.append(f"amount_set:{total}")
        if draft.treatment_date is None:
            dated = next((a for a in bills if a.document_date is not None), None)
            if dated is not None and dated.document_date <= self.rt.clock.today():
                self._set_date(loaded.state, dated.document_date, None, f"document:{dated.file_id}", notes)
        draft.conflicts = compute_conflicts(draft, loaded.attachments)

    async def upload(self, session_id: str, owner_hash: str, files: List[Tuple[str, Optional[str], bytes]]) -> KavachSessionView:
        loaded = await self._load(session_id, owner_hash)
        if not self.rt.available:
            raise KavachError(503, "ASSISTANT_UNAVAILABLE",
                              "Documents can't be checked right now because the AI model isn't configured. "
                              "Please use the standard claim form.")
        if loaded.state.submission is not None and loaded.state.submission.status == "processing":
            raise KavachError(409, "SUBMISSION_IN_PROGRESS", "Your claim is being processed. Please wait.")
        if not files:
            raise KavachError(422, "NO_FILES", "Please choose a file to upload.")
        limit = self.rt.settings.kavach_max_files_per_session
        if len(loaded.attachments) + len(files) > limit:
            raise KavachError(422, "TOO_MANY_FILES", f"You can attach up to {limit} files to one claim.")

        notes: List[str] = []
        notices: List[str] = []
        existing_hashes = {a.sha256 for a in loaded.attachments}
        added: List[KavachAttachmentORM] = []
        for filename, content_type, content in files:
            display = sanitize_filename(filename)
            # Raises DocumentError subclasses (structured 422) for empty,
            # oversized, disallowed or signature-mismatched files.
            media_type = validate_upload(filename=display, content_type=content_type, content=content,
                                         max_bytes=self.rt.settings.max_upload_bytes)
            digest = hashlib.sha256(content).hexdigest()
            if digest in existing_hashes:
                notices.append(f"'{display}' is a duplicate of a file you already attached, so it was skipped.")
                continue
            existing_hashes.add(digest)
            ref = await self.rt.storage.save(claim_id=f"kavach_{session_id}", filename=display, content=content)
            att = KavachAttachmentORM(
                file_id=new_id("kf"), session_id=session_id, file_name=display, mime_type=media_type.value,
                size_bytes=len(content), sha256=digest, storage_reference=ref, status="checking",
                notes_json=[], removed=False, created_at=self._now(),
            )
            await self.rt.repo.add_attachment(att)
            loaded.attachments.append(att)
            added.append(att)

        if added:
            self._bump(loaded.state)
            await self._inspect(loaded, notes)
            lang = loaded.state.language
            received = [a for a in added if a.detected_type]
            msg_parts: List[str] = []
            if received:
                from app.kavach.replies import doc_name

                msg_parts.append({
                    "en": "Received: {d}.", "hinglish": "Mil gaya: {d}.", "hi": "मिल गया: {d}।",
                }.get(lang, "Received: {d}.").format(
                    d=", ".join(doc_name(DocumentType(a.detected_type), lang) for a in received)))
            ctx = self._context(loaded, "", [])
            ctx.server_notes = notes
            msg_parts.append(compose_reply(ctx, lang))
            await self._assistant(session_id, " ".join(p for p in msg_parts if p), lang, "notice", None)
        await self._save(loaded)
        return await self._view(loaded, extra_notices=notices)

    async def remove_document(self, session_id: str, owner_hash: str, file_id: str) -> KavachSessionView:
        loaded = await self._load(session_id, owner_hash)
        att = next((a for a in loaded.attachments if a.file_id == file_id), None)
        if att is None:
            raise KavachError(404, "FILE_NOT_FOUND", "That file is not attached to this draft.")
        if loaded.state.submission is not None and loaded.state.submission.status == "processing":
            raise KavachError(409, "SUBMISSION_IN_PROGRESS", "Your claim is being processed. Please wait.")
        await self._discard_attachment(att, delete_bytes=loaded.state.submission is None)
        loaded.attachments = [a for a in loaded.attachments if a.file_id != file_id]
        # A value that came from this file is no longer backed by it.
        for field_name in ("claimed_amount", "treatment_date"):
            if loaded.state.draft.provenance.get(field_name) == f"document:{file_id}":
                setattr(loaded.state.draft, field_name, None)
                loaded.state.draft.provenance.pop(field_name, None)
        self._bump(loaded.state)
        await self._sync(loaded)
        await self._save(loaded)
        return await self._view(loaded)

    # ── Direct edits (review screen) ────────────────────────────────────────

    async def edit_draft(self, session_id: str, owner_hash: str, req: DraftEditRequest) -> KavachSessionView:
        loaded = await self._load(session_id, owner_hash)
        state = loaded.state
        if req.draft_version != state.draft_version:
            raise KavachError(409, "STALE_DRAFT", "The draft changed since you opened it. Please check it again.")
        if state.submission is not None and state.submission.status != "failed":
            raise KavachError(409, "ALREADY_SUBMITTED", "This claim was already submitted. Start a new claim to edit.")
        d = state.draft
        changed = False
        if req.claim_category is not None and req.claim_category != d.claim_category:
            d.claim_category, d.provenance["claim_category"], changed = req.claim_category, "user_edit", True
        if req.claimed_amount is not None:
            parsed = parse_amount_string(req.claimed_amount)
            if parsed.value is None:
                raise KavachError(422, "INVALID_AMOUNT", {
                    "negative": "The amount can't be negative.", "zero": "The amount must be more than zero.",
                    "too_large": "That amount is too large for an OPD claim.",
                }.get(parsed.error or "", "Please enter the amount as a number, e.g. 850 or 1,500."))
            if parsed.value != d.claimed_amount:
                d.claimed_amount, d.provenance["claimed_amount"], changed = parsed.value, "user_edit", True
        if req.treatment_date is not None and req.treatment_date != d.treatment_date:
            if req.treatment_date > self.rt.clock.today():
                raise KavachError(422, "FUTURE_DATE", "The treatment date can't be in the future.")
            d.treatment_date, d.provenance["treatment_date"], d.date_expression = req.treatment_date, "user_edit", None
            changed = True
        if req.provider_name is not None:
            name = re.sub(r"\s+", " ", req.provider_name).strip()[:120] or None
            if name != d.provider_name:
                d.provider_name, d.provenance["provider_name"], changed = name, "user_edit", True
        if changed:
            state.pending = None if state.pending and state.pending.field in {"treatment_date", "claimed_amount"} else state.pending
            self._bump(state)
            await self._sync(loaded)
            await self._save(loaded)
        return await self._view(loaded)

    async def set_language(self, session_id: str, owner_hash: str, language: str) -> KavachSessionView:
        loaded = await self._load(session_id, owner_hash)
        loaded.state.language, loaded.state.language_locked = language, True
        await self._save(loaded, snapshot=False)
        return await self._view(loaded)

    # ── Review & confirm ────────────────────────────────────────────────────

    async def review(self, session_id: str, owner_hash: str, draft_version: int) -> ReviewView:
        loaded = await self._load(session_id, owner_hash)
        state = loaded.state
        if draft_version != state.draft_version:
            raise KavachError(409, "STALE_DRAFT", "The draft changed. Please review the latest version.")
        await self._sync(loaded)
        if not self._ready(state, loaded.attachments):
            missing = ", ".join(m.label for m in self._missing(state, loaded.attachments)) or "documents"
            raise KavachError(422, "NOT_READY", f"Not ready to review yet: {missing}.")
        preview = await self._preview(loaded)
        token = secrets.token_urlsafe(24)
        expires = self._now() + TOKEN_TTL
        state.review = ReviewState(status="issued", reviewed_version=state.draft_version,
                                   token_hash=hash_token(token), expires_at=expires)
        state.review_requested = True
        await self._save(loaded, snapshot=False)
        return ReviewView(
            draft_version=state.draft_version, draft=self._draft_view(state.draft),
            documents=[self._att_view(a) for a in loaded.attachments], preview=preview,
            confirmation_token=token, expires_at=expires,
        )

    async def confirm(self, session_id: str, owner_hash: str, draft_version: int, token: str,
                      idempotency_key: str) -> KavachSessionView:
        loaded = await self._load(session_id, owner_hash)
        state = loaded.state

        # A retry/double-click of an already accepted confirmation: reconcile.
        existing = await self.rt.repo.find_submission_by_key(idempotency_key)
        if existing is not None:
            if existing.session_id != session_id:
                raise KavachError(409, "IDEMPOTENCY_KEY_REUSED", "This confirmation key was already used.")
            return await self.view(session_id, owner_hash)
        # A parallel request already submitted this exact draft version (the
        # caller lost the race or is retrying after a timeout): reconcile.
        if await self.rt.repo.find_submission(session_id=session_id, draft_version=draft_version) is not None:
            return await self.view(session_id, owner_hash)

        review = state.review
        if review.status != "issued" or review.reviewed_version != state.draft_version:
            raise KavachError(409, "REVIEW_REQUIRED", "Please review the latest version of your claim before confirming.")
        if draft_version != state.draft_version:
            raise KavachError(409, "STALE_DRAFT", "The draft changed after review. Please review it again.")
        if review.expires_at is None or aware(review.expires_at) < self._now():
            raise KavachError(409, "REVIEW_EXPIRED", "The review expired. Please open the review again.")
        if not review.token_hash or not hmac.compare_digest(review.token_hash, hash_token(token)):
            raise KavachError(403, "INVALID_CONFIRMATION", "This confirmation is not valid. Please review again.")
        await self._sync(loaded)
        if not self._ready(state, loaded.attachments):
            raise KavachError(422, "NOT_READY", "Something changed — the claim is no longer complete.")

        from app.domain.models import generate_claim_id

        sub_row, created = await self.rt.repo.create_submission(
            session_id=session_id, owner_hash=owner_hash, draft_version=state.draft_version,
            idempotency_key=idempotency_key, claim_id=generate_claim_id(), now=self._now(),
        )
        if not created:
            return await self.view(session_id, owner_hash)  # parallel request won the race

        processing = SubmissionView(submission_id=sub_row.submission_id, status="processing", claim_id=sub_row.claim_id,
                                    claimed_amount=str(state.draft.claimed_amount))
        state.review = ReviewState(status="used", reviewed_version=state.draft_version)
        state.review_requested = False
        state.submission = processing
        await self._save(loaded, status="submitted", snapshot=False)

        draft, attachments = state.draft, [a for a in loaded.attachments if a.status == "ok"]
        claim = Claim(
            claim_id=sub_row.claim_id,
            submission=ClaimSubmission(
                member_id=self.rt.member.member_id,  # server-resolved identity, never client-supplied
                policy_id=self.rt.policy_repository.policy_id,
                claim_category=draft.claim_category,
                treatment_date=draft.treatment_date,
                claimed_amount=draft.claimed_amount,
                hospital_name=draft.provider_name,
                documents=[
                    DocumentMetadata(file_id=a.file_id, file_name=a.file_name, mime_type=a.mime_type,
                                     size_bytes=a.size_bytes, storage_reference=a.storage_reference)
                    for a in attachments
                ],
                ytd_claims_amount=await self._ytd(),
                simulate_component_failure=False,  # never reachable from conversation
            ),
        )
        result: Optional[SubmissionView] = None
        try:
            claim = await run_and_persist_claim(claim, pipeline=self.rt.build_pipeline(),
                                                claim_repository=self.rt.claim_repository)
            result = self._submission_view(sub_row.submission_id, claim)
        except Exception as exc:  # noqa: BLE001 — reconcile with what was actually saved
            saved = await self.rt.claim_repository.get_by_id(sub_row.claim_id)
            if saved is not None:
                result = self._submission_view(sub_row.submission_id, saved)
            else:
                await self.rt.repo.update_submission(sub_row.submission_id, status="failed",
                                                     error=type(exc).__name__, updated_at=self._now())
        await self._finish_submission(session_id, owner_hash, sub_row.submission_id, result)
        return await self.view(session_id, owner_hash)

    async def _finish_submission(self, session_id: str, owner_hash: str, submission_id: str,
                                 result: Optional[SubmissionView]) -> None:
        if result is not None:
            await self.rt.repo.update_submission(submission_id, status="completed",
                                                 result_json=result.model_dump(mode="json"), updated_at=self._now())
        for _ in range(3):  # reload-modify-save; the submission row is already authoritative
            loaded = await self._load(session_id, owner_hash)
            state = loaded.state
            if result is None:
                failed = SubmissionView(submission_id=submission_id, status="failed")
                state.submission = None
                self._bump(state)  # a new version allows a fresh review + retry
                message = submission_message(failed, state.language)
                kind = "error"
            else:
                state.submission = result
                message = submission_message(result, state.language)
                kind = "result"
            try:
                await self._save(loaded, status="submitted" if result else "active")
            except KavachError:
                continue
            await self._assistant(session_id, message, state.language, kind, None)
            return

    def _submission_view(self, submission_id: str, claim: Claim) -> SubmissionView:
        decision = claim.decision
        deductions: List[DeductionView] = []
        reasons: List[str] = []
        next_action = None
        if decision is not None:
            fb = decision.financial_breakdown
            if fb is not None:
                if fb.eligible_amount < fb.claimed_amount:
                    deductions.append(DeductionView(label="Not supported by your documents",
                                                    amount=str(fb.claimed_amount - fb.eligible_amount)))
                if fb.network_discount_amount > 0:
                    deductions.append(DeductionView(label=f"Network discount {fb.network_discount_percent:g}%",
                                                    amount=str(fb.network_discount_amount)))
                if fb.annual_limit_applied:
                    deductions.append(DeductionView(label="Annual OPD limit cap",
                                                    amount=str(fb.amount_after_network_discount - fb.amount_after_limits)))
                if fb.copay_amount > 0:
                    deductions.append(DeductionView(label=f"Co-pay {fb.copay_percent:g}%", amount=str(fb.copay_amount)))
            for li in decision.line_item_decisions:
                if not li.approved and li.claimed_amount > li.approved_amount:
                    deductions.append(DeductionView(label=f"Not covered: {li.description}",
                                                    amount=str(li.claimed_amount - li.approved_amount)))
            reasons = [r.value for r in decision.rejection_reasons]
            if decision.explanation_detail is not None:
                reasons += [r for r in decision.explanation_detail.key_reasons[:4] if r not in reasons]
                next_action = decision.explanation_detail.next_action or None
        return SubmissionView(
            submission_id=submission_id, status="completed", claim_id=claim.claim_id,
            engine_status=claim.status.value,
            decision=decision.decision.value if decision else None,
            claimed_amount=str(claim.submission.claimed_amount),
            approved_amount=str(decision.approved_amount) if decision and decision.approved_amount is not None else None,
            deductions=deductions, reasons=reasons,
            member_message=(decision.member_facing_message if decision else None) or claim.user_message,
            next_action=next_action,
            manual_review=bool(decision and decision.decision == DecisionType.MANUAL_REVIEW),
            stopped_reason=claim.user_message if decision is None else None,
            detail_path=f"/claims/{claim.claim_id}",
        )

    async def _reconcile_processing(self, loaded: _Loaded) -> None:
        """A submission left 'processing' (server restarted mid-pipeline):
        settle it from the claims store instead of guessing."""
        sub = loaded.state.submission
        if sub is None or sub.status != "processing":
            return
        row = await self.rt.repo.latest_submission(loaded.row.session_id)
        if row is None:
            return
        if row.status == "completed" and row.result_json:
            loaded.state.submission = SubmissionView.model_validate(row.result_json)
        elif aware(row.created_at) + STALE_PROCESSING_AFTER < self._now():
            saved = await self.rt.claim_repository.get_by_id(row.claim_id)
            if saved is not None:
                await self._finish_submission(loaded.row.session_id, loaded.row.owner_hash, row.submission_id,
                                              self._submission_view(row.submission_id, saved))
            else:
                await self.rt.repo.update_submission(row.submission_id, status="failed", error="stale",
                                                     updated_at=self._now())
                await self._finish_submission(loaded.row.session_id, loaded.row.owner_hash, row.submission_id, None)
            refreshed = await self._load(loaded.row.session_id, loaded.row.owner_hash)
            loaded.row, loaded.state, loaded.attachments = refreshed.row, refreshed.state, refreshed.attachments

    # ── Redacted summary (human handoff) ────────────────────────────────────

    async def summary_text(self, session_id: str, owner_hash: str) -> str:
        loaded = await self._load(session_id, owner_hash)
        state, d, m = loaded.state, loaded.state.draft, self.rt.member
        masked = m.member_id[:3] + "***" + m.member_id[-1:]
        lines = [
            "Kavach AI — claim summary for support (redacted, synthetic demo)",
            f"Generated: {self.rt.clock.now():%d %b %Y %H:%M} IST",
            f"Member: {m.name.split()[0]} (ID {masked}) · Policy {self.rt.policy_repository.policy_id}",
            "",
            f"Category: {d.claim_category.value if d.claim_category else '—'}",
            f"Amount claimed: {format_inr(d.claimed_amount) if d.claimed_amount else '—'}",
            f"Treatment date: {d.treatment_date.isoformat() if d.treatment_date else '—'}",
            f"Provider: {d.provider_name or '—'}",
            f"Draft version: {state.draft_version}",
            "",
            "Documents:",
        ]
        for a in loaded.attachments:
            lines.append(f"  - {a.detected_type or 'unchecked'} · status {a.status}"
                         + (f" · amount {format_inr(a.document_amount)}" if a.document_amount is not None else "")
                         + (f" · dated {a.document_date.isoformat()}" if a.document_date else ""))
        if not loaded.attachments:
            lines.append("  (none)")
        open_conflicts = d.open_conflicts()
        lines += ["", "Unresolved issues:"]
        lines += [f"  - {c.field}: member said {c.user_value or '—'}, document shows {c.document_value or '—'}"
                  for c in open_conflicts] or ["  (none)"]
        missing = [m_.label for m_ in self._missing(state, loaded.attachments)]
        lines += ["", "Still missing:"] + ([f"  - {x}" for x in missing] or ["  (nothing)"])
        if state.submission is not None:
            s = state.submission
            lines += ["", f"Local demo claim: {s.claim_id} · {s.decision or s.engine_status or s.status}",
                      "This is a local demo record, not a claim filed with an insurer."]
        lines += ["", "No support ticket has been created. Share this file with your support contact if needed."]
        return "\n".join(lines) + "\n"
