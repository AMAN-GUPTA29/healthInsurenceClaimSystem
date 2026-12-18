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

from app.api.deps import PolicyRepositoryDep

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
