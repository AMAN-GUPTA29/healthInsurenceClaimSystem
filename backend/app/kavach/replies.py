"""
Deterministic multilingual replies.

Used (1) by the RuleBasedPlanner in the explicitly selected offline demo
mode, (2) as the factual fallback when the live planner runs out of its
four-turn budget, and (3) for server-authored messages (submission
results, provider-unavailable errors). Every sentence is built only from
server state and trusted tool results — never from document text — so these
replies cannot state a fact the server doesn't hold.
"""

from __future__ import annotations

import re
from datetime import date
from decimal import Decimal
from typing import TYPE_CHECKING, Dict, List, Optional

from app.domain.models import ClaimCategory, DocumentType
from app.kavach.models import Language, PolicyFact, SubmissionView
from app.kavach.normalize import format_inr

if TYPE_CHECKING:  # pragma: no cover
    from app.kavach.planner import PlannerContext, ToolResult

CATEGORY_NAMES: Dict[str, Dict[ClaimCategory, str]] = {
    "en": {
        ClaimCategory.CONSULTATION: "doctor consultation", ClaimCategory.PHARMACY: "pharmacy (medicines)",
        ClaimCategory.DIAGNOSTIC: "diagnostic tests", ClaimCategory.DENTAL: "dental",
        ClaimCategory.VISION: "vision (eye care)", ClaimCategory.ALTERNATIVE_MEDICINE: "AYUSH / alternative medicine",
    },
    "hinglish": {
        ClaimCategory.CONSULTATION: "doctor consultation", ClaimCategory.PHARMACY: "dawai (pharmacy)",
        ClaimCategory.DIAGNOSTIC: "test / jaanch", ClaimCategory.DENTAL: "dental (daant)",
        ClaimCategory.VISION: "aankh (vision)", ClaimCategory.ALTERNATIVE_MEDICINE: "AYUSH ilaaj",
    },
    "hi": {
        ClaimCategory.CONSULTATION: "डॉक्टर परामर्श", ClaimCategory.PHARMACY: "दवाइयाँ",
        ClaimCategory.DIAGNOSTIC: "जांच (टेस्ट)", ClaimCategory.DENTAL: "दांत का इलाज",
        ClaimCategory.VISION: "आंख का इलाज", ClaimCategory.ALTERNATIVE_MEDICINE: "आयुष इलाज",
    },
}

DOC_NAMES: Dict[str, Dict[DocumentType, str]] = {
    "en": {
        DocumentType.PRESCRIPTION: "doctor's prescription", DocumentType.HOSPITAL_BILL: "clinic/hospital bill",
        DocumentType.PHARMACY_BILL: "pharmacy bill", DocumentType.LAB_REPORT: "lab report",
        DocumentType.DIAGNOSTIC_REPORT: "diagnostic report", DocumentType.DENTAL_REPORT: "dental report",
        DocumentType.DISCHARGE_SUMMARY: "discharge summary", DocumentType.PRE_AUTH_LETTER: "pre-authorisation letter",
        DocumentType.UNKNOWN: "unrecognised document",
    },
    "hinglish": {
        DocumentType.PRESCRIPTION: "doctor ka prescription (parcha)", DocumentType.HOSPITAL_BILL: "clinic/hospital ka bill",
        DocumentType.PHARMACY_BILL: "pharmacy (dawai) ka bill", DocumentType.LAB_REPORT: "lab report",
        DocumentType.DIAGNOSTIC_REPORT: "diagnostic report", DocumentType.DENTAL_REPORT: "dental report",
        DocumentType.DISCHARGE_SUMMARY: "discharge summary", DocumentType.PRE_AUTH_LETTER: "pre-auth letter",
        DocumentType.UNKNOWN: "anjaan document",
    },
    "hi": {
        DocumentType.PRESCRIPTION: "डॉक्टर का पर्चा", DocumentType.HOSPITAL_BILL: "क्लिनिक/अस्पताल का बिल",
        DocumentType.PHARMACY_BILL: "दवाई का बिल", DocumentType.LAB_REPORT: "लैब रिपोर्ट",
        DocumentType.DIAGNOSTIC_REPORT: "जांच रिपोर्ट", DocumentType.DENTAL_REPORT: "दांत की रिपोर्ट",
        DocumentType.DISCHARGE_SUMMARY: "डिस्चार्ज समरी", DocumentType.PRE_AUTH_LETTER: "प्री-ऑथ पत्र",
        DocumentType.UNKNOWN: "अज्ञात दस्तावेज़",
    },
}

_T: Dict[str, Dict[str, str]] = {
    "greeting": {
        "en": "Hi {name}! I'm Kavach AI. Tell me what you paid for — for example, a doctor visit — and I'll help you prepare the claim.",
        "hinglish": "Namaste {name}! Main Kavach AI hoon. Bataiye aapne kis cheez ke paise diye — jaise doctor ki fees — main claim taiyaar karne mein madad karungi.",
        "hi": "नमस्ते {name}! मैं कवच AI हूँ। बताइए आपने किस चीज़ के पैसे दिए — जैसे डॉक्टर की फ़ीस — मैं क्लेम तैयार करने में मदद करूँगी।",
    },
    "fallback": {
        "en": "I can help you prepare an OPD claim or answer questions about this policy. What did you pay for?",
        "hinglish": "Main OPD claim taiyaar karne ya policy ke sawaalon mein madad kar sakti hoon. Aapne kis cheez ke paise diye?",
        "hi": "मैं OPD क्लेम तैयार करने या पॉलिसी के सवालों में मदद कर सकती हूँ। आपने किस चीज़ के पैसे दिए?",
    },
    "noted": {"en": "Noted: {items}.", "hinglish": "Note kar liya: {items}.", "hi": "नोट कर लिया: {items}।"},
    "ask_category": {
        "en": "What did you pay for — a doctor visit, medicines, tests, dental, eye care or AYUSH?",
        "hinglish": "Aapne kis cheez ke paise diye — doctor, dawai, test, dental, aankh ya AYUSH?",
        "hi": "आपने किस चीज़ के पैसे दिए — डॉक्टर, दवाई, जांच, दांत, आंख या आयुष?",
    },
    "ask_amount": {"en": "How much did you pay?", "hinglish": "Kitne rupaye diye?", "hi": "कितने रुपये दिए?"},
    "ask_date": {
        "en": "On which date was the treatment?", "hinglish": "Ilaaj kis tareekh ko hua tha?",
        "hi": "इलाज किस तारीख़ को हुआ था?",
    },
    "ask_upload": {
        "en": "Please upload your {doc}.", "hinglish": "Kripya apna {doc} upload kijiye.",
        "hi": "कृपया अपना {doc} अपलोड कीजिए।",
    },
    "ask_reupload": {
        "en": "Your {doc} is hard to read. Please upload a clearer photo or the original PDF.",
        "hinglish": "Aapka {doc} saaf padha nahi ja raha. Kripya saaf photo ya original PDF upload kijiye.",
        "hi": "आपका {doc} साफ़ नहीं पढ़ा जा रहा। कृपया साफ़ फ़ोटो या असली PDF अपलोड कीजिए।",
    },
    "ask_remove_wrong": {
        "en": "You uploaded a {doc}, which isn't used for a {category} claim. Please remove it.",
        "hinglish": "Aapne {doc} upload kiya hai, jo {category} claim ke liye nahi chahiye. Kripya use hata dijiye.",
        "hi": "आपने {doc} अपलोड किया है, जो {category} क्लेम के लिए नहीं चाहिए। कृपया उसे हटा दीजिए।",
    },
    "ask_retry_failed": {
        "en": "I couldn't check one file. Remove it and upload it again.",
        "hinglish": "Ek file check nahi ho payi. Use hata kar dobara upload kijiye.",
        "hi": "एक फ़ाइल जांची नहीं जा सकी। उसे हटाकर दोबारा अपलोड कीजिए।",
    },
    "checking": {
        "en": "I'm still checking your documents.", "hinglish": "Main abhi aapke documents check kar rahi hoon.",
        "hi": "मैं अभी आपके दस्तावेज़ जांच रही हूँ।",
    },
    "ready": {
        "en": "Everything needed is here. Shall I open the review so you can check and confirm?",
        "hinglish": "Sab zaroori cheezein aa gayi hain. Review kholun taaki aap check karke confirm kar sakein?",
        "hi": "सब ज़रूरी चीज़ें आ गई हैं। रिव्यू खोलूँ ताकि आप जांचकर पुष्टि कर सकें?",
    },
    "conflict_amount": {
        "en": "You said {user}, but the bill shows {doc}. Is the bill amount correct, or would you like to replace the bill?",
        "hinglish": "Aapne {user} bataya, lekin bill mein {doc} hai. Kya bill wali raqam sahi hai, ya bill badalna hai?",
        "hi": "आपने {user} बताया, लेकिन बिल में {doc} है। क्या बिल वाली रक़म सही है, या बिल बदलना है?",
    },
    "conflict_date": {
        "en": "You said {user}, but the bill is dated {doc}. Please correct the date, or replace the bill if it's the wrong one.",
        "hinglish": "Aapne {user} bataya, lekin bill par {doc} ki tareekh hai. Tareekh theek kijiye, ya galat bill ho to badal dijiye.",
        "hi": "आपने {user} बताया, लेकिन बिल पर {doc} की तारीख़ है। तारीख़ ठीक कीजिए, या ग़लत बिल हो तो बदल दीजिए।",
    },
    "conflict_patient": {
        "en": "The patient name on one document doesn't match {name}. Please replace it with your own document.",
        "hinglish": "Ek document par patient ka naam {name} se match nahi karta. Kripya apna sahi document lagaiye.",
        "hi": "एक दस्तावेज़ पर मरीज़ का नाम {name} से मेल नहीं खाता। कृपया अपना सही दस्तावेज़ लगाइए।",
    },
    "date_ambiguous": {
        "en": "Just to confirm — by \"{expr}\" do you mean {date}?",
        "hinglish": "Confirm kar loon — \"{expr}\" matlab {date} (beeta hua din)?",
        "hi": "पक्का कर लूँ — \"{expr}\" मतलब {date} (बीता हुआ दिन)?",
    },
    "date_future": {
        "en": "That date ({date}) is in the future. A claim can only be for treatment that has already happened. When was the visit?",
        "hinglish": "Yeh tareekh ({date}) aage ki hai. Claim sirf ho chuke ilaaj ka banta hai. Doctor ke paas kab gaye the?",
        "hi": "यह तारीख़ ({date}) आगे की है। क्लेम सिर्फ़ हो चुके इलाज का बनता है। डॉक्टर के पास कब गए थे?",
    },
    "date_invalid": {
        "en": "I couldn't understand that date. Could you say it like \"16 Dec\" or \"kal\"?",
        "hinglish": "Tareekh samajh nahi aayi. \"16 Dec\" ya \"kal\" jaise bataiye.",
        "hi": "तारीख़ समझ नहीं आई। \"16 दिसंबर\" या \"कल\" जैसे बताइए।",
    },
    "amount_ambiguous": {
        "en": "I heard more than one amount ({options}). Which one did you pay for this claim?",
        "hinglish": "Mujhe ek se zyada raqam sunai di ({options}). Is claim ke liye kitna diya?",
        "hi": "मुझे एक से ज़्यादा रक़म सुनाई दी ({options})। इस क्लेम के लिए कितना दिया?",
    },
    "amount_too_large": {
        "en": "{amount} looks too large for an OPD claim — could you say the amount again?",
        "hinglish": "{amount} OPD claim ke liye bahut zyada lag raha hai — raqam dobara bataiye?",
        "hi": "{amount} OPD क्लेम के लिए बहुत ज़्यादा लग रहा है — रक़म दोबारा बताइए?",
    },
    "amount_invalid": {
        "en": "The amount must be more than zero. How much did you pay?",
        "hinglish": "Raqam zero se zyada honi chahiye. Kitne rupaye diye?",
        "hi": "रक़म शून्य से ज़्यादा होनी चाहिए। कितने रुपये दिए?",
    },
    "cannot_claim_more": {
        "en": "I can't set the claim above what the bill shows ({doc}). You can replace the bill, or download a summary for support to review.",
        "hinglish": "Bill mein {doc} hai, usse zyada ka claim nahi ban sakta. Aap bill badal sakte hain, ya support ke liye summary download kar sakte hain.",
        "hi": "बिल में {doc} है, उससे ज़्यादा का क्लेम नहीं बन सकता। आप बिल बदल सकते हैं, या सपोर्ट के लिए सारांश डाउनलोड कर सकते हैं।",
    },
    "conflict_resolved": {
        "en": "Updated to match the bill.", "hinglish": "Bill ke hisaab se update kar diya.",
        "hi": "बिल के हिसाब से अपडेट कर दिया।",
    },
    "queued": {
        "en": "I've kept {category}{amount} as a separate claim — we'll do it right after this one.",
        "hinglish": "{category}{amount} ko alag claim ke roop mein rakh liya hai — is claim ke baad karenge.",
        "hi": "{category}{amount} को अलग क्लेम के रूप में रख लिया है — इस क्लेम के बाद करेंगे।",
    },
    "draft_preserved": {
        "en": "Your {category} claim draft is saved — say \"continue my claim\" whenever you're ready.",
        "hinglish": "Aapka {category} claim draft save hai — jab chahein \"mera claim continue karo\" boliye.",
        "hi": "आपका {category} क्लेम ड्राफ़्ट सेव है — जब चाहें \"मेरा क्लेम जारी रखो\" कहिए।",
    },
    "resume": {
        "en": "Back to your {category} claim.", "hinglish": "Wapas aapke {category} claim par.",
        "hi": "वापस आपके {category} क्लेम पर।",
    },
    "no_draft": {
        "en": "There's no claim in progress yet.", "hinglish": "Abhi koi claim shuru nahi hua hai.",
        "hi": "अभी कोई क्लेम शुरू नहीं हुआ है।",
    },
    "coverage_yes": {
        "en": "Yes — {category} is covered under this policy.",
        "hinglish": "Haan — is policy mein {category} covered hai.",
        "hi": "हाँ — इस पॉलिसी में {category} कवर है।",
    },
    "coverage_no": {
        "en": "No — {category} isn't covered under this policy.",
        "hinglish": "Nahi — is policy mein {category} covered nahi hai.",
        "hi": "नहीं — इस पॉलिसी में {category} कवर नहीं है।",
    },
    "facts_on_screen": {
        "en": "Key terms are shown below, with the policy field each comes from.",
        "hinglish": "Zaroori sharten neeche di gayi hain, har ek ke policy field ke saath.",
        "hi": "ज़रूरी शर्तें नीचे दी गई हैं, हर एक के पॉलिसी फ़ील्ड के साथ।",
    },
    "cannot_verify": {
        "en": "I can't verify that from this policy.", "hinglish": "Yeh baat main is policy se verify nahi kar sakti.",
        "hi": "यह बात मैं इस पॉलिसी से सत्यापित नहीं कर सकती।",
    },
    "required_docs": {
        "en": "For a {category} claim you need: {docs}.",
        "hinglish": "{category} claim ke liye chahiye: {docs}.",
        "hi": "{category} क्लेम के लिए चाहिए: {docs}।",
    },
    "review_open": {
        "en": "The review summary is open. Please check every detail, then press \"Confirm and submit\" yourself.",
        "hinglish": "Review summary khul gaya hai. Har detail check kijiye, phir khud \"Confirm and submit\" dabaiye.",
        "hi": "रिव्यू सारांश खुल गया है। हर जानकारी जांचिए, फिर ख़ुद \"Confirm and submit\" दबाइए।",
    },
    "review_not_ready": {
        "en": "Not ready to review yet.", "hinglish": "Abhi review ke liye taiyaar nahi hai.",
        "hi": "अभी रिव्यू के लिए तैयार नहीं है।",
    },
    "estimate": {
        "en": "Estimated payable: {amount} (an estimate — the claims engine decides the final amount).",
        "hinglish": "Andaazit payable: {amount} (sirf andaaza — final raqam claims engine tay karega).",
        "hi": "अनुमानित देय: {amount} (सिर्फ़ अनुमान — अंतिम रक़म क्लेम इंजन तय करेगा)।",
    },
    "estimate_unavailable": {
        "en": "Estimate unavailable until processing.", "hinglish": "Processing se pehle andaaza uplabdh nahi hai.",
        "hi": "प्रोसेसिंग से पहले अनुमान उपलब्ध नहीं है।",
    },
    "cleared": {
        "en": "Cleared. What did you pay for?", "hinglish": "Saaf kar diya. Aapne kis cheez ke paise diye?",
        "hi": "साफ़ कर दिया। आपने किस चीज़ के पैसे दिए?",
    },
    "new_draft": {
        "en": "Starting a new claim.", "hinglish": "Naya claim shuru karte hain.", "hi": "नया क्लेम शुरू करते हैं।",
    },
    "escalate": {
        "en": "I can't resolve this here. Download the redacted summary below and share it with support — I haven't created any ticket.",
        "hinglish": "Yeh main yahan suljha nahi sakti. Neeche se redacted summary download karke support ko bhejiye — maine koi ticket nahi banaya hai.",
        "hi": "यह मैं यहाँ सुलझा नहीं सकती। नीचे से सारांश डाउनलोड करके सपोर्ट को भेजिए — मैंने कोई टिकट नहीं बनाया है।",
    },
    "no_submission": {
        "en": "No claim has been submitted from this chat yet.", "hinglish": "Is chat se abhi tak koi claim submit nahi hua hai.",
        "hi": "इस चैट से अभी तक कोई क्लेम सबमिट नहीं हुआ है।",
    },
    "provider_down": {
        "en": "I couldn't reach the AI model right now, so I haven't answered. Your draft is saved. Please retry, or use the standard claim form.",
        "hinglish": "Abhi AI model se sampark nahi ho paya, isliye maine jawab nahi diya. Aapka draft save hai. Dobara koshish kijiye, ya standard claim form use kijiye.",
        "hi": "अभी AI मॉडल से संपर्क नहीं हो पाया, इसलिए मैंने जवाब नहीं दिया। आपका ड्राफ़्ट सेव है। दोबारा कोशिश कीजिए, या सामान्य क्लेम फ़ॉर्म इस्तेमाल कीजिए।",
    },
    "provider_missing": {
        "en": "The AI model isn't configured on this server, so I can't chat right now. Nothing was lost. You can use the standard claim form instead.",
        "hinglish": "Is server par AI model configure nahi hai, isliye main abhi baat nahi kar sakti. Kuch bhi khoya nahi. Aap standard claim form use kar sakte hain.",
        "hi": "इस सर्वर पर AI मॉडल कॉन्फ़िगर नहीं है, इसलिए मैं अभी बात नहीं कर सकती। कुछ भी खोया नहीं। आप सामान्य क्लेम फ़ॉर्म इस्तेमाल कर सकते हैं।",
    },
    "finish_first": {
        "en": "Let's finish or clear the current claim first — I keep each expense as its own claim.",
        "hinglish": "Pehle current claim poora ya clear kar lein — har kharcha alag claim banta hai.",
        "hi": "पहले मौजूदा क्लेम पूरा या साफ़ कर लें — हर ख़र्च अलग क्लेम बनता है।",
    },
    "queued_next": {
        "en": "You also mentioned {category}{amount}. Say \"new claim\" to start it.",
        "hinglish": "Aapne {category}{amount} bhi bataya tha. Use shuru karne ke liye \"naya claim\" boliye.",
        "hi": "आपने {category}{amount} भी बताया था। उसे शुरू करने के लिए \"नया क्लेम\" कहिए।",
    },
}

_RESULT: Dict[str, Dict[str, str]] = {
    "APPROVED": {
        "en": "Claim {claim_id} was processed by the demo engine: APPROVED — {approved} of {claimed}.",
        "hinglish": "Claim {claim_id} demo engine ne process kiya: APPROVED — {claimed} mein se {approved}.",
        "hi": "क्लेम {claim_id} डेमो इंजन ने प्रोसेस किया: स्वीकृत — {claimed} में से {approved}।",
    },
    "PARTIAL": {
        "en": "Claim {claim_id} was processed by the demo engine: PARTIALLY approved — {approved} of {claimed}.",
        "hinglish": "Claim {claim_id} demo engine ne process kiya: aanshik roop se approved — {claimed} mein se {approved}.",
        "hi": "क्लेम {claim_id} डेमो इंजन ने प्रोसेस किया: आंशिक स्वीकृति — {claimed} में से {approved}।",
    },
    "REJECTED": {
        "en": "Claim {claim_id} was processed by the demo engine: not payable under this policy.",
        "hinglish": "Claim {claim_id} demo engine ne process kiya: is policy mein payable nahi hai.",
        "hi": "क्लेम {claim_id} डेमो इंजन ने प्रोसेस किया: इस पॉलिसी में देय नहीं है।",
    },
    "MANUAL_REVIEW": {
        "en": "Claim {claim_id} needs a person to review it. This is not a rejection.",
        "hinglish": "Claim {claim_id} ko ek vyakti review karega. Yeh rejection nahi hai.",
        "hi": "क्लेम {claim_id} की समीक्षा एक व्यक्ति करेगा। यह अस्वीकृति नहीं है।",
    },
    "STOPPED": {
        "en": "Claim {claim_id} was saved but the engine stopped before a decision: {reason}",
        "hinglish": "Claim {claim_id} save hua, lekin engine faisle se pehle ruk gaya: {reason}",
        "hi": "क्लेम {claim_id} सेव हुआ, लेकिन इंजन निर्णय से पहले रुक गया: {reason}",
    },
    "FAILED": {
        "en": "I couldn't process the claim, and nothing was filed. Your draft is safe — please review and confirm again.",
        "hinglish": "Claim process nahi ho paya, aur kuch bhi file nahi hua. Aapka draft safe hai — dobara review karke confirm kijiye.",
        "hi": "क्लेम प्रोसेस नहीं हो पाया, और कुछ भी फ़ाइल नहीं हुआ। आपका ड्राफ़्ट सुरक्षित है — दोबारा रिव्यू करके पुष्टि कीजिए।",
    },
    "deductions": {"en": "Deductions: {items}.", "hinglish": "Katautiyan: {items}.", "hi": "कटौतियाँ: {items}।"},
    "no_deductions": {
        "en": "No deductions were applied.", "hinglish": "Koi katauti nahi hui.", "hi": "कोई कटौती नहीं हुई।",
    },
    "local_notice": {
        "en": "(Local demo engine only — not filed with a real insurer.)",
        "hinglish": "(Sirf local demo engine — kisi asli insurer ke paas file nahi hua.)",
        "hi": "(सिर्फ़ लोकल डेमो इंजन — किसी असली बीमा कंपनी के पास फ़ाइल नहीं हुआ।)",
    },
}


def t(key: str, lang: str, **kw) -> str:
    table = _T.get(key) or _RESULT[key]
    return table.get(lang, table["en"]).format(**kw)


def cat_name(category: Optional[ClaimCategory], lang: str) -> str:
    if category is None:
        return ""
    return CATEGORY_NAMES.get(lang, CATEGORY_NAMES["en"])[category]


def doc_name(doc_type: DocumentType, lang: str) -> str:
    return DOC_NAMES.get(lang, DOC_NAMES["en"])[doc_type]


def fmt_date(d: date, lang: str) -> str:
    return d.strftime("%d %b %Y").lstrip("0")


def _amount_suffix(amount: Optional[Decimal]) -> str:
    return f" ({format_inr(amount)})" if amount is not None else ""


def submission_message(sub: SubmissionView, lang: str) -> str:
    """Server-authored explanation of the engine's actual result."""
    if sub.status == "failed":
        return t("FAILED", lang)
    claimed = format_inr(Decimal(sub.claimed_amount)) if sub.claimed_amount else "—"
    approved = format_inr(Decimal(sub.approved_amount)) if sub.approved_amount else format_inr(Decimal(0))
    if sub.decision is None:
        parts = [t("STOPPED", lang, claim_id=sub.claim_id, reason=sub.stopped_reason or "")]
    else:
        parts = [t(sub.decision if sub.decision in _RESULT else "STOPPED", lang, claim_id=sub.claim_id,
                   approved=approved, claimed=claimed, reason=sub.stopped_reason or "")]
        if sub.deductions:
            items = ", ".join(f"{d.label} {format_inr(Decimal(d.amount))}" for d in sub.deductions)
            parts.append(t("deductions", lang, items=items))
        elif sub.decision in {"APPROVED", "PARTIAL"}:
            parts.append(t("no_deductions", lang))
    parts.append(t("local_notice", lang))
    return " ".join(parts)


_DEDUCTION_Q = re.compile(r"deduct|kata|kaat|kati|katauti|kitna|kitne|kyun|kyon|why|less|kam|कट|कितना|क्यों")

_DEDUCTION_WHY: Dict[str, Dict[str, str]] = {
    "Co-pay": {
        "en": "the policy's co-pay — you share this percentage of every {category} claim",
        "hinglish": "policy ka co-pay — har {category} claim ka itna hissa aap dete hain",
        "hi": "पॉलिसी का को-पे — हर {category} क्लेम का इतना हिस्सा आप देते हैं",
    },
    "Network discount": {
        "en": "the network hospital discount, applied before co-pay",
        "hinglish": "network hospital discount, jo co-pay se pehle lagta hai",
        "hi": "नेटवर्क अस्पताल छूट, जो को-पे से पहले लगती है",
    },
    "Annual OPD limit cap": {
        "en": "your remaining annual OPD limit", "hinglish": "aapki bachi hui saalana OPD limit",
        "hi": "आपकी बची हुई सालाना OPD सीमा",
    },
    "Not covered": {
        "en": "an item the policy excludes", "hinglish": "policy mein covered nahi hai",
        "hi": "पॉलिसी में कवर नहीं है",
    },
    "Not supported by your documents": {
        "en": "the documents support a lower amount", "hinglish": "documents mein kam raqam dikhi",
        "hi": "दस्तावेज़ों में कम रक़म दिखी",
    },
}


def deductions_message(sub: SubmissionView, lang: str) -> str:
    """Explain only the deductions the engine actually returned."""
    if not sub.deductions:
        return t("no_deductions", lang) + " " + t("local_notice", lang)
    total = sum((Decimal(d.amount) for d in sub.deductions), Decimal(0))
    category = ""
    parts = []
    for d in sub.deductions:
        key = next((k for k in _DEDUCTION_WHY if d.label.startswith(k)), None)
        why = _DEDUCTION_WHY[key].get(lang, _DEDUCTION_WHY[key]["en"]).format(category=category or "OPD") if key else ""
        parts.append(f"{d.label} {format_inr(Decimal(d.amount))}" + (f" — {why}" if why else ""))
    head = {
        "en": "{total} was deducted: {items}. Approved: {approved} of {claimed}.",
        "hinglish": "{total} kata: {items}. Approved: {claimed} mein se {approved}.",
        "hi": "{total} कटे: {items}। स्वीकृत: {claimed} में से {approved}।",
    }.get(lang, "{total} was deducted: {items}. Approved: {approved} of {claimed}.")
    return head.format(
        total=format_inr(total), items="; ".join(parts),
        approved=format_inr(Decimal(sub.approved_amount or 0)), claimed=format_inr(Decimal(sub.claimed_amount or 0)),
    ) + " " + t("local_notice", lang)


def _facts_text(facts: List[PolicyFact], limit: int = 4) -> str:
    return "; ".join(f"{f.label}: {f.value}" for f in facts[:limit])


def _tool_reply(tr: "ToolResult", ctx: "PlannerContext", lang: str) -> Optional[str]:
    data = tr.data
    if tr.name == "check_coverage":
        category = ClaimCategory(tr.args["category"])
        head = t("coverage_yes" if data.get("covered") else "coverage_no", lang, category=cat_name(category, lang))
        return f"{head} {_facts_text(tr.facts[1:])}."
    if tr.name == "get_policy_details":
        if not data.get("verifiable"):
            return t("cannot_verify", lang)
        return f"{_facts_text(tr.facts, 3)}. {t('facts_on_screen', lang)}"
    if tr.name == "get_required_documents":
        if not tr.args.get("category"):
            return t("ask_category", lang)
        docs = ", ".join(doc_name(DocumentType(d), lang) for d in data.get("required", []))
        return t("required_docs", lang, category=cat_name(ClaimCategory(tr.args["category"]), lang), docs=docs)
    if tr.name == "get_claim_status":
        if not data.get("submission"):
            return t("no_submission", lang)
        sub = SubmissionView.model_validate(data["submission"])
        if _DEDUCTION_Q.search(ctx.user_text.lower()) and sub.status == "completed" and sub.decision:
            return deductions_message(sub, lang)
        return submission_message(sub, lang)
    if tr.name == "open_review":
        if data.get("ready"):
            preview = data.get("preview") or {}
            text = t("review_open", lang)
            if preview.get("available") and preview.get("estimate_display"):
                text += " " + t("estimate", lang, amount=preview["estimate_display"])
            return text
        return f"{t('review_not_ready', lang)} {next_step(ctx, lang)}"
    if tr.name == "preview_claim":
        if data.get("available"):
            return t("estimate", lang, amount=data.get("estimate_display"))
        return t("estimate_unavailable", lang)
    if tr.name == "escalate":
        return t("escalate", lang)
    if tr.name == "clear_draft":
        return t("cleared", lang)
    if tr.name == "start_new_draft":
        if not tr.ok:
            return t("finish_first", lang)
        return f"{t('new_draft', lang)} {next_step(ctx, lang)}"
    return None


def next_step(ctx: "PlannerContext", lang: str) -> str:
    """The single most useful next question, from server-computed state."""
    if ctx.pending is not None and ctx.pending.kind == "confirm_date" and ctx.pending.options:
        return t("date_ambiguous", lang, expr=ctx.pending.expression or "kal",
                 date=fmt_date(date.fromisoformat(ctx.pending.options[0]), lang))
    if ctx.pending is not None and ctx.pending.kind == "choose_amount":
        opts = " / ".join(format_inr(Decimal(o)) for o in ctx.pending.options)
        return t("amount_ambiguous", lang, options=opts)
    for c in ctx.conflicts:
        if c.field == "claimed_amount":
            return t("conflict_amount", lang, user=format_inr(Decimal(c.user_value)), doc=format_inr(Decimal(c.document_value)))
        if c.field == "treatment_date":
            return t("conflict_date", lang, user=fmt_date(date.fromisoformat(c.user_value), lang),
                     doc=fmt_date(date.fromisoformat(c.document_value), lang))
        if c.field == "patient_name":
            return t("conflict_patient", lang, name=ctx.member_first_name)
    if not ctx.missing:
        return t("ready", lang) if ctx.ready_for_review else ""
    code = ctx.missing[0].code
    if code == "claim_category":
        return t("ask_category", lang)
    if code == "claimed_amount":
        return t("ask_amount", lang)
    if code == "treatment_date":
        return t("ask_date", lang)
    if code == "documents_checking":
        return t("checking", lang)
    if code.startswith("document:"):
        return t("ask_upload", lang, doc=doc_name(DocumentType(code.split(":", 1)[1]), lang))
    if code.startswith("reupload:") or code.startswith("remove:") or code.startswith("retry:"):
        file_id = code.split(":", 1)[1]
        att = next((a for a in ctx.attachments if a.file_id == file_id), None)
        dtype = att.detected_type if att and att.detected_type else DocumentType.UNKNOWN
        if code.startswith("reupload:"):
            return t("ask_reupload", lang, doc=doc_name(dtype, lang))
        if code.startswith("retry:"):
            return t("ask_retry_failed", lang)
        return t("ask_remove_wrong", lang, doc=doc_name(dtype, lang), category=cat_name(ctx.draft.claim_category, lang))
    return ctx.missing[0].label


def _notes_reply(ctx: "PlannerContext", lang: str) -> List[str]:
    parts: List[str] = []
    noted: List[str] = []
    for note in ctx.server_notes:
        code, _, arg = note.partition(":")
        if code == "category_set":
            noted.append(cat_name(ClaimCategory(arg), lang))
        elif code in {"amount_set", "amount_corrected"}:
            noted.append(format_inr(Decimal(arg)))
        elif code == "date_set":
            iso, _, expr = arg.partition(":")
            d = fmt_date(date.fromisoformat(iso), lang)
            noted.append(f"{d} ({expr})" if expr else d)
        elif code == "provider_set":
            noted.append(arg)
    if noted:
        parts.append(t("noted", lang, items=", ".join(noted)))
    for note in ctx.server_notes:
        code, _, arg = note.partition(":")
        if code == "date_future":
            parts.append(t("date_future", lang, date=fmt_date(date.fromisoformat(arg), lang)))
        elif code == "date_invalid":
            parts.append(t("date_invalid", lang))
        elif code == "amount_too_large":
            parts.append(t("amount_too_large", lang, amount=format_inr(Decimal(arg))))
        elif code in {"amount_zero", "amount_negative", "amount_invalid"}:
            parts.append(t("amount_invalid", lang))
        elif code == "cannot_claim_more":
            parts.append(t("cannot_claim_more", lang, doc=format_inr(Decimal(arg))))
        elif code == "conflict_resolved":
            parts.append(t("conflict_resolved", lang))
        elif code == "queued":
            cat, _, amt = arg.partition(":")
            parts.append(t("queued", lang, category=cat_name(ClaimCategory(cat), lang),
                           amount=_amount_suffix(Decimal(amt) if amt else None)))
        elif code == "resumed":
            if ctx.draft.claim_category is not None:
                parts.append(t("resume", lang, category=cat_name(ctx.draft.claim_category, lang)))
            else:
                parts.append(t("no_draft", lang))
    return parts


def compose_reply(ctx: "PlannerContext", lang: Language) -> str:
    parts: List[str] = []
    tool_texts = [txt for tr in ctx.tool_results if (txt := _tool_reply(tr, ctx, lang))]
    parts.extend(tool_texts)
    parts.extend(_notes_reply(ctx, lang))
    asked_next = any(tr.name in {"open_review", "start_new_draft", "get_claim_status"} for tr in ctx.tool_results)

    if "draft_preserved" in ctx.server_notes and ctx.draft.claim_category is not None:
        parts.append(t("draft_preserved", lang, category=cat_name(ctx.draft.claim_category, lang)))
    elif not asked_next and ctx.submission is None:
        step = next_step(ctx, lang)
        if step:
            parts.append(step)
    elif ctx.submission is not None and ctx.queued and not asked_next:
        q = ctx.queued[0]
        parts.append(t("queued_next", lang, category=cat_name(q.claim_category, lang),
                       amount=_amount_suffix(q.claimed_amount)))

    if "greeting" in ctx.server_notes and not parts:
        parts.append(t("greeting", lang, name=ctx.member_first_name))
    if not parts:
        parts.append(t("greeting", lang, name=ctx.member_first_name) if not ctx.history[:-1]
                     else t("fallback", lang))
    return " ".join(p for p in parts if p).strip()
