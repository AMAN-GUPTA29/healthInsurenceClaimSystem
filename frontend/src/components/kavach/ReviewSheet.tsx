/**
 * Review & confirm. The ONLY place a claim can be submitted: an explicit
 * button press, bound to the exact reviewed draft version and a
 * single-use token from POST /review. Editing any field re-opens review
 * (new version, new token) before Confirm is enabled again.
 */

import { useEffect, useRef, useState } from 'react'
import type { ClaimCategoryValue, DraftEdit, KavachCatalogView, ReviewView } from '../../types/kavach'
import { FactsCard } from './FactsCard'
import { formatDate } from './format'

interface Props {
  review: ReviewView | null
  catalog: KavachCatalogView | null
  loading: boolean
  error: string | null
  submitting: boolean
  onClose: () => void
  onSave: (edit: DraftEdit) => Promise<void>
  onConfirm: () => void
  today: string
}

export function ReviewSheet({ review, catalog, loading, error, submitting, onClose, onSave, onConfirm, today }: Props) {
  const headingRef = useRef<HTMLHeadingElement>(null)
  const [edit, setEdit] = useState<DraftEdit>({})
  const [saving, setSaving] = useState(false)
  const dirty = Object.keys(edit).length > 0

  useEffect(() => {
    headingRef.current?.focus()
  }, [])
  useEffect(() => {
    setEdit({})
  }, [review?.draft_version])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, submitting])

  const d = review?.draft
  const value = <K extends keyof DraftEdit>(key: K, current: string | null | undefined) =>
    (edit[key] ?? current ?? '') as string

  const save = async () => {
    setSaving(true)
    try {
      await onSave(edit)
    } finally {
      setSaving(false)
    }
  }

  const canConfirm = !!review?.confirmation_token && !dirty && !saving && !submitting && !loading

  return (
    <div className="kv-overlay" role="presentation">
      <div className="kv-sheet" role="dialog" aria-modal="true" aria-labelledby="kv-review-title">
        <h2 id="kv-review-title" tabIndex={-1} ref={headingRef}>
          Review your claim
        </h2>
        {loading && !review && <p role="status">Preparing your review…</p>}
        {error && <p className="kv-error-box" role="alert">{error}</p>}
        {review && d && (
          <>
            <div className="kv-form">
              <label>
                Expense type
                <select
                  value={value('claim_category', d.claim_category)}
                  onChange={(e) => setEdit({ ...edit, claim_category: e.target.value as ClaimCategoryValue })}
                >
                  {(catalog?.categories ?? []).filter((c) => c.covered).map((c) => (
                    <option key={c.category} value={c.category}>
                      {c.label}
                    </option>
                  ))}
                  {!catalog && d.claim_category && <option value={d.claim_category}>{d.claim_category}</option>}
                </select>
              </label>
              <label>
                Amount paid (₹)
                <input
                  inputMode="decimal"
                  value={value('claimed_amount', d.claimed_amount)}
                  onChange={(e) => setEdit({ ...edit, claimed_amount: e.target.value })}
                />
              </label>
              <label>
                Treatment date
                <input
                  type="date"
                  max={today}
                  value={value('treatment_date', d.treatment_date)}
                  onChange={(e) => setEdit({ ...edit, treatment_date: e.target.value })}
                />
              </label>
              <label>
                Clinic / hospital
                <input
                  value={value('provider_name', d.provider_name)}
                  onChange={(e) => setEdit({ ...edit, provider_name: e.target.value })}
                  placeholder="Optional"
                />
              </label>
            </div>
            {d.date_expression && (
              <p className="kv-small">
                You said “{d.date_expression}” — that is {formatDate(d.treatment_date)}.
              </p>
            )}
            {dirty && (
              <div className="kv-sheet-actions" style={{ justifyContent: 'flex-start' }}>
                <button type="button" className="kv-btn" onClick={save} disabled={saving}>
                  {saving ? 'Saving…' : 'Save changes'}
                </button>
                <button type="button" className="kv-linkbtn" onClick={() => setEdit({})}>
                  Undo edits
                </button>
              </div>
            )}

            <div>
              <div className="kv-small">Documents</div>
              <ul className="kv-list">
                {review.documents.map((doc) => (
                  <li key={doc.file_id}>
                    {doc.detected_type ? catalog?.document_labels[doc.detected_type] ?? doc.detected_type : doc.file_name} — {doc.file_name}
                  </li>
                ))}
              </ul>
            </div>

            {review.preview.available ? (
              <div className="kv-estimate">
                <div className="kv-small">Estimated payable</div>
                <strong>{review.preview.estimate_display}</strong>
                {review.preview.steps.length > 0 && (
                  <ul className="kv-list">
                    {review.preview.steps.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ul>
                )}
                <div className="kv-small">{review.preview.label}</div>
              </div>
            ) : (
              <p className="kv-warning">{review.preview.reason_unavailable ?? 'Estimate unavailable until processing.'}</p>
            )}

            <FactsCard facts={review.preview.policy_conditions} title="Policy conditions that apply" />

            <p className="kv-small">
              Pressing confirm sends this claim to the local demo claims engine. It is not filed with a real insurer,
              and no money will move.
            </p>
          </>
        )}
        <div className="kv-sheet-actions">
          <button type="button" className="kv-btn" onClick={onClose} disabled={submitting}>
            Back to chat
          </button>
          <button type="button" className="kv-btn kv-btn-primary" onClick={onConfirm} disabled={!canConfirm}>
            {submitting ? 'Submitting…' : 'Confirm and submit'}
          </button>
        </div>
        {dirty && <p className="kv-small">Save or undo your edits to enable confirmation.</p>}
      </div>
    </div>
  )
}

export function todayIso(): string {
  const now = new Date()
  const ist = new Date(now.getTime() + (330 + now.getTimezoneOffset()) * 60000)
  return ist.toISOString().slice(0, 10)
}
