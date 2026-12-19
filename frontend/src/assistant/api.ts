/**
 * Backend calls used by the assistant page.
 * - lookupMember:     GET  /api/v1/members/{id}       (new, read-only)
 * - extractDocuments: POST /api/v1/documents/extract  (new, read-only; only used
 *                     when the member hasn't given the date and/or amount)
 * - chat:             POST /api/v1/assistant/chat     (new, AI page only; never files a claim)
 * - submitClaim:      the EXISTING claimsApi.submit -> POST /api/v1/claims
 */

import { claimsApi } from '../services/api'
import type { ClaimCategory, ClaimResponse } from '../types'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000'

export class AssistantApiError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message)
    this.name = 'AssistantApiError'
  }
}

async function parse<T>(res: Response): Promise<T> {
  if (res.ok) return res.json() as Promise<T>
  let message = `Request failed (${res.status}).`
  try {
    const body = await res.json()
    message = body.message ?? (typeof body.detail === 'string' ? body.detail : message)
  } catch {
    /* non-JSON body */
  }
  throw new AssistantApiError(res.status, message)
}

async function send(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init)
  } catch {
    throw new AssistantApiError(0, 'Could not reach the server. Please check that the backend is running.')
  }
}

export interface MemberLookup {
  member_id: string
  name: string
  policy_id: string
  relationship: string
}

export interface ExtractedDocument {
  file_name: string
  document_type: string
  quality: string
  readable: boolean
  patient_name: string | null
  document_date: string | null
  amount: string | null
  details_read: boolean
}

export interface ExtractResult {
  documents: ExtractedDocument[]
  unreadable_files: string[]
  treatment_date: string | null
  treatment_date_source: string | null
  claimed_amount: string | null
  claimed_amount_sources: string[]
}

export interface ChatTurn {
  role: 'user' | 'assistant'
  text: string
}

/** Sent with each AI message. No member ID or name — only the claim so far. */
export interface ChatDraft {
  category: ClaimCategory | null
  treatment_date: string | null
  claimed_amount: number | null
  documents_attached: number
  urgent: boolean
}

export interface ChatReply {
  reply: string
  category: ClaimCategory | null
  treatment_date: string | null
  claimed_amount: string | null
  action: 'none' | 'read_documents' | 'new_claim'
  urgent?: boolean
}

export interface YearUsage {
  policy_year: string
  start: string
  end: string
  claims: number
  used: string
  pending_review: string
  annual_limit: string | null
  remaining: string | null
}

/** GET /api/v1/members/{id}/claims-summary — computed on the server, never by the AI. */
export interface MemberClaimsSummary {
  member_id: string
  as_of: string
  total_claims: number
  approved: number
  partially_approved: number
  rejected: number
  under_review: number
  stopped: number
  total_claimed: string
  total_approved: string
  current_year: YearUsage
  current_year_by_category: Array<{ category: ClaimCategory; claims: number; used: string; sub_limit: string | null }>
  years_with_claims: YearUsage[]
  recent_claims: Array<{
    claim_id: string
    treatment_date: string
    category: ClaimCategory
    claimed_amount: string
    decision: string | null
    status: string
    approved_amount: string | null
  }>
  per_claim_limit: string | null
}

export const assistantApi = {
  claimsSummary: async (memberId: string): Promise<MemberClaimsSummary> =>
    parse<MemberClaimsSummary>(
      await send(`${API_BASE_URL}/api/v1/members/${encodeURIComponent(memberId.trim())}/claims-summary`)
    ),
  /** member_id is used only by the backend to look up the member's claims; it is never sent to the AI. */
  chat: async (body: { message: string; history: ChatTurn[]; draft: ChatDraft; today: string; member_id?: string }): Promise<ChatReply> =>
    parse<ChatReply>(
      await send(`${API_BASE_URL}/api/v1/assistant/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
    ),

  lookupMember: async (memberId: string): Promise<MemberLookup> =>
    parse<MemberLookup>(await send(`${API_BASE_URL}/api/v1/members/${encodeURIComponent(memberId.trim())}`)),

  extractDocuments: async (files: File[], category: ClaimCategory): Promise<ExtractResult> => {
    const form = new FormData()
    files.forEach((f) => form.append('documents', f, f.name))
    form.append('claim_category', category)
    return parse<ExtractResult>(await send(`${API_BASE_URL}/api/v1/documents/extract`, { method: 'POST', body: form }))
  },

  submitClaim: (
    fields: { member_id: string; policy_id: string; claim_category: ClaimCategory; treatment_date: string; claimed_amount: number; language?: string },
    files: File[]
  ): Promise<ClaimResponse> => claimsApi.submit(fields, files),
}
