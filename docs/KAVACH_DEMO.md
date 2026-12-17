# Kavach AI — demo pitch and recording script

**Team RakshAI** — Aman Gupta (speaker A), Akansh Vaibhav (speaker B). Theme 7, *"Conversations, not screens"*.

What to say about the build, so nothing is overstated:
- **Prior work:** the multi-agent claims engine (nine pipeline stages, policy, financial and fraud rules, traces) that Aman built earlier.
- **New for this hackathon:** Kavach AI, the conversational layer on top of that engine.
- Everything shown is **synthetic** — the member, policy, insurer, clinic and doctor are fictional. Results come from the **local demo engine**: no real insurer, no money movement, no Paytm or insurer endorsement.
- Don't quote accuracy numbers; there are none measured for this demo.

---

## Before recording (10 minutes)

1. **Fresh demo database** (otherwise the engine's real same-day fraud rule sends rehearsal number 3 to manual review):
   ```powershell
   cd F:\healthInsurenceClaimSystem-code\backend
   $env:DATABASE_URL = "sqlite+aiosqlite:///./data/kavach_recording.db"
   ```
2. **Regenerate the documents** so "kal" (yesterday) matches the bill date:
   ```powershell
   python ..\scripts\generate_kavach_demo_files.py
   ```
3. **Choose the mode and say it on screen.**
   - Live: `$env:KAVACH_MODE="live"` with the key in `.env`. Run the smoke test first: `$env:KAVACH_LIVE_SMOKE="1"; python -m pytest tests/integration/test_kavach_live_smoke.py -s`.
   - Offline: `$env:KAVACH_MODE="offline_demo"`. The banner then reads "Offline demo".
4. `uvicorn app.main:app --port 8000`, then in `frontend`: `npm run dev`. Open **http://localhost:5173/kavach** in Chrome or Edge.
5. If you want to show voice: allow the microphone for localhost and test one phrase. If it fails, type instead — that's fine.
6. Keep `docs\kavach-demo\` open in the file picker. Set the browser to 100% zoom, and have a phone-sized window ready (DevTools, 390 px) for the mobile shot.

---

## 90–120 second pitch (timed)

| Time | Who | Screen | Say |
|---|---|---|---|
| 0:00–0:12 | A | Title on `/kavach` | "OPD claims fail first time because people don't know what's missing — the wrong document, a mismatched amount, a date typo. Forms make you guess. Kavach lets you just say what happened." |
| 0:12–0:30 | A | Types or speaks: **"Kal doctor ko 800 rupaye diye. Claim karna hai."** | "One Hinglish sentence. The server — not the AI — turns 'kal' into 16 December and '800' into ₹800, and asks for exactly what the policy requires." Point at the summary: category, ₹800, date "(you said 'kal')". |
| 0:30–0:45 | B | Attach `01_prescription_riya.pdf` | "It reads the actual file with the same verification agent the claims engine uses. Prescription received — bill still missing." |
| 0:45–1:00 | B | **"Dental bhi covered hai kya?"** | "An interruption. It answers from the policy — every fact cites its exact policy field — and the consultation draft isn't touched." Point at the source line. |
| 1:00–1:15 | A | **"Mera consultation claim continue karo"**, then attach `02_clinic_bill_riya_800.pdf` (or show `03_…_950_mismatch.pdf` → "bill mein ₹950 hai" → "haan bill sahi hai") | "Back to the claim at the next missing item. If the bill disagrees, it shows the mismatch instead of filing a bad claim." |
| 1:15–1:35 | A | **"haan submit kar do"** → review sheet → **Confirm and submit** | "Chat can open the review — it can never submit. Only this button can, bound to the exact reviewed version with a single-use token, so a double tap still makes one claim. It goes through the existing nine-stage engine." |
| 1:35–1:50 | B | Result card, then **"Kitna deduct hua aur kyun?"** | "Local demo claim ID, ₹720 of ₹800 — and it explains only the deduction the engine actually applied: the 10% co-pay." |
| 1:50–2:00 | B | Reload the page, then the 390 px view | "Refresh — nothing lost. Same on a phone. Kavach: conversations, not screens. Synthetic demo by Team RakshAI." |

---

## Step-by-step recording script

**Take 1 — main path (offline or live)**

1. Show `/kavach` and the synthetic banner. Read the mode label aloud.
2. Click the message box and type (or use push-to-talk, review the transcript, then send) *Kal doctor ko 800 rupaye diye. Claim karna hai.*
   - ✅ The reply states ₹800 and **16 Dec 2026 (kal)**, and asks for the prescription.
   - ✅ The summary shows Doctor consultation, ₹800, the date and "(you said 'kal')", and "Still needed" lists the prescription and the clinic bill.
3. Paperclip → `01_prescription_riya.pdf`. ✅ "Checking your document…", then the Prescription shows as "Looks good". Only the clinic bill is still needed.
4. *Dental bhi covered hai kya?* ✅ "Haan… dental covered hai", with a verified-facts card (sub-limit ₹10,000, and its source `KAVACH_DEMO_2026 · opd_categories.dental.sub_limit`). The summary still shows the consultation draft.
5. *Mera consultation claim continue karo* ✅ "Wapas aapke doctor consultation claim par… bill upload kijiye."
6. Paperclip → `02_clinic_bill_riya_800.pdf`. ✅ "Everything needed is here", and Review claim is enabled.
7. *haan submit kar do* ✅ The review sheet opens: editable fields, documents, **estimate ₹720** (co-pay 10% −₹80), policy conditions and the disclaimer. Nothing has been submitted yet.
8. Click **Confirm and submit** once. ✅ The result card shows the local demo claim ID `CLM-…`, "Approved by the demo engine", ₹800 → ₹720, and the deduction "Co-pay 10%: ₹80", along with the not-filed-with-a-real-insurer notice.
9. *Kitna deduct hua aur kyun?* ✅ "₹80 kata: Co-pay 10% … policy ka co-pay …"
10. Press F5. ✅ The same conversation and result come back. Optionally click "View full decision trace" to show the original engine's trace page.

**Take 2 — mismatch and wrong file (about 30 s, optional cut-in)**

Click "Start a new claim" (or use a new database), then: *Kal doctor ko 800 rupaye diye* → `01_prescription_riya.pdf` → `03_clinic_bill_riya_950_mismatch.pdf`.
✅ "Aapne ₹800 bataya, lekin bill mein ₹950 hai…", and review stays blocked. Then show either:
- *haan bill sahi hai* → ₹950 and ready; or
- remove the bill (×) and upload `02_…_800.pdf` → ready.

Optionally, upload `04_wrong_document_pharmacy_bill.pdf` → "Not needed", with a request to remove it.

**Take 3 — mobile (10 s)**

Switch DevTools to 390 px. Show the collapsible "Your claim" summary, the sticky composer and the mic button, and that there's no sideways scrolling.

### If something goes wrong on camera
- Provider hiccup in live mode: Kavach says the model is unreachable, that the draft is saved, and offers Retry. Click Retry, or switch to the offline take.
- Manual review instead of approval: you reused a database. Say "the engine's real same-day fraud rule kicked in — note it says *not a rejection*", or restart with a fresh database.
- The microphone doesn't work: type. Voice is optional by design.
