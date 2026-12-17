/**
 * Kavach AI types — mirror backend app/kavach/models.py.
 * Amounts are decimal strings on the wire; never parsed into floats for
 * arithmetic here (display formatting only).
 */

export type KavachLanguage = 'en' | 'hi' | 'hinglish'
export type ClaimCategoryValue =
  | 'CONSULTATION'
  | 'DIAGNOSTIC'
  | 'PHARMACY'
  | 'DENTAL'
  | 'VISION'
  | 'ALTERNATIVE_MEDICINE'

export interface PolicyFact {
  label: string
  value: string
  source: string
}

export interface KavachMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  language?: KavachLanguage | null
  kind: 'normal' | 'error' | 'notice' | 'result'
  facts: PolicyFact[]
  client_message_id?: string | null
  created_at: string
}

export interface DraftView {
  claim_category: ClaimCategoryValue | null
  claimed_amount: string | null
  claimed_amount_display: string | null
  treatment_date: string | null
  treatment_date_display: string | null
  date_expression: string | null
  provider_name: string | null
  provenance: Record<string, string>
}

export interface MissingItem {
  code: string
  label: string
  detail?: string | null
}

export type AttachmentStatus =
  | 'checking'
  | 'ok'
  | 'unreadable'
  | 'wrong_type'
  | 'duplicate'
  | 'failed'
  | 'unsupported'

export interface AttachmentView {
  file_id: string
  file_name: string
  mime_type: string
  size_bytes: number
  status: AttachmentStatus
  detected_type: string | null
  quality: string | null
  patient_matches_member: boolean | null
  document_amount: string | null
  document_date: string | null
  notes: string[]
}

export interface PendingQuestion {
  kind: 'confirm_date' | 'choose_amount'
  field: string
  options: string[]
  expression?: string | null
}

export interface DeductionView {
  label: string
  amount: string
}

export interface SubmissionView {
  submission_id: string
  status: 'processing' | 'completed' | 'failed'
  claim_id: string | null
  engine_status: string | null
  decision: 'APPROVED' | 'PARTIAL' | 'REJECTED' | 'MANUAL_REVIEW' | null
  claimed_amount: string | null
  approved_amount: string | null
  deductions: DeductionView[]
  reasons: string[]
  member_message: string | null
  next_action: string | null
  manual_review: boolean
  stopped_reason: string | null
  detail_path: string | null
  notice: string
}

export interface MemberView {
  member_id: string
  name: string
  policy_id: string
  policy_name: string
  insurer: string
  synthetic: boolean
}

export interface KavachSessionView {
  session_id: string
  mode: 'live' | 'offline_demo'
  mode_label: string
  assistant_available: boolean
  assistant_unavailable_reason: string | null
  language: KavachLanguage
  member: MemberView
  messages: KavachMessage[]
  draft: DraftView
  draft_version: number
  missing: MissingItem[]
  documents: AttachmentView[]
  pending_question: PendingQuestion | null
  ready_for_review: boolean
  review_requested: boolean
  submission: SubmissionView | null
  queued_drafts: { claim_category: ClaimCategoryValue; claimed_amount: string | null }[]
  verified_facts: PolicyFact[]
  supported_actions: string[]
  notices: string[]
}

export interface PreviewView {
  available: boolean
  estimate: string | null
  estimate_display: string | null
  steps: string[]
  reason_unavailable: string | null
  policy_conditions: PolicyFact[]
  label: string
}

export interface ReviewView {
  draft_version: number
  draft: DraftView
  documents: AttachmentView[]
  preview: PreviewView
  confirmation_token: string | null
  expires_at: string | null
}

export interface KavachStatusView {
  mode: 'live' | 'offline_demo'
  mode_label: string
  assistant_available: boolean
  reason: string | null
  provider: string | null
  policy_id: string
  synthetic_demo: boolean
  processing_notice: string
}

export interface CatalogDocument {
  type: string
  label: string
}

/** One claim category as the active policy defines it (GET /kavach/catalog). */
export interface CatalogCategory {
  category: ClaimCategoryValue
  label: string
  covered: boolean
  required_documents: CatalogDocument[]
  optional_documents: CatalogDocument[]
  sub_limit: string | null
  copay_percent: number
  start_message: string
  source: string
}

export interface KavachCatalogView {
  policy_id: string
  policy_name: string
  language: KavachLanguage
  categories: CatalogCategory[]
  document_labels: Record<string, string>
}

export interface DraftEdit {
  claim_category?: ClaimCategoryValue
  claimed_amount?: string
  treatment_date?: string
  provider_name?: string
}
