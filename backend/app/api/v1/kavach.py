"""
Kavach AI conversational claim endpoints — /api/v1/kavach/*.

Identity: this app has no login, so the browser gets a random, opaque,
server-issued owner cookie (HttpOnly, SameSite, Secure on HTTPS). Only its
SHA-256 is stored. Every session, file and submission is bound to that
owner; another owner's session id simply returns 404. The member a session
acts for is the synthetic demo profile from settings — never a member id
sent by the client or proposed by the model.

CSRF: every state-changing request must carry `X-Kavach-Client: web` (a
custom header, which forces a CORS preflight that only allowed origins
pass) and, when the browser sends an Origin, it must be an allowed origin.
"""

from __future__ import annotations

import hashlib
import secrets
from typing import Awaitable, List, Optional, TypeVar

from fastapi import APIRouter, Depends, File, Request, Response, UploadFile
from fastapi.responses import JSONResponse, PlainTextResponse

from app.config.settings import get_settings
from app.kavach.models import (
    ConfirmRequest,
    CreateSessionRequest,
    DraftEditRequest,
    KavachSessionView,
    KavachStatusView,
    MessageRequest,
    PreferencesRequest,
    ReviewRequest,
    ReviewView,
)
from app.kavach.runtime import KavachRuntime, get_kavach_runtime
from app.kavach.service import KavachError, KavachService

router = APIRouter(prefix="/kavach", tags=["Kavach AI"])

OWNER_COOKIE = "kavach_owner"
OWNER_COOKIE_MAX_AGE = 30 * 24 * 3600
T = TypeVar("T")


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _service(rt: KavachRuntime = Depends(get_kavach_runtime)) -> KavachService:
    return KavachService(rt)


def require_same_origin(request: Request) -> None:
    if request.headers.get("x-kavach-client") != "web":
        raise KavachError(403, "MISSING_CLIENT_HEADER", "Requests must come from the Kavach web client.")
    origin = request.headers.get("origin")
    if origin:
        own = f"{request.url.scheme}://{request.url.netloc}"
        allowed = set(get_settings().cors_origins) | {own}
        if origin.rstrip("/") not in {o.rstrip("/") for o in allowed}:
            raise KavachError(403, "CROSS_ORIGIN", "Cross-origin requests are not allowed.")


def _owner(request: Request) -> str:
    token = request.cookies.get(OWNER_COOKIE)
    if not token or len(token) < 32:
        raise KavachError(401, "NO_SESSION", "Start a conversation first.")
    return _hash(token)


def _set_owner_cookie(request: Request, response: Response, token: str) -> None:
    settings = get_settings()
    secure = settings.kavach_cookie_secure
    if secure is None:
        secure = request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https"
    samesite = settings.kavach_cookie_samesite
    if samesite == "none":
        secure = True  # browsers reject SameSite=None without Secure
    response.set_cookie(OWNER_COOKIE, token, max_age=OWNER_COOKIE_MAX_AGE, httponly=True, secure=secure,
                        samesite=samesite, path="/api/v1/kavach")


async def _run(coro: Awaitable[T]) -> T | JSONResponse:
    try:
        return await coro
    except KavachError as exc:
        return JSONResponse(status_code=exc.status, content={"error": exc.code, "message": exc.message})


def _guarded(request: Request) -> Optional[JSONResponse]:
    try:
        require_same_origin(request)
    except KavachError as exc:
        return JSONResponse(status_code=exc.status, content={"error": exc.code, "message": exc.message})
    return None


def _owner_or_error(request: Request) -> str | JSONResponse:
    try:
        return _owner(request)
    except KavachError as exc:
        return JSONResponse(status_code=exc.status, content={"error": exc.code, "message": exc.message})


@router.get("/status", response_model=KavachStatusView, summary="Kavach mode and availability")
async def kavach_status(service: KavachService = Depends(_service)) -> KavachStatusView:
    return service.status()


@router.get("/catalog", summary="Claim categories and required documents, from the active policy")
async def kavach_catalog(language: str = "en", service: KavachService = Depends(_service)):
    return service.catalog(language)


@router.post("/sessions", response_model=KavachSessionView, summary="Start or resume a conversation")
async def create_session(request: Request, response: Response, body: CreateSessionRequest,
                         service: KavachService = Depends(_service)):
    if (err := _guarded(request)) is not None:
        return err
    token = request.cookies.get(OWNER_COOKIE)
    if not token or len(token) < 32:
        token = secrets.token_urlsafe(32)
    _set_owner_cookie(request, response, token)
    return await _run(service.create_or_resume(_hash(token), new=body.new, language=body.language))


@router.get("/sessions/{session_id}", response_model=KavachSessionView, summary="Get a conversation")
async def get_session(session_id: str, request: Request, service: KavachService = Depends(_service)):
    owner = _owner_or_error(request)
    if isinstance(owner, JSONResponse):
        return owner
    return await _run(service.view(session_id, owner))


@router.post("/sessions/{session_id}/messages", response_model=KavachSessionView, summary="Send a message")
async def send_message(session_id: str, body: MessageRequest, request: Request,
                       service: KavachService = Depends(_service)):
    if (err := _guarded(request)) is not None:
        return err
    owner = _owner_or_error(request)
    if isinstance(owner, JSONResponse):
        return owner
    return await _run(service.handle_message(session_id, owner, body))


@router.post("/sessions/{session_id}/documents", response_model=KavachSessionView, summary="Attach documents")
async def upload_documents(session_id: str, request: Request, documents: List[UploadFile] = File(...),
                           service: KavachService = Depends(_service)):
    if (err := _guarded(request)) is not None:
        return err
    owner = _owner_or_error(request)
    if isinstance(owner, JSONResponse):
        return owner
    limit = get_settings().max_upload_bytes
    files = []
    for upload in documents:
        content = await upload.read(limit + 1)  # bounded read; validate_upload rejects > limit
        files.append((upload.filename, upload.content_type, content))
    return await _run(service.upload(session_id, owner, files))


@router.delete("/sessions/{session_id}/documents/{file_id}", response_model=KavachSessionView,
               summary="Remove an attached document")
async def remove_document(session_id: str, file_id: str, request: Request,
                          service: KavachService = Depends(_service)):
    if (err := _guarded(request)) is not None:
        return err
    owner = _owner_or_error(request)
    if isinstance(owner, JSONResponse):
        return owner
    return await _run(service.remove_document(session_id, owner, file_id))


@router.patch("/sessions/{session_id}/draft", response_model=KavachSessionView, summary="Edit draft fields")
async def edit_draft(session_id: str, body: DraftEditRequest, request: Request,
                     service: KavachService = Depends(_service)):
    if (err := _guarded(request)) is not None:
        return err
    owner = _owner_or_error(request)
    if isinstance(owner, JSONResponse):
        return owner
    return await _run(service.edit_draft(session_id, owner, body))


@router.patch("/sessions/{session_id}/preferences", response_model=KavachSessionView, summary="Set language")
async def set_preferences(session_id: str, body: PreferencesRequest, request: Request,
                          service: KavachService = Depends(_service)):
    if (err := _guarded(request)) is not None:
        return err
    owner = _owner_or_error(request)
    if isinstance(owner, JSONResponse):
        return owner
    return await _run(service.set_language(session_id, owner, body.language))


@router.post("/sessions/{session_id}/review", response_model=ReviewView,
             summary="Open review: read-only preview + single-use confirmation token")
async def review(session_id: str, body: ReviewRequest, request: Request, service: KavachService = Depends(_service)):
    if (err := _guarded(request)) is not None:
        return err
    owner = _owner_or_error(request)
    if isinstance(owner, JSONResponse):
        return owner
    return await _run(service.review(session_id, owner, body.draft_version))


@router.post("/sessions/{session_id}/confirm", response_model=KavachSessionView,
             summary="Confirm and submit (explicit button only)")
async def confirm(session_id: str, body: ConfirmRequest, request: Request, service: KavachService = Depends(_service)):
    if (err := _guarded(request)) is not None:
        return err
    owner = _owner_or_error(request)
    if isinstance(owner, JSONResponse):
        return owner
    return await _run(service.confirm(session_id, owner, body.draft_version, body.confirmation_token,
                                      body.idempotency_key))


@router.get("/sessions/{session_id}/summary", summary="Download a redacted summary for support")
async def summary(session_id: str, request: Request, service: KavachService = Depends(_service)):
    owner = _owner_or_error(request)
    if isinstance(owner, JSONResponse):
        return owner
    result = await _run(service.summary_text(session_id, owner))
    if isinstance(result, JSONResponse):
        return result
    return PlainTextResponse(result, headers={
        "Content-Disposition": 'attachment; filename="kavach-claim-summary.txt"',
        "Cache-Control": "no-store",
    })


@router.delete("/sessions/{session_id}", status_code=204, summary="Delete a conversation")
async def delete_session(session_id: str, request: Request, service: KavachService = Depends(_service)):
    if (err := _guarded(request)) is not None:
        return err
    owner = _owner_or_error(request)
    if isinstance(owner, JSONResponse):
        return owner
    result = await _run(service.delete_session(session_id, owner))
    if isinstance(result, JSONResponse):
        return result
    return Response(status_code=204)
