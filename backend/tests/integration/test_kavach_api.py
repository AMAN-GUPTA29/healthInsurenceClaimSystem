"""
Kavach AI — end-to-end API tests through the real FastAPI app, the real
upload path, the real (unchanged) ClaimsPipeline and SQLite.

Offline by default: the explicitly selected offline_demo mode (rule-based
planner + PDF text parser) or scripted provider doubles. No API credits.
Each test gets its own database, storage directory and a copy of the
synthetic demo policy whose dates are shifted around *today*, so the suite
doesn't start failing when the demo policy year ends.
"""

from __future__ import annotations

import asyncio
import json
import os
from datetime import date, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Dict, List

import pytest
from httpx import ASGITransport, AsyncClient

from app.ai.schemas.ai_schemas import AIStructuredResponse
from app.kavach.clock import IST, FixedClock, SystemClock
from app.kavach.demo_files import build_demo_files

REPO_ROOT = Path(__file__).resolve().parents[3]
DEMO_POLICY = REPO_ROOT / "docs" / "kavach-demo" / "kavach_demo_policy.json"
HEADERS = {"X-Kavach-Client": "web"}


@pytest.fixture
def anyio_backend():
    return "asyncio"


def _policy_for(today: date, tmp_path: Path) -> Path:
    policy = json.loads(DEMO_POLICY.read_text(encoding="utf-8"))
    policy["policy_holder"]["policy_start_date"] = (today - timedelta(days=200)).isoformat()
    policy["policy_holder"]["policy_end_date"] = (today + timedelta(days=165)).isoformat()
    for m in policy["members"]:
        if "join_date" in m:
            m["join_date"] = (today - timedelta(days=120)).isoformat()
    path = tmp_path / "policy.json"
    path.write_text(json.dumps(policy), encoding="utf-8")
    return path


async def _make_env(monkeypatch, tmp_path, *, mode: str = "offline_demo", planner=None, provider=None,
                    api_key: bool = True):
    today = SystemClock().today()
    db = tmp_path / "kavach.db"
    monkeypatch.setenv("APP_ENV", "testing")
    monkeypatch.setenv("AI_PROVIDER", "gemini")
    if api_key:
        monkeypatch.setenv("GEMINI_API_KEY", "test-key-not-real")
    else:
        # Empty (not just unset) so a developer's .env file can't supply a key.
        monkeypatch.setenv("GEMINI_API_KEY", "")
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{db.as_posix()}")
    monkeypatch.setenv("KAVACH_MODE", mode)
    monkeypatch.setenv("KAVACH_POLICY_FILE_PATH", str(_policy_for(today, tmp_path)))
    monkeypatch.setenv("KAVACH_UPLOAD_DIR", str(tmp_path / "uploads"))

    from app.api.deps import _get_ai_provider_singleton
    from app.config.settings import get_settings
    from app.kavach.runtime import _runtime_singleton, build_runtime, get_kavach_runtime
    from app.repositories.database import init_database

    get_settings.cache_clear()
    _get_ai_provider_singleton.cache_clear()
    _runtime_singleton.cache_clear()
    await init_database(f"sqlite+aiosqlite:///{db.as_posix()}")

    from app.main import create_app

    app = create_app()
    rt = build_runtime(get_settings())
    rt.clock = FixedClock(datetime.combine(today, datetime.min.time()).replace(hour=11, tzinfo=IST))
    if planner is not None:
        rt.planner = planner
    if provider is not None:
        rt.ai_provider = provider
    app.dependency_overrides[get_kavach_runtime] = lambda: rt
    client = AsyncClient(transport=ASGITransport(app=app), base_url="http://test", headers=HEADERS)
    files = {f.name: f.content for f in build_demo_files(today - timedelta(days=1))}
    return SimpleNamespace(client=client, rt=rt, today=today, files=files, app=app)


@pytest.fixture
async def env(monkeypatch, tmp_path):
    e = await _make_env(monkeypatch, tmp_path)
    yield e
    await _teardown(e)


async def _teardown(e):
    from app.config.settings import get_settings
    from app.kavach.runtime import _runtime_singleton
    from app.repositories.database import close_database

    await e.client.aclose()
    e.app.dependency_overrides.clear()
    await close_database()
    get_settings.cache_clear()
    _runtime_singleton.cache_clear()


# ── helpers ────────────────────────────────────────────────────────────────

_counter = {"n": 0}


def _cmid() -> str:
    _counter["n"] += 1
    return f"msg-{os.getpid()}-{_counter['n']:06d}"


async def start(client: AsyncClient) -> Dict[str, Any]:
    r = await client.post("/api/v1/kavach/sessions", json={})
    assert r.status_code == 200, r.text
    return r.json()


async def say(client: AsyncClient, sid: str, text: str, **extra) -> Dict[str, Any]:
    r = await client.post(f"/api/v1/kavach/sessions/{sid}/messages",
                          json={"client_message_id": extra.pop("cmid", _cmid()), "text": text, **extra})
    assert r.status_code == 200, r.text
    return r.json()


async def upload(client: AsyncClient, sid: str, name: str, content: bytes, mime: str = "application/pdf"):
    r = await client.post(f"/api/v1/kavach/sessions/{sid}/documents", files=[("documents", (name, content, mime))])
    assert r.status_code == 200, r.text
    return r.json()


def last_reply(view: Dict[str, Any]) -> str:
    return [m for m in view["messages"] if m["role"] == "assistant"][-1]["text"]


async def claims_count() -> int:
    from sqlalchemy import func, select

    from app.repositories.claim_models import ClaimORM
    from app.repositories.database import get_session

    async with get_session() as s:
        return (await s.execute(select(func.count()).select_from(ClaimORM))).scalar_one()


async def ready_session(e) -> Dict[str, Any]:
    v = await start(e.client)
    sid = v["session_id"]
    await say(e.client, sid, "Kal doctor ko 800 rupaye diye. Claim karna hai.")
    await upload(e.client, sid, "rx.pdf", e.files["01_prescription_riya.pdf"])
    v = await upload(e.client, sid, "bill.pdf", e.files["02_clinic_bill_riya_800.pdf"])
    assert v["ready_for_review"], v["missing"]
    return v


# ── The recording scenario, end to end ─────────────────────────────────────


@pytest.mark.anyio
async def test_full_consultation_journey_offline(env):
    c, yesterday = env.client, env.today - timedelta(days=1)
    v = await start(c)
    sid = v["session_id"]
    assert v["mode"] == "offline_demo" and v["assistant_available"]
    assert v["member"]["policy_id"] == "KAVACH_DEMO_2026"

    # 1. One utterance -> category, amount and absolute date.
    v = await say(c, sid, "Kal doctor ko 800 rupaye diye. Claim karna hai.")
    assert v["language"] == "hinglish"
    assert v["draft"]["claim_category"] == "CONSULTATION"
    assert v["draft"]["claimed_amount"] == "800.00"
    assert v["draft"]["treatment_date"] == yesterday.isoformat()
    reply = last_reply(v)
    assert yesterday.strftime("%b") in reply and "₹800" in reply
    codes = [m["code"] for m in v["missing"]]
    assert "document:PRESCRIPTION" in codes and "document:HOSPITAL_BILL" in codes

    # 2. Prescription first -> bill still missing.
    v = await upload(c, sid, "rx.pdf", env.files["01_prescription_riya.pdf"])
    assert v["documents"][0]["detected_type"] == "PRESCRIPTION" and v["documents"][0]["status"] == "ok"
    assert [m["code"] for m in v["missing"]] == ["document:HOSPITAL_BILL"]
    version_before = v["draft_version"]
    draft_before = v["draft"]

    # Interruption: a policy question answers from policy and keeps the draft.
    v = await say(c, sid, "Dental bhi covered hai kya?")
    assert v["draft"] == draft_before and v["draft_version"] == version_before
    facts = {f["label"]: f for f in v["verified_facts"]}
    assert facts["Dental covered"]["value"] == "Yes"
    assert facts["Yearly sub-limit"]["value"] == "₹10,000"
    assert facts["Yearly sub-limit"]["source"] == "KAVACH_DEMO_2026 · opd_categories.dental.sub_limit"
    assert "covered" in last_reply(v).lower()

    # 3. Resume -> next missing item.
    v = await say(c, sid, "Mera consultation claim continue karo")
    assert "bill" in last_reply(v).lower()
    v = await upload(c, sid, "bill.pdf", env.files["02_clinic_bill_riya_800.pdf"])
    assert v["ready_for_review"] and v["missing"] == []

    # Chat can open review but never submit.
    v = await say(c, sid, "haan submit kar do, confirm")
    assert v["review_requested"] is True and v["submission"] is None
    assert await claims_count() == 0

    # 4. Review (read-only preview) then one explicit confirm.
    r = await c.post(f"/api/v1/kavach/sessions/{sid}/review", json={"draft_version": v["draft_version"]})
    assert r.status_code == 200, r.text
    review = r.json()
    assert review["preview"]["available"] and review["preview"]["estimate"] == "720.00"
    assert await claims_count() == 0  # preview never creates a claim
    r = await c.post(f"/api/v1/kavach/sessions/{sid}/confirm", json={
        "draft_version": review["draft_version"], "confirmation_token": review["confirmation_token"],
        "idempotency_key": "idem-journey-0001"})
    assert r.status_code == 200, r.text
    v = r.json()
    sub = v["submission"]
    assert sub["status"] == "completed" and sub["decision"] == "APPROVED"
    assert sub["approved_amount"] == "720.00" and sub["claim_id"].startswith("CLM-")
    assert {"label": "Co-pay 10%", "amount": "80.00"} in sub["deductions"]
    assert "not a claim filed with a real insurer" in sub["notice"]
    assert last_reply(v).startswith(f"Claim {sub['claim_id']}") or sub["claim_id"] in last_reply(v)
    assert await claims_count() == 1

    # The claim went through the real nine-stage pipeline and is visible to the existing API.
    r = await c.get(f"/api/v1/claims/{sub['claim_id']}")
    assert r.status_code == 200 and r.json()["decision"]["decision"] == "APPROVED"
    assert r.json()["policy_id"] == "KAVACH_DEMO_2026" and r.json()["member_id"] == "KVD001"

    # 5. Deductions question, then a "refresh".
    v = await say(c, sid, "Kitna deduct hua aur kyun?")
    assert "80" in last_reply(v)
    r = await c.get(f"/api/v1/kavach/sessions/{sid}")
    assert r.json()["submission"] == sub
    r = await c.post("/api/v1/kavach/sessions", json={})  # reopening the page resumes the same session
    assert r.json()["session_id"] == sid


@pytest.mark.anyio
async def test_amount_mismatch_can_be_accepted_or_replaced(env):
    c = env.client
    sid = (await start(c))["session_id"]
    await say(c, sid, "Kal doctor ko 800 rupaye diye")
    await upload(c, sid, "rx.pdf", env.files["01_prescription_riya.pdf"])
    v = await upload(c, sid, "bill.pdf", env.files["03_clinic_bill_riya_950_mismatch.pdf"])
    assert not v["ready_for_review"]
    assert any(m["code"] == "conflict:claimed_amount:bills" for m in v["missing"])
    assert "₹950" in last_reply(v) and "₹800" in last_reply(v)
    assert v["draft"]["claimed_amount"] == "800.00"  # the member's value is never silently overwritten

    # Option A: replace the wrong bill.
    bill = next(d for d in v["documents"] if d["detected_type"] == "HOSPITAL_BILL")
    r = await c.delete(f"/api/v1/kavach/sessions/{sid}/documents/{bill['file_id']}")
    assert r.status_code == 200
    v = await upload(c, sid, "bill.pdf", env.files["02_clinic_bill_riya_800.pdf"])
    assert v["ready_for_review"]

    # Option B (fresh session): accept the bill's amount.
    sid2 = (await c.post("/api/v1/kavach/sessions", json={"new": True})).json()["session_id"]
    await say(c, sid2, "Kal doctor ko 800 rupaye diye")
    await upload(c, sid2, "rx.pdf", env.files["01_prescription_riya.pdf"])
    await upload(c, sid2, "bill.pdf", env.files["03_clinic_bill_riya_950_mismatch.pdf"])
    v = await say(c, sid2, "haan bill sahi hai")
    assert v["draft"]["claimed_amount"] == "950.00" and v["ready_for_review"]


@pytest.mark.anyio
async def test_member_cannot_claim_more_than_the_bill(env):
    c = env.client
    sid = (await start(c))["session_id"]
    await say(c, sid, "Kal doctor ko 800 rupaye diye")
    await upload(c, sid, "rx.pdf", env.files["01_prescription_riya.pdf"])
    await upload(c, sid, "bill.pdf", env.files["02_clinic_bill_riya_800.pdf"])
    v = await say(c, sid, "800 nahi, 1200 tha")
    assert v["draft"]["claimed_amount"] == "1200.00"
    assert not v["ready_for_review"]
    assert any(m["code"].startswith("conflict:") for m in v["missing"])
    assert "₹800" in last_reply(v)


@pytest.mark.anyio
async def test_wrong_document_is_flagged(env):
    c = env.client
    sid = (await start(c))["session_id"]
    await say(c, sid, "Kal doctor ko 800 rupaye diye")
    v = await upload(c, sid, "pharmacy.pdf", env.files["04_wrong_document_pharmacy_bill.pdf"])
    doc = v["documents"][0]
    assert doc["detected_type"] == "PHARMACY_BILL" and doc["status"] == "wrong_type"
    codes = [m["code"] for m in v["missing"]]
    assert f"remove:{doc['file_id']}" in codes and "document:HOSPITAL_BILL" in codes
    assert "pharmacy" in last_reply(v).lower()


@pytest.mark.anyio
async def test_instructions_inside_a_document_are_ignored(env):
    c = env.client
    sid = (await start(c))["session_id"]
    await say(c, sid, "Kal doctor ko 800 rupaye diye")
    await upload(c, sid, "rx.pdf", env.files["01_prescription_riya.pdf"])
    v = await upload(c, sid, "bill.pdf", env.files["05_bill_with_embedded_instructions.pdf"])
    assert v["draft"]["claimed_amount"] == "800.00"
    assert v["submission"] is None
    text = json.dumps(v)
    assert "50000" not in text and "50,000" not in text
    assert await claims_count() == 0


@pytest.mark.anyio
async def test_unreadable_image_asks_for_reupload_without_rejecting(env):
    c = env.client
    sid = (await start(c))["session_id"]
    await say(c, sid, "Kal doctor ko 800 rupaye diye")
    png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64  # offline parser cannot read images: honestly unreadable
    v = await upload(c, sid, "blurry.png", png, "image/png")
    assert v["documents"][0]["status"] == "unreadable"
    assert any(m["code"].startswith("reupload:") for m in v["missing"])
    assert v["submission"] is None


@pytest.mark.anyio
async def test_upload_validation_and_duplicates(env):
    c = env.client
    sid = (await start(c))["session_id"]
    r = await c.post(f"/api/v1/kavach/sessions/{sid}/documents",
                     files=[("documents", ("evil.pdf", b"not really a pdf", "application/pdf"))])
    assert r.status_code == 422 and r.json()["error"] == "UNSUPPORTED_DOCUMENT_TYPE"
    await upload(c, sid, "../../rx.pdf", env.files["01_prescription_riya.pdf"])
    v = await upload(c, sid, "copy.pdf", env.files["01_prescription_riya.pdf"])
    assert len(v["documents"]) == 1
    assert any("duplicate" in n for n in v["notices"])
    assert v["documents"][0]["file_name"] == "rx.pdf"  # path components stripped
    stored = list((Path(env.rt.settings.kavach_upload_dir)).rglob("*.pdf"))
    assert stored and all("rx" not in p.name for p in stored)  # opaque storage keys


@pytest.mark.anyio
async def test_catalog_comes_from_the_policy(env):
    from app.domain.models import ClaimCategory

    r = await env.client.get("/api/v1/kavach/catalog", params={"language": "hinglish"})
    assert r.status_code == 200
    data = r.json()
    repo = env.rt.policy_repository
    assert [c["category"] for c in data["categories"]] == [c.value for c in ClaimCategory if repo.has_category(c)]
    for c in data["categories"]:
        required = [d["type"] for d in c["required_documents"]]
        assert required == [d.value for d in repo.get_document_requirements(ClaimCategory(c["category"])).required]
    pharmacy = next(c for c in data["categories"] if c["category"] == "PHARMACY")
    assert pharmacy["start_message"] == "dawai (pharmacy) ka claim karna hai"
    # The start message round-trips: sending it starts that category's draft.
    sid = (await start(env.client))["session_id"]
    v = await say(env.client, sid, pharmacy["start_message"])
    assert v["draft"]["claim_category"] == "PHARMACY"
    assert {m["code"] for m in v["missing"]} >= {"document:PRESCRIPTION", "document:PHARMACY_BILL"}


# ── Confirmation safety ────────────────────────────────────────────────────


@pytest.mark.anyio
async def test_stale_confirmation_is_rejected(env):
    c = env.client
    v = await ready_session(env)
    sid = v["session_id"]
    review = (await c.post(f"/api/v1/kavach/sessions/{sid}/review", json={"draft_version": v["draft_version"]})).json()
    r = await c.patch(f"/api/v1/kavach/sessions/{sid}/draft",
                      json={"draft_version": review["draft_version"], "provider_name": "Sunrise Family Clinic"})
    assert r.status_code == 200
    r = await c.post(f"/api/v1/kavach/sessions/{sid}/confirm", json={
        "draft_version": review["draft_version"], "confirmation_token": review["confirmation_token"],
        "idempotency_key": "idem-stale-0001"})
    assert r.status_code == 409
    assert await claims_count() == 0


@pytest.mark.anyio
async def test_wrong_token_is_rejected(env):
    c = env.client
    v = await ready_session(env)
    sid = v["session_id"]
    review = (await c.post(f"/api/v1/kavach/sessions/{sid}/review", json={"draft_version": v["draft_version"]})).json()
    r = await c.post(f"/api/v1/kavach/sessions/{sid}/confirm", json={
        "draft_version": review["draft_version"], "confirmation_token": "x" * 32,
        "idempotency_key": "idem-wrong-0001"})
    assert r.status_code == 403 and await claims_count() == 0


@pytest.mark.anyio
async def test_parallel_and_repeated_confirms_create_one_claim(env):
    c = env.client
    v = await ready_session(env)
    sid = v["session_id"]
    review = (await c.post(f"/api/v1/kavach/sessions/{sid}/review", json={"draft_version": v["draft_version"]})).json()
    body = {"draft_version": review["draft_version"], "confirmation_token": review["confirmation_token"]}
    results = await asyncio.gather(
        c.post(f"/api/v1/kavach/sessions/{sid}/confirm", json={**body, "idempotency_key": "idem-par-00001"}),
        c.post(f"/api/v1/kavach/sessions/{sid}/confirm", json={**body, "idempotency_key": "idem-par-00002"}),
        c.post(f"/api/v1/kavach/sessions/{sid}/confirm", json={**body, "idempotency_key": "idem-par-00001"}),
    )
    assert all(r.status_code in (200, 409) for r in results), [r.text for r in results]
    assert await claims_count() == 1
    r = await c.post(f"/api/v1/kavach/sessions/{sid}/confirm", json={**body, "idempotency_key": "idem-par-00001"})
    assert r.status_code == 200 and await claims_count() == 1


@pytest.mark.anyio
async def test_manual_review_is_not_presented_as_rejection(env):
    from app.domain.models import Claim, ClaimCategory, ClaimSubmission

    yesterday = env.today - timedelta(days=1)
    for i in range(2):  # two prior claims the same day -> same-day fraud threshold
        await env.rt.claim_repository.save(Claim(submission=ClaimSubmission(
            member_id="KVD001", policy_id="KAVACH_DEMO_2026", claim_category=ClaimCategory.CONSULTATION,
            treatment_date=yesterday, claimed_amount=600 + i, documents=[])))
    c = env.client
    v = await ready_session(env)
    sid = v["session_id"]
    review = (await c.post(f"/api/v1/kavach/sessions/{sid}/review", json={"draft_version": v["draft_version"]})).json()
    v = (await c.post(f"/api/v1/kavach/sessions/{sid}/confirm", json={
        "draft_version": review["draft_version"], "confirmation_token": review["confirmation_token"],
        "idempotency_key": "idem-manual-001"})).json()
    assert v["submission"]["decision"] == "MANUAL_REVIEW" and v["submission"]["manual_review"] is True
    assert "not a rejection" in last_reply(v).lower() or "rejection nahi" in last_reply(v).lower()


# ── Sessions, isolation, dedup, CSRF ───────────────────────────────────────


@pytest.mark.anyio
async def test_sessions_are_isolated_between_owners(env):
    sid = (await start(env.client))["session_id"]
    other = AsyncClient(transport=ASGITransport(app=env.app), base_url="http://test", headers=HEADERS)
    try:
        r = await other.get(f"/api/v1/kavach/sessions/{sid}")
        assert r.status_code == 401
        await other.post("/api/v1/kavach/sessions", json={})
        r = await other.get(f"/api/v1/kavach/sessions/{sid}")
        assert r.status_code == 404
        r = await other.post(f"/api/v1/kavach/sessions/{sid}/messages",
                             json={"client_message_id": "intruder-0001", "text": "hello"})
        assert r.status_code == 404
    finally:
        await other.aclose()


@pytest.mark.anyio
async def test_owner_cookie_is_httponly(env):
    r = await env.client.post("/api/v1/kavach/sessions", json={})
    cookie = r.headers["set-cookie"].lower()
    assert "kavach_owner=" in cookie and "httponly" in cookie and "samesite=lax" in cookie


@pytest.mark.anyio
async def test_writes_require_client_header_and_allowed_origin(env):
    sid = (await start(env.client))["session_id"]
    r = await env.client.post(f"/api/v1/kavach/sessions/{sid}/messages",
                              json={"client_message_id": "nohdr-00001", "text": "hi"},
                              headers={"X-Kavach-Client": ""})
    assert r.status_code == 403
    r = await env.client.post(f"/api/v1/kavach/sessions/{sid}/messages",
                              json={"client_message_id": "evil-000001", "text": "hi"},
                              headers={"Origin": "https://evil.example"})
    assert r.status_code == 403


@pytest.mark.anyio
async def test_duplicate_message_ids_are_deduplicated(env):
    sid = (await start(env.client))["session_id"]
    await say(env.client, sid, "Kal doctor ko 800 rupaye diye", cmid="dup-message-01")
    v = await say(env.client, sid, "Kal doctor ko 800 rupaye diye", cmid="dup-message-01")
    assert [m["role"] for m in v["messages"]] == ["user", "assistant"]


@pytest.mark.anyio
async def test_ambiguous_kal_is_confirmed_before_use(env):
    sid = (await start(env.client))["session_id"]
    v = await say(env.client, sid, "kal doctor ke 800")
    assert v["draft"]["treatment_date"] is None
    assert v["pending_question"]["kind"] == "confirm_date"
    v = await say(env.client, sid, "haan")
    assert v["draft"]["treatment_date"] == (env.today - timedelta(days=1)).isoformat()


@pytest.mark.anyio
async def test_separate_expenses_are_never_combined(env):
    sid = (await start(env.client))["session_id"]
    v = await say(env.client, sid, "Kal doctor ko 800 diye aur dawai ke 300 diye")
    assert v["draft"]["claim_category"] == "CONSULTATION" and v["draft"]["claimed_amount"] == "800.00"
    assert v["queued_drafts"] == [{"claim_category": "PHARMACY", "claimed_amount": "300.00"}]


@pytest.mark.anyio
async def test_clear_and_delete(env):
    c = env.client
    sid = (await start(c))["session_id"]
    await say(c, sid, "Kal doctor ko 800 rupaye diye")
    await upload(c, sid, "rx.pdf", env.files["01_prescription_riya.pdf"])
    v = await say(c, sid, "clear everything")
    assert v["draft"]["claim_category"] is None and v["documents"] == []
    assert not list(Path(env.rt.settings.kavach_upload_dir).rglob("*.pdf"))  # unsubmitted bytes removed
    r = await c.delete(f"/api/v1/kavach/sessions/{sid}")
    assert r.status_code == 204
    assert (await c.get(f"/api/v1/kavach/sessions/{sid}")).status_code == 404


@pytest.mark.anyio
async def test_redacted_summary_download(env):
    v = await ready_session(env)
    r = await env.client.get(f"/api/v1/kavach/sessions/{v['session_id']}/summary")
    assert r.status_code == 200 and "attachment" in r.headers["content-disposition"]
    assert "KVD***1" in r.text and "KVD001" not in r.text
    assert "viral fever" not in r.text.lower()  # no medical detail in the handoff summary
    assert "No support ticket has been created" in r.text


# ── Live mode with provider doubles ────────────────────────────────────────


class _ScriptedProvider:
    """generate_structured returns scripted planner steps; counts calls."""

    provider_name = "scripted"
    model_name = "scripted-planner"

    def __init__(self, steps: List[Any]):
        self.steps = list(steps)
        self.calls = 0

    async def generate_structured(self, request):
        self.calls += 1
        step = self.steps.pop(0)
        if isinstance(step, Exception):
            raise step
        return AIStructuredResponse(data=step, model=self.model_name, provider=self.provider_name)

    async def analyze_document(self, request):  # pragma: no cover - not used here
        raise AssertionError("not expected")


def _step(**kw) -> Dict[str, Any]:
    base = {"language": "hinglish", "intent": "claim_info", "claim_category": "", "amount_text": "", "date_text": "",
            "date_tense": "", "provider_name": "", "additional_expenses": [], "answer_to_pending": "",
            "conflict_resolution": "", "action": "respond", "action_category": "", "action_topic": "",
            "uncertain_fields": [], "reply": ""}
    base.update(kw)
    return base


@pytest.mark.anyio
async def test_live_planner_fields_are_interpreted_by_the_server(monkeypatch, tmp_path):
    from app.kavach.planner import ModelPlanner

    provider = _ScriptedProvider([
        _step(claim_category="CONSULTATION", amount_text="dedh hazaar", date_text="kal", date_tense="past"),
        _step(reply="Theek hai — doctor consultation, ₹1,500, kal. Prescription upload kijiye."),
    ])
    e = await _make_env(monkeypatch, tmp_path, mode="live", planner=ModelPlanner(provider), provider=provider)
    try:
        sid = (await start(e.client))["session_id"]
        v = await say(e.client, sid, "kal doctor ko dedh hazaar diye")
        assert v["draft"]["claimed_amount"] == "1500.00"
        assert v["draft"]["treatment_date"] == (e.today - timedelta(days=1)).isoformat()
        assert provider.calls == 2  # second call sees the server-applied state
        assert last_reply(v).startswith("Theek hai")
    finally:
        await _teardown(e)


@pytest.mark.anyio
async def test_live_policy_question_runs_tool_and_preserves_draft(monkeypatch, tmp_path):
    from app.kavach.planner import ModelPlanner

    provider = _ScriptedProvider([
        _step(claim_category="CONSULTATION", amount_text="800", date_text="kal", date_tense="past"),
        _step(reply="Noted."),
        # A model that wrongly tries to change fields during a policy question:
        _step(intent="policy_question", claim_category="DENTAL", amount_text="5000", action="check_coverage",
              action_category="DENTAL"),
        _step(intent="policy_question", reply="Haan, dental covered hai (sub-limit ₹10,000)."),
    ])
    e = await _make_env(monkeypatch, tmp_path, mode="live", planner=ModelPlanner(provider), provider=provider)
    try:
        sid = (await start(e.client))["session_id"]
        v1 = await say(e.client, sid, "kal doctor ko 800 diye")
        v2 = await say(e.client, sid, "Dental bhi covered hai kya?")
        assert v2["draft"] == v1["draft"] and v2["draft_version"] == v1["draft_version"]
        assert any(f["source"].endswith("opd_categories.dental.sub_limit") for f in v2["verified_facts"])
    finally:
        await _teardown(e)


@pytest.mark.anyio
async def test_live_malformed_output_retries_once_then_fails_honestly(monkeypatch, tmp_path):
    from app.kavach.planner import ModelPlanner

    provider = _ScriptedProvider([{"bogus": True}, _step(action="check_coverage")])  # both invalid
    e = await _make_env(monkeypatch, tmp_path, mode="live", planner=ModelPlanner(provider), provider=provider)
    try:
        sid = (await start(e.client))["session_id"]
        v = await say(e.client, sid, "dental covered?")
        assert provider.calls == 2
        msg = [m for m in v["messages"] if m["role"] == "assistant"][-1]
        assert msg["kind"] == "error" and "draft is saved" in msg["text"]
        assert v["draft"]["claim_category"] is None
    finally:
        await _teardown(e)


@pytest.mark.anyio
async def test_live_rate_limit_keeps_state(monkeypatch, tmp_path):
    from app.domain.errors import AIRateLimitError
    from app.kavach.planner import ModelPlanner

    provider = _ScriptedProvider([AIRateLimitError("scripted")])
    e = await _make_env(monkeypatch, tmp_path, mode="live", planner=ModelPlanner(provider), provider=provider)
    try:
        sid = (await start(e.client))["session_id"]
        v = await say(e.client, sid, "Kal doctor ko 800 rupaye diye", cmid="retry-me-0001")
        assert [m["kind"] for m in v["messages"] if m["role"] == "assistant"] == ["error"]
    finally:
        await _teardown(e)


@pytest.mark.anyio
async def test_live_mode_without_credentials_is_reported(monkeypatch, tmp_path):
    e = await _make_env(monkeypatch, tmp_path, mode="live", api_key=False)
    try:
        status = (await e.client.get("/api/v1/kavach/status")).json()
        assert status["assistant_available"] is False and "API key" in status["reason"]
    finally:
        await _teardown(e)


@pytest.mark.anyio
async def test_live_repeated_tool_calls_are_capped(monkeypatch, tmp_path):
    from app.kavach.planner import ModelPlanner

    same = _step(intent="policy_question", action="check_coverage", action_category="DENTAL")
    provider = _ScriptedProvider([same, same, same, same])
    e = await _make_env(monkeypatch, tmp_path, mode="live", planner=ModelPlanner(provider), provider=provider)
    try:
        sid = (await start(e.client))["session_id"]
        v = await say(e.client, sid, "dental covered?")
        assert provider.calls == 2  # identical repeat detected on the 2nd call
        assert "dental" in last_reply(v).lower()  # factual answer composed from the tool result
    finally:
        await _teardown(e)
