"""
Tests for the two read-only endpoints the conversational assistant page uses:
GET /api/v1/members/{member_id} and POST /api/v1/documents/extract.

Offline: the AI provider is replaced with a scripted double (same pattern as
test_claims_api.py), so no real API calls are made.
"""

from __future__ import annotations

import os
import shutil

import pytest
from httpx import ASGITransport, AsyncClient

from app.ai.schemas.ai_schemas import DocumentAnalysisResponse
from app.domain.errors import AITimeoutError

TEST_DB_PATH = "./data/test_assistant_endpoints.db"
TEST_UPLOAD_DIR = "./data/test_assistant_uploads"
PDF = b"%PDF-1.4 synthetic test bytes"


class _ScriptedProvider:
    """Returns prepared analyze_document results in call order."""

    def __init__(self, responses):
        self._responses = list(responses)
        self.calls = 0

    async def analyze_document(self, request):
        self.calls += 1
        item = self._responses.pop(0)
        if isinstance(item, Exception):
            raise item
        return DocumentAnalysisResponse(structured_data=item, model="fake", provider="fake")


def _classified(doc_type, quality="GOOD", name="Rajesh Kumar"):
    return {"document_type": doc_type, "quality": quality, "patient_name": name, "confidence": 0.95}


_PRESCRIPTION = {
    "patient_name": "Rajesh Kumar", "patient_age": "", "patient_gender": "", "patient_date_of_birth": "",
    "prescription_date": "2024-10-31", "doctor_name": "Dr. Arun Sharma", "doctor_registration_number": "",
    "doctor_specialization": "", "doctor_hospital_or_clinic": "", "diagnosis": "Viral Fever", "treatment": "",
    "medications": [], "investigations": [], "signature_present": "UNCLEAR", "stamp_present": "UNCLEAR",
    "confidence": 0.9, "warnings": [], "evidence": [],
}


def _bill(total="1500.00", line_items=None, bill_date="2024-11-01"):
    return {
        "patient_name": "Rajesh Kumar", "hospital_name": "City Clinic", "bill_number": "", "bill_date": bill_date,
        "admission_date": "", "discharge_date": "", "doctor_name": "", "doctor_registration_number": "",
        "line_items": line_items or [], "subtotal": "", "discount": "", "tax": "", "total": total,
        "currency": "INR", "confidence": 0.9, "warnings": [], "evidence": [],
    }


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
async def client_factory(monkeypatch):
    monkeypatch.setenv("APP_ENV", "testing")
    monkeypatch.setenv("AI_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "test-key-not-real")
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{TEST_DB_PATH}")
    monkeypatch.setenv("UPLOAD_DIR", TEST_UPLOAD_DIR)
    os.makedirs("data", exist_ok=True)
    if os.path.exists(TEST_DB_PATH):
        os.remove(TEST_DB_PATH)
    shutil.rmtree(TEST_UPLOAD_DIR, ignore_errors=True)

    from app.api.deps import (
        _get_ai_provider_singleton,
        _get_document_storage_singleton,
        _get_policy_repository_singleton,
        get_ai_provider,
    )
    from app.config.settings import get_settings
    from app.repositories.database import close_database, init_database

    for cache in (get_settings, _get_ai_provider_singleton, _get_policy_repository_singleton,
                  _get_document_storage_singleton):
        cache.cache_clear()
    await init_database(f"sqlite+aiosqlite:///{TEST_DB_PATH}")

    from app.main import create_app

    app = create_app()
    clients = []

    async def make(responses=None):
        provider = _ScriptedProvider(responses or [])
        app.dependency_overrides[get_ai_provider] = lambda: provider
        ac = AsyncClient(transport=ASGITransport(app=app), base_url="http://test")
        clients.append(ac)
        return ac, provider

    yield make

    for ac in clients:
        await ac.aclose()
    app.dependency_overrides.clear()
    await close_database()
    for cache in (get_settings, _get_ai_provider_singleton, _get_policy_repository_singleton,
                  _get_document_storage_singleton):
        cache.cache_clear()
    if os.path.exists(TEST_DB_PATH):
        os.remove(TEST_DB_PATH)
    shutil.rmtree(TEST_UPLOAD_DIR, ignore_errors=True)


def _files(*names):
    return [("documents", (n, PDF, "application/pdf")) for n in names]


# ── GET /members/{member_id} ───────────────────────────────────────────────


@pytest.mark.anyio
async def test_member_lookup_returns_name_and_policy(client_factory):
    client, _ = await client_factory()
    r = await client.get("/api/v1/members/EMP001")
    assert r.status_code == 200
    assert r.json() == {"member_id": "EMP001", "name": "Rajesh Kumar", "policy_id": "PLUM_GHI_2024",
                        "relationship": "SELF"}


@pytest.mark.anyio
async def test_member_lookup_is_case_and_space_insensitive(client_factory):
    client, _ = await client_factory()
    r = await client.get("/api/v1/members/%20emp005%20")
    assert r.status_code == 200 and r.json()["name"] == "Vikram Joshi"


@pytest.mark.anyio
async def test_dependent_member_lookup(client_factory):
    client, _ = await client_factory()
    r = await client.get("/api/v1/members/DEP001")
    assert r.status_code == 200 and r.json()["relationship"] == "SPOUSE"


@pytest.mark.anyio
async def test_unknown_member_is_404(client_factory):
    client, _ = await client_factory()
    r = await client.get("/api/v1/members/EMP999")
    assert r.status_code == 404


# ── POST /documents/extract ────────────────────────────────────────────────


@pytest.mark.anyio
async def test_extract_reads_date_from_bill_and_amount(client_factory):
    client, provider = await client_factory([
        _classified("PRESCRIPTION"), _classified("HOSPITAL_BILL"), _PRESCRIPTION, _bill(),
    ])
    r = await client.post("/api/v1/documents/extract", files=_files("rx.pdf", "bill.pdf"),
                          data={"claim_category": "CONSULTATION"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["treatment_date"] == "2024-11-01" and body["treatment_date_source"] == "bill.pdf"
    assert body["claimed_amount"] == "1500.00" and body["claimed_amount_sources"] == ["bill.pdf"]
    assert body["unreadable_files"] == []
    assert [d["document_type"] for d in body["documents"]] == ["PRESCRIPTION", "HOSPITAL_BILL"]
    assert provider.calls == 4


@pytest.mark.anyio
async def test_extract_uses_prescription_date_when_no_bill(client_factory):
    client, _ = await client_factory([_classified("PRESCRIPTION"), _PRESCRIPTION])
    body = (await client.post("/api/v1/documents/extract", files=_files("rx.pdf"))).json()
    assert body["treatment_date"] == "2024-10-31" and body["claimed_amount"] is None


@pytest.mark.anyio
async def test_extract_sums_line_items_when_total_missing(client_factory):
    client, _ = await client_factory([
        _classified("HOSPITAL_BILL"),
        _bill(total="", line_items=[{"description": "Consultation", "quantity": "", "unit_price": "", "amount": "1000"},
                                    {"description": "CBC", "quantity": "", "unit_price": "", "amount": "300"}]),
    ])
    body = (await client.post("/api/v1/documents/extract", files=_files("bill.pdf"))).json()
    assert body["claimed_amount"] == "1300"


@pytest.mark.anyio
async def test_unreadable_document_is_flagged_and_not_read(client_factory):
    client, provider = await client_factory([
        _classified("PRESCRIPTION"), _classified("PHARMACY_BILL", quality="UNREADABLE", name=""), _PRESCRIPTION,
    ])
    body = (await client.post("/api/v1/documents/extract", files=_files("rx.pdf", "blurry.pdf"),
                              data={"claim_category": "PHARMACY"})).json()
    assert body["unreadable_files"] == ["blurry.pdf"]
    blurry = body["documents"][1]
    assert blurry["readable"] is False and blurry["details_read"] is False and blurry["amount"] is None
    assert body["claimed_amount"] is None
    assert provider.calls == 3  # the unreadable file is never sent for extraction


@pytest.mark.anyio
async def test_extract_rejects_non_document_files(client_factory):
    client, _ = await client_factory()
    r = await client.post("/api/v1/documents/extract",
                          files=[("documents", ("note.txt", b"hello", "text/plain"))])
    assert r.status_code == 422


@pytest.mark.anyio
async def test_extract_reports_ai_failure_honestly(client_factory):
    client, _ = await client_factory([AITimeoutError("fake", 60)])
    r = await client.post("/api/v1/documents/extract", files=_files("bill.pdf"))
    assert r.status_code == 502 and r.json()["error"] == "DOCUMENT_READ_FAILED"


@pytest.mark.anyio
async def test_extract_saves_nothing(client_factory):
    client, _ = await client_factory([_classified("HOSPITAL_BILL"), _bill()])
    await client.post("/api/v1/documents/extract", files=_files("bill.pdf"))
    claims = (await client.get("/api/v1/claims")).json()
    assert claims["count"] == 0
    assert not os.path.exists(TEST_UPLOAD_DIR) or not any(os.scandir(TEST_UPLOAD_DIR))


# ── POST /assistant/chat ───────────────────────────────────────────────────


class _ChatProvider:
    """Records the text request and returns prepared model text (a dict is sent as JSON)."""

    def __init__(self, data=None, error=None):
        self.data = data or {}
        self.error = error
        self.requests = []

    async def generate_text(self, request):
        import json

        from app.ai.schemas.ai_schemas import AIGenerateResponse

        self.requests.append(request)
        if self.error:
            raise self.error
        text = self.data if isinstance(self.data, str) else json.dumps(self.data, ensure_ascii=False)
        return AIGenerateResponse(text=text, model="fake", provider="fake")


async def _chat_client(client_factory, provider):
    from app.api.deps import get_ai_provider

    client, _ = await client_factory()
    client._transport.app.dependency_overrides[get_ai_provider] = lambda: provider
    return client


_ANSWER = {"reply": "Dental is covered.", "category": "DENTAL", "treatment_date": "2024-11-01",
           "claimed_amount": 1200, "action": "none"}


@pytest.mark.anyio
async def test_chat_returns_reply_and_fields(client_factory):
    provider = _ChatProvider(_ANSWER)
    client = await _chat_client(client_factory, provider)
    r = await client.post("/api/v1/assistant/chat", json={"message": "dentist on 1 nov 2024, paid 1200", "today": "2024-11-10"})
    assert r.status_code == 200
    assert r.json() == {"reply": "Dental is covered.", "category": "DENTAL", "treatment_date": "2024-11-01",
                        "claimed_amount": "1200.00", "action": "none", "urgent": False}


@pytest.mark.anyio
async def test_chat_prompt_contains_policy_but_no_member_data(client_factory):
    import json

    provider = _ChatProvider(_ANSWER)
    client = await _chat_client(client_factory, provider)
    await client.post("/api/v1/assistant/chat", json={
        "message": "is dental covered?",
        "history": [{"role": "assistant", "text": "Hi! What would you like to claim for?"}],
        "draft": {"category": "CONSULTATION", "documents_attached": 2},
    })
    req = provider.requests[0]
    prompt = req.system_prompt + "\n" + req.messages[0].content

    # The policy rules are there ...
    for expected in ("PLUM_GHI_2024", "per_claim_limit", "teeth whitening".lower(), "Apollo Hospitals",
                     "minimum_claim_amount", "document_requirements"):
        assert expected.lower() in prompt.lower(), expected
    # ... but no member, company or fraud data.
    with open("../policy_terms.json", encoding="utf-8") as f:
        policy = json.load(f)
    for member in policy["members"]:
        for value in (member["member_id"], member["name"], member["date_of_birth"]):
            assert value not in prompt, value
    for forbidden in (policy["policy_holder"]["company_name"], "employee_count", "fraud_thresholds",
                      "same_day_claims_limit", "date_of_birth"):
        assert forbidden not in prompt, forbidden


@pytest.mark.anyio
async def test_chat_drops_future_dates_and_bad_values(client_factory):
    provider = _ChatProvider({"reply": "ok", "category": "SURGERY", "treatment_date": "2030-01-01",
                              "claimed_amount": -5, "action": "submit"})
    client = await _chat_client(client_factory, provider)
    r = await client.post("/api/v1/assistant/chat", json={"message": "hi", "today": "2024-11-10"})
    assert r.json() == {"reply": "ok", "category": None, "treatment_date": None, "claimed_amount": None,
                        "action": "none", "urgent": False}


@pytest.mark.anyio
async def test_chat_ai_failure_is_502(client_factory):
    client = await _chat_client(client_factory, _ChatProvider(error=AITimeoutError("fake", 30)))
    r = await client.post("/api/v1/assistant/chat", json={"message": "hello"})
    assert r.status_code == 502 and r.json()["error"] == "ASSISTANT_UNAVAILABLE"


@pytest.mark.anyio
async def test_chat_rejects_empty_and_creates_no_claim(client_factory):
    client = await _chat_client(client_factory, _ChatProvider(_ANSWER))
    assert (await client.post("/api/v1/assistant/chat", json={"message": ""})).status_code == 422
    await client.post("/api/v1/assistant/chat", json={"message": "file my claim now"})
    claims = (await client.get("/api/v1/claims")).json()
    assert claims["count"] == 0


@pytest.mark.anyio
async def test_chat_reads_json_inside_code_fences(client_factory):
    fenced = '```json\n{"reply": "Noted.", "category": "PHARMACY", "treatment_date": null, "claimed_amount": 640, "action": "none"}\n```'
    client = await _chat_client(client_factory, _ChatProvider(fenced))
    r = await client.post("/api/v1/assistant/chat", json={"message": "medicines 640 rupees"})
    assert r.json()["category"] == "PHARMACY" and r.json()["claimed_amount"] == "640.00"


@pytest.mark.anyio
async def test_chat_plain_text_answer_is_still_a_reply_not_an_error(client_factory):
    client = await _chat_client(client_factory, _ChatProvider("Dental is covered up to ₹10,000 a year."))
    r = await client.post("/api/v1/assistant/chat", json={"message": "is dental covered"})
    assert r.status_code == 200
    assert r.json() == {"reply": "Dental is covered up to ₹10,000 a year.", "category": None,
                        "treatment_date": None, "claimed_amount": None, "action": "none", "urgent": False}


@pytest.mark.anyio
async def test_chat_prompt_asks_for_the_full_claim_state(client_factory):
    provider = _ChatProvider(_ANSWER)
    client = await _chat_client(client_factory, provider)
    await client.post("/api/v1/assistant/chat", json={"message": "8 नवंबर", "draft": {"category": "CONSULTATION",
                      "claimed_amount": 1500}})
    req = provider.requests[0]
    assert "AS THEY STAND AFTER THIS MESSAGE" in req.system_prompt
    assert '"claimed_amount": 1500.0' in req.messages[0].content


@pytest.mark.anyio
async def test_chat_salvages_a_cut_off_json_answer(client_factory):
    cut = '{"reply": "ठीक है, मैंने ₹1500 नोट कर लिया है।", "category": "CONSULTATION", "treatment_date": "2024-11-01", "claimed_amount": 1500, "act'
    client = await _chat_client(client_factory, _ChatProvider(cut))
    r = await client.post("/api/v1/assistant/chat", json={"message": "x", "today": "2026-12-19"})
    assert r.json() == {"reply": "ठीक है, मैंने ₹1500 नोट कर लिया है।", "category": "CONSULTATION",
                        "treatment_date": "2024-11-01", "claimed_amount": "1500.00", "action": "none", "urgent": False}


@pytest.mark.anyio
async def test_chat_urgent_mode_flag_and_rules(client_factory):
    provider = _ChatProvider({"reply": "Call 112 first. Send me the date, amount and bills — I'll process it right away "
                              "and see how much I can approve.", "category": None, "treatment_date": None,
                              "claimed_amount": None, "action": "none", "urgent": True})
    client = await _chat_client(client_factory, provider)
    r = await client.post("/api/v1/assistant/chat", json={"message": "I had an accident, need help now",
                                                            "draft": {"urgent": True}})
    assert r.json()["urgent"] is True
    req = provider.requests[0]
    assert "URGENT MODE" in req.system_prompt and "NEVER promise an amount" in req.system_prompt
    assert '"urgent": true' in req.messages[0].content
    assert "PAYOUT time after approval: usually within 1–2 minutes" in req.messages[0].content
    assert "once approved" in req.system_prompt


@pytest.mark.anyio
async def test_chat_prompt_has_plan_catalog_for_general_questions(client_factory):
    import json

    provider = _ChatProvider(_ANSWER)
    client = await _chat_client(client_factory, provider)
    await client.post("/api/v1/assistant/chat", json={"message": "what plans are available?"})
    req = provider.requests[0]
    prompt = req.messages[0].content
    assert "PLANS (general information" in prompt
    for expected in ("Premium", "Plus", "Parents Top-up", "annual enrolment"):
        assert expected in prompt, expected
    assert "_note" not in prompt and "ILLUSTRATIVE DEMO CONTENT" not in prompt
    assert "Never apply Plus/Premium/add-on benefits to their claim" in req.system_prompt
    with open("../policy_terms.json", encoding="utf-8") as f:
        policy = json.load(f)
    for member in policy["members"]:
        assert member["name"] not in prompt and member["date_of_birth"] not in prompt


# ── Member claims summary + year-to-date from the database ─────────────────


async def _seed_claim(claim_id, member_id, treatment_date, decision=None, approved=None, claimed="1500",
                      category="CONSULTATION", status="DECIDED"):
    from datetime import datetime, timezone
    from decimal import Decimal

    from app.repositories.claim_models import ClaimORM
    from app.repositories.database import get_session

    now = datetime.now(timezone.utc)
    async with get_session() as session:
        session.add(ClaimORM(
            claim_id=claim_id, member_id=member_id, policy_id="PLUM_GHI_2024", claim_category=category,
            treatment_date=treatment_date, claimed_amount=Decimal(claimed), status=status,
            decision_json=({"decision": decision, "approved_amount": approved} if decision else None),
            created_at=now, updated_at=now,
        ))


@pytest.mark.anyio
async def test_claims_summary_endpoint(client_factory):
    from datetime import date, timedelta

    from app.services.claims_summary import policy_year_bounds

    client, _ = await client_factory()
    start, _end = policy_year_bounds(date.today(), date(2024, 4, 1))
    await _seed_claim("CLM-S1", "EMP002", start, "APPROVED", "1350.00")
    await _seed_claim("CLM-S2", "EMP002", start, "MANUAL_REVIEW", "900.00", claimed="1000")
    await _seed_claim("CLM-S3", "EMP002", start + timedelta(days=0), "REJECTED", "0", claimed="7500")
    await _seed_claim("CLM-OTHER", "EMP003", start, "APPROVED", "4000.00")  # another member — not included

    r = await client.get("/api/v1/members/emp002/claims-summary")
    assert r.status_code == 200
    s = r.json()
    assert (s["member_id"], s["total_claims"], s["approved"], s["under_review"], s["rejected"]) == ("EMP002", 3, 1, 1, 1)
    assert s["current_year"]["used"] == "1350.00"
    assert s["current_year"]["pending_review"] == "900.00"
    assert s["current_year"]["remaining"] == "48650.00"
    assert (await client.get("/api/v1/members/EMP999/claims-summary")).status_code == 404


def _tc004_responses():
    return [_classified("PRESCRIPTION"), _classified("HOSPITAL_BILL"), _PRESCRIPTION, _bill(total="1500.00")]


async def _submit_tc004(client, **extra):
    data = {"member_id": "EMP001", "policy_id": "PLUM_GHI_2024", "claim_category": "CONSULTATION",
            "treatment_date": "2024-11-01", "claimed_amount": "1500", **extra}
    r = await client.post("/api/v1/claims", data=data, files=_files("rx.pdf", "bill.pdf"))
    assert r.status_code == 201, r.text
    return r.json()


@pytest.mark.anyio
async def test_claims_api_fills_year_to_date_and_caps_at_remaining_annual_limit(client_factory):
    from datetime import date

    client, _ = await client_factory(_tc004_responses())
    # ₹49,000 already approved this policy year (Apr 2024 – Mar 2025) -> only ₹1,000 left.
    await _seed_claim("CLM-PRIOR", "EMP001", date(2024, 10, 10), "APPROVED", "49000.00", claimed="49000")
    body = await _submit_tc004(client)
    decision = body["decision"]
    assert decision["decision"] == "APPROVED"
    assert decision["approved_amount"] in ("900.00", "900")  # 1,000 cap, then 10% co-pay
    breakdown = body["financial_calculation_result"]
    assert breakdown["annual_limit_applied"] is True

    from app.repositories.claim_models import ClaimORM
    from app.repositories.database import get_session
    async with get_session() as session:
        row = await session.get(ClaimORM, body["claim_id"])
        assert str(row.ytd_claims_amount) in ("49000.00", "49000")


@pytest.mark.anyio
async def test_claims_api_explicit_year_to_date_is_still_respected(client_factory):
    from datetime import date

    client, _ = await client_factory(_tc004_responses())
    await _seed_claim("CLM-PRIOR", "EMP001", date(2024, 10, 10), "APPROVED", "49000.00", claimed="49000")
    body = await _submit_tc004(client, ytd_claims_amount="0")
    assert body["decision"]["approved_amount"] in ("1350.00", "1350")


@pytest.mark.anyio
async def test_claims_from_an_earlier_policy_year_do_not_reduce_the_limit(client_factory):
    from datetime import date

    client, _ = await client_factory(_tc004_responses())
    await _seed_claim("CLM-OLD", "EMP001", date(2024, 3, 20), "APPROVED", "49000.00", claimed="49000")
    await _seed_claim("CLM-PENDING", "EMP001", date(2024, 10, 12), "MANUAL_REVIEW", "40000.00", claimed="40000")
    body = await _submit_tc004(client)
    assert body["decision"]["decision"] == "APPROVED"
    assert body["decision"]["approved_amount"] in ("1350.00", "1350")


@pytest.mark.anyio
async def test_chat_gets_the_members_numbers_but_not_their_id(client_factory):
    from datetime import date

    from app.services.claims_summary import policy_year_bounds

    start, _ = policy_year_bounds(date.today(), date(2024, 4, 1))
    provider = _ChatProvider(_ANSWER)
    client = await _chat_client(client_factory, provider)
    await _seed_claim("CLM-SECRETX", "EMP001", start, "APPROVED", "1350.00")
    await client.post("/api/v1/assistant/chat", json={"message": "how much limit do I have left?", "member_id": "emp001"})
    req = provider.requests[0]
    prompt = req.messages[0].content
    assert "YOUR CLAIMS" in prompt
    assert '"used": "1350.00"' in prompt and '"remaining": "48650.00"' in prompt
    assert "EMP001" not in prompt and "emp001" not in prompt and "CLM-SECRETX" not in prompt
    assert "Rajesh" not in prompt
    assert "Quote its" in req.system_prompt or "quote exactly" in prompt


@pytest.mark.anyio
async def test_chat_without_member_id_has_no_claims_section(client_factory):
    provider = _ChatProvider(_ANSWER)
    client = await _chat_client(client_factory, provider)
    await client.post("/api/v1/assistant/chat", json={"message": "hello"})
    assert "YOUR CLAIMS" not in provider.requests[0].messages[0].content


@pytest.mark.anyio
async def test_claims_api_language_hi_sets_member_language_only(client_factory):
    client, _ = await client_factory(_tc004_responses())
    body = await _submit_tc004(client, language="hi")
    assert body["decision"]["decision"] == "APPROVED"          # decision/amount unaffected
    assert body["decision"]["approved_amount"] in ("1350.00", "1350")


@pytest.mark.anyio
async def test_claims_api_ignores_unknown_language(client_factory):
    client, _ = await client_factory(_tc004_responses())
    body = await _submit_tc004(client, language="xx")
    assert body["decision"]["approved_amount"] in ("1350.00", "1350")
