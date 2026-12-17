"""
OPT-IN live smoke test for Kavach against the real configured AI provider.

Skipped by default — never spends API credits in automated runs. To run it
(synthetic data only), with AI_PROVIDER / AI_MODEL / the provider key in .env:

    $env:KAVACH_LIVE_SMOKE = "1"      # PowerShell
    python -m pytest tests/integration/test_kavach_live_smoke.py -v -s

It sends one Hinglish message and one synthetic PDF through the live
planner and the live document classifier/extractor, then prints what came
back. It does NOT submit a claim.
"""

from __future__ import annotations

import os
from datetime import timedelta

import pytest

pytestmark = pytest.mark.skipif(os.environ.get("KAVACH_LIVE_SMOKE") != "1",
                                reason="opt-in: set KAVACH_LIVE_SMOKE=1 to call the real AI provider")


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.mark.anyio
async def test_live_message_and_document(monkeypatch, tmp_path):
    from httpx import ASGITransport, AsyncClient

    from app.api.deps import _get_ai_provider_singleton
    from app.config.settings import get_settings
    from app.kavach.demo_files import build_demo_files
    from app.kavach.runtime import _runtime_singleton, build_runtime, get_kavach_runtime
    from app.repositories.database import close_database, init_database

    monkeypatch.setenv("KAVACH_MODE", "live")
    monkeypatch.setenv("KAVACH_UPLOAD_DIR", str(tmp_path / "uploads"))
    db = f"sqlite+aiosqlite:///{(tmp_path / 'smoke.db').as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db)
    get_settings.cache_clear()
    _get_ai_provider_singleton.cache_clear()
    _runtime_singleton.cache_clear()
    await init_database(db)

    rt = build_runtime(get_settings())
    assert rt.available, rt.unavailable_reason
    await rt.ai_provider.initialize()

    from app.main import create_app

    app = create_app()
    app.dependency_overrides[get_kavach_runtime] = lambda: rt
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test",
                           headers={"X-Kavach-Client": "web"}, timeout=180) as c:
        sid = (await c.post("/api/v1/kavach/sessions", json={})).json()["session_id"]
        v = (await c.post(f"/api/v1/kavach/sessions/{sid}/messages",
                          json={"client_message_id": "smoke-0000001",
                                "text": "Kal doctor ko 800 rupaye diye. Claim karna hai."})).json()
        print("\nREPLY:", v["messages"][-1]["text"])
        print("DRAFT:", v["draft"])
        assert v["draft"]["claimed_amount"] == "800.00"
        assert v["draft"]["claim_category"] == "CONSULTATION"

        rx = next(f for f in build_demo_files(rt.clock.today() - timedelta(days=1)) if f.name.startswith("01_"))
        v = (await c.post(f"/api/v1/kavach/sessions/{sid}/documents",
                          files=[("documents", ("rx.pdf", rx.content, "application/pdf"))])).json()
        print("DOCUMENT:", v["documents"][0])
        assert v["documents"][0]["detected_type"] == "PRESCRIPTION"

    await rt.ai_provider.close()
    await close_database()
    get_settings.cache_clear()
    _runtime_singleton.cache_clear()
