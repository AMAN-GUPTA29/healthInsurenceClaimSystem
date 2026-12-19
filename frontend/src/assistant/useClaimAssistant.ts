/**
 * The assistant's conversation flow, shared by both pages:
 *   mode 'guided' — every reply is scripted in the browser (no AI per message)
 *   mode 'ai'     — each typed message goes to POST /api/v1/assistant/chat
 *                   (Claude, answering from the policy); buttons, document
 *                   reading, review and submit work exactly the same.
 *
 *
 *   category  -> member taps a category
 *   details   -> member types/says the date and amount (optional)
 *   documents -> member attaches files, then taps Continue
 *   reading   -> ONLY if date or amount is still missing: POST /documents/extract
 *   need_info -> anything still missing is asked for
 *   review    -> summary card; the member taps "Submit claim"
 *   result    -> the existing POST /api/v1/claims response, shown in the chat
 *
 * Values the member gives always win over values read from documents.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import type { ClaimCategory, ClaimResponse } from '../types'
import { APIClientError } from '../services/api'
import { AssistantApiError, assistantApi, type ExtractResult, type MemberClaimsSummary } from './api'
import { CATEGORIES, categoryLabel } from './categories'
import { clearIdentity, loadIdentity, saveIdentity, type MemberIdentity } from './identity'
import { EMERGENCY_NUMBER, PAYOUT_ETA } from './config'
import { formatDate, formatInr, parseDetails, todayIso } from './parse'

export type AssistantMode = 'guided' | 'ai'

function savedLine(d: { category?: ClaimCategory; date?: string; amount?: number }): string {
  return `Saved: ${d.category ? categoryLabel(d.category) : 'category —'} · ${d.date ? formatDate(d.date) : 'date —'} · ${
    d.amount !== undefined ? formatInr(d.amount) : 'amount —'
  }`
}

export type Step = 'category' | 'details' | 'documents' | 'reading' | 'need_info' | 'review' | 'submitting' | 'result'
export type Widget = 'categories' | 'review' | 'result' | 'extract' | 'summary'

export interface ChatMessage {
  id: string
  role: 'assistant' | 'user'
  text: string
  tone?: 'info' | 'error' | 'success' | 'urgent'
  widget?: Widget
  /** A small "Saved: …" line showing what the claim actually holds (not spoken). */
  saved?: boolean
  extract?: ExtractResult
  summary?: MemberClaimsSummary
}

export interface Draft {
  category?: ClaimCategory
  date?: string
  amount?: number
  dateSource?: string
  amountSource?: string
}

const BILL_TYPES = ['HOSPITAL_BILL', 'PHARMACY_BILL', 'DENTAL_REPORT', 'DISCHARGE_SUMMARY']
const ACCEPTED = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png']
const MAX_BYTES = 10 * 1024 * 1024
const SKIP = /\b(skip|don'?t know|not sure|pata nahi|nahi pata|read (it|the bill)|bill se|from (the )?bill|upload)\b/i
const NEW_CLAIM = /\b(new claim|start over|naya claim|restart)\b/i
const SWITCH = /\b(switch member|log ?out|change member)\b/i
const MY_CLAIMS = /\b(my claims?|claims? (so far|till now|history|made)|how many claims|how much (is |do i have )?(left|remaining)|limit (left|remaining|used)|balance|kitna bacha|kitne claim|status of my (last )?claim)\b/i
const PLAN_QUESTION = /\b(plans?|upgrade|add-?ons?|premium plan|plus plan|which polic(y|ies)|policies available|kaun sa plan)\b/i
const URGENT = /(accident|emergency|injur|ambulance|bleeding|urgent|hadsa|haadsa|chot\b|हादसा|दुर्घटना|चोट|इमरजेंसी|एक्सीडेंट)/i

let seq = 0
const nextId = () => `m${Date.now().toString(36)}${(seq++).toString(36)}`

function errorText(e: unknown): string {
  if (e instanceof AssistantApiError) return e.message
  if (e instanceof APIClientError) return e.apiError.message ?? 'The claim could not be submitted.'
  return 'Something went wrong. Please try again.'
}

function guessCategory(text: string): ClaimCategory | undefined {
  const t = text.toLowerCase()
  const rules: Array<[RegExp, ClaimCategory]> = [
    [/dent|teeth|tooth|daant/, 'DENTAL'],
    [/eye|glasses|spectacle|vision|aankh|chashma/, 'VISION'],
    [/ayurved|homeo|unani|siddha|naturo|ayush|panchakarma/, 'ALTERNATIVE_MEDICINE'],
    [/medicine|pharmacy|chemist|dawa/, 'PHARMACY'],
    [/test|scan|mri|x-?ray|lab|diagnos|blood/, 'DIAGNOSTIC'],
    [/doctor|consult|clinic|opd|dr\b/, 'CONSULTATION'],
  ]
  return rules.find(([re]) => re.test(t))?.[1]
}

export function useClaimAssistant(mode: AssistantMode = 'guided') {
  const [identity, setIdentity] = useState<MemberIdentity | null>(null)
  const [identityReady, setIdentityReady] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [step, setStep] = useState<Step>('category')
  const [draft, setDraft] = useState<Draft>({})
  const [files, setFiles] = useState<File[]>([])
  const [result, setResult] = useState<ClaimResponse | null>(null)
  const [busy, setBusy] = useState<null | 'login' | 'reading' | 'submitting' | 'thinking'>(null)
  const [loginError, setLoginError] = useState<string | null>(null)
  // Urgent mode: the member described an accident / emergency. Changes tone only —
  // the claim still goes through the same review, submit and pipeline.
  const [urgent, setUrgent] = useState(false)
  const urgentRef = useRef(urgent)
  urgentRef.current = urgent
  // Refs mirror state so async handlers always see the latest values.
  const draftRef = useRef(draft)
  draftRef.current = draft
  const filesRef = useRef(files)
  filesRef.current = files
  const messagesRef = useRef(messages)
  messagesRef.current = messages
  const stepRef = useRef(step)
  stepRef.current = step

  const say = useCallback((text: string, extra: Partial<ChatMessage> = {}) => {
    setMessages((m) => [...m, { id: nextId(), role: 'assistant', text, ...extra }])
  }, [])
  const userSays = useCallback((text: string) => {
    setMessages((m) => [...m, { id: nextId(), role: 'user', text }])
  }, [])

  const greet = useCallback(
    (who: MemberIdentity) => {
      setMessages([])
      setDraft({})
      setFiles([])
      setResult(null)
      setUrgent(false)
      setStep('category')
      say(
        mode === 'ai'
          ? `Hi ${who.name.split(' ')[0]}, how can I help you today? Ask me anything about your policy ${who.policy_id}, or tell me what you'd like to claim for.`
          : `Hi ${who.name.split(' ')[0]}, how can I help you today? I'll file your claim under policy ${who.policy_id} — what would you like to claim for?`,
        { widget: 'categories' }
      )
    },
    [say, mode]
  )

  useEffect(() => {
    let cancelled = false
    loadIdentity().then((saved) => {
      if (cancelled) return
      setIdentity(saved)
      setIdentityReady(true)
      if (saved) greet(saved)
    })
    return () => {
      cancelled = true
    }
  }, [greet])

  // ── identity ────────────────────────────────────────────────────────────

  const login = useCallback(
    async (memberId: string) => {
      const id = memberId.trim().toUpperCase()
      if (!id) return setLoginError('Please enter your Member ID.')
      setBusy('login')
      setLoginError(null)
      try {
        const m = await assistantApi.lookupMember(id)
        const who: MemberIdentity = { member_id: m.member_id, policy_id: m.policy_id, name: m.name }
        await saveIdentity(who)
        setIdentity(who)
        greet(who)
      } catch (e) {
        setLoginError(e instanceof AssistantApiError && e.status === 404
          ? `We couldn't find Member ID ${id}. Please check and try again.`
          : errorText(e))
      } finally {
        setBusy(null)
      }
    },
    [greet]
  )

  const switchMember = useCallback(async () => {
    window.speechSynthesis?.cancel()
    await clearIdentity()
    setIdentity(null)
    setMessages([])
    setDraft({})
    setFiles([])
    setResult(null)
  }, [])

  const newClaim = useCallback(() => {
    if (identity) greet(identity)
  }, [identity, greet])

  // ── flow helpers ────────────────────────────────────────────────────────

  const goReview = useCallback(() => {
    setStep('review')
    say('Here’s your claim. Please check the details, then tap Submit claim.', { widget: 'review' })
  }, [say])

  const askMissing = useCallback(
    (d: Draft, afterDocuments: boolean) => {
      const missing = [!d.date && 'the treatment date', !d.amount && 'the amount you paid'].filter(Boolean)
      if (afterDocuments) {
        setStep('need_info')
        say(`I couldn’t find ${missing.join(' or ')} on your documents. Please tell me — for example “1 Nov 2024, ₹1500”.`)
      } else {
        say(`Thanks. What was ${missing.join(' and ')}? You can also skip this and upload your bill — I’ll read it for you.`)
      }
    },
    [say]
  )

  const chooseCategory = useCallback(
    (value: ClaimCategory) => {
      if (step !== 'category') return
      userSays(categoryLabel(value))
      setDraft((d) => ({ ...d, category: value }))
      setStep('details')
      say(
        `Got it — ${categoryLabel(value).toLowerCase()}. When was the treatment, and how much did you pay? ` +
          'Type or say it, like “1 Nov 2024, ₹1500”. Not sure? Just upload your bill and I’ll read it.'
      )
    },
    [step, say, userSays]
  )

  // ── AI mode: one call to POST /api/v1/assistant/chat per message ────────

  const sendToAi = useCallback(
    async (text: string, history: Array<{ role: 'user' | 'assistant'; text: string }>) => {
      const from = stepRef.current
      const d = draftRef.current
      setBusy('thinking')
      try {
        const res = await assistantApi.chat({
          message: text,
          history,
          draft: {
            category: d.category ?? null,
            treatment_date: d.date ?? null,
            claimed_amount: d.amount ?? null,
            documents_attached: filesRef.current.length,
            urgent: urgentRef.current,
          },
          today: todayIso(),
          member_id: identity?.member_id,
        })
        if (res.action === 'new_claim' && identity) return greet(identity)
        if (res.urgent) setUrgent(true)
        say(res.reply, res.urgent ? { tone: 'urgent' } : {})
        if (from === 'result' || from === 'reading' || from === 'submitting') return

        // The AI returns the whole claim as it stands; take every value it gives.
        const next: Draft = { ...d }
        if (res.category) next.category = res.category
        if (res.treatment_date && res.treatment_date !== d.date) Object.assign(next, { date: res.treatment_date, dateSource: 'you' })
        if (res.claimed_amount !== null && Number(res.claimed_amount) !== d.amount) {
          Object.assign(next, { amount: Number(res.claimed_amount), amountSource: 'you' })
        }
        const changed = next.category !== d.category || next.date !== d.date || next.amount !== d.amount
        setDraft(next)
        if (changed) say(savedLine(next), { saved: true })

        const complete = Boolean(next.category && next.date) && next.amount !== undefined
        if (complete && filesRef.current.length && (from !== 'review' || changed)) return goReview()
        if (from === 'review') return
        if (!next.category) return setStep('category')
        if (res.action === 'read_documents' || complete) return setStep('documents')
        if (from === 'category') setStep('details')
      } catch (e) {
        say(`${errorText(e)} You can still pick a category, upload documents and submit.`, { tone: 'error' })
      } finally {
        setBusy(null)
      }
    },
    [identity, greet, say, goReview]
  )

  const sendText = useCallback(
    (raw: string) => {
      const text = raw.trim()
      if (!text || !identity) return
      const history = messagesRef.current
        .filter((m) => m.text)
        .slice(-12)
        .map((m) => ({ role: m.role, text: m.text }))
      userSays(text)
      if (NEW_CLAIM.test(text)) return newClaim()
      if (SWITCH.test(text)) return void switchMember()
      if (mode === 'ai') {
        if (busy) return say('One moment — I’m still working on the last step.')
        return void sendToAi(text, history)
      }

      if (MY_CLAIMS.test(text) && !/\d/.test(text)) {
        void showMyClaimsRef.current(false)
        return
      }
      if (PLAN_QUESTION.test(text) && !/\d/.test(text)) {
        return say('Here I can only help you file a claim. For questions about plans, upgrades and what each one covers, switch to ✨ AI chat at the top — your claim so far isn’t affected.')
      }
      if (!urgentRef.current && URGENT.test(text)) {
        setUrgent(true)
        say(
          `I’m sorry — if anyone is hurt, call ${EMERGENCY_NUMBER} for an ambulance first. ` +
            'Then tell me what care it was, the date and the amount, and upload whatever bills you have (a phone photo is fine). ' +
            `I’ll process it right away and see how much I can approve — once approved, it usually reaches you within ${PAYOUT_ETA}.`,
          { tone: 'urgent', widget: step === 'category' ? 'categories' : undefined }
        )
        if (step === 'category') return
        // otherwise keep going: "accident yesterday, paid ₹1500" still fills the claim
      }
      if (step === 'category') {
        const guess = guessCategory(text)
        if (guess) {
          setDraft((d) => ({ ...d, category: guess }))
          setStep('details')
          say(`Sounds like ${categoryLabel(guess).toLowerCase()}. When was the treatment, and how much did you pay?`)
        } else {
          say('Please pick what you’re claiming for from the options above.')
        }
        return
      }
      if (step === 'reading' || step === 'submitting') return say('One moment — I’m still working on the last step.')
      if (step === 'result') return say('This claim is done. Say “new claim” or tap New claim to start another.')

      // A bare number ("1500") only counts as the amount when we just asked for it.
      const expectingAmount = (step === 'details' || step === 'need_info') && draftRef.current.amount === undefined
      const parsed = parseDetails(text, new Date(), { expectingAmount })
      if (parsed.dateError === 'future') {
        say('That date is in the future. A claim can only be for treatment that has already happened.', { tone: 'error' })
        if (parsed.amount === undefined) return
      }
      if (parsed.date === undefined && parsed.amount === undefined) {
        if (step === 'details' && SKIP.test(text)) {
          setStep('documents')
          return say('No problem. Upload your documents (prescription, bill…) and tap Continue — I’ll read the date and amount.')
        }
        if (parsed.ignoredPhone) {
          return say('That looks like a phone number, not an amount. How much did you pay? For example “₹1500”.')
        }
        if (/\d/.test(text)) {
          return say('I couldn’t tell which number is the amount you paid. Please write it with ₹ — like “₹1500” — or say “paid 1500”.')
        }
        return say('I couldn’t find a date or an amount in that. Try something like “1 Nov 2024, ₹1500”, or upload your bill.')
      }

      const next: Draft = {
        ...draftRef.current,
        ...(parsed.date ? { date: parsed.date, dateSource: 'you' } : {}),
        ...(parsed.amount !== undefined ? { amount: parsed.amount, amountSource: 'you' } : {}),
      }
      setDraft(next)
      const noted = [parsed.date && `treatment date ${formatDate(parsed.date)}`, parsed.amount !== undefined && `amount ${formatInr(parsed.amount)}`]
        .filter(Boolean)
        .join(' and ')
      say(`Noted: ${noted}.`)

      if (step === 'review') return goReview()
      if (next.date && next.amount !== undefined) {
        if (step === 'need_info') return goReview()
        setStep('documents')
        return say(
          filesRef.current.length
            ? 'Great. Add any other documents, or tap Continue.'
            : 'Great. Now upload your documents — usually the prescription and the bill — then tap Continue.'
        )
      }
      if (step === 'details') askMissing(next, false)
      else if (step === 'need_info') askMissing(next, true)
    },
    [identity, step, mode, busy, say, userSays, newClaim, switchMember, sendToAi, askMissing, goReview]
  )

  // ── documents ───────────────────────────────────────────────────────────

  const addFiles = useCallback(
    (incoming: File[]) => {
      const ok: File[] = []
      for (const f of incoming) {
        if (!ACCEPTED.includes(f.type)) say(`${f.name} isn’t a PDF, JPG or PNG, so I can’t use it.`, { tone: 'error' })
        else if (f.size > MAX_BYTES) say(`${f.name} is larger than 10 MB.`, { tone: 'error' })
        else if (filesRef.current.some((x) => x.name === f.name && x.size === f.size)) say(`${f.name} is already attached.`)
        else ok.push(f)
      }
      if (!ok.length) return
      setFiles((fs) => [...fs, ...ok])
      userSays(`📎 ${ok.map((f) => f.name).join(', ')}`)
      if (mode === 'ai' && step !== 'review' && step !== 'result') {
        // The AI may already have everything: go straight to review.
        const d = draftRef.current
        const missing = [
          !d.category && 'what you’re claiming for',
          !d.date && 'the treatment date',
          d.amount === undefined && 'the amount you paid',
        ].filter(Boolean)
        if (!missing.length) return goReview()
        if (!d.category) return say('Added. What are you claiming for?')
        setStep('documents')
        return say(`Added. I still need ${missing.join(' and ')} — tell me, or tap Continue and I’ll read it from your documents.`)
      }
      if (step === 'category') return say('Thanks — I’ll keep that. First, what are you claiming for?')
      if (step === 'details' || step === 'need_info') setStep('documents')
      if (step !== 'review' && step !== 'result') say('Added. Attach anything else, then tap Continue.')
      else if (step === 'review') goReview()
    },
    [step, mode, say, userSays, goReview]
  )

  const removeFile = useCallback((name: string) => {
    setFiles((fs) => fs.filter((f) => f.name !== name))
  }, [])

  const continueWithDocuments = useCallback(async () => {
    const d = draftRef.current
    const fs = filesRef.current
    if (!d.category) return say('First, what are you claiming for?', { widget: 'categories' })
    if (!fs.length) return say('Please upload at least one document — usually the prescription and the bill.')
    if (d.date && d.amount !== undefined) return goReview()

    // Only now — the member didn't give everything — read the documents.
    setStep('reading')
    setBusy('reading')
    try {
      const res = await assistantApi.extractDocuments(fs, d.category)
      const filled: Draft = { ...d }
      if (!filled.date && res.treatment_date) {
        filled.date = res.treatment_date
        filled.dateSource = res.treatment_date_source ?? 'your documents'
      }
      if (filled.amount === undefined && res.claimed_amount) {
        filled.amount = Number(res.claimed_amount)
        filled.amountSource = res.claimed_amount_sources.join(', ') || 'your documents'
      }
      setDraft(filled)
      say('Here’s what I could read from your documents:', { widget: 'extract', extract: res })

      if (res.unreadable_files.length) {
        setStep('documents')
        return say(
          `I can’t read ${res.unreadable_files.join(', ')} clearly. Please remove it and upload a clearer photo or the original PDF, then tap Continue.`,
          { tone: 'error' }
        )
      }
      if (filled.date && filled.amount !== undefined) return goReview()
      // A bill that passed the readability check but gave no amount is most
      // likely blurry or cut off — say which one, and offer both ways forward.
      const unclearBills = res.documents
        .filter((doc) => doc.readable && BILL_TYPES.includes(doc.document_type) && doc.amount === null)
        .map((doc) => doc.file_name)
      if (filled.amount === undefined && unclearBills.length) {
        setStep('need_info')
        return say(
          `I couldn’t read the amount on ${unclearBills.join(', ')} — it may be blurry or cut off. ` +
            'You can remove it and upload a clearer copy, or just tell me the amount you paid' +
            (filled.date ? '.' : ' and the treatment date.'),
          { tone: 'error' }
        )
      }
      askMissing(filled, true)
    } catch (e) {
      setStep('documents')
      say(errorText(e), { tone: 'error' })
    } finally {
      setBusy(null)
    }
  }, [say, goReview, askMissing])

  // ── submit (existing claim API) ─────────────────────────────────────────

  const submit = useCallback(async () => {
    const d = draftRef.current
    if (!identity || !d.category || !d.date || d.amount === undefined || busy) return
    setStep('submitting')
    setBusy('submitting')
    say('Submitting your claim now — this usually takes about a minute.')
    try {
      const res = await assistantApi.submitClaim(
        {
          member_id: identity.member_id,
          policy_id: identity.policy_id,
          claim_category: d.category,
          treatment_date: d.date,
          claimed_amount: d.amount,
        },
        filesRef.current
      )
      setResult(res)
      setFiles([])
      setStep('result')
      const approved = res.decision?.decision === 'APPROVED' || res.decision?.decision === 'PARTIAL'
      say(res.decision?.member_facing_message || res.user_message || 'Your claim has been processed.', {
        widget: 'result',
        tone: approved ? 'success' : 'info',
      })
      if (approved && Number(res.decision?.approved_amount) > 0) {
        say(`${formatInr(res.decision?.approved_amount)} will be transferred to you — usually within ${PAYOUT_ETA}.`, { tone: 'success' })
      }
    } catch (e) {
      setStep('review')
      say(`I couldn’t submit the claim: ${errorText(e)}`, { tone: 'error' })
    } finally {
      setBusy(null)
    }
  }, [identity, busy, say])

  /** Voice "yes, submit" — only valid on the review step (after the read-back). */
  const submitByVoice = useCallback(
    (text: string) => {
      if (stepRef.current !== 'review') return false
      userSays(text)
      void submit()
      return true
    },
    [userSays, submit]
  )

  // "My claims": numbers from GET /members/{id}/claims-summary (computed on the server).
  const showMyClaims = useCallback(
    async (fromButton = true) => {
      if (!identity) return
      if (fromButton) userSays('Show my claims')
      try {
        const summary = await assistantApi.claimsSummary(identity.member_id)
        const y = summary.current_year
        const pending = Number(y.pending_review) > 0 ? ` ${formatInr(y.pending_review)} is pending review.` : ''
        const text = summary.total_claims
          ? `You've made ${summary.total_claims} claim${summary.total_claims === 1 ? '' : 's'} so far. ` +
            `This policy year (${y.policy_year}) you've used ${formatInr(y.used)} of your ${formatInr(y.annual_limit)} OPD limit — ` +
            `${formatInr(y.remaining)} is left.${pending}`
          : `You haven't made any claims yet — your full ${formatInr(y.annual_limit)} OPD limit for ${y.policy_year} is available.`
        say(text, { widget: 'summary', summary })
      } catch (e) {
        say(`I couldn’t load your claims right now. ${errorText(e)}`, { tone: 'error' })
      }
    },
    [identity, say, userSays]
  )
  const showMyClaimsRef = useRef(showMyClaims)
  showMyClaimsRef.current = showMyClaims

  return {
    mode,
    showMyClaims,
    urgent,
    identity, identityReady, loginError, messages, step, draft, files, result, busy,
    categories: CATEGORIES,
    login, switchMember, newClaim, chooseCategory, sendText, addFiles, removeFile, continueWithDocuments, submit, submitByVoice,
  }
}
