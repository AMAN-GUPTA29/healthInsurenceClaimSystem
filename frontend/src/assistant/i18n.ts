/**
 * Built-in assistant wording in English and Hindi. The AI writes its own
 * replies in the member's language; everything the app says by itself comes
 * from here, so the conversation never switches language halfway through.
 */

import type { ClaimCategory } from '../types'

export type Lang = 'en' | 'hi'

/** Devanagari → Hindi, plain Latin text → English, anything else (e.g. "1500") keeps the current language. */
export function detectLang(text: string, current: Lang): Lang {
  const devanagari = (text.match(/[\u0900-\u097F]/g) || []).length
  const latin = (text.match(/[A-Za-z]/g) || []).length
  if (devanagari >= 2 && devanagari >= latin) return 'hi'
  if (latin >= 4 && devanagari === 0) return 'en'
  return current
}

const CATEGORY_HI: Record<ClaimCategory, string> = {
  CONSULTATION: 'डॉक्टर परामर्श',
  DIAGNOSTIC: 'जाँच और स्कैन',
  PHARMACY: 'दवाइयाँ',
  DENTAL: 'दाँतों का इलाज',
  VISION: 'आँखों की देखभाल',
  ALTERNATIVE_MEDICINE: 'आयुर्वेद / आयुष',
}
const CATEGORY_HINT_HI: Record<ClaimCategory, string> = {
  CONSULTATION: 'प्रिस्क्रिप्शन + क्लिनिक बिल',
  DIAGNOSTIC: 'प्रिस्क्रिप्शन + रिपोर्ट + बिल',
  PHARMACY: 'प्रिस्क्रिप्शन + फ़ार्मेसी बिल',
  DENTAL: 'डेंटल क्लिनिक बिल',
  VISION: 'प्रिस्क्रिप्शन + बिल',
  ALTERNATIVE_MEDICINE: 'प्रिस्क्रिप्शन + बिल',
}

export function localCategoryLabel(lang: Lang, value: ClaimCategory | undefined, english: string): string {
  return lang === 'hi' && value ? CATEGORY_HI[value] : english
}
export function localCategoryHint(lang: Lang, value: ClaimCategory, english: string): string {
  return lang === 'hi' ? CATEGORY_HINT_HI[value] : english
}

const hiEta = (eta: string) => eta.replace('minutes', 'मिनट').replace('minute', 'मिनट')

const en = {
  greetAi: (name: string, policy: string) =>
    `Hi ${name}, how can I help you today? Ask me anything about your policy ${policy}, or tell me what you'd like to claim for.`,
  greetGuided: (name: string, policy: string) =>
    `Hi ${name}, how can I help you today? I'll file your claim under policy ${policy} — what would you like to claim for?`,
  review: 'Here’s your claim. Please check the details, then tap Submit claim.',
  missingDate: 'the treatment date',
  missingAmount: 'the amount you paid',
  missingClaimFor: 'what you’re claiming for',
  missingAfterDocs: (m: string[]) => `I couldn’t find ${m.join(' or ')} on your documents. Please tell me — for example “1 Nov 2024, ₹1500”.`,
  missingAsk: (m: string[]) => `Thanks. What was ${m.join(' and ')}? You can also skip this and upload your bill — I’ll read it for you.`,
  gotCategory: (label: string) =>
    `Got it — ${label.toLowerCase()}. When was the treatment, and how much did you pay? ` +
    'Type or say it, like “1 Nov 2024, ₹1500”. Not sure? Just upload your bill and I’ll read it.',
  aiError: (err: string) => `${err} You can still pick a category, upload documents and submit.`,
  busy: 'One moment — I’m still working on the last step.',
  planQuestion:
    'Here I can only help you file a claim. For questions about plans, upgrades and what each one covers, switch to ✨ AI chat at the top — your claim so far isn’t affected.',
  urgent: (num: string, eta: string) =>
    `I’m sorry — if anyone is hurt, call ${num} for an ambulance first. ` +
    'Then tell me what care it was, the date and the amount, and upload whatever bills you have (a phone photo is fine). ' +
    `I’ll process it right away and see how much I can approve — once approved, it usually reaches you within ${eta}.`,
  soundsLike: (label: string) => `Sounds like ${label.toLowerCase()}. When was the treatment, and how much did you pay?`,
  pickCategory: 'Please pick what you’re claiming for from the options above.',
  claimDone: 'This claim is done. Say “new claim” or tap New claim to start another.',
  futureDate: 'That date is in the future. A claim can only be for treatment that has already happened.',
  skipToDocs: 'No problem. Upload your documents (prescription, bill…) and tap Continue — I’ll read the date and amount.',
  phoneNumber: 'That looks like a phone number, not an amount. How much did you pay? For example “₹1500”.',
  whichNumber: 'I couldn’t tell which number is the amount you paid. Please write it with ₹ — like “₹1500” — or say “paid 1500”.',
  noDateAmount: 'I couldn’t find a date or an amount in that. Try something like “1 Nov 2024, ₹1500”, or upload your bill.',
  noted: (date?: string, amount?: string) =>
    `Noted: ${[date && `treatment date ${date}`, amount && `amount ${amount}`].filter(Boolean).join(' and ')}.`,
  addMoreOrContinue: 'Great. Add any other documents, or tap Continue.',
  uploadNow: 'Great. Now upload your documents — usually the prescription and the bill — then tap Continue.',
  addedWhatClaiming: 'Added. What are you claiming for?',
  addedStillNeed: (m: string[]) => `Added. I still need ${m.join(' and ')} — tell me, or tap Continue and I’ll read it from your documents.`,
  keepFirstCategory: 'Thanks — I’ll keep that. First, what are you claiming for?',
  addedAttachMore: 'Added. Attach anything else, then tap Continue.',
  firstCategory: 'First, what are you claiming for?',
  uploadAtLeastOne: 'Please upload at least one document — usually the prescription and the bill.',
  readFromDocs: 'Here’s what I could read from your documents:',
  badType: (f: string) => `${f} isn’t a PDF, JPG or PNG, so I can’t use it.`,
  tooLarge: (f: string) => `${f} is larger than 10 MB.`,
  alreadyAttached: (f: string) => `${f} is already attached.`,
  unreadable: (files: string) =>
    `I can’t read ${files} clearly. Please remove it and upload a clearer photo or the original PDF, then tap Continue.`,
  amountUnclear: (files: string, needDate: boolean) =>
    `I couldn’t read the amount on ${files} — it may be blurry or cut off. ` +
    'You can remove it and upload a clearer copy, or just tell me the amount you paid' +
    (needDate ? ' and the treatment date.' : '.'),
  submitting: 'Submitting your claim now — this usually takes about a minute.',
  processed: 'Your claim has been processed.',
  transfer: (amount: string, eta: string) => `${amount} will be transferred to you — usually within ${eta}.`,
  submitFailed: (err: string) => `I couldn’t submit the claim: ${err}`,
  showMyClaims: 'Show my claims',
  summary: (count: number, year: string, used: string, limit: string, left: string, pending?: string) =>
    `You've made ${count} claim${count === 1 ? '' : 's'} so far. ` +
    `This policy year (${year}) you've used ${used} of your ${limit} OPD limit — ${left} is left.` +
    (pending ? ` ${pending} is pending review.` : ''),
  noClaims: (limit: string, year: string) => `You haven't made any claims yet — your full ${limit} OPD limit for ${year} is available.`,
  loadClaimsFailed: (err: string) => `I couldn’t load your claims right now. ${err}`,
  saved: (cat?: string, date?: string, amount?: string) =>
    `Saved: ${cat ?? 'category —'} · ${date ?? 'date —'} · ${amount ?? 'amount —'}`,
  readBack: (cat: string, date: string, amount: string, n: number) =>
    `Here's your claim: ${cat.toLowerCase()}, treatment on ${date}, ${amount}, with ${n} document${n === 1 ? '' : 's'}. ` +
    'Say “yes, submit” to file it, or tell me what to change.',
  noCategoryYet: 'no category yet',
  aiNote: 'Your messages are answered by AI using the policy terms. Your name and Member ID are not sent with them — avoid typing personal details.',
  // indicators / composer / cards
  thinking: 'Thinking…',
  readingDocs: 'Reading your documents…',
  submittingWait: 'Submitting your claim — this can take a minute…',
  placeholder: 'Type, or tap the mic to talk',
  continueDocs: (n: number) => `Continue with ${n} document${n === 1 ? '' : 's'}`,
  listening: 'Listening…',
  speaking: 'Speaking…',
  listeningHint: 'Speak now — I’ll send it when you pause.',
  thinkingHint: 'One moment…',
  speakingHint: 'Tap the orb to interrupt.',
  end: 'End',
  reviewTitle: 'Review your claim',
  member: 'Member',
  policy: 'Policy',
  claimFor: 'Claim for',
  treatmentDate: 'Treatment date',
  documents: 'Documents',
  claimedAmount: 'Claimed amount',
  submitClaim: 'Submit claim',
  submittingBtn: 'Submitting…',
  youToldMe: '(you told me)',
  fromSource: (s: string) => `(from ${s})`,
  changeHint: 'To change something, just tell me — e.g. “amount is 1200” or “date 2 Nov 2024”.',
  claimId: 'Claim ID',
  claimed: 'Claimed',
  approved: 'Approved',
  provisional: 'Provisional (pending review)',
  viewDetails: 'View full details & trace',
  readTitle: 'Read from your documents',
  readable: 'Readable',
  notReadable: 'Not readable',
  amountNotReadable: 'Amount not readable',
  decision: {
    APPROVED: 'Approved', PARTIAL: 'Partly approved', REJECTED: 'Not approved',
    MANUAL_REVIEW: 'Needs manual review — not a rejection', PENDING: 'Pending',
  } as Record<string, string>,
}

type Messages = typeof en

const hi: Messages = {
  greetAi: (name, policy) =>
    `नमस्ते ${name}, मैं आज आपकी क्या मदद कर सकता हूँ? पॉलिसी ${policy} के बारे में कुछ भी पूछिए, या बताइए कि आप किस चीज़ का क्लेम करना चाहते हैं।`,
  greetGuided: (name, policy) =>
    `नमस्ते ${name}, मैं आज आपकी क्या मदद कर सकता हूँ? मैं पॉलिसी ${policy} के तहत आपका क्लेम फ़ाइल करूँगा — आप किस चीज़ का क्लेम करना चाहते हैं?`,
  review: 'यह रहा आपका क्लेम। कृपया जानकारी जाँच लें, फिर “क्लेम जमा करें” दबाएँ।',
  missingDate: 'इलाज की तारीख़',
  missingAmount: 'चुकाई गई रकम',
  missingClaimFor: 'क्लेम किस चीज़ का है',
  missingAfterDocs: (m) => `मुझे आपके दस्तावेज़ों में ${m.join(' या ')} नहीं मिली। कृपया बता दीजिए — जैसे “1 Nov 2024, ₹1500”।`,
  missingAsk: (m) => `धन्यवाद। ${m.join(' और ')} क्या थी? चाहें तो इसे छोड़कर अपना बिल अपलोड कर दीजिए — मैं पढ़ लूँगा।`,
  gotCategory: (label) =>
    `ठीक है — ${label}। इलाज कब हुआ था और आपने कितने पैसे दिए? ` +
    'लिखिए या बोलिए, जैसे “1 Nov 2024, ₹1500”। पक्का नहीं पता? बस अपना बिल अपलोड कर दीजिए, मैं पढ़ लूँगा।',
  aiError: (err) => `${err} आप फिर भी कैटेगरी चुनकर, दस्तावेज़ अपलोड करके क्लेम जमा कर सकते हैं।`,
  busy: 'एक पल — मैं अभी पिछला काम पूरा कर रहा हूँ।',
  planQuestion:
    'यहाँ मैं सिर्फ़ क्लेम फ़ाइल करने में मदद कर सकता हूँ। प्लान, अपग्रेड और उनकी कवरेज के सवालों के लिए ऊपर ✨ AI chat चुनिए — आपका अब तक का क्लेम सुरक्षित रहेगा।',
  urgent: (num, eta) =>
    `मुझे खेद है — अगर किसी को चोट लगी है, तो पहले ${num} पर कॉल करके एम्बुलेंस बुलाइए। ` +
    'फिर बताइए कि कौन-सा इलाज था, तारीख़ और रकम क्या थी, और जो भी बिल हैं अपलोड कर दीजिए (फ़ोन की फ़ोटो भी चलेगी)। ' +
    `मैं तुरंत प्रोसेस करूँगा और देखूँगा कि कितना अप्रूव हो सकता है — अप्रूव होने के बाद रकम आमतौर पर ${hiEta(eta)} में पहुँच जाती है।`,
  soundsLike: (label) => `लगता है यह ${label} है। इलाज कब हुआ था और आपने कितने पैसे दिए?`,
  pickCategory: 'कृपया ऊपर दिए विकल्पों में से चुनिए कि क्लेम किस चीज़ का है।',
  claimDone: 'यह क्लेम पूरा हो गया। नया क्लेम शुरू करने के लिए “new claim” कहिए या New claim दबाइए।',
  futureDate: 'यह तारीख़ भविष्य की है। क्लेम सिर्फ़ हो चुके इलाज के लिए किया जा सकता है।',
  skipToDocs: 'कोई बात नहीं। अपने दस्तावेज़ (प्रिस्क्रिप्शन, बिल…) अपलोड करके Continue दबाइए — मैं तारीख़ और रकम पढ़ लूँगा।',
  phoneNumber: 'यह फ़ोन नंबर लग रहा है, रकम नहीं। आपने कितने पैसे दिए? जैसे “₹1500”।',
  whichNumber: 'मैं समझ नहीं पाया कि कौन-सी संख्या रकम है। कृपया ₹ के साथ लिखिए — जैसे “₹1500” — या कहिए “1500 दिए”।',
  noDateAmount: 'इसमें मुझे तारीख़ या रकम नहीं मिली। कुछ ऐसे लिखिए: “1 Nov 2024, ₹1500”, या अपना बिल अपलोड कर दीजिए।',
  noted: (date, amount) =>
    `नोट कर लिया: ${[date && `इलाज की तारीख़ ${date}`, amount && `रकम ${amount}`].filter(Boolean).join(' और ')}।`,
  addMoreOrContinue: 'बढ़िया। कोई और दस्तावेज़ जोड़िए, या Continue दबाइए।',
  uploadNow: 'बढ़िया। अब अपने दस्तावेज़ अपलोड कीजिए — आमतौर पर प्रिस्क्रिप्शन और बिल — फिर Continue दबाइए।',
  addedWhatClaiming: 'जोड़ दिया। क्लेम किस चीज़ का है?',
  addedStillNeed: (m) => `जोड़ दिया। मुझे अभी ${m.join(' और ')} चाहिए — बता दीजिए, या Continue दबाइए, मैं दस्तावेज़ों से पढ़ लूँगा।`,
  keepFirstCategory: 'धन्यवाद — मैंने रख लिया। पहले बताइए, क्लेम किस चीज़ का है?',
  addedAttachMore: 'जोड़ दिया। कुछ और हो तो जोड़िए, फिर Continue दबाइए।',
  firstCategory: 'पहले बताइए, क्लेम किस चीज़ का है?',
  uploadAtLeastOne: 'कृपया कम से कम एक दस्तावेज़ अपलोड कीजिए — आमतौर पर प्रिस्क्रिप्शन और बिल।',
  readFromDocs: 'आपके दस्तावेज़ों से मैंने यह पढ़ा:',
  badType: (f) => `${f} PDF, JPG या PNG नहीं है, इसलिए मैं इसे इस्तेमाल नहीं कर सकता।`,
  tooLarge: (f) => `${f} 10 MB से बड़ी है।`,
  alreadyAttached: (f) => `${f} पहले से जुड़ी हुई है।`,
  unreadable: (files) =>
    `${files} साफ़ नहीं पढ़ पा रहा हूँ। कृपया इसे हटाकर साफ़ फ़ोटो या असली PDF अपलोड कीजिए, फिर Continue दबाइए।`,
  amountUnclear: (files, needDate) =>
    `${files} पर रकम नहीं पढ़ पाया — शायद धुंधला या कटा हुआ है। ` +
    'इसे हटाकर साफ़ कॉपी अपलोड कीजिए, या सीधे बता दीजिए कि आपने कितने पैसे दिए' +
    (needDate ? ' और इलाज की तारीख़ क्या थी।' : '।'),
  submitting: 'आपका क्लेम अभी जमा कर रहा हूँ — इसमें आमतौर पर लगभग एक मिनट लगता है।',
  processed: 'आपका क्लेम प्रोसेस हो गया है।',
  transfer: (amount, eta) => `${amount} आपको ट्रांसफ़र कर दिए जाएँगे — आमतौर पर ${hiEta(eta)} में।`,
  submitFailed: (err) => `क्लेम जमा नहीं हो सका: ${err}`,
  showMyClaims: 'मेरे क्लेम दिखाइए',
  summary: (count, year, used, limit, left, pending) =>
    `आप अब तक ${count} क्लेम कर चुके हैं। इस पॉलिसी वर्ष (${year}) में आपने अपनी ${limit} की OPD लिमिट में से ${used} इस्तेमाल किए हैं — ${left} बाकी है।` +
    (pending ? ` ${pending} समीक्षा में है।` : ''),
  noClaims: (limit, year) => `आपने अभी तक कोई क्लेम नहीं किया है — ${year} के लिए आपकी पूरी ${limit} की OPD लिमिट उपलब्ध है।`,
  loadClaimsFailed: (err) => `अभी आपके क्लेम लोड नहीं हो सके। ${err}`,
  saved: (cat, date, amount) => `सेव किया: ${cat ?? 'कैटेगरी —'} · ${date ?? 'तारीख़ —'} · ${amount ?? 'रकम —'}`,
  readBack: (cat, date, amount, n) =>
    `यह रहा आपका क्लेम: ${cat}, इलाज की तारीख़ ${date}, ${amount}, ${n} दस्तावेज़। ` +
    'जमा करने के लिए “हाँ, सबमिट” कहिए, या बताइए क्या बदलना है।',
  noCategoryYet: 'कैटेगरी अभी नहीं चुनी',
  aiNote: 'आपके संदेशों का जवाब AI पॉलिसी की शर्तों के आधार पर देता है। आपका नाम और Member ID उनके साथ नहीं भेजे जाते — निजी जानकारी टाइप करने से बचें।',
  thinking: 'सोच रहा हूँ…',
  readingDocs: 'आपके दस्तावेज़ पढ़ रहा हूँ…',
  submittingWait: 'आपका क्लेम जमा हो रहा है — इसमें एक मिनट लग सकता है…',
  placeholder: 'लिखिए, या बोलने के लिए माइक दबाइए',
  continueDocs: (n) => `${n} दस्तावेज़ के साथ आगे बढ़ें`,
  listening: 'सुन रहा हूँ…',
  speaking: 'बोल रहा हूँ…',
  listeningHint: 'अब बोलिए — रुकते ही मैं भेज दूँगा।',
  thinkingHint: 'एक पल…',
  speakingHint: 'बीच में बोलने के लिए गोले को दबाइए।',
  end: 'बंद करें',
  reviewTitle: 'अपना क्लेम जाँचें',
  member: 'सदस्य',
  policy: 'पॉलिसी',
  claimFor: 'क्लेम का प्रकार',
  treatmentDate: 'इलाज की तारीख़',
  documents: 'दस्तावेज़',
  claimedAmount: 'क्लेम की गई रकम',
  submitClaim: 'क्लेम जमा करें',
  submittingBtn: 'जमा हो रहा है…',
  youToldMe: '(आपने बताया)',
  fromSource: (s) => `(${s} से)`,
  changeHint: 'कुछ बदलना हो तो बस बताइए — जैसे “रकम 1200 है” या “तारीख़ 2 Nov 2024”।',
  claimId: 'क्लेम ID',
  claimed: 'क्लेम की गई रकम',
  approved: 'अप्रूव्ड रकम',
  provisional: 'अस्थायी (समीक्षा बाकी)',
  viewDetails: 'पूरी जानकारी और ट्रेस देखें',
  readTitle: 'आपके दस्तावेज़ों से पढ़ा गया',
  readable: 'पढ़ने योग्य',
  notReadable: 'पढ़ने योग्य नहीं',
  amountNotReadable: 'रकम नहीं पढ़ी जा सकी',
  decision: {
    APPROVED: 'अप्रूव्ड', PARTIAL: 'आंशिक रूप से अप्रूव्ड', REJECTED: 'अप्रूव नहीं हुआ',
    MANUAL_REVIEW: 'मैनुअल समीक्षा ज़रूरी — यह अस्वीकृति नहीं है', PENDING: 'बाकी',
  },
}

export const MESSAGES: Record<Lang, Messages> = { en, hi }
export type { Messages }
