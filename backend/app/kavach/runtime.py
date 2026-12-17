"""
Kavach runtime wiring (FastAPI dependency).

Resolves, once per process, everything a Kavach request needs:
- mode: "live" (configured AI_PROVIDER/AI_MODEL — never a second provider)
  or the explicitly selected "offline_demo" (labelled deterministic mode).
- the planner for that mode,
- the synthetic demo PolicyRepository (its own policy_id and dates; the
  original policy_terms.json is never touched),
- private attachment storage,
- the claims pipeline, built by the SAME `get_claims_pipeline` factory the
  POST /api/v1/claims endpoint uses, just pointed at the demo policy and
  Kavach storage.

Tests override `get_kavach_runtime` with their own instance.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from functools import lru_cache
from typing import Callable, Optional

from app.config.settings import Settings, get_settings
from app.domain.models import Member
from app.domain.errors import AIProviderError
from app.kavach.clock import Clock, SystemClock
from app.kavach.planner import ModelPlanner, Planner, RuleBasedPlanner
from app.kavach.policy_facts import PolicyFacts
from app.pipeline.pipeline import ClaimsPipeline
from app.policy.policy_repository import PolicyRepository
from app.repositories.claim_repository import ClaimRepository
from app.repositories.kavach_repository import KavachRepository
from app.storage.document_storage import DocumentStorage, LocalFileDocumentStorage

OFFLINE_LABEL = "Offline demo mode — deterministic rules and a PDF text parser stand in for the AI model."
LIVE_LABEL = "Live mode — replies and document reading use the configured AI model."


@dataclass
class KavachRuntime:
    settings: Settings
    mode: str
    planner: Optional[Planner]
    ai_provider: Optional[object]
    unavailable_reason: Optional[str]
    policy_repository: PolicyRepository
    storage: DocumentStorage
    member: Member
    clock: Clock = field(default_factory=SystemClock)
    repo: KavachRepository = field(default_factory=KavachRepository)
    claim_repository: ClaimRepository = field(default_factory=ClaimRepository)
    pipeline_factory: Optional[Callable[[], ClaimsPipeline]] = None

    @property
    def facts(self) -> PolicyFacts:
        return PolicyFacts(self.policy_repository)

    @property
    def mode_label(self) -> str:
        return OFFLINE_LABEL if self.mode == "offline_demo" else LIVE_LABEL

    @property
    def available(self) -> bool:
        return self.planner is not None and self.ai_provider is not None

    def build_pipeline(self) -> ClaimsPipeline:
        if self.pipeline_factory is not None:
            return self.pipeline_factory()
        from app.api.deps import get_claims_pipeline

        return get_claims_pipeline(
            ai_provider=self.ai_provider,
            policy_repository=self.policy_repository,
            document_storage=self.storage,
            claim_repository=self.claim_repository,
        )


def build_runtime(settings: Settings) -> KavachRuntime:
    policy_repository = PolicyRepository(settings.kavach_policy_file_path)
    member = policy_repository.get_member(settings.kavach_demo_member_id)
    if member is None:
        raise RuntimeError(
            f"KAVACH_DEMO_MEMBER_ID '{settings.kavach_demo_member_id}' is not in {settings.kavach_policy_file_path}."
        )
    storage = LocalFileDocumentStorage(base_dir=settings.kavach_upload_dir)

    planner: Optional[Planner] = None
    provider = None
    reason: Optional[str] = None
    if settings.kavach_mode == "offline_demo":
        from app.kavach.offline_provider import OfflineDemoProvider

        provider = OfflineDemoProvider()
        planner = RuleBasedPlanner()
    else:
        from app.api.deps import get_ai_provider

        try:
            provider = get_ai_provider()
            planner = ModelPlanner(provider, timeout_seconds=settings.kavach_model_timeout_seconds)
        except AIProviderError:
            reason = (
                f"AI_PROVIDER '{settings.ai_provider.value}' has no API key configured. Set it in .env, "
                "or start with KAVACH_MODE=offline_demo for the labelled offline demo."
            )
    return KavachRuntime(
        settings=settings,
        mode=settings.kavach_mode,
        planner=planner,
        ai_provider=provider,
        unavailable_reason=reason,
        policy_repository=policy_repository,
        storage=storage,
        member=member,
    )


@lru_cache(maxsize=1)
def _runtime_singleton() -> KavachRuntime:
    return build_runtime(get_settings())


def get_kavach_runtime() -> KavachRuntime:
    return _runtime_singleton()
