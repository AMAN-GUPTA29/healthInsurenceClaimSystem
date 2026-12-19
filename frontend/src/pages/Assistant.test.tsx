/**
 * Assistant page flow tests. The backend calls and IndexedDB are mocked;
 * speech recognition is mocked where used (not a real microphone test).
 */

import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import '@testing-library/jest-dom'
import { AssistantPage } from './Assistant'
import { assistantApi, AssistantApiError } from '../assistant/api'
import { clearIdentity, loadIdentity, saveIdentity } from '../assistant/identity'
import { isVoiceStop, isVoiceSubmit } from '../assistant/voiceConversation'

vi.mock('../assistant/api', async () => {
  const actual = await vi.importActual<typeof import('../assistant/api')>('../assistant/api')
  return {
    ...actual,
    assistantApi: { lookupMember: vi.fn(), extractDocuments: vi.fn(), submitClaim: vi.fn(), chat: vi.fn(), claimsSummary: vi.fn() },
  }
})
vi.mock('../assistant/identity', () => ({
  loadIdentity: vi.fn(),
  saveIdentity: vi.fn(),
  clearIdentity: vi.fn(),
}))

const api = vi.mocked(assistantApi)
const RAJESH = { member_id: 'EMP001', policy_id: 'PLUM_GHI_2024', name: 'Rajesh Kumar' }

function renderPage(mode: 'guided' | 'ai' = 'guided') {
  return render(
    <MemoryRouter>
      <AssistantPage mode={mode} />
    </MemoryRouter>
  )
}

const pdf = (name: string) => new File([new Uint8Array(20)], name, { type: 'application/pdf' })

async function pickConsultation() {
  await userEvent.click(await screen.findByRole('button', { name: /Doctor consultation/ }))
}

async function sendMessage(text: string) {
  await userEvent.type(screen.getByLabelText('Message'), `${text}{Enter}`)
}

async function attach(...names: string[]) {
  await userEvent.upload(screen.getByTestId('ca-file-input'), names.map(pdf))
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(saveIdentity).mockResolvedValue()
  vi.mocked(clearIdentity).mockResolvedValue()
})

describe('AssistantPage — sign in', () => {
  it('asks for the Member ID on first visit and saves member + policy', async () => {
    vi.mocked(loadIdentity).mockResolvedValue(null)
    api.lookupMember.mockResolvedValue({ ...RAJESH, relationship: 'SELF' })
    renderPage()
    await userEvent.type(await screen.findByLabelText('Member ID'), 'emp001')
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(api.lookupMember).toHaveBeenCalledWith('EMP001')
    expect(saveIdentity).toHaveBeenCalledWith(RAJESH)
    expect(await screen.findByText(/Hi Rajesh, how can I help you today\?.*PLUM_GHI_2024/)).toBeInTheDocument()
  })

  it('shows a clear error for an unknown Member ID', async () => {
    vi.mocked(loadIdentity).mockResolvedValue(null)
    api.lookupMember.mockRejectedValue(new AssistantApiError(404, 'not found'))
    renderPage()
    await userEvent.type(await screen.findByLabelText('Member ID'), 'EMP999')
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/find Member ID EMP999/)
    expect(saveIdentity).not.toHaveBeenCalled()
  })

  it('skips sign-in when the member is already saved, and can switch member', async () => {
    vi.mocked(loadIdentity).mockResolvedValue(RAJESH)
    renderPage()
    expect(await screen.findByText(/Hi Rajesh, how can I help you today\?/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Switch member' }))
    expect(clearIdentity).toHaveBeenCalled()
    expect(await screen.findByLabelText('Member ID')).toBeInTheDocument()
  })
})

describe('AssistantPage — claim flow', () => {
  beforeEach(() => {
    vi.mocked(loadIdentity).mockResolvedValue(RAJESH)
  })

  it('when the member gives date and amount, it does NOT read the documents and submits all five fields', async () => {
    api.submitClaim.mockResolvedValue({
      claim_id: 'CLM-1', claimed_amount: 1500, status: 'DECIDED',
      decision: { decision: 'APPROVED', approved_amount: 1350, member_facing_message: 'Your claim has been approved.' },
    } as never)
    renderPage()
    await pickConsultation()
    await sendMessage('1 Nov 2024, ₹1500')
    expect(await screen.findByText(/Noted: treatment date 1 Nov 2024 and amount ₹1,500/)).toBeInTheDocument()
    await attach('rx.pdf', 'bill.pdf')
    await userEvent.click(screen.getByRole('button', { name: 'Continue with 2 documents' }))
    const review = await screen.findByRole('region', { name: 'Review your claim' })
    expect(within(review).getAllByText('(you told me)')).toHaveLength(2)
    expect(api.extractDocuments).not.toHaveBeenCalled()

    await userEvent.click(within(review).getByRole('button', { name: 'Submit claim' }))
    await waitFor(() => expect(api.submitClaim).toHaveBeenCalledTimes(1))
    const [fields, files] = api.submitClaim.mock.calls[0]
    expect(fields).toEqual({
      member_id: 'EMP001', policy_id: 'PLUM_GHI_2024', claim_category: 'CONSULTATION',
      treatment_date: '2024-11-01', claimed_amount: 1500,
    })
    expect(files.map((f) => f.name)).toEqual(['rx.pdf', 'bill.pdf'])
    const result = await screen.findByRole('region', { name: 'Claim result' })
    expect(result).toHaveTextContent('CLM-1')
    expect(result).toHaveTextContent('Approved')
  })

  it('when date and amount are missing, it reads them from the documents', async () => {
    api.extractDocuments.mockResolvedValue({
      documents: [
        { file_name: 'bill.pdf', document_type: 'HOSPITAL_BILL', quality: 'GOOD', readable: true, patient_name: 'Rajesh Kumar',
          document_date: '2024-11-01', amount: '1500.00', details_read: true },
      ],
      unreadable_files: [], treatment_date: '2024-11-01', treatment_date_source: 'bill.pdf',
      claimed_amount: '1500.00', claimed_amount_sources: ['bill.pdf'],
    })
    renderPage()
    await pickConsultation()
    await sendMessage('not sure')
    await attach('bill.pdf')
    await userEvent.click(screen.getByRole('button', { name: 'Continue with 1 document' }))
    expect(api.extractDocuments).toHaveBeenCalledWith([expect.any(File)], 'CONSULTATION')
    const review = await screen.findByRole('region', { name: 'Review your claim' })
    expect(review).toHaveTextContent('1 Nov 2024')
    expect(review).toHaveTextContent('₹1,500')
    expect(review).toHaveTextContent('(from bill.pdf)')
  })

  it('flags an unreadable document and does not move to review', async () => {
    api.extractDocuments.mockResolvedValue({
      documents: [{ file_name: 'blurry.pdf', document_type: 'PHARMACY_BILL', quality: 'UNREADABLE', readable: false,
        patient_name: null, document_date: null, amount: null, details_read: false }],
      unreadable_files: ['blurry.pdf'], treatment_date: null, treatment_date_source: null,
      claimed_amount: null, claimed_amount_sources: [],
    })
    renderPage()
    await pickConsultation()
    await attach('blurry.pdf')
    await userEvent.click(screen.getByRole('button', { name: 'Continue with 1 document' }))
    expect(await screen.findByText(/can’t read blurry.pdf clearly/)).toBeInTheDocument()
    expect(screen.getByText('Not readable')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Review your claim' })).not.toBeInTheDocument()
  })

  it('asks the member for whatever the documents did not contain', async () => {
    api.extractDocuments.mockResolvedValue({
      documents: [{ file_name: 'rx.pdf', document_type: 'PRESCRIPTION', quality: 'GOOD', readable: true,
        patient_name: 'Rajesh Kumar', document_date: '2024-11-01', amount: null, details_read: true }],
      unreadable_files: [], treatment_date: '2024-11-01', treatment_date_source: 'rx.pdf',
      claimed_amount: null, claimed_amount_sources: [],
    })
    renderPage()
    await pickConsultation()
    await attach('rx.pdf')
    await userEvent.click(screen.getByRole('button', { name: 'Continue with 1 document' }))
    expect(await screen.findByText(/couldn’t find the amount you paid on your documents/)).toBeInTheDocument()
    await sendMessage('1500')
    const review = await screen.findByRole('region', { name: 'Review your claim' })
    expect(review).toHaveTextContent('₹1,500')
    expect(review).toHaveTextContent('(from rx.pdf)')
  })

  it('refuses a future treatment date', async () => {
    renderPage()
    await pickConsultation()
    await sendMessage('25-12-2099')
    expect(await screen.findByText(/That date is in the future/)).toBeInTheDocument()
  })

  it('rejects files that are not PDF, JPG or PNG', async () => {
    renderPage()
    await pickConsultation()
    await userEvent.upload(screen.getByTestId('ca-file-input'), new File(['x'], 'notes.txt', { type: 'text/plain' }), {
      applyAccept: false,
    })
    expect(await screen.findByText(/notes.txt isn’t a PDF, JPG or PNG/)).toBeInTheDocument()
  })
})

describe('AssistantPage — guided mode only accepts money-looking amounts', () => {
  beforeEach(() => {
    vi.mocked(loadIdentity).mockResolvedValue(RAJESH)
  })

  it('does not take "2 kids" as the amount, then accepts "paid 1500"', async () => {
    renderPage()
    await pickConsultation()
    await sendMessage('1 Nov 2024, I have 2 kids')
    expect(await screen.findByText(/Noted: treatment date 1 Nov 2024\./)).toBeInTheDocument()
    expect(screen.queryByText(/₹2\b/)).not.toBeInTheDocument()
    await sendMessage('paid 1500')
    expect(await screen.findByText(/Noted: amount ₹1,500/)).toBeInTheDocument()
  })

  it('accepts a bare number as the direct answer, and flags a phone number', async () => {
    renderPage()
    await pickConsultation()
    await sendMessage('9876543210')
    expect(await screen.findByText(/looks like a phone number/)).toBeInTheDocument()
    await sendMessage('1500')
    expect(await screen.findByText(/Noted: amount ₹1,500/)).toBeInTheDocument()
  })

  it('points plan questions to AI chat', async () => {
    renderPage()
    await pickConsultation()
    await sendMessage('what plans are available and can I upgrade?')
    expect(await screen.findByText(/switch to ✨ AI chat/)).toBeInTheDocument()
    expect(api.chat).not.toHaveBeenCalled()
  })

  it('never calls the AI chat endpoint', async () => {
    renderPage()
    await pickConsultation()
    await sendMessage('is dental covered?')
    expect(api.chat).not.toHaveBeenCalled()
  })
})

describe('AssistantPage — AI mode', () => {
  beforeEach(() => {
    vi.mocked(loadIdentity).mockResolvedValue(RAJESH)
  })

  it('sends each message without the member name (ID only for the backend), and applies the fields it returns', async () => {
    api.chat.mockResolvedValue({
      reply: 'Got it — a dental visit on 1 Nov 2024 for ₹1,200. Please upload the dental bill.',
      category: 'DENTAL', treatment_date: '2024-11-01', claimed_amount: '1200.00', action: 'none',
    })
    api.submitClaim.mockResolvedValue({
      claim_id: 'CLM-9', claimed_amount: 1200, status: 'DECIDED',
      decision: { decision: 'APPROVED', approved_amount: 1200, member_facing_message: 'Approved.' },
    } as never)
    renderPage('ai')
    expect(await screen.findByText(/Ask me anything about your policy PLUM_GHI_2024/)).toBeInTheDocument()
    await sendMessage('went to the dentist on 1 nov 2024, paid around 1200')
    expect(await screen.findByText(/Please upload the dental bill/)).toBeInTheDocument()

    const body = api.chat.mock.calls[0][0]
    expect(body.message).toBe('went to the dentist on 1 nov 2024, paid around 1200')
    expect(body.draft).toEqual({ category: null, treatment_date: null, claimed_amount: null, documents_attached: 0, urgent: false })
    // member_id goes to OUR backend only (to look up the claims summary); the AI never sees it
    // (backend test: test_chat_gets_the_members_numbers_but_not_their_id). No name is sent at all.
    expect(body.member_id).toBe('EMP001')
    const { member_id: _memberId, ...forTheConversation } = body
    expect(JSON.stringify(forTheConversation)).not.toContain('EMP001')
    expect(JSON.stringify(body)).not.toContain('Rajesh Kumar')

    expect(screen.getByText('✓ Saved: Dental · 1 Nov 2024 · ₹1,200')).toBeInTheDocument()
    await attach('bill.pdf') // everything is known, so it goes straight to review
    const review = await screen.findByRole('region', { name: 'Review your claim' })
    expect(review).toHaveTextContent('Dental')
    expect(review).toHaveTextContent('₹1,200')
    expect(api.extractDocuments).not.toHaveBeenCalled()

    await userEvent.click(within(review).getByRole('button', { name: 'Submit claim' }))
    await waitFor(() => expect(api.submitClaim).toHaveBeenCalledTimes(1))
    expect(api.submitClaim.mock.calls[0][0]).toEqual({
      member_id: 'EMP001', policy_id: 'PLUM_GHI_2024', claim_category: 'DENTAL',
      treatment_date: '2024-11-01', claimed_amount: 1200,
    })
  })

  it('answers a policy question without changing the claim', async () => {
    api.chat.mockResolvedValue({
      reply: 'Yes, dental is covered up to ₹10,000 a year. Teeth whitening is excluded.',
      category: null, treatment_date: null, claimed_amount: null, action: 'none',
    })
    renderPage('ai')
    await screen.findByText(/Ask me anything/)
    await sendMessage('is teeth whitening covered?')
    expect(await screen.findByText(/Teeth whitening is excluded/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Doctor consultation/ })).toBeEnabled()
  })

  it('moves to documents when the member wants the bill read', async () => {
    api.chat.mockResolvedValue({ reply: 'Sure — upload your bill and tap Continue.', category: 'PHARMACY',
      treatment_date: null, claimed_amount: null, action: 'read_documents' })
    api.extractDocuments.mockResolvedValue({
      documents: [], unreadable_files: [], treatment_date: '2024-11-01', treatment_date_source: 'bill.pdf',
      claimed_amount: '640.00', claimed_amount_sources: ['bill.pdf'],
    })
    renderPage('ai')
    await screen.findByText(/Ask me anything/)
    await sendMessage('medicines, not sure of the amount, read it from my bill')
    await screen.findByText(/upload your bill and tap Continue/)
    await attach('bill.pdf')
    await userEvent.click(screen.getByRole('button', { name: 'Continue with 1 document' }))
    expect(api.extractDocuments).toHaveBeenCalledWith([expect.any(File)], 'PHARMACY')
    expect(await screen.findByRole('region', { name: 'Review your claim' })).toHaveTextContent('₹640')
  })

  it('the reported Hindi conversation: fields build up, review opens, "हाँ सबमिट करो" files it', async () => {
    const turn = (category: string | null, treatment_date: string | null, claimed_amount: string | null, reply: string) =>
      api.chat.mockResolvedValueOnce({ reply, category, treatment_date, claimed_amount, action: 'none' } as never)
    turn('CONSULTATION', null, null, 'मैं अपॉइंटमेंट बुक नहीं कर सकता, पर कंसल्टेशन का क्लेम नोट कर लिया है।')
    turn('CONSULTATION', '2024-11-01', '1500.00', 'मैंने 1 नवंबर 2024 और ₹1500 नोट कर लिया है। बिल अपलोड करें।')
    api.submitClaim.mockResolvedValue({ claim_id: 'CLM-H', claimed_amount: 1500, status: 'DECIDED',
      decision: { decision: 'APPROVED', approved_amount: 1350, member_facing_message: 'स्वीकृत।' } } as never)
    renderPage('ai')
    await screen.findByText(/Ask me anything/)
    await sendMessage('मुझे तुरंत डॉक्टर कंसल्टेशन चाहिए')
    // Hindi conversation → the app's own 'Saved' line is Hindi too
    expect(await screen.findByText('✓ सेव किया: डॉक्टर परामर्श · तारीख़ — · रकम —')).toBeInTheDocument()
    await sendMessage('मैं 1 नवंबर 2024 को गया था और 15 सो रुपए चुका है')
    expect(await screen.findByText('✓ सेव किया: डॉक्टर परामर्श · 1 Nov 2024 · ₹1,500')).toBeInTheDocument()
    // The second AI turn sent back the draft built so far.
    expect(api.chat.mock.calls[1][0].draft).toMatchObject({ category: 'CONSULTATION' })

    await attach('rx.pdf', 'bill.pdf')
    expect(await screen.findByRole('region', { name: 'Review your claim' })).toHaveTextContent('₹1,500')
    await sendMessage('हाँ सबमिट करो')
    await waitFor(() => expect(api.submitClaim).toHaveBeenCalledTimes(1))
    expect(api.chat).toHaveBeenCalledTimes(2) // "submit" was handled by the app, not sent to the AI
    expect(api.submitClaim.mock.calls[0][0]).toMatchObject({ claim_category: 'CONSULTATION', treatment_date: '2024-11-01', claimed_amount: 1500 })
  })

  it('uploading before the details are known says what is still missing', async () => {
    api.chat.mockResolvedValue({ reply: 'Got it, a consultation.', category: 'CONSULTATION', treatment_date: null,
      claimed_amount: null, action: 'none' })
    renderPage('ai')
    await screen.findByText(/Ask me anything/)
    await sendMessage('doctor visit')
    await screen.findByText('Got it, a consultation.')
    await attach('bill.pdf')
    expect(await screen.findByText(/I still need the treatment date and the amount you paid/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Continue with 1 document' })).toBeInTheDocument()
  })

  it('shows a clear message when the AI is unavailable', async () => {
    api.chat.mockRejectedValue(new AssistantApiError(502, 'The AI assistant isn’t available right now.'))
    renderPage('ai')
    await screen.findByText(/Ask me anything/)
    await sendMessage('hello')
    expect(await screen.findByText(/isn’t available right now.*You can still pick a category/)).toBeInTheDocument()
  })

  it('shows the privacy notice', async () => {
    renderPage('ai')
    expect(await screen.findByText(/Your name and Member ID are not sent/)).toBeInTheDocument()
  })
})

// ── hands-free voice conversation (speech APIs mocked) ─────────────────────

class FakeRecognition {
  static all: FakeRecognition[] = []
  lang = ''
  interimResults = false
  continuous = false
  started = false
  onresult: ((e: unknown) => void) | null = null
  onerror: ((e: { error: string }) => void) | null = null
  onend: (() => void) | null = null
  constructor() {
    FakeRecognition.all.push(this)
  }
  start() {
    this.started = true
  }
  stop() {}
  abort() {}
}
const lastRec = () => FakeRecognition.all[FakeRecognition.all.length - 1]

class FakeUtterance {
  lang = ''
  voice: unknown = null
  onend: (() => void) | null = null
  onerror: (() => void) | null = null
  constructor(public text: string) {}
}
let spokenQueue: FakeUtterance[] = []
const spokenText = () => spokenQueue.map((u) => u.text).join(' ')

/** The member says something and pauses. */
function say(text: string) {
  const rec = lastRec()
  act(() => {
    rec.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: text } }] })
    rec.onend?.()
  })
}
/** The assistant finishes talking: end each sentence until no new one starts. */
function finishSpeaking() {
  for (let guard = 0; guard < 50; guard++) {
    const before = spokenQueue.length
    act(() => spokenQueue[spokenQueue.length - 1]?.onend?.())
    if (spokenQueue.length === before) return
  }
}

describe('AssistantPage — voice conversation', () => {
  const w = window as unknown as Record<string, unknown>
  beforeEach(() => {
    vi.mocked(loadIdentity).mockResolvedValue(RAJESH)
    FakeRecognition.all = []
    spokenQueue = []
    w.webkitSpeechRecognition = FakeRecognition
    w.SpeechSynthesisUtterance = FakeUtterance
    w.speechSynthesis = {
      speak: (u: FakeUtterance) => spokenQueue.push(u),
      cancel: vi.fn(),
      getVoices: () => [],
    }
  })
  afterEach(() => {
    cleanup()
    delete w.webkitSpeechRecognition
    delete w.SpeechSynthesisUtterance
    delete w.speechSynthesis
  })

  async function startTalking() {
    await userEvent.click(screen.getByRole('button', { name: 'Start voice conversation' }))
    expect(lastRec().started).toBe(true)
  }

  it('auto-sends what you say, speaks the reply, then listens again', async () => {
    renderPage()
    await pickConsultation()
    await startTalking()
    expect(screen.getByText('Listening…')).toBeInTheDocument()
    expect(lastRec().lang).toBe('en-IN')

    say('1 Nov 2024 ₹1500')
    expect(await screen.findByText(/Noted: treatment date 1 Nov 2024 and amount ₹1,500/)).toBeInTheDocument()
    await waitFor(() => expect(spokenText()).toMatch(/amount 1,500 rupees/))
    expect(screen.getByText('Speaking…')).toBeInTheDocument()

    const before = FakeRecognition.all.length
    finishSpeaking()
    expect(FakeRecognition.all.length).toBe(before + 1)
    expect(lastRec().started).toBe(true)
    expect(screen.getByText('Listening…')).toBeInTheDocument()
  })

  it('reads the claim back and files it when you say "yes, submit"', async () => {
    api.submitClaim.mockResolvedValue({
      claim_id: 'CLM-V', claimed_amount: 1500, status: 'DECIDED',
      decision: { decision: 'APPROVED', approved_amount: 1350, member_facing_message: 'Your claim is approved.' },
    } as never)
    renderPage()
    await pickConsultation()
    await sendMessage('1 Nov 2024, ₹1500')
    await attach('bill.pdf')
    await userEvent.click(await screen.findByRole('button', { name: 'Continue with 1 document' }))
    await screen.findByRole('region', { name: 'Review your claim' })

    // On the review step the read-back is spoken first; the mic opens after it.
    await userEvent.click(screen.getByRole('button', { name: 'Start voice conversation' }))
    expect(FakeRecognition.all).toHaveLength(0)
    expect(spokenText()).toMatch(/doctor consultation, treatment on 1 Nov 2024, 1,500 rupees, with 1 document/)
    expect(api.submitClaim).not.toHaveBeenCalled()
    finishSpeaking()
    expect(spokenText()).toMatch(/Say yes, submit to file it/)

    say('yes, submit')
    await waitFor(() => expect(api.submitClaim).toHaveBeenCalledTimes(1))
    expect(api.submitClaim.mock.calls[0][0]).toMatchObject({ claim_category: 'CONSULTATION', claimed_amount: 1500 })
    await waitFor(() => {
      finishSpeaking()
      expect(spokenText()).toMatch(/Your claim was approved, 1,350 rupees/)
    })
    // the transfer line is spoken too (it was being dropped by Chrome before)
    expect(spokenText()).toMatch(/1,350 rupees will be transferred to you/)
    // each sentence is its own utterance, and "1350.00" is never split
    expect(spokenQueue.every((u) => !/^00\b/.test(u.text))).toBe(true)
  })

  it('announces the submission, waits quietly while it processes, then speaks the result', async () => {
    let finish: (v: unknown) => void = () => undefined
    api.submitClaim.mockReturnValue(new Promise((r) => (finish = r)) as never)
    renderPage()
    await pickConsultation()
    await sendMessage('1 Nov 2024, ₹1500')
    await attach('bill.pdf')
    await userEvent.click(await screen.findByRole('button', { name: 'Continue with 1 document' }))
    await screen.findByRole('region', { name: 'Review your claim' })
    await userEvent.click(screen.getByRole('button', { name: 'Start voice conversation' }))
    finishSpeaking() // read-back done -> listening
    say('yes submit')
    await waitFor(() => expect(spokenText()).toMatch(/Submitting your claim now/))
    const micsBefore = FakeRecognition.all.length
    finishSpeaking()
    expect(FakeRecognition.all.length).toBe(micsBefore) // mic stays closed while processing
    expect(screen.getByText('Thinking…')).toBeInTheDocument()

    await act(async () => finish({ claim_id: 'CLM-S', claimed_amount: 1500, status: 'DECIDED',
      decision: { decision: 'APPROVED', approved_amount: 1350, member_facing_message: 'Your claim has been approved.' } }))
    await waitFor(() => {
      finishSpeaking()
      expect(spokenText()).toMatch(/Your claim has been approved\..*1,350 rupees will be transferred to you/)
    })
    expect(FakeRecognition.all.length).toBeGreaterThan(micsBefore) // listening again afterwards
  })

  it('"yes" does not submit before the claim is complete', async () => {
    renderPage()
    await pickConsultation()
    await startTalking()
    say('yes submit')
    await screen.findByText('yes submit')
    expect(api.submitClaim).not.toHaveBeenCalled()
  })

  it('saying "stop" or tapping End returns to the text box', async () => {
    renderPage()
    await pickConsultation()
    await startTalking()
    say('stop')
    expect(await screen.findByLabelText('Message')).toBeInTheDocument()
    await startTalking()
    await userEvent.click(screen.getByRole('button', { name: /End/ }))
    expect(screen.getByLabelText('Message')).toBeInTheDocument()
  })

  it('ends after silence with a clear message', async () => {
    renderPage()
    await pickConsultation()
    await startTalking()
    act(() => {
      lastRec().onerror?.({ error: 'no-speech' })
      lastRec().onend?.()
    })
    expect(await screen.findByText(/Voice mode ended after a quiet moment/)).toBeInTheDocument()
    expect(screen.getByLabelText('Message')).toBeInTheDocument()
  })

  it('in AI mode, speech goes to the AI and the AI reply is spoken', async () => {
    api.chat.mockResolvedValue({ reply: 'Dental is covered up to ₹10,000 a year.', category: null,
      treatment_date: null, claimed_amount: null, action: 'none' })
    renderPage('ai')
    await screen.findByText(/Ask me anything/)
    await startTalking()
    say('is dental covered')
    await waitFor(() => expect(api.chat).toHaveBeenCalledWith(expect.objectContaining({ message: 'is dental covered' })))
    await waitFor(() => expect(spokenText()).toMatch(/Dental is covered up to 10,000 rupees a year/))
  })
})

describe('speech text', () => {
  it('splits into sentences without breaking numbers, and tidies amounts', async () => {
    const { forSpeech, sentences } = await import('../assistant/speech')
    expect(forSpeech('Approved 1350.00 out of ₹1,500 🎉')).toBe('Approved 1350 out of 1,500 rupees')
    expect(sentences('Payable is 1350.00. Co-pay was 150.00. Done!')).toEqual(['Payable is 1350.00.', 'Co-pay was 150.00.', 'Done!'])
    expect(sentences(forSpeech('We offer three plans:\n• Standard: free\n• Plus: ₹4,500 a year'))).toEqual([
      'We offer three plans:.', 'Standard: free.', 'Plus: 4,500 rupees a year',
    ])
  })
})

describe('voice phrases', () => {
  it.each(['yes', 'yes, submit', 'Yes submit it please', 'haan submit karo', 'okay file it', 'submit', 'हाँ सबमिट करो'])(
    'submit: %s',
    (t) => expect(isVoiceSubmit(t)).toBe(true)
  )
  it.each(['no', "don't submit", 'yes but change the amount to 500', 'wait', 'not yet', 'no do not submit'])(
    'not submit: %s',
    (t) => expect(isVoiceSubmit(t)).toBe(false)
  )
  it('stop words', () => {
    expect(isVoiceStop('stop')).toBe(true)
    expect(isVoiceStop('Band karo')).toBe(true)
    expect(isVoiceStop('stop the claim for my son')).toBe(false)
  })
})

describe('AssistantPage — urgent mode and payout message', () => {
  beforeEach(() => {
    vi.mocked(loadIdentity).mockResolvedValue(RAJESH)
  })

  it('AI mode: an accident switches on urgent mode, shows Call 112, and tells the AI on later turns', async () => {
    api.chat.mockResolvedValueOnce({
      reply: 'Call 112 first if anyone is hurt. Send the date, amount and bills — I’ll process it right away and see how much I can approve.',
      category: null, treatment_date: null, claimed_amount: null, action: 'none', urgent: true,
    })
    api.chat.mockResolvedValueOnce({ reply: 'Noted.', category: 'CONSULTATION', treatment_date: null,
      claimed_amount: null, action: 'none', urgent: true })
    renderPage('ai')
    await screen.findByText(/Ask me anything/)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await sendMessage('I had an accident, I need help now')
    expect(await screen.findByText(/see how much I can approve/)).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('If anyone is hurt, call 112 now.')
    expect(screen.getByRole('link', { name: 'Call 112' })).toHaveAttribute('href', 'tel:112')
    expect(screen.getByText('● Urgent')).toBeInTheDocument()

    await sendMessage('doctor visit')
    await screen.findByText('Noted.')
    expect(api.chat.mock.calls[1][0].draft.urgent).toBe(true)

    await userEvent.click(screen.getByRole('button', { name: 'New claim' }))
    expect(screen.queryByText('● Urgent')).not.toBeInTheDocument()
  })

  it('guided mode: accident words switch on urgent mode without any AI call', async () => {
    renderPage()
    await pickConsultation()
    await sendMessage('I had an accident yesterday, paid ₹1500')
    expect(await screen.findByText(/call 112 for an ambulance first.*see how much I can approve.*within 1–2 minutes/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Call 112' })).toBeInTheDocument()
    expect(await screen.findByText(/Noted: treatment date .* and amount ₹1,500/)).toBeInTheDocument()
    expect(api.chat).not.toHaveBeenCalled()
  })

  async function fileClaim(decision: string, approved: number) {
    api.submitClaim.mockResolvedValue({ claim_id: 'CLM-P', claimed_amount: 1500, status: 'DECIDED',
      decision: { decision, approved_amount: approved, member_facing_message: 'Decision made.' } } as never)
    renderPage()
    await pickConsultation()
    await sendMessage('1 Nov 2024, ₹1500')
    await attach('bill.pdf')
    await userEvent.click(await screen.findByRole('button', { name: 'Continue with 1 document' }))
    const review = await screen.findByRole('region', { name: 'Review your claim' })
    await userEvent.click(within(review).getByRole('button', { name: 'Submit claim' }))
    await screen.findByRole('region', { name: 'Claim result' })
  }

  it('after approval, says when the money usually arrives', async () => {
    await fileClaim('APPROVED', 1350)
    expect(await screen.findByText('₹1,350 will be transferred to you — usually within 1–2 minutes.')).toBeInTheDocument()
  })

  it('says nothing about a transfer when the claim is not approved', async () => {
    await fileClaim('MANUAL_REVIEW', 1350)
    expect(screen.queryByText(/will be transferred/)).not.toBeInTheDocument()
  })
})

describe('AssistantPage — My claims', () => {
  const SUMMARY = {
    member_id: 'EMP001', as_of: '2026-12-19', total_claims: 3, approved: 1, partially_approved: 0, rejected: 1,
    under_review: 1, stopped: 0, total_claimed: '10000.00', total_approved: '1350.00',
    current_year: { policy_year: '2026–27', start: '2026-04-01', end: '2027-03-31', claims: 3, used: '1350.00',
      pending_review: '900.00', annual_limit: '50000', remaining: '48650.00' },
    current_year_by_category: [], years_with_claims: [], per_claim_limit: '5000',
    recent_claims: [{ claim_id: 'CLM-1', treatment_date: '2026-12-01', category: 'CONSULTATION', claimed_amount: '1500.00',
      decision: 'APPROVED', status: 'DECIDED', approved_amount: '1350.00' }],
  }
  beforeEach(() => {
    vi.mocked(loadIdentity).mockResolvedValue(RAJESH)
    api.claimsSummary.mockResolvedValue(SUMMARY as never)
  })

  it('the header button shows used and left this policy year, from the server summary', async () => {
    renderPage()
    await screen.findByText(/how can I help you today/)
    await userEvent.click(screen.getByRole('button', { name: 'My claims' }))
    expect(api.claimsSummary).toHaveBeenCalledWith('EMP001')
    const card = await screen.findByRole('region', { name: 'My claims' })
    expect(card).toHaveTextContent('₹48,650')
    expect(card).toHaveTextContent('₹1,350 used of ₹50,000')
    expect(card).toHaveTextContent('₹900 pending review')
    expect(screen.getByText(/You've made 3 claims so far.*\(2026–27\).*₹48,650 is left/)).toBeInTheDocument()
  })

  it('guided mode answers "how much is left?" with the summary, without any AI call', async () => {
    renderPage()
    await pickConsultation()
    await sendMessage('how much is left?')
    expect(await screen.findByRole('region', { name: 'My claims' })).toBeInTheDocument()
    expect(api.chat).not.toHaveBeenCalled()
  })

  it('shows a clear message if the summary cannot load', async () => {
    api.claimsSummary.mockRejectedValue(new AssistantApiError(0, 'Could not reach the server.'))
    renderPage()
    await screen.findByText(/how can I help you today/)
    await userEvent.click(screen.getByRole('button', { name: 'My claims' }))
    expect(await screen.findByText(/couldn’t load your claims right now/)).toBeInTheDocument()
  })
})

describe('AssistantPage — stays in Hindi once the member writes Hindi', () => {
  beforeEach(() => {
    vi.mocked(loadIdentity).mockResolvedValue(RAJESH)
  })

  it('built-in messages, the review card and the submit all switch to Hindi', async () => {
    api.submitClaim.mockResolvedValue({
      claim_id: 'CLM-HI', claimed_amount: 1500, status: 'DECIDED',
      decision: { decision: 'APPROVED', approved_amount: 1350, member_facing_message: 'आपका क्लेम अप्रूव हो गया है।' },
    } as never)
    renderPage()
    await pickConsultation()
    await sendMessage('मैंने 1/11/2024 को ₹1500 दिए')
    expect(await screen.findByText(/नोट कर लिया: इलाज की तारीख़ 1 Nov 2024 और रकम ₹1,500/)).toBeInTheDocument()
    expect(screen.getByText(/अब अपने दस्तावेज़ अपलोड कीजिए/)).toBeInTheDocument()
    await attach('rx.pdf')
    expect(await screen.findByText(/जोड़ दिया/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '1 दस्तावेज़ के साथ आगे बढ़ें' }))
    const review = await screen.findByRole('region', { name: 'Review your claim' })
    expect(review).toHaveTextContent('अपना क्लेम जाँचें')
    expect(review).toHaveTextContent('डॉक्टर परामर्श')
    expect(screen.getByText(/यह रहा आपका क्लेम/)).toBeInTheDocument()
    await userEvent.click(within(review).getByRole('button', { name: 'क्लेम जमा करें' }))
    await waitFor(() => expect(api.submitClaim).toHaveBeenCalledTimes(1))
    expect(api.submitClaim.mock.calls[0][0]).toMatchObject({ language: 'hi', claimed_amount: 1500 })
    expect(await screen.findByText(/₹1,350 आपको ट्रांसफ़र कर दिए जाएँगे — आमतौर पर 1–2 मिनट में/)).toBeInTheDocument()
    expect(screen.queryByText(/Submitting your claim now/)).not.toBeInTheDocument()
  })

  it('switches back to English when the member writes English', async () => {
    renderPage()
    await pickConsultation()
    await sendMessage('मैंने ₹1500 दिए')
    await screen.findByText(/नोट कर लिया/)
    await sendMessage('treatment was on 1 Nov 2024')
    expect(await screen.findByText(/Noted: treatment date 1 Nov 2024/)).toBeInTheDocument()
  })

  it('choosing हिन्दी as the voice language makes the greeting Hindi', async () => {
    renderPage()
    await screen.findByText(/how can I help you today/)
    await userEvent.selectOptions(screen.getByLabelText('Voice language'), 'hi-IN')
    await userEvent.click(screen.getByRole('button', { name: 'New claim' }))
    expect(await screen.findByText(/नमस्ते Rajesh, मैं आज आपकी क्या मदद कर सकता हूँ/)).toBeInTheDocument()
  })
})
