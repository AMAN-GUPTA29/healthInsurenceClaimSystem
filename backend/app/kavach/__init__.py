"""
Kavach AI — conversational OPD claim preparation (Team RakshAI extension).

This package is an *extension* layered on top of the existing claims
engine (ClaimsPipeline and its nine stages). It never re-implements policy,
financial or decision logic: it only collects a draft through conversation,
checks evidence with the engine's own agents, and submits through the same
pipeline the multipart POST /api/v1/claims endpoint uses. See docs/KAVACH.md.
"""
