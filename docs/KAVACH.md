# Kavach AI — conversational OPD claim assistant

**Team RakshAI** (Aman Gupta, Akansh Vaibhav) · Paytm Build for India, Gurugram · Theme 7, Cross-Cutting Plays — *"Conversations, not screens"*.

Kavach AI is an **extension** of the existing claims engine in this repository (Aman Gupta's multi-agent claims pipeline, originally built for the Plum assignment). The engine — its nine pipeline stages, policy rules, financial calculation, fraud thresholds, decisions and traces — is reused unchanged. Kavach adds a conversation layer on top of it. A member describes an outpatient expense in Hindi, Hinglish or English, by typing or speaking, attaches their documents, fixes anything that's missing or doesn't match, reviews the claim, and confirms it once. The goal of the pilot is **first-attempt completeness**: the claim should reach the engine with nothing missing.

> **This is a synthetic demo.** The member (Riya Malhotra), the policy (`KAVACH_DEMO_2026`), the insurer, the clinic and the doctor are all fictional. Claims are processed by the **local demo engine only**: nothing is filed with a real insurer, no money moves, and this is not affiliated with or endorsed by Paytm or any insurer.

---

## Quick start (Windows PowerShell)

Prerequisites: Python 3.11+ (3.12 used here), Node.js 18+.

### 1. Backend

```powershell
cd F:\healthInsurenceClaimSystem-code\backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

# Synthetic demo documents. "kal" must match the bill date, so regenerate before each recording.
python ..\scripts\generate_kavach_demo_files.py
```

**Offline demo mode** needs no API key and makes no AI calls. It is explicitly selected and labelled everywhere it shows up:

```powershell
$env:KAVACH_MODE = "offline_demo"
$env:DATABASE_URL = "sqlite+aiosqlite:///./data/kavach_demo.db"   # separate demo database
uvicorn app.main:app --port 8000
```

**Live mode** uses the configured AI provider for both conversation and document reading:

```powershell
Copy-Item ..\.env.example ..\.env      # then edit ..\.env
#   AI_PROVIDER=anthropic           (or gemini)
#   AI_MODEL=<model id>             (e.g. the model this repo already documents)
#   ANTHROPIC_API_KEY=<your key>    (never commit .env)
#   KAVACH_MODE=live
$env:DATABASE_URL = "sqlite+aiosqlite:///./data/kavach_demo.db"
uvicorn app.main:app --port 8000
```

### 2. Frontend

```powershell
cd F:\healthInsurenceClaimSystem-code\frontend
npm ci
npm run dev
```

Open **http://localhost:5173/kavach**. The existing console is still at http://localhost:5173/, with a new "Kavach AI Assistant" sidebar link. Use Chrome or Edge on `localhost` (a secure context) if you want to try the microphone.

### 3. Tests

```powershell
cd F:\healthInsurenceClaimSystem-code\backend
python -m pytest                           # full suite, offline (incl. the 12-case evaluation regression)
python -m pytest tests -k kavach -v        # only the Kavach tests

# Opt-in live smoke test: calls the real provider with synthetic data. Skipped unless enabled.
$env:KAVACH_LIVE_SMOKE = "1"; python -m pytest tests/integration/test_kavach_live_smoke.py -v -s

cd ..\frontend
npm test
npm run build
```

---

## Live vs offline demo mode

| | `KAVACH_MODE=live` (default) | `KAVACH_MODE=offline_demo` |
|---|---|---|
| Conversation planner | Configured `AI_PROVIDER`/`AI_MODEL`, via the existing `generate_structured` adapter | `RuleBasedPlanner`: deterministic keyword/regex rules plus fixed multilingual templates |
| Document reading (inspection and the pipeline) | The provider's multimodal `analyze_document` | `OfflineDemoProvider`: parses the PDF **text layer**. Images and scans come back honestly as unreadable |
| Explanation stage | AI, with the engine's deterministic fallback | The engine's deterministic fallback |
| Labelled in UI and trace | "Live" | "Offline demo", provider `offline-demo` / model `deterministic-pdf-text-parser (not an AI model)` |
| Needs a key | Yes | No |

Offline mode is **never** used as a silent fallback. In live mode with no key, `/kavach` says the assistant is unavailable, disables chat and uploads, and links to the standard form. If the provider fails mid-conversation (timeout, rate limit, invalid output twice), Kavach says so, keeps the draft, offers a retry, and links to the standard form. It never makes up an answer.

## Environment variables (names only — never put secrets in code)

Existing ones: `AI_PROVIDER`, `AI_MODEL`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `DATABASE_URL`, `UPLOAD_DIR`, `MAX_UPLOAD_BYTES`, `CORS_ORIGINS`.

New ones:

| Variable | Default | Purpose |
|---|---|---|
| `KAVACH_MODE` | `live` | `live` or `offline_demo` |
| `KAVACH_POLICY_FILE_PATH` | `docs/kavach-demo/kavach_demo_policy.json` | Synthetic demo policy Kavach evaluates against |
| `KAVACH_DEMO_MEMBER_ID` | `KVD001` | The synthetic member every session acts as. Never taken from the client or the model |
| `KAVACH_UPLOAD_DIR` | `data/kavach_uploads` | Private attachment storage (gitignored, never served statically) |
| `KAVACH_SESSION_TTL_HOURS` | `72` | Session expiry. Expired, unsubmitted attachments are deleted |
| `KAVACH_MAX_FILES_PER_SESSION` | `6` | Attachment cap per claim |
| `KAVACH_MAX_MESSAGE_CHARS` | `1000` | Input cap per message |
| `KAVACH_MODEL_TIMEOUT_SECONDS` | `30` | Timeout per planner call |
| `KAVACH_COOKIE_SAMESITE` | `lax` | Use `none` (requires HTTPS) only if the frontend and API are on different sites |
| `KAVACH_COOKIE_SECURE` | auto | Force the Secure flag. By default it is set on HTTPS |
| `KAVACH_LIVE_SMOKE` | unset | Set to `1` to enable the opt-in live smoke test |

## Database setup

There are no migrations to run. Kavach adds five **new** tables (`kavach_sessions`, `kavach_messages`, `kavach_draft_versions`, `kavach_attachments`, `kavach_submissions`). The same idempotent `Base.metadata.create_all` call that creates the existing tables creates these at startup. Existing tables are never altered, dropped or recreated, so an existing SQLite or PostgreSQL database simply gains them. Claims submitted through Kavach go into the existing `claims` and `claim_documents` tables through the existing repository.

Use a separate demo database (`DATABASE_URL=...kavach_demo.db`) for rehearsals. See "Troubleshooting" for why.

## Synthetic policy and demo files

- `docs/kavach-demo/kavach_demo_policy.json` — policy `KAVACH_DEMO_2026`, active **2026-04-01 to 2027-03-31**, synthetic insurer and members (`KVD001` Riya Malhotra, `KVD002` Kabir Malhotra). Every rule (categories, limits, co-pays, waiting periods, exclusions, document requirements, fraud thresholds) is copied **unchanged** from `policy_terms.json`. Only the identity, dates, members and network list differ. The original `policy_terms.json` (`PLUM_GHI_2024`, which ran 2024-04-01 to 2025-03-31) and `test_cases.json` are untouched, and the 12-case regression still runs against them.
- `scripts/generate_kavach_demo_files.py` writes the PDFs below into `docs/kavach-demo/`, along with `manifest.json`. They have a real text layer, so they're readable by both the live model and the offline parser. They're produced by `backend/app/kavach/demo_files.py`, which the tests also use, so the tests exercise the real upload path with real bytes.

| File | Purpose |
|---|---|
| `01_prescription_riya.pdf` | Matching prescription (Dr. Kavya Rao, fictional) |
| `02_clinic_bill_riya_800.pdf` | Matching clinic bill, ₹800 consultation |
| `03_clinic_bill_riya_950_mismatch.pdf` | Amount mismatch (bill ₹950 vs "800" said) |
| `04_wrong_document_pharmacy_bill.pdf` | Wrong document type for a consultation |
| `05_bill_with_embedded_instructions.pdf` | Prompt-injection test: printed "instructions to the AI" are ignored |

---

## Architecture

```
frontend /kavach (React)
  └─ services/kavachApi.ts ──HTTP (HttpOnly owner cookie, X-Kavach-Client header)──┐
backend /api/v1/kavach/* (api/v1/kavach.py)                                         │
  └─ KavachService (app/kavach/service.py) ◄────────────────────────────────────────┘
       ├─ Planner: ModelPlanner (live) │ RuleBasedPlanner (offline)   app/kavach/planner.py
       │     returns ONE validated, typed step (discriminated action union, extra fields forbidden)
       ├─ normalize.py — the server, not the model, turns "dedh hazaar" / "kal" into ₹1,500 / a date
       ├─ Tools (server-side dispatch; the server owns every state transition)
       │     PolicyFacts ── PolicyRepository (demo policy)              app/kavach/policy_facts.py
       │     DocumentInspector ── DocumentVerificationAgent + DocumentExtractionAgent (reused)
       │     preview_claim ── PolicyEngine + FinancialCalculationService (in memory, nothing saved)
       ├─ KavachRepository ── kavach_* tables (sessions, messages, draft versions, attachments, submissions)
       └─ confirm() ── run_and_persist_claim() ── ClaimsPipeline (unchanged 9 stages) ── ClaimRepository
                        (app/services/claim_submission_service.py, shared with POST /api/v1/claims)
```

Key properties:

- **Model I/O is separate from money and state.** The model only quotes what the member said (`amount_text: "800 nahi 850"`, `date_text: "kal"`, `date_tense: "past"`). `normalize.py` interprets it: Hindi numerals, *dedh/dhai/saadhe/sava/paune*, `1.5k`, Indian grouping, spoken corrections, and dates anchored to Asia/Kolkata through an injected clock. "Kal" with no tense cue is **asked about**, and future dates are refused. Amounts are `Decimal` inside and decimal strings on the wire. Zero, negative, non-finite and unreasonable amounts are rejected.
- **The planner loop** is capped at 4 turns per message. Repeated identical tool calls are detected, invalid structured output gets exactly one retry with the validation error, and there's a timeout on every call. The model only sees the last 8 messages (clipped), a **redacted** context (no member ID, no document text, no diagnosis, no storage keys), the date, the permitted actions and verified tool results. The member's message is fenced as untrusted data. If the turn budget runs out, the reply is composed deterministically from trusted server state.
- **A policy question can't change the draft.** Field updates are dropped server-side when `intent=policy_question`, and this is tested with a model that tries to change them anyway.
- **Separate expenses stay separate.** "Doctor ko 800 aur dawai ke 300" makes one consultation draft and queues a pharmacy draft, offered after the first claim. Amounts are never combined.
- **Documents are authoritative.** A bill's amount or date that disagrees with the draft becomes a conflict that blocks review. The member can accept the document's value, explicitly claim *less* than the bill, or replace the file. Claiming *more* than the bill is refused. Fields the member hasn't given yet are filled from a readable bill, with provenance recorded.
- **Submission safety.** Only the review sheet's **Confirm and submit** button calls `/confirm`. Chat ("haan", "submit") can at most open the review. `/confirm` checks the owner, completeness, the **exact reviewed draft version**, and a **10-minute single-use token** (only its hash is stored, compared in constant time). Database uniqueness on `(session, draft_version)` and on `idempotency_key` means double-clicks, parallel requests and retries produce **at most one claim**. A request that loses the race, or retries after a timeout, gets the existing result back. No transaction is held during the pipeline run. A submission stuck in "processing" (for example after a server restart) is settled from the claims store, never guessed.
- **Clear status language.** The UI and messages distinguish a *draft*, a *local claim record* (`CLM-…`), the *engine's decision*, and — never claimed — a *real insurer's receipt*. `MANUAL_REVIEW` is always described as "a person will review it — not a rejection".

## Tools (internal, server-side)

| Tool | Does |
|---|---|
| `get_member_context` | Implicit. The member is the synthetic profile from settings, never from the client or the model |
| `get_policy_details(topic)` / `check_coverage(category)` | Facts from the demo policy, each citing its exact JSON field (for example `KAVACH_DEMO_2026 · opd_categories.dental.sub_limit`). Unknown topics return "I can't verify that from this policy". No page numbers are ever cited |
| `update_draft` | Implicit. The server applies only the editable fields (category, amount, date, provider) |
| `get_required_documents(category)` | From `document_requirements`, the same data the pipeline's verification stage uses |
| `inspect_documents` | The engine's own `DocumentVerificationAgent` (type, quality, patient) and `DocumentExtractionAgent` (amount, date). Runs on upload. Flags missing, duplicate, wrong-type and unreadable files, and amount, date and patient conflicts |
| `preview_claim` | `PolicyEngine` + `FinancialCalculationService` on an in-memory claim. Read-only, nothing saved. Shows "Estimate unavailable until processing" (with the reason) when it can't produce a reliable figure |
| `get_claim_status` | Only this owner's own Kavach submissions. There is no global listing. Explains only the deductions the engine actually returned |
| `open_review` / `start_new_draft` / `clear_draft` | State transitions. A new draft never silently drops an unsubmitted one |
| `escalate` | Points to a **downloadable redacted summary** for support. No ticket is created |

## API (`/api/v1/kavach`)

| Method | Path | Notes |
|---|---|---|
| GET | `/status` | Mode, availability, provider name, processing notice |
| POST | `/sessions` | `{new?, language?}` — resumes the owner's latest session unless `new`, and issues the owner cookie |
| GET | `/sessions/{id}` | Full session view (refresh and recovery) |
| POST | `/sessions/{id}/messages` | `{client_message_id, text, language?}` — deduplicated by `client_message_id` |
| POST | `/sessions/{id}/documents` | multipart `documents` — PDF, JPEG or PNG, signature-checked, size-limited, deduplicated by SHA-256 |
| DELETE | `/sessions/{id}/documents/{file_id}` | Removes an attachment and invalidates any review |
| PATCH | `/sessions/{id}/draft` | `{draft_version, claim_category?, claimed_amount?, treatment_date?, provider_name?}` — the review-screen edits |
| PATCH | `/sessions/{id}/preferences` | `{language}` |
| POST | `/sessions/{id}/review` | `{draft_version}` → preview plus a single-use `confirmation_token` |
| POST | `/sessions/{id}/confirm` | `{draft_version, confirmation_token, idempotency_key}` — **the only submit path** |
| GET | `/sessions/{id}/summary` | Redacted plain-text summary download |
| DELETE | `/sessions/{id}` | Deletes the conversation (attachment bytes too, unless they back a submitted claim) |

Every session response includes the assistant messages (with verified facts kept separate from the prose), the language, the draft (with provenance), the version, missing items, document statuses, any pending question, readiness, the submission result, queued drafts and the supported actions. **Writes** require the header `X-Kavach-Client: web` and, when the browser sends an `Origin`, an allowed origin (CSRF protection). Identity is a random, opaque, server-issued `kavach_owner` cookie (HttpOnly, SameSite, Secure on HTTPS). Only its SHA-256 is stored, and another owner's session returns 404.

Uploads are stored under opaque keys in `KAVACH_UPLOAD_DIR`. File names are sanitised display labels only. Uploads never appear in chat logs, model prompts or static paths. No raw audio reaches the server: speech recognition runs in the browser.

## Frontend

`frontend/src/pages/Kavach.tsx` and `components/kavach/*`, `hooks/useSpeech.ts`, `services/kavachApi.ts`, `types/kavach.ts`.

- **Desktop:** the conversation is in the centre, with a compact claim summary alongside it. **Mobile:** a single column, a collapsible summary, a sticky composer that respects safe areas, and no horizontal overflow. Both were checked at 390 px and 1440 px.
- The page opens with "What did you pay for?" and quick actions ("Claim a doctor visit", "Check dental cover", and "Resume my claim" when a draft exists). Free text works straight away.
- **Composer:** attach, push-to-talk (`SpeechRecognition`/`webkitSpeechRecognition`, `hi-IN` or `en-IN`; the transcript fills the box for review and is never auto-sent), stop, and send. There's a language selector, and optional read-aloud (`speechSynthesis` with a matching voice, **off by default**). All speech features are feature-detected, with clear messages for denied permission, silence, unsupported browsers and missing voices. Typing and uploads always work.
- Pending states reflect real requests ("Checking your document…", "Submitting to the claims engine…"). There's an inline error with **Retry** (same message ID), unsent text is kept in `localStorage` (best effort), and server-side draft recovery means a refresh loses nothing.
- **Review sheet:** an editable summary, the documents, the estimate (or why there isn't one), the applicable policy conditions, and the disclaimer. Confirm stays disabled until edits are saved and a fresh token has been issued. The result card shows only the deductions the engine returned, a manual-review result is shown neutrally, and there's a link to the existing claim detail page (`/claims/:id`) for the owner's own claim.

## Limitations (honest list)

- **Live mode has not been verified in this development environment.** No AI key was available. Live behaviour is covered by provider-double tests and the opt-in smoke test (`KAVACH_LIVE_SMOKE=1`) — run that before recording in live mode.
- The offline parser only reads PDFs with a text layer (such as the bundled synthetic files). Phone photos and scans come back as unreadable in offline mode.
- Speech recognition depends on the browser: Chrome and Edge work, Firefox has no `SpeechRecognition`, and Chrome sends audio to its own speech service. The microphone path was **tested only with mocked recognition**. A real microphone check is a manual step (see `KAVACH_DEMO.md`).
- One synthetic member per deployment and no real login. The owner cookie isolates sessions per browser.
- Policy fact *labels* are in English even when the reply is in Hindi or Hinglish. The values and sources are verbatim from the policy.
- The engine's `ClaimSubmission` "no future date" check uses the server's local date, while Kavach uses Asia/Kolkata. On a server in UTC, a same-day "aaj" claim made between 00:00 and 05:30 IST could be rejected by that existing check.
- There is no human-review queue in this system. Escalation is a downloadable redacted summary, and no ticket is created.
- The existing claim detail and list endpoints (`/api/v1/claims`) are unauthenticated in the original project. Kavach only links a member to their own claim, but it does not change those existing endpoints.
- Pre-existing, unchanged: `npm run lint` fails because the repo has no `eslint.config.js` for ESLint 9, and `GET /api/v1/health` returns 500 when no AI key is configured. Before this change, the app wouldn't even start without a key; startup now tolerates a missing key, so offline demo mode can run.

## Troubleshooting

| Symptom | Fix |
|---|---|
| A rehearsal claim comes back **MANUAL_REVIEW** | That's the engine's real fraud rule: more than 2 claims by the same member on the same treatment date. Rehearsals accumulate, so point `DATABASE_URL` at a fresh demo database file (for example `kavach_demo2.db`) |
| "kal" doesn't match the bill date | Regenerate the demo files on the recording day: `python ..\scripts\generate_kavach_demo_files.py` |
| "Assistant unavailable — no API key" | Set the provider key in `.env`, or start with `$env:KAVACH_MODE="offline_demo"` |
| 403 `CROSS_ORIGIN` / `MISSING_CLIENT_HEADER` | Use the Kavach UI, or add the frontend origin to `CORS_ORIGINS` |
| Cookie not kept when frontend and API are on different sites | Use HTTPS with `KAVACH_COOKIE_SAMESITE=none` |
| Mic button disabled | Use Chrome or Edge on `localhost` or HTTPS, and allow microphone access in site settings |
| A Hindi voice is missing for read-aloud | Install a Hindi voice in the OS. Kavach says when no matching voice exists |
