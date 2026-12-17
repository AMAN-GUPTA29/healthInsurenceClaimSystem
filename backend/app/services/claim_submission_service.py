"""
Shared "run a claim through the pipeline and persist it" step.

Extracted from POST /api/v1/claims so the Kavach conversational flow
submits through exactly the same code path — same ClaimsPipeline (all nine
stages, early stops, manual-review routing), same trace sink, same
ClaimRepository.save — instead of a parallel copy or an HTTP call back into
this server. The public behaviour of POST /api/v1/claims is unchanged.
"""

from __future__ import annotations

from app.domain.models import Claim
from app.domain.trace import TraceContext
from app.pipeline.pipeline import ClaimsPipeline
from app.repositories.claim_repository import ClaimRepository
from app.repositories.trace_repository import TraceRepository
from app.tracing.service import TraceService


async def run_and_persist_claim(
    claim: Claim,
    *,
    pipeline: ClaimsPipeline,
    claim_repository: ClaimRepository,
) -> Claim:
    tracer = TraceService(TraceContext.new(claim_id=claim.claim_id), sink=TraceRepository())
    claim = await pipeline.run(claim, tracer=tracer)
    await claim_repository.save(claim)
    return claim
