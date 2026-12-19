"""
Policy knowledge for the AI claims assistant.

Builds the ONE source-of-truth text the assistant may answer from, taken
from policy_terms.json — the same file the claims engine uses, so the
assistant can never describe a rule the engine doesn't apply.

Privacy: built from an ALLOWLIST. Only the sections named below are copied;
everything else is dropped, so a field added to policy_terms.json later is
never sent to the AI by accident. In particular these are never included:
  - members            (names, dates of birth, gender, join dates, dependents)
  - policy_holder      company name and employee count
  - fraud_thresholds   (telling members the fraud limits would help game them)
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict

from app.config.paths import resolve_source_file

# Top-level sections copied as they are.
ALLOWED_SECTIONS = (
    "policy_id",
    "policy_name",
    "insurer",
    "coverage",
    "opd_categories",
    "waiting_periods",
    "exclusions",
    "pre_authorization",
    "network_hospitals",
    "submission_rules",
    "document_requirements",
)
# From policy_holder, only the policy period — not the company details.
ALLOWED_POLICY_HOLDER_FIELDS = ("policy_start_date", "policy_end_date", "renewal_status")


def build_policy_knowledge(raw: Dict[str, Any]) -> Dict[str, Any]:
    """Return the allowlisted subset of a parsed policy_terms.json."""
    knowledge: Dict[str, Any] = {key: raw[key] for key in ALLOWED_SECTIONS if key in raw}
    holder = raw.get("policy_holder") or {}
    period = {key: holder[key] for key in ALLOWED_POLICY_HOLDER_FIELDS if key in holder}
    if period:
        knowledge["policy_period"] = period
    return knowledge


_PLAN_CATALOG = Path(__file__).with_name("plan_catalog.json")


@lru_cache(maxsize=1)
def plan_catalog_text() -> str:
    """General plan information for "what plans are there?" questions —
    illustrative demo content (see the file's _note). Never used to decide a
    claim; the member's own coverage always comes from policy_terms.json."""
    with open(_PLAN_CATALOG, "r", encoding="utf-8") as f:
        catalog = json.load(f)
    catalog.pop("_note", None)
    return json.dumps(catalog, ensure_ascii=False, indent=1)


@lru_cache(maxsize=4)
def policy_knowledge_text(policy_file_path: str) -> str:
    """The allowlisted policy as compact JSON text, cached per file path."""
    with open(resolve_source_file(policy_file_path), "r", encoding="utf-8") as f:
        raw = json.load(f)
    return json.dumps(build_policy_knowledge(raw), ensure_ascii=False, indent=1)
