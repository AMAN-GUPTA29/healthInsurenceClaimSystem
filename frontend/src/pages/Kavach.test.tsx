/**
 * Kavach page tests — API mocked; speech APIs mocked (these are NOT real
 * microphone tests; real-mic behaviour must be checked in a browser).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import '@testing-library/jest-dom'
import { KavachPage } from './Kavach'
import { kavachApi, KavachApiError } from '../services/kavachApi'
import type { KavachCatalogView, KavachSessionView, ReviewView } from '../types/kavach'

// What GET /kavach/catalog returns for a policy — the page must render
// whatever this says, not a list of its own.
const catalog: KavachCatalogView = {
  policy_id: 'KAVACH_DEMO_2026',
  policy_name: 'Kavach Demo OPD Plan (Synthetic)',
  language: 'en',
  document_labels: { PRESCRIPTION: "doctor's prescription", HOSPITAL_BILL: 'clinic/hospital bill', PHARMACY_BILL: 'pharmacy bill' },
  categories: [
    { category: 'CONSULTATION', label: 'Doctor consultation', covered: true, sub_limit: '2000', copay_percent: 10, start_message: 'I want to claim for doctor consultation', source: 'KAVACH_DEMO_2026 · opd_categories.consultation + document_requirements.CONSULTATION',
      required_documents: [{ type: 'PRESCRIPTION', label: "doctor's prescription" }, { type: 'HOSPITAL_BILL', label: 'clinic/hospital bill' }], optional_documents: [] },
    { category: 'PHARMACY', label: 'Pharmacy (medicines)', covered: true, sub_limit: '15000', copay_percent: 0, start_message: 'I want to claim for pharmacy (medicines)', source: 'KAVACH_DEMO_2026 · opd_categories.pharmacy + document_requirements.PHARMACY',
      required_documents: [{ type: 'PRESCRIPTION', label: "doctor's prescription" }, { type: 'PHARMACY_BILL', label: 'pharmacy bill' }], optional_documents: [] },
    { category: 'VISION', label: 'Vision (eye care)', covered: false, sub_limit: null, copay_percent: 0, start_message: 'x', source: 's', required_documents: [], optional_documents: [] },
  ],
}

vi.mock('../services/kavachApi', async () => {
  const actual = await vi.importActual<typeof import('../services/kavachApi')>('../services/kavachApi')
  return {
    ...actual,
    kavachApi: {
      status: vi.fn(),
      catalog: vi.fn(),
      start: vi.fn(),
      get: vi.fn(),
      send: vi.fn(),
      upload: vi.fn(),
      removeDocument: vi.fn(),
      editDraft: vi.fn(),
      setLanguage: vi.fn(),
      review: vi.fn(),
      confirm: vi.fn(),
      summary: vi.fn(),
      remove: vi.fn(),
    },
  }
})

const api = vi.mocked(kavachApi)

function session(overrides: Partial<KavachSessionView> = {}): KavachSessionView {
  return {
    session_id: 'ks_1',
    mode: 'offline_demo',
    mode_label: 'Offline demo mode',
    assistant_available: true,
    assistant_unavailable_reason: null,
    language: 'en',
    member: { member_id: 'KVD001', name: 'Riya Malhotra', policy_id: 'KAVACH_DEMO_2026', policy_name: 'Kavach Demo OPD Plan (Synthetic)', insurer: 'Demo Mutual (Synthetic)', synthetic: true },
    messages: [],
    draft: { claim_category: null, claimed_amount: null, claimed_amount_display: null, treatment_date: null, treatment_date_display: null, date_expression: null, provider_name: null, provenance: {} },
    draft_version: 1,
    missing: [],
    documents: [],
    pending_question: null,
    ready_for_review: false,
    review_requested: false,
    submission: null,
    queued_drafts: [],
    verified_facts: [],
    supported_actions: [],
    notices: [],
    ...overrides,
  }
}

const readyDraft = {
  claim_category: 'CONSULTATION' as const,
  claimed_amount: '800.00',
  claimed_amount_display: '₹800',
  treatment_date: '2026-12-16',
  treatment_date_display: '16 Dec 2026',
  date_expression: 'kal',
  provider_name: null,
  provenance: {},
}

function reviewView(): ReviewView {
  return {
    draft_version: 3,
    draft: readyDraft,
    documents: [],
    preview: { available: true, estimate: '720.00', estimate_display: '₹720', steps: ['Co-pay 10%: −₹80'], reason_unavailable: null, policy_conditions: [], label: 'Estimate only' },
    confirmation_token: 'tok_'.padEnd(32, 'x'),
    expires_at: null,
  }
}

function renderPage() {
  return render(
    <MemoryRouter>
      <KavachPage />
    </MemoryRouter>
  )
}

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
  api.status.mockResolvedValue({ mode: 'offline_demo', mode_label: 'Offline', assistant_available: true, reason: null, provider: 'offline-demo', policy_id: 'KAVACH_DEMO_2026', synthetic_demo: true, processing_notice: 'Offline demo mode: nothing leaves this computer.' })
  api.start.mockResolvedValue(session())
  api.catalog.mockResolvedValue(catalog)
  try {
    localStorage.clear()
  } catch {
    /* ignore */
  }
})

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition
})

describe('KavachPage', () => {
  it('starts with "What did you pay for?" and one option per covered category from the policy', async () => {
    renderPage()
    expect(await screen.findByRole('heading', { name: 'What did you pay for?' })).toBeInTheDocument()
    const consult = await screen.findByRole('button', { name: /Doctor consultation/ })
    expect(consult).toHaveTextContent("doctor's prescription + clinic/hospital bill")
    expect(screen.getByRole('button', { name: /Pharmacy \(medicines\)/ })).toHaveTextContent('pharmacy bill')
    expect(screen.queryByRole('button', { name: /Vision/ })).not.toBeInTheDocument() // not covered
    expect(screen.queryByRole('button', { name: 'Resume my claim' })).not.toBeInTheDocument()
    expect(screen.getByRole('note')).toHaveTextContent(/Synthetic demo/)
    expect(api.catalog).toHaveBeenCalledWith('en')
  })

  it("sends the policy's own start message when a category is picked", async () => {
    api.send.mockResolvedValue(session())
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: /Pharmacy \(medicines\)/ }))
    expect(api.send).toHaveBeenCalledWith('ks_1', 'I want to claim for pharmacy (medicines)', expect.any(String))
  })

  it('shows the required-document checklist for the chosen category, ticking what was received', async () => {
    api.start.mockResolvedValue(
      session({
        draft: readyDraft,
        documents: [{ file_id: 'kf_1', file_name: 'rx.pdf', mime_type: 'application/pdf', size_bytes: 2000, status: 'ok', detected_type: 'PRESCRIPTION', quality: 'GOOD', patient_matches_member: true, document_amount: null, document_date: null, notes: [] }],
      })
    )
    renderPage()
    const list = (await screen.findAllByRole('region', { name: 'Needed for this claim' }))[0]
    expect(within(list).getByText(/doctor's prescription/).closest('li')).toHaveTextContent('(received)')
    expect(within(list).getByText(/clinic\/hospital bill/).closest('li')).toHaveTextContent('(still needed)')
  })

  it('offers "Resume my claim" when a draft exists', async () => {
    api.start.mockResolvedValue(session({ draft: readyDraft }))
    renderPage()
    expect(await screen.findByRole('button', { name: 'Resume my claim' })).toBeInTheDocument()
  })

  it('sends free text immediately and shows the reply and INR summary', async () => {
    api.send.mockResolvedValue(
      session({
        draft: readyDraft,
        messages: [
          { id: 'm1', role: 'user', text: 'Kal doctor ko 800 diye', kind: 'normal', facts: [], client_message_id: 'x', created_at: '' },
          { id: 'm2', role: 'assistant', text: 'Noted: ₹800, 16 Dec 2026 (kal).', kind: 'normal', facts: [], created_at: '' },
        ],
      })
    )
    renderPage()
    const box = await screen.findByLabelText('Message')
    await userEvent.type(box, 'Kal doctor ko 800 diye{Enter}')
    await screen.findByText('Noted: ₹800, 16 Dec 2026 (kal).')
    expect(api.send).toHaveBeenCalledWith('ks_1', 'Kal doctor ko 800 diye', expect.stringMatching(/^m-/))
    const summary = screen.getAllByRole('region', { name: 'Your claim' })[0]
    expect(within(summary).getByText('₹800')).toBeInTheDocument()
    expect(within(summary).getByText(/you said “kal”/)).toBeInTheDocument()
  })

  it('shows a failed send with Retry that reuses the same client message id', async () => {
    api.send.mockRejectedValueOnce(new KavachApiError(0, 'NETWORK', 'Could not reach the server.'))
    api.send.mockResolvedValueOnce(session())
    renderPage()
    await userEvent.type(await screen.findByLabelText('Message'), 'hello{Enter}')
    expect(await screen.findByText(/Not sent — Could not reach the server/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(api.send).toHaveBeenCalledTimes(2))
    expect(api.send.mock.calls[0][2]).toBe(api.send.mock.calls[1][2])
  })

  it('renders verified policy facts separately with their source field', async () => {
    api.start.mockResolvedValue(
      session({
        messages: [
          { id: 'm1', role: 'assistant', text: 'Yes — dental is covered.', kind: 'normal', created_at: '',
            facts: [{ label: 'Yearly sub-limit', value: '₹10,000', source: 'KAVACH_DEMO_2026 · opd_categories.dental.sub_limit' }] },
        ],
      })
    )
    renderPage()
    const facts = await screen.findAllByRole('region', { name: 'Verified from your policy' })
    expect(within(facts[0]).getByText('opd_categories.dental.sub_limit', { exact: false })).toBeInTheDocument()
  })

  it('uploads attached files and lets the member remove one', async () => {
    const withDoc = session({
      documents: [{ file_id: 'kf_1', file_name: 'rx.pdf', mime_type: 'application/pdf', size_bytes: 2000, status: 'ok', detected_type: 'PRESCRIPTION', quality: 'GOOD', patient_matches_member: true, document_amount: null, document_date: '2026-12-16', notes: [] }],
    })
    api.upload.mockResolvedValue(withDoc)
    api.removeDocument.mockResolvedValue(session())
    renderPage()
    const input = (await screen.findByTestId('kavach-file-input')) as HTMLInputElement
    expect(input.accept).toContain('.pdf')
    const file = new File([new Uint8Array(10)], 'rx.pdf', { type: 'application/pdf' })
    await userEvent.upload(input, file)
    await waitFor(() => expect(api.upload).toHaveBeenCalledWith('ks_1', [file]))
    await userEvent.click((await screen.findAllByRole('button', { name: 'Remove rx.pdf' }))[0])
    expect(api.removeDocument).toHaveBeenCalledWith('ks_1', 'kf_1')
  })

  it('keeps Review disabled until the draft is complete', async () => {
    renderPage()
    const buttons = await screen.findAllByRole('button', { name: 'Review claim' })
    buttons.forEach((b) => expect(b).toBeDisabled())
  })

  it('confirms exactly once even on a double click, with the reviewed version and token', async () => {
    api.start.mockResolvedValue(session({ draft: readyDraft, draft_version: 3, ready_for_review: true }))
    api.review.mockResolvedValue(reviewView())
    let resolveConfirm: (v: KavachSessionView) => void = () => {}
    api.confirm.mockImplementation(() => new Promise((r) => (resolveConfirm = r)))
    renderPage()
    await userEvent.click((await screen.findAllByRole('button', { name: 'Review claim' }))[0])
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText('₹720')).toBeInTheDocument()
    const confirm = within(dialog).getByRole('button', { name: 'Confirm and submit' })
    await userEvent.dblClick(confirm)
    expect(api.confirm).toHaveBeenCalledTimes(1)
    expect(api.confirm).toHaveBeenCalledWith('ks_1', 3, reviewView().confirmation_token, expect.stringMatching(/^idem-/))
    await act(async () =>
      resolveConfirm(
        session({
          draft: readyDraft,
          submission: { submission_id: 's1', status: 'completed', claim_id: 'CLM-1', engine_status: 'DECIDED', decision: 'MANUAL_REVIEW', claimed_amount: '800.00', approved_amount: null, deductions: [], reasons: [], member_message: null, next_action: null, manual_review: true, stopped_reason: null, detail_path: '/claims/CLM-1', notice: 'Local demo engine only.' },
          messages: [{ id: 'r', role: 'assistant', text: 'Claim CLM-1 needs a person to review it.', kind: 'result', facts: [], created_at: '' }],
        })
      )
    )
    expect(await screen.findByText('A person will review this — not a rejection')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('disables Confirm while review edits are unsaved, and re-reviews after saving', async () => {
    api.start.mockResolvedValue(session({ draft: readyDraft, draft_version: 3, ready_for_review: true }))
    api.review.mockResolvedValue(reviewView())
    api.editDraft.mockResolvedValue(session({ draft: { ...readyDraft, claimed_amount: '750.00' }, draft_version: 4, ready_for_review: true }))
    renderPage()
    await userEvent.click((await screen.findAllByRole('button', { name: 'Review claim' }))[0])
    const dialog = await screen.findByRole('dialog')
    const amount = await within(dialog).findByLabelText('Amount paid (₹)')
    await userEvent.clear(amount)
    await userEvent.type(amount, '750')
    expect(within(dialog).getByRole('button', { name: 'Confirm and submit' })).toBeDisabled()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(api.editDraft).toHaveBeenCalledWith('ks_1', 3, { claimed_amount: '750' }))
    await waitFor(() => expect(api.review).toHaveBeenLastCalledWith('ks_1', 4))
  })

  it('explains when voice input is unsupported, and typing still works', async () => {
    renderPage()
    const mic = await screen.findByRole('button', { name: 'Speak your message' })
    expect(mic).toBeDisabled()
    expect(screen.getByText(/Voice input isn’t available in this browser/)).toBeInTheDocument()
    expect(screen.getByLabelText('Message')).toBeEnabled()
  })

  it('puts a (mocked) speech transcript in the box for review instead of sending it', async () => {
    class FakeRecognition {
      static last: FakeRecognition
      lang = ''
      interimResults = false
      continuous = false
      maxAlternatives = 1
      onresult: ((e: unknown) => void) | null = null
      onerror: ((e: unknown) => void) | null = null
      onend: (() => void) | null = null
      constructor() {
        FakeRecognition.last = this
      }
      start() {}
      stop() {
        this.onend?.()
      }
      abort() {}
    }
    ;(window as unknown as Record<string, unknown>).webkitSpeechRecognition = FakeRecognition
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Speak your message' }))
    expect(FakeRecognition.last.lang).toBe('en-IN')
    act(() => {
      FakeRecognition.last.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: 'kal doctor ko 800 diye' } }] })
    })
    expect(screen.getByLabelText('Message')).toHaveValue('kal doctor ko 800 diye')
    expect(api.send).not.toHaveBeenCalled()
  })

  it('reports microphone permission denial', async () => {
    class DeniedRecognition {
      static last: DeniedRecognition
      lang = ''
      interimResults = false
      continuous = false
      maxAlternatives = 1
      onresult = null
      onerror: ((e: { error: string }) => void) | null = null
      onend: (() => void) | null = null
      constructor() {
        DeniedRecognition.last = this
      }
      start() {}
      stop() {}
      abort() {}
    }
    ;(window as unknown as Record<string, unknown>).webkitSpeechRecognition = DeniedRecognition
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Speak your message' }))
    act(() => DeniedRecognition.last.onerror?.({ error: 'not-allowed' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/Microphone permission was denied/)
  })

  it('shows an honest error with a form fallback when the server is unreachable', async () => {
    api.start.mockRejectedValue(new KavachApiError(0, 'NETWORK', 'Could not reach the server.'))
    renderPage()
    expect(await screen.findByText('Kavach can’t reach the server')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Use the standard claim form' })).toHaveAttribute('href', '/claims/new')
  })

  it('disables chat and explains when the assistant is not configured', async () => {
    api.start.mockResolvedValue(session({ assistant_available: false, assistant_unavailable_reason: 'No API key configured.' }))
    renderPage()
    expect(await screen.findByText(/The assistant is unavailable: No API key configured/)).toBeInTheDocument()
    expect(screen.getByLabelText('Message')).toBeDisabled()
  })
})
