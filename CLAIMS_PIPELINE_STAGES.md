# Kavach AI — The Claims Engine, Stage by Stage

How a health insurance (OPD) claim moves through the 9-stage pipeline: what each stage does, which rules it applies, which tools it calls, and how each outcome affects the claim's **confidence score** and final decision.

> Source of truth for this document: the code in `backend/app/` as of 19 Dec 2026 (`pipeline/pipeline.py`, `agents/*`, `policy/policy_engine.py`, `services/financial_calculation_service.py`). Policy numbers come from `policy_terms.json`. Where the code and older docs disagree, the code wins.

---

## Contents

1. [The big picture](#1-the-big-picture)
2. [Shared building blocks (tools)](#2-shared-building-blocks-tools)
3. [How confidence works — the short version](#3-how-confidence-works--the-short-version)
4. [Stage 1 — Claim Validation](#stage-1--claim-validation)
5. [Stage 2 — Document Verification](#stage-2--document-verification)
6. [Stage 3 — Cross-Document Validation](#stage-3--cross-document-validation)
7. [Stage 4 — Document Extraction](#stage-4--document-extraction)
8. [Stage 5 — Policy Evaluation](#stage-5--policy-evaluation)
9. [Stage 6 — Financial Calculation](#stage-6--financial-calculation)
10. [Stage 7 — Fraud Analysis](#stage-7--fraud-analysis)
11. [Stage 8 — Decision Generation](#stage-8--decision-generation)
12. [Stage 9 — Explanation](#stage-9--explanation)
13. [Confidence score — full reference](#13-confidence-score--full-reference)
14. [Failure handling and the trace](#14-failure-handling-and-the-trace)
15. [Worked examples (real runs)](#15-worked-examples-real-runs)
16. [Known gaps and limitations](#16-known-gaps-and-limitations)

---

## 1. The big picture

```
                 POST /api/v1/claims  (member, policy, category, date, amount, documents)
                                   │
   ┌───────────────────────────────▼────────────────────────────────┐
   │  GATES — stop early on a business problem                      │
   │   1. Claim Validation          deterministic                   │
   │   2. Document Verification     AI (per document)               │
   │   3. Cross-Document Validation deterministic                   │
   │   4. Document Extraction       AI (per document)               │
   └───────────────────────────────┬────────────────────────────────┘
                                   │ (all passed)
   ┌───────────────────────────────▼────────────────────────────────┐
   │  FINDINGS — never stop the claim, only report                  │
   │   5. Policy Evaluation         deterministic                   │
   │   6. Financial Calculation     deterministic (Decimal maths)   │
   │   7. Fraud Analysis            deterministic                   │
   └───────────────────────────────┬────────────────────────────────┘
                                   │
   ┌───────────────────────────────▼────────────────────────────────┐
   │  OUTCOME                                                        │
   │   8. Decision Generation       deterministic — THE decision     │
   │   9. Explanation               AI (writes it up; can't change it)│
   └────────────────────────────────────────────────────────────────┘
```

**Three kinds of stage**

| Kind | Stages | What a "problem" means |
|---|---|---|
| **Gate** | 1–4 | A business problem (missing document, wrong patient…) **stops the claim** with a clear message. Later stages are recorded as SKIPPED. |
| **Finding** | 5–7 | A failed rule is **reported**, not acted on. Stage 8 decides what it means. If a finding stage *crashes*, its result is left empty and the claim continues. |
| **Outcome** | 8–9 | Stage 8 always produces a decision (even if it has to fall back to MANUAL_REVIEW). Stage 9 writes the explanation and can never change the decision. |

**Who uses AI, and for what**

Only three stages call the AI model (Anthropic `claude-sonnet-5-5`, through the `AIProvider` interface):

| Stage | AI call | Purpose |
|---|---|---|
| 2 Document Verification | `analyze_document` — once per document | What type of document is this, is it readable, whose name is on it |
| 4 Document Extraction | `analyze_document` — once per supported document | Read the fields: dates, diagnosis, line items, totals, hospital… |
| 9 Explanation | `generate_structured` — once per claim | Turn the already-made decision into plain language |

**The AI never decides the claim and never computes money.** Coverage, limits, payable amounts and the decision itself are all deterministic Python.

**Claim status values** the pipeline can end with:

| Status | When |
|---|---|
| `BLOCKED` | Stopped at stage 1, 2 (missing/wrong documents) or 3, or a technical failure in stages 1–4 |
| `DOCUMENTS_PENDING` | Stopped at stage 2 because a document is unreadable — re-upload needed |
| `DECIDED` | Reached stage 8 and got a decision |
| `PROCESSING` | Only if no decision agent is configured (not the case in production) |

---

## 2. Shared building blocks (tools)

These are the "tools" stages call. None of them is an AI agent.

| Tool | What it provides | Used by |
|---|---|---|
| **`PolicyRepository`** | Read-only view of `policy_terms.json`: members, policy id/dates, categories and their terms, document requirements, limits, waiting periods, exclusions, network hospitals, fraud thresholds | Stages 1, 2, 5, 7 |
| **`AIProvider`** (Anthropic adapter) | `analyze_document` (multimodal: PDF/JPG/PNG bytes → structured JSON), `generate_structured` (text → structured JSON) | Stages 2, 4, 9 |
| **`DocumentStorage`** | Reads the uploaded file bytes by reference | Stages 2, 4 |
| **`ClaimRepository`** | The member's earlier claims from the database (claim history) | Stage 7 |
| **`TraceService`** | Records STARTED / COMPLETED / FAILED / SKIPPED / WARNING events per stage, with metadata, confidence and AI call details | The pipeline, around every stage |

**Key policy numbers** (from `policy_terms.json`)

| Setting | Value |
|---|---|
| Policy period | 2024-04-01 → 2026-12-31 |
| Minimum claim | ₹500 |
| Per-claim limit | ₹5,000 |
| Annual OPD limit | ₹50,000 |
| Submission deadline | 30 days from treatment |
| Waiting periods | Initial 30 days · pre-existing 365 · diabetes/hypertension/thyroid 90 · maternity 270 · mental health 180 · obesity/hernia/cataract 365 · joint replacement 730 |
| Fraud thresholds | Same-day claims > 2 · monthly claims > 6 · high-value ≥ ₹25,000 · auto manual review > ₹25,000 |

| Category | Sub-limit | Co-pay | Network discount | Required documents | Optional |
|---|---|---|---|---|---|
| Consultation | ₹2,000 | 10% | 20% | Prescription, Hospital bill | Lab report, Diagnostic report |
| Diagnostic | ₹10,000 | 0% | 10% | Prescription, Lab report, Hospital bill | Discharge summary |
| Pharmacy | ₹15,000 | 0% | — | Prescription, Pharmacy bill | — |
| Dental | ₹10,000 | 0% | — | Hospital bill | Prescription, Dental report |
| Vision | ₹5,000 | 0% | — | Prescription, Hospital bill | — |
| Alternative medicine | ₹8,000 | 0% | — | Prescription, Hospital bill | — |

---

## 3. How confidence works — the short version

- Every stage that produces evidence reports its own confidence between **0.0 and 1.0**.
- Stage 8 takes the **lowest** confidence of all stages that ran (*"minimum wins"*).
- It then subtracts **0.15 for every stage that is missing** (crashed or produced nothing).
- Certain decisions **cap** the confidence: insufficient evidence → max 0.30; fraud review → max 0.50.
- If the final confidence is **below 0.50**, an approval is turned into **MANUAL_REVIEW** instead.
- The explanation (stage 9) reports confidence but **never changes** the decision's confidence.

Full table and formula in [section 13](#13-confidence-score--full-reference).

---

## Stage 1 — Claim Validation

**File:** `app/agents/claim_validation_agent.py` · **AI:** none · **Type:** gate

**Question it answers:** *Is this claim even worth looking at the documents for?*

### Rules

| Rule | Check | Error code |
|---|---|---|
| Member exists | `member_id` is on the policy (`PolicyRepository.get_member`) | `MEMBER_NOT_FOUND` |
| Policy matches | `policy_id` equals the configured policy (`PLUM_GHI_2024`) | `POLICY_NOT_FOUND` |
| Category exists | The category is defined in `policy_terms.json` | `UNSUPPORTED_CATEGORY` |
| Minimum amount | `claimed_amount` ≥ ₹500 | `BELOW_MINIMUM_AMOUNT` |
| Date not in future | Enforced earlier by the request model itself (`ClaimSubmission` validator) | (422 from the API) |

All checks run (not first-error-wins), so the member sees every problem at once.

### Tools called
- `PolicyRepository` — member lookup, policy id, categories, minimum amount.

### Output
`ValidationResult { valid, errors[], warnings[], member }`.
The resolved **member** (name, join date, relationship) is copied onto the claim so stages 3, 5 and 7 can use it without a second lookup.

### Effect on the claim
- **Any error →** claim `BLOCKED` at `CLAIM_VALIDATION`, message = the error text(s); stages 2–9 SKIPPED.
- **Valid →** continue.

### Effect on confidence
**None.** This stage has no confidence value. (It only decides go / stop.)

---

## Stage 2 — Document Verification

**File:** `app/agents/document_verification_agent.py` · **AI:** yes, one call per document · **Type:** gate

**Question it answers:** *What documents did we actually receive, are they the right ones for this category, and can we read them?*

### How it works
1. **Classify every document from its real content.**
   For each upload it reads the bytes (`DocumentStorage.read`) and calls `AIProvider.analyze_document`. The AI returns:
   - `document_type` — one of PRESCRIPTION, HOSPITAL_BILL, PHARMACY_BILL, LAB_REPORT, DIAGNOSTIC_REPORT, DENTAL_REPORT, DISCHARGE_SUMMARY, PRE_AUTH_LETTER, UNKNOWN
   - `quality` — GOOD, LOW_QUALITY (readable but imperfect), PARTIAL (some parts cut off), UNREADABLE, or UNKNOWN
   - `patient_name` — or empty if none is legible (it is told never to invent one)
   - `confidence` — 0.0–1.0
   - `reasoning` — one sentence

   The prompt (`app/ai/prompts/document_verification.py`) gives detailed rules: billing structure (itemised charges, totals) means a **bill** even if clinical words appear; a lab-issued structure (Sample ID, NABL, result/range table) means **LAB_REPORT**; a narrative report without that is **DIAGNOSTIC_REPORT**; when unsure, prefer **UNKNOWN** and a **lower confidence**. The **file name is never trusted** as evidence.

   *Fallback:* if a document has no stored bytes, it classifies from file name + declared type with `generate_structured` (not used for real uploads). *Evaluation:* test fixtures can supply a classification directly, in which case no AI call is made.

2. **Compare with what the category needs** (`PolicyRepository.get_document_requirements`):
   - **missing** = required types not received
   - **wrong** = received types that are neither required nor optional
   - **quality issues** = documents classified UNREADABLE or PARTIAL

3. **Verdict** (in this order):

| Condition | Status | Claim outcome |
|---|---|---|
| Any document UNREADABLE or PARTIAL (LOW_QUALITY still passes) | `NEEDS_RESUBMISSION` | `DOCUMENTS_PENDING` — "Your Pharmacy Bill could not be read. Please re-upload…" |
| A required document is missing | `BLOCKED` | `BLOCKED` — "You uploaded: 2 Prescription documents. A Hospital Bill is required for a Consultation claim…" |
| Otherwise | `PASS` | continue (an *extra* unexpected document only produces a note, it doesn't block) |

Messages are built from the structured result — never a hard-coded per-case string.

### Tools called
- `DocumentStorage.read` (each document)
- `AIProvider.analyze_document` (each document)
- `PolicyRepository.get_document_requirements`

### Output
`DocumentVerificationResult { status, required/received/missing/wrong documents, quality_issues, classifications[], user_message, confidence, ai_calls[] }`.
The classifications are written back onto each document (`detected_type`, `quality`, `patient_name`, `confidence`), so the rest of the pipeline and the API see what the AI found.

### Effect on confidence
**Stage confidence = the lowest per-document classification confidence.**
Example: prescription 0.98, bill 0.95 → stage confidence **0.95**.
This value later feeds the decision's "minimum wins" calculation, so **one uncertain document lowers the whole claim's confidence**.
If no AI call ran (fixture data), the confidence is empty and simply not counted.

---

## Stage 3 — Cross-Document Validation

**File:** `app/agents/cross_document_validation_agent.py` · **AI:** none · **Type:** gate

**Question it answers:** *Do all documents belong to the same person — and is that person the member who is claiming?*

It only compares the patient names Stage 2 already read. Names are compared **case- and space-insensitively, not fuzzily** ("Rajesh Kumar" = "rajesh  kumar", but "R. Kumar" ≠ "Rajesh Kumar").

### Rules (checked in this order — the most specific problem wins)

| # | Check | Result if it fails |
|---|---|---|
| — | No document has a legible name (real AI run, member known) | BLOCKED — "None of the uploaded documents show a legible patient name…" |
| a | **Documents agree with each other** | BLOCKED — "The documents appear to belong to different patients. Prescription: Rajesh Kumar; Hospital Bill: Arjun Mehta…" |
| b | **That person is the claiming member** | BLOCKED — "The uploaded documents identify the patient as Vikram Joshi, but this claim is for Rajesh Kumar (EMP001)…" |
| c | **Every document shows a name** (not just one) | BLOCKED — "Pharmacy Bill does not show a legible patient name, so we can't confirm every uploaded document belongs to…" |
| — | Otherwise | PASS |

Rule (c) exists because a bill with no visible name is exactly the document whose amount is about to be paid; another document having a name doesn't prove the bill belongs to the member. Evaluation fixtures are exempt from (c), because fixture data often has no names by design.

A detected problem is a normal **result**, not an error — it goes through the early-stop path, not the failure path.

### Tools called
None (uses Stage 2's classifications and Stage 1's member).

### Effect on the claim
Any rule failing → `BLOCKED` at `CROSS_DOCUMENT_VALIDATION`, stages 4–9 SKIPPED.

### Effect on confidence
- On a **BLOCKED** result, confidence = the lowest confidence among the named documents (the claim stops anyway, so it's informational).
- On a **PASS**, the current code sets **no confidence value** — so this stage normally contributes nothing to the decision's confidence. (See [gaps](#16-known-gaps-and-limitations).)

---

## Stage 4 — Document Extraction

**File:** `app/agents/document_extraction_agent.py` · **AI:** yes, one call per supported document · **Type:** gate (only a crash stops the claim)

**Question it answers:** *What information is actually written in each document?*

It runs **after** the three early checks on purpose: extraction is the slowest and most expensive step, so a claim that would stop anyway never pays for it.

### How it works
For each document, by its detected type, it builds a type-specific prompt (`app/ai/prompts/*_extraction.py`) and calls `AIProvider.analyze_document` with the real bytes:

| Document type | Fields extracted (main ones) | "Document date" used |
|---|---|---|
| Prescription | patient (name, age, gender, DOB), date, doctor (name, registration no., specialisation, clinic), diagnosis, treatment, medications, investigations, signature/stamp present | prescription date |
| Hospital bill | patient, hospital name, bill no., bill date, admission/discharge dates, doctor, **line items**, subtotal, discount, tax, **total** | bill date |
| Pharmacy bill | patient, pharmacy, bill no., bill date, **items**, subtotal, tax, **total** | bill date |
| Lab report | patient, referring doctor, sample/report dates, **tests** (result, unit, range, abnormal flag), lab, pathologist, registration | report date (else sample date) |
| Dental report | patient, dentist, date, diagnosis, procedure, treatment, **amount**, notes | date on document |
| Discharge summary | patient, hospital, admission/discharge dates, diagnosis, procedure, doctor, instructions, **total amount** | discharge date (else admission) |

Every extraction also returns **`confidence`**, **`warnings`** (what was unclear) and **`evidence`** (2–5 verbatim quotes backing key fields).

Common prompt rules (`extraction_common.py`): if a field isn't present or legible, return empty — **never guess**; uncertain readings must carry a warning; blurry or cut-off documents must get a **lower confidence**; the file name is context only, not evidence.

**Not extracted:** DIAGNOSTIC_REPORT, PRE_AUTH_LETTER, UNKNOWN — recorded as *skipped*, not as failures.

**Failure isolation:** if one document's extraction fails (AI timeout, unparseable answer, no stored bytes), it's recorded as a per-document **failure** and the other documents continue. The stage itself does not stop the claim for this.

### Tools called
- `DocumentStorage.read`
- `AIProvider.analyze_document` (per supported document)

### Output
`ClaimExtractionResult { extractions[], failures[], skipped[], confidence, has_failures, ai_calls[] }`.
Stages 5, 6 and 7 read diagnosis text, line items, totals, hospital name, doctor registration numbers and bill dates from here.

### Effect on confidence
- **Stage confidence = the lowest per-document extraction confidence.**
- **Any per-document failure** marks `DOCUMENT_EXTRACTION` as **degraded** → the decision's confidence gets an extra **−0.15** ([section 13](#13-confidence-score--full-reference)).
- If the whole stage is missing, it's also counted as degraded (−0.15).

---

## Stage 5 — Policy Evaluation

**File:** `app/policy/policy_engine.py` · **AI:** none · **Type:** finding

**Question it answers:** *Which policy rules does this claim pass or fail?*

It never decides the claim. It produces a list of **rule findings**, each `PASSED`, `FAILED`, `WARNING` (can't be determined — never guessed) or `NOT_APPLICABLE`, with **evidence** text, plus summary flags for Stage 8.

### Rules

**A. Policy validity and amounts**

| Rule | Logic | If it fails |
|---|---|---|
| `POLICY_ID_MATCH` | Submitted policy id = configured one | FAILED |
| `POLICY_ACTIVE` | Treatment date within 2024-04-01 … 2026-12-31 and policy ACTIVE | FAILED |
| `<CATEGORY>_COVERED` (e.g. `CONSULTATION_COVERED`) | Category's `covered` flag | FAILED |
| `SUBMISSION_DEADLINE` | Days from treatment to submission (claim creation time) ≤ 30 | FAILED (old test documents always fail this) |
| `MINIMUM_CLAIM_AMOUNT` | ≥ ₹500 | FAILED |
| `PER_CLAIM_LIMIT` | ≤ ₹5,000 | FAILED |
| `ANNUAL_OPD_LIMIT` | year-to-date + claim ≤ ₹50,000 | FAILED |
| `SUB_LIMIT` | claim ≤ category sub-limit | FAILED |
| `COPAY` | Informational — records the category's co-pay % | always PASSED |

**B. Network hospital**

| Rule | Logic |
|---|---|
| `NETWORK_HOSPITAL` | Hospital name is taken from the **extracted bill** (preferred) or the form field. Matched against `network_hospitals` after normalising case, spaces, full stops and commas — **exact match only, no fuzzy matching**. Network → PASSED; known non-network → NOT_APPLICABLE; **no name found → WARNING** (status unknown, not assumed either way). |

**C. Waiting periods** (uses the member's **join date** from Stage 1)

| Rule | Logic |
|---|---|
| `INITIAL_WAITING_PERIOD` | Days from join date to treatment ≥ 30 |
| `PRE_EXISTING_CONDITION_WAITING_PERIOD` | Always **WARNING** — the system has no prior-diagnosis history, so it can't know. Left for manual review. |
| `WAITING_PERIOD_<CONDITION>` | If extracted diagnosis/treatment text contains a listed condition (whole-word match, e.g. "diabetes", or an alias like "T2DM", "HTN", "hypothyroidism", "knee replacement", "pregnancy", "depression") → days since joining ≥ that condition's period (e.g. diabetes 90) |

"Hernia" does **not** match "herniation" (whole-word matching was added after a real false positive).

**D. Exclusions** (on extracted diagnosis / treatment / procedure text)

| Rule | Logic |
|---|---|
| `EXCLUSION_CONDITIONS` | Hand-curated keywords per excluded condition — e.g. obesity → "obesity", "weight loss program"; bariatric → "bariatric"; cosmetic → "cosmetic", "aesthetic procedure"; substance abuse → "de-addiction", "alcohol dependence"; infertility → "ivf"… A match → FAILED. No clinical text → NOT_APPLICABLE (never a false PASS). |
| `EXCLUSION_DENTAL` | Dental claims: text matches a dental exclusion (teeth whitening, orthodontic, cosmetic dental) |
| `EXCLUSION_VISION` | Vision claims: text matches a vision exclusion |

**E. Pre-authorisation**

| Rule | Logic |
|---|---|
| `PRE_AUTHORIZATION` | Required if the category requires it, **or** the amount exceeds the category's pre-auth threshold (Diagnostic: ₹10,000), **or** the extracted text names a high-value test (MRI, CT Scan, PET Scan). **Provided** = one of the uploaded documents was classified as a `PRE_AUTH_LETTER`. Required + provided → PASSED; required + not provided → FAILED; not required → NOT_APPLICABLE. |

**F. Supporting documents and practitioner**

| Rule | Logic |
|---|---|
| `PRESCRIPTION_REQUIRED` | If the category requires a prescription, one must be among the documents |
| `DENTAL_REPORT_REQUIRED` | Dental only — missing report is a **WARNING** (it's optional in document requirements) |
| `REGISTERED_PRACTITIONER` | Alternative medicine only — a doctor registration number must be found in the extraction, else WARNING |
| `SESSION_LIMIT` | Alternative medicine only — always WARNING (session counts aren't tracked yet) |

**G. Line items** (Dental and Vision only)
Each bill line item is checked against the category's **excluded procedures/items** list (e.g. "Teeth Whitening", "Veneers", "Orthodontic Treatment (Braces)"). Each gets `excluded: true/false`. If any is excluded, `exclusion_applies` becomes true — but Stage 8 treats this as a **partial** approval, not a rejection.

### Tools called
- `PolicyRepository` (category terms, limits, waiting periods, exclusions, network hospitals)
- Reads Stage 1's member and Stage 4's extraction (no AI calls)

### Output
`PolicyEvaluationResult { covered, findings[], passed_rules[], failed_rules[], warnings[], requires_pre_authorization, pre_authorization_provided, waiting_period_applies, exclusion_applies, is_network_hospital, sub_limit, per_claim_limit, annual_opd_limit, copay_percent, network_discount_percent, line_item_findings[], confidence }`

### Effect on confidence
Starts at **1.0** and is lowered only in two cases:

| Situation | Policy confidence |
|---|---|
| Member identity unavailable (shouldn't happen) | **0.5** |
| Hospital name unknown (`NETWORK_HOSPITAL` WARNING) **and** this category has a network discount **and** the claim isn't going to be rejected anyway (no claim-level exclusion, waiting period, missing pre-auth, or per-claim-limit breach) | **0.6** — because the payable amount might be wrong |
| Otherwise | **1.0** |

So a consultation bill with an unreadable hospital name typically ends up with policy confidence 0.6 and the claim's confidence ≤ 0.6. Failed rules themselves do **not** lower confidence; they're facts for Stage 8.

---

## Stage 6 — Financial Calculation

**File:** `app/services/financial_calculation_service.py` · **AI:** none · **Type:** finding (needs Stage 5's result; skipped if Stage 5 produced none)

**Question it answers:** *If this claim is approved, what is the payable amount?* (It doesn't approve anything.)

All money uses `decimal.Decimal`, rounded half-up to paise. **No AI output is ever used as an authoritative amount** — an extracted bill total is evidence, compared for warnings, never substituted.

### Calculation order

| Step | What happens |
|---|---|
| 0. Eligible amount | **Dental/Vision with line items:** sum of the line items that are **not excluded**. **Everything else:** the **claimed amount** (typed by the member). |
| 1. Network discount | If network hospital and the category has a discount: `eligible × discount%` is deducted (Consultation 20%, Diagnostic 10%). |
| 2. Sub-limit / per-claim limit | **Informational only — not applied as caps here.** (The official test cases TC006/TC010 pay amounts above these limits; the per-claim limit is instead a reject gate in Stage 8.) |
| 3. Annual OPD limit | Capped at `₹50,000 − year-to-date claims`. |
| 4. Co-pay | `amount × copay%` deducted (Consultation 10%). |
| = Payable amount | |

Every step is written into `calculation_steps` (shown in the trace and the explanation).

**Bill reconciliation (warnings only):**
- line items don't add up to the bill's printed total (more than ₹1 difference), or
- the bill total differs from the claimed amount / eligible sum by more than ₹1
→ a warning is recorded; nothing is corrected silently.

**Example (TC010, network hospital):** ₹4,500 → −20% network discount = ₹3,600 → −10% co-pay = **₹3,240**.

### Tools called
None (pure arithmetic on the claim and Stage 5's result).

### Output
`FinancialBreakdown { claimed_amount, eligible_amount, network_discount_percent/amount, amount_after_network_discount, sub_limit(_applied), per_claim_limit(_applied), annual_opd_limit, annual_limit_applied, amount_after_limits, copay_percent/amount, payable_amount, currency, calculation_steps[], warnings[], confidence }`

### Effect on confidence
| Situation | Financial confidence |
|---|---|
| Any reconciliation warning (bill total ≠ items, or ≠ claimed amount) | **0.7** |
| No warnings | **1.0** |

So a claimed amount that doesn't match the bill pulls the whole claim's confidence down to at most 0.7.

---

## Stage 7 — Fraud Analysis

**File:** `app/agents/fraud_analysis_agent.py` · **AI:** none · **Type:** finding

**Question it answers:** *Are there patterns that need a human to look before we pay?*

All checks are deterministic thresholds from `policy_terms.json` → `fraud_thresholds`.

### Claim history
- Real API: the member's earlier claims from the database (`ClaimRepository.list_by_member`, excluding this claim). **Every** earlier claim counts, including ones that were blocked.
- Evaluation: test cases can supply history directly (e.g. TC009).

### Rules

| Flag | Rule | Forces manual review? |
|---|---|---|
| `TREATMENT_DATE_MISMATCH` | The claimed treatment date matches **no date on any bill** (hospital/pharmacy/dental bill, discharge summary; the admission–discharge span counts). Prescriptions are not compared — they're often dated before the visit. No extracted bill date → no comparison. | **Yes** |
| `SAME_DAY_CLAIMS_LIMIT_EXCEEDED` | Claims for this member on the same treatment date (including this one) **> 2**. If the claimed date doesn't match the bill, it's also counted on the **bill's** date and the higher count is used — so a wrong date can't hide a same-day pattern. | **Yes** |
| `MONTHLY_CLAIMS_LIMIT_EXCEEDED` | Claims in the same calendar month **> 6** (same bill-date rule) | **Yes** |
| `HIGH_VALUE_CLAIM` | Claimed amount **≥ ₹25,000** | No (raises risk to MEDIUM) |
| `AUTO_MANUAL_REVIEW_THRESHOLD_EXCEEDED` | Claimed amount **> ₹25,000** | **Yes** |

**Risk level:** HIGH if manual review is required; MEDIUM if only high-value; otherwise LOW.

### Tools called
- `PolicyRepository.fraud_thresholds`
- `ClaimRepository.list_by_member`
- Reads Stage 4's extracted bill dates

### Output
`FraudAnalysisResult { risk_level, flags[] (code, message, evidence), deterministic_thresholds_triggered[], same_day_claim_count, monthly_claim_count, is_high_value, requires_manual_review, ai_risk_score (unused — reserved for a future AI signal), confidence }`

### Effect on confidence
- Fraud's own confidence is always **1.0** (the checks are exact counts).
- But if `requires_manual_review` is true, Stage 8 sends the claim to **MANUAL_REVIEW** and **caps the decision confidence at 0.5**.

---

## Stage 8 — Decision Generation

**File:** `app/agents/decision_generation_agent.py` · **AI:** none · **Type:** outcome — **the** decision

**Question it answers:** *APPROVED, PARTIAL, REJECTED or MANUAL_REVIEW — and how much?*

It does no policy or money calculations of its own; it combines Stages 5–7 (and Stage 4's health) using fixed precedence rules.

### Step 1 — compute the confidence first
See [section 13](#13-confidence-score--full-reference): lowest stage confidence − 0.15 per missing stage.

### Step 2 — apply the rules in order (first one that fires decides)

| Order | Rule | Decision | Reason code | Approved amount | Confidence |
|---|---|---|---|---|---|
| 1 | Policy result **or** financial result missing | **MANUAL_REVIEW** | `MANUAL_REVIEW_INSUFFICIENT_EVIDENCE` | none | **min(conf, 0.30)** |
| 3 | Claim-level **exclusion** applies (and it's *not* just an excluded line item) | **REJECTED** | `REJECTED_EXCLUDED_CONDITION` | ₹0 | conf |
| 4 | **Waiting period** not over | **REJECTED** | `REJECTED_WAITING_PERIOD` | ₹0 | conf |
| 5 | **Pre-authorisation** required but not provided | **REJECTED** | `REJECTED_PRE_AUTH_MISSING` | ₹0 | conf |
| 5.5 | Claimed amount **> per-claim limit (₹5,000)** — only if no rule 3–5 reason already applies **and** the claim isn't a partial (line-item) one | **REJECTED** | `REJECTED_PER_CLAIM_EXCEEDED` | ₹0 | conf |
| 6 | Fraud says **manual review required** | **MANUAL_REVIEW** | `MANUAL_REVIEW_FRAUD` | the calculated payable (for reference) | **min(conf, 0.50)** |
| 7 | Payable amount ≤ 0 | **REJECTED** | `REJECTED_ZERO_PAYABLE` | ₹0 | conf |
| 8 | Eligible amount < claimed amount (excluded line items) | **PARTIAL** | `PARTIAL_LINE_ITEM_EXCLUSION` | payable | conf |
| 9 | Otherwise | **APPROVED** | `APPROVED_FULL` | payable | conf |
| 10 | If rule 8 or 9 fired **but confidence < 0.50** | **MANUAL_REVIEW** | `MANUAL_REVIEW_LOW_CONFIDENCE` | payable (kept) | conf |

Notes:
- Rules 3, 4 and 5 are **collected together**: if several apply, all reasons are listed (reason code uses the first).
- **Rejections beat fraud:** a claim that must be rejected is rejected even if it also has fraud flags — there's nothing to review.
- **Network discount and co-pay don't make a claim "partial".** Only excluded line items do (TC010 is a full approval at ₹3,240 on a ₹4,500 claim).
- For partial claims, each line item gets its own decision (approved, or rejected as `EXCLUDED_PROCEDURE`).

### Other fields set
`degraded_components` (missing/failed stages), `manual_review_recommended` and `has_component_failures` (true if any stage is degraded), `fraud_signals` (the fraud flags), `financial_breakdown`, `line_item_decisions`, a short `explanation` and `member_facing_message` (replaced by Stage 9 if the AI explanation succeeds).

### Safety net
If this agent ever crashed (it's pure Python, so it shouldn't), the pipeline substitutes **MANUAL_REVIEW**, reason `MANUAL_REVIEW_DECISION_GENERATION_FAILED`, confidence **0.0** — a claim that reaches this stage always gets a decision.

### Tools called
None.

---

## Stage 9 — Explanation

**File:** `app/agents/explanation_agent.py` · **AI:** yes, one `generate_structured` call · **Type:** outcome (write-up only)

**Question it answers:** *How do we explain this decision to the member and to the operations team?*

### What the AI sees
Only a compact evidence summary (`_build_evidence`): decision, reason code, claimed/approved amounts, rejection reasons, confidence, degraded components, line-item decisions, policy summary (failed rules, warnings, waiting period/exclusion/pre-auth/network flags), financial summary (eligible, discount %, co-pay %, payable, calculation steps, warnings), fraud summary (risk level, flags), and document extraction failures.
It **never** sees raw documents, file storage references, full extraction data, API keys or trace ids.

### What the AI must do (prompt rules, `app/ai/prompts/explanation.py`)
- Explain the decision — **never contradict it, never offer an alternative opinion**
- **Never recalculate** money; use only the figures in the evidence
- Never invent facts; if fraud flags are empty, don't mention fraud; don't mention anything not in the evidence

### Output
`ExplanationResult { member_summary, operations_summary, key_reasons[], deductions[], policy_findings[], warnings[], next_action, source (AI | FALLBACK), degraded, confidence, ai_calls[] }`
On success, the decision's `member_facing_message` and `explanation` are replaced with the AI's `member_summary` and `operations_summary`.

### If the AI fails
The agent **never raises**. On any problem (no provider, timeout, invalid response) it returns a deterministic **fallback** built from the decision itself (member message, explanation, rejection reasons, fraud flags, calculation steps), marked `source = FALLBACK`, `degraded = true`. The decision is never touched.

### Effect on confidence
| Situation | Explanation confidence |
|---|---|
| AI explanation succeeded | = the decision's confidence |
| Fallback used | **min(decision confidence, 0.6)** |

This is the explanation's own score (shown in the trace). It **does not change** the decision or the decision's `confidence_score`.

---

## 13. Confidence score — full reference

### Per-stage confidence

| Stage | Confidence value | What lowers it |
|---|---|---|
| 1 Claim Validation | — (none) | — |
| 2 Document Verification | lowest AI classification confidence across documents | an unclear / low-quality document |
| 3 Cross-Document Validation | lowest named-document confidence on a BLOCKED result; **none on PASS** | (claim stops anyway) |
| 4 Document Extraction | lowest AI extraction confidence across documents | blurry, cut-off or ambiguous fields; any per-document failure also counts as *degraded* |
| 5 Policy Evaluation | 1.0, or 0.6, or 0.5 | 0.6: hospital name unknown and the network discount could change the amount · 0.5: member unknown |
| 6 Financial Calculation | 1.0 or 0.7 | 0.7: bill total ≠ line items or ≠ claimed amount |
| 7 Fraud Analysis | always 1.0 | (but manual-review flags cap the decision at 0.5) |
| 8 Decision | see formula below | |
| 9 Explanation | decision confidence, or min(…, 0.6) on fallback | AI explanation failed |

### The decision's confidence formula

```
scores   = confidences of stages 2, 3, 4, 5, 6, 7 that actually produced a value
degraded = stages missing or failed among: 4 (also if any document failed), 5, 6, 7

confidence = max(0,  min(scores)  −  0.15 × len(degraded))

then, depending on the decision:
   insufficient evidence (rule 1)  →  confidence = min(confidence, 0.30)
   fraud manual review   (rule 6)  →  confidence = min(confidence, 0.50)
   approve / partial and confidence < 0.50  →  becomes MANUAL_REVIEW (rule 10)
```

### Quick examples

| Situation | Stage scores | Degraded | Decision confidence | Result |
|---|---|---|---|---|
| Clean claim, clear documents | verification 0.95, extraction 0.95, policy 1.0, financial 1.0, fraud 1.0 | 0 | **0.95** | APPROVED |
| Hospital name unreadable on a consultation bill | …, policy **0.6** | 0 | **0.60** | APPROVED (still ≥ 0.5) |
| Claimed amount ≠ bill total | …, financial **0.7** | 0 | **0.70** | APPROVED |
| One document's extraction failed | extraction 0.9 | 1 (extraction) | 0.9 − 0.15 = **0.75** | APPROVED, manual review *recommended* |
| Fraud stage crashed | 0.95 | 1 (fraud) | **0.80** | APPROVED, manual review recommended (TC011 pattern) |
| Unknown hospital (0.6) **and** an extraction failure | min 0.6 | 1 | 0.6 − 0.15 = **0.45** | **MANUAL_REVIEW (low confidence)** |
| Same-day claims over the limit | 0.95 | 0 | min(0.95, 0.5) = **0.50** | MANUAL_REVIEW (fraud) |
| Policy stage crashed | — | 2 (policy + financial, which can't run without it) | ≤ **0.30** | MANUAL_REVIEW (insufficient evidence) |

> This score is an **operational** confidence (how much evidence the automatic decision rests on), not a statistically calibrated probability.

---

## 14. Failure handling and the trace

**Two very different things can go "wrong":**

| | Business verdict | Technical failure |
|---|---|---|
| Example | Missing bill, unreadable document, wrong patient | AI timeout, unparseable AI answer, database error |
| Stage event | `COMPLETED` (the stage did its job) with the verdict in metadata | `FAILED` with safe error info |
| Stages 1–4 | Claim stops with a clear member message; later stages `SKIPPED`; one PIPELINE `WARNING` | Claim saved as `BLOCKED` with "We hit a technical problem… please try again"; later stages `SKIPPED`; one PIPELINE `FAILED` |
| Stages 5–7 | Findings only — never stop the claim | Result left empty (never guessed), claim **continues**; Stage 8 counts the stage as degraded (−0.15) |
| Stage 6 dependency | — | Skipped if Stage 5 produced no result |
| Stage 8 | — | Fallback MANUAL_REVIEW decision (confidence 0.0) |
| Stage 9 | — | Fallback explanation; decision unchanged |

**The pipeline never raises** — every claim comes back with a status, a message and a full trace.

**What the trace records per stage:** STARTED, COMPLETED/FAILED/SKIPPED, duration, stage confidence, stage-specific metadata (e.g. document verification status and missing documents; policy rules checked/passed/failed; financial payable amount; fraud flags and counts; decision and reason code), and for AI stages the provider, model, latency and token counts. You can see it on the claim detail page (`/claims/<id>`) or via `GET /api/v1/claims/<id>/trace`.

---

## 15. Worked examples (real runs)

All from real runs with `claude-sonnet-5-5` on a fresh database (19 Dec 2026).

**TC004 — clean consultation, EMP001, ₹1,500**
1. Valid member/policy/category/amount → pass
2. Prescription + hospital bill, both GOOD → PASS (confidence ≈ 0.95)
3. Both documents say Rajesh Kumar = member → PASS
4. Bill extracted: date 2024-11-01, total ₹1,500
5. All key rules pass; deadline FAILED (old document) — ignored by Stage 8; pre-existing WARNING
6. ₹1,500, not a network hospital → −10% co-pay → **₹1,350**
7. First claim that day → no flags
8. → **APPROVED ₹1,350** (`APPROVED_FULL`)
9. "Your claim of ₹1500 has been approved… a 10% co-payment of ₹150.00 was taken off…"

**TC001 — wrong document** → Stage 2: two prescriptions, no hospital bill → **BLOCKED**: "You uploaded: 2 Prescription documents. A Hospital Bill is required for a Consultation claim…"

**TC003 — different patients** → Stage 3 rule (a) → **BLOCKED**: "Prescription: Rajesh Kumar; Hospital Bill: Arjun Mehta."

**TC006 — dental, partly cosmetic, EMP002, ₹12,000**
5. Line items: root canal ₹8,000 (not excluded), laser teeth whitening ₹4,000 (**excluded**)
6. Eligible = ₹8,000, 0% co-pay → ₹8,000
8. Eligible < claimed → **PARTIAL ₹8,000** (per-claim limit rule 5.5 doesn't apply to partial claims)

**TC007 — MRI without pre-auth, ₹15,000** → Stage 5: amount > ₹10,000 threshold and "MRI" in text, no PRE_AUTH_LETTER → `PRE_AUTHORIZATION` FAILED → **REJECTED** (`REJECTED_PRE_AUTH_MISSING`)

**TC008 — ₹7,500 consultation** → no other rejection, not partial, > ₹5,000 → **REJECTED** (`REJECTED_PER_CLAIM_EXCEEDED`)

**TC010 — network hospital, ₹4,500** → "Apollo Hospitals" matches the network list → −20% (₹3,600) → −10% co-pay → **APPROVED ₹3,240**

**TC012 — bariatric treatment** → "bariatric" matches the exclusion → **REJECTED** (`REJECTED_EXCLUDED_CONDITION`); the per-claim limit isn't also listed because rule 5.5 only fires when nothing else applies

**Date mismatch — TC004 documents but treatment date typed as 1 Oct 2024**
7. Bill dated 2024-11-01 ≠ claimed 2024-10-01 → `TREATMENT_DATE_MISMATCH`; counts also taken on 1 Nov → `SAME_DAY_CLAIMS_LIMIT_EXCEEDED`
8. → **MANUAL_REVIEW** (`MANUAL_REVIEW_FRAUD`), confidence capped at 0.5, provisional ₹1,350
9. "The date you gave for your treatment (1 October 2024) doesn't match the date on your hospital bill (1 November 2024)…"

---

## 16. Known gaps and limitations

These are real behaviours of the current code, worth knowing before a demo or the next round of work:

1. **Several failed policy rules don't change the decision.** Stage 8 only acts on exclusions, waiting periods, missing pre-auth and the per-claim limit. These FAILED findings are shown in the trace but **don't reject or flag the claim**: `POLICY_ACTIVE`, `SUBMISSION_DEADLINE`, `<CATEGORY>_COVERED`, `SUB_LIMIT`, `PRESCRIPTION_REQUIRED`, `POLICY_ID_MATCH`. (Minimum amount and policy id are already enforced by Stage 1; the annual limit is applied as a cap in Stage 6.)
2. **The payout starts from the amount the member typed**, not the bill total (except dental/vision line items). A mismatch only lowers confidence to 0.7 via a reconciliation warning.
3. **Year-to-date claims default to ₹0.** The claims API takes `ytd_claims_amount` as an optional form field (the assistant never sends it), so the annual ₹50,000 limit is effectively never reached.
4. **Cross-document validation adds no confidence on PASS** — only blocked results carry a confidence value.
5. **Pre-existing conditions can't be checked** (no medical history) — always a WARNING.
6. **Alternative-medicine session limit isn't tracked** — always a WARNING.
7. **Pharmacy branded-drug co-pay (30%) and "generic mandatory"** from `policy_terms.json` aren't applied; the pharmacy co-pay used is 0%.
8. **Name and hospital matching are exact after normalisation** (no fuzzy matching) — "R. Kumar" won't match "Rajesh Kumar"; a slightly different hospital spelling won't get the network discount.
9. **Exclusion and condition matching rely on hand-curated keyword lists** — a diagnosis worded differently may be missed.
10. **The fraud history counts every earlier claim, including blocked ones**, so repeated test submissions on the same date trigger the same-day limit.
11. **The submission-deadline check uses the claim's creation time**, so the 2024 test documents always "fail" it (harmless today because of gap 1).
12. **The evaluation (12/12) runs without AI**: document classifications come from fixtures and Stage 4 is skipped, so it tests the rules and decisions, not the AI reading.
