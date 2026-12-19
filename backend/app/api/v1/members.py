"""
Member lookup endpoint.

GET /api/v1/members/{member_id} — read-only. Returns the member's display
name and the policy they belong to, straight from policy_terms.json via the
same PolicyRepository the claims pipeline uses. No AI, no database, no
side effects. Used by the conversational assistant page to resolve a
member's policy_id once, at first visit.
"""

from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from datetime import date

from app.api.deps import ClaimRepositoryDep, PolicyRepositoryDep
from app.services.claims_summary import MemberClaimsSummary, load_member_summary

router = APIRouter()


class MemberLookupResponse(BaseModel):
    member_id: str
    name: str
    policy_id: str
    relationship: str


@router.get(
    "/members/{member_id}",
    response_model=MemberLookupResponse,
    summary="Look Up Member",
    description="Returns a member's name and policy_id from the configured policy. 404 if unknown.",
    tags=["Members"],
)
async def get_member(member_id: str, policy_repository: PolicyRepositoryDep) -> MemberLookupResponse:
    member = policy_repository.get_member(member_id.strip().upper())
    if member is None:
        raise HTTPException(status_code=404, detail=f"Member '{member_id}' was not found on this policy.")
    return MemberLookupResponse(
        member_id=member.member_id,
        name=member.name,
        policy_id=policy_repository.policy_id,
        relationship=member.relationship.value,
    )


@router.get(
    "/members/{member_id}/claims-summary",
    response_model=MemberClaimsSummary,
    summary="Member Claims Summary",
    description=(
        "Read-only. How many claims this member has made, how much of the annual OPD limit is used and "
        "left (current policy year), per-category usage and recent claims. Approved + partly approved "
        "claims count as used; claims under manual review are pending, not deducted."
    ),
    tags=["Members"],
)
async def get_member_claims_summary(
    member_id: str, policy_repository: PolicyRepositoryDep, claim_repository: ClaimRepositoryDep
) -> MemberClaimsSummary:
    normalized = member_id.strip().upper()
    if policy_repository.get_member(normalized) is None:
        raise HTTPException(status_code=404, detail=f"Member '{member_id}' was not found on this policy.")
    return await load_member_summary(claim_repository, policy_repository, normalized, date.today())
