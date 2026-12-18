"""API v1 router — aggregates all v1 endpoints."""

from fastapi import APIRouter

from app.api.v1 import assistant_chat, claims, documents, evaluation, health, members, traces

router = APIRouter(prefix="/api/v1")
router.include_router(health.router)
router.include_router(traces.router)
router.include_router(claims.router)
router.include_router(evaluation.router)
router.include_router(members.router)
router.include_router(documents.router)
router.include_router(assistant_chat.router)
