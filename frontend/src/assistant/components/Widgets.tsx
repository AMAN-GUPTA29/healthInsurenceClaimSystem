/** Rich cards shown inside assistant messages: categories, document read-out, review, result. */

import { Link } from 'react-router-dom'
import type { ClaimCategory, ClaimResponse } from '../../types'
import type { ExtractResult } from '../api'
import { categoryLabel, type CategoryOption } from '../categories'
import type { MemberIdentity } from '../identity'
import { formatDate, formatInr } from '../parse'
import type { Draft } from '../useClaimAssistant'

const DOC_LABEL: Record<string, string> = {
  PRESCRIPTION: 'Prescription', HOSPITAL_BILL: 'Hospital / clinic bill', PHARMACY_BILL: 'Pharmacy bill',
  LAB_REPORT: 'Lab report', DIAGNOSTIC_REPORT: 'Diagnostic report', DENTAL_REPORT: 'Dental report',
  DISCHARGE_SUMMARY: 'Discharge summary', PRE_AUTH_LETTER: 'Pre-authorisation letter', UNKNOWN: 'Unrecognised document',
}

const BILLS = new Set(['HOSPITAL_BILL', 'PHARMACY_BILL', 'DENTAL_REPORT', 'DISCHARGE_SUMMARY'])

export function CategoryGrid({ options, disabled, onPick }: { options: CategoryOption[]; disabled: boolean; onPick: (c: ClaimCategory) => void }) {
  return (
    <div className="ca-cats" role="group" aria-label="Claim categories">
      {options.map((c) => (
        <button key={c.value} type="button" className="ca-cat" disabled={disabled} onClick={() => onPick(c.value)}>
          <span className="ico" aria-hidden="true">{c.icon}</span>
          <b>{c.label}</b>
          <span>{c.hint}</span>
        </button>
      ))}
    </div>
  )
}

export function ExtractCard({ data }: { data: ExtractResult }) {
  return (
    <section className="ca-card" aria-label="What I read from your documents">
      <h3>Read from your documents</h3>
      <ul className="ca-docs">
        {data.documents.map((d) => (
          <li key={d.file_name} className="ca-doc">
            <div style={{ minWidth: 0 }}>
              <b>{DOC_LABEL[d.document_type] ?? d.document_type}</b>
              <small>
                {d.file_name}
                {d.document_date && ` · ${formatDate(d.document_date)}`}
                {d.amount && ` · ${formatInr(d.amount)}`}
              </small>
            </div>
            {!d.readable ? (
              <span className="ca-badge bad">Not readable</span>
            ) : BILLS.has(d.document_type) && d.amount === null ? (
              <span className="ca-badge bad">Amount not readable</span>
            ) : (
              <span className="ca-badge ok">Readable</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

export function ReviewCard({ who, draft, files, busy, onSubmit }: {
  who: MemberIdentity; draft: Draft; files: File[]; busy: boolean; onSubmit: () => void
}) {
  const src = (s?: string) => (s ? <span className="ca-src">{s === 'you' ? '(you told me)' : `(from ${s})`}</span> : null)
  return (
    <section className="ca-card" aria-label="Review your claim">
      <h3>Review your claim</h3>
      <dl className="ca-kv">
        <dt>Member</dt><dd>{who.name} · {who.member_id}</dd>
        <dt>Policy</dt><dd>{who.policy_id}</dd>
        <dt>Claim for</dt><dd>{categoryLabel(draft.category)}</dd>
        <dt>Treatment date</dt><dd>{formatDate(draft.date)}{src(draft.dateSource)}</dd>
        <dt>Amount</dt><dd>{formatInr(draft.amount)}{src(draft.amountSource)}</dd>
        <dt>Documents</dt><dd>{files.map((f) => f.name).join(', ') || '—'}</dd>
      </dl>
      <div className="ca-actions">
        <button type="button" className="ca-primary" onClick={onSubmit} disabled={busy}>
          {busy ? 'Submitting…' : 'Submit claim'}
        </button>
      </div>
      <p className="ca-note">To change something, just tell me — e.g. “amount is 1200” or “date 2 Nov 2024”.</p>
    </section>
  )
}

const DECISION_LABEL: Record<string, string> = {
  APPROVED: 'Approved', PARTIAL: 'Partly approved', REJECTED: 'Not approved',
  MANUAL_REVIEW: 'Needs manual review — not a rejection', PENDING: 'Pending',
}

export function ResultCard({ result }: { result: ClaimResponse }) {
  const decision = result.decision
  const label = decision ? DECISION_LABEL[decision.decision] ?? decision.decision : result.status.replace(/_/g, ' ').toLowerCase()
  const reasons = decision?.explanation_detail?.key_reasons ?? []
  return (
    <section className="ca-card" aria-label="Claim result">
      <div className="ca-result-head">
        <div>
          <div className="ca-src" style={{ marginLeft: 0 }}>Claim ID</div>
          <b>{result.claim_id}</b>
        </div>
        <span className={`ca-decision ${decision?.decision ?? 'PENDING'}`}>{label}</span>
      </div>
      <div className="ca-amounts">
        <div><span>Claimed</span><strong>{formatInr(result.claimed_amount)}</strong></div>
        {decision?.approved_amount !== undefined && decision?.approved_amount !== null && decision.decision !== 'REJECTED' && (
          <div>
            <span>{decision.decision === 'MANUAL_REVIEW' ? 'Provisional (pending review)' : 'Approved'}</span>
            <strong>{formatInr(decision.approved_amount)}</strong>
          </div>
        )}
      </div>
      {reasons.length > 0 && (
        <ul style={{ margin: '6px 0 0', paddingLeft: 18, color: 'var(--ca-muted)', fontSize: 14 }}>
          {reasons.slice(0, 4).map((r) => <li key={r}>{r}</li>)}
        </ul>
      )}
      <div className="ca-actions">
        <Link to={`/claims/${result.claim_id}`} className="ca-ghost" style={{ textDecoration: 'none' }}>
          View full details & trace →
        </Link>
      </div>
    </section>
  )
}
