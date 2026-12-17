import type { KavachCatalogView, KavachSessionView } from '../../types/kavach'
import { FactsCard } from './FactsCard'
import { STATUS_LABEL, formatDate, formatInr } from './format'

interface Props {
  view: KavachSessionView
  catalog: KavachCatalogView | null
  busy: boolean
  onRemove: (fileId: string) => void
  onReview: () => void
  onDownload: () => void
  onStartOver: () => void
}

export function ClaimSummary({ view, catalog, busy, onRemove, onReview, onDownload, onStartOver }: Props) {
  const d = view.draft
  const entry = catalog?.categories.find((c) => c.category === d.claim_category)
  const categoryLabel = (c: string | null) => (c ? catalog?.categories.find((x) => x.category === c)?.label ?? c : '—')
  const docLabel = (t: string) => catalog?.document_labels[t] ?? t
  const received = new Set(view.documents.filter((x) => x.status === 'ok').map((x) => x.detected_type))
  const submitted = view.submission !== null && view.submission.status !== 'failed'
  return (
    <>
      <section className="kv-card" aria-label="Your claim">
        <h2>Your claim</h2>
        <dl className="kv-fields">
          <dt>For</dt>
          <dd>{categoryLabel(d.claim_category)}</dd>
          <dt>Amount</dt>
          <dd>{formatInr(d.claimed_amount)}</dd>
          <dt>Date</dt>
          <dd>
            {formatDate(d.treatment_date)}{' '}
            {d.date_expression && <span className="kv-said">(you said “{d.date_expression}”)</span>}
          </dd>
          {d.provider_name && (
            <>
              <dt>Clinic</dt>
              <dd>{d.provider_name}</dd>
            </>
          )}
        </dl>
      </section>

      {entry && !submitted && (
        <section className="kv-card" aria-label="Needed for this claim">
          <h2>Needed for {entry.label.toLowerCase()}</h2>
          <ul className="kv-checklist">
            {entry.required_documents.map((doc) => (
              <li key={doc.type} className={received.has(doc.type) ? 'kv-check-done' : 'kv-check-todo'}>
                <span aria-hidden="true">{received.has(doc.type) ? '✓' : '○'}</span> {doc.label}
                <span className="kv-sr">{received.has(doc.type) ? ' (received)' : ' (still needed)'}</span>
              </li>
            ))}
            {entry.optional_documents.map((doc) => (
              <li key={doc.type} className="kv-check-optional">
                <span aria-hidden="true">+</span> {doc.label} <span className="kv-small">(optional)</span>
              </li>
            ))}
          </ul>
          <span className="kv-source">From {entry.source}</span>
        </section>
      )}

      <section className="kv-card" aria-label="Documents">
        <h2>Documents</h2>
        {view.documents.length === 0 ? (
          <p className="kv-small">No documents yet. Attach a photo or PDF with the paperclip.</p>
        ) : (
          <ul className="kv-doclist">
            {view.documents.map((doc) => {
              const status = STATUS_LABEL[doc.status]
              return (
                <li key={doc.file_id} className="kv-doc">
                  <div style={{ minWidth: 0 }}>
                    <div className="kv-doc-name">{doc.detected_type ? docLabel(doc.detected_type) : doc.file_name}</div>
                    <div className="kv-doc-sub">
                      {doc.file_name}
                      {doc.document_amount && ` · ${formatInr(doc.document_amount)}`}
                      {doc.document_date && ` · ${formatDate(doc.document_date)}`}
                    </div>
                    {doc.notes.map((n) => (
                      <div key={n} className="kv-doc-sub">{n}</div>
                    ))}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <span className={`kv-badge kv-tone-${status.tone}`}>{status.text}</span>
                    {!submitted && (
                      <button
                        type="button"
                        className="kv-x"
                        onClick={() => onRemove(doc.file_id)}
                        disabled={busy}
                        aria-label={`Remove ${doc.file_name}`}
                      >
                        ×
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {!submitted && (
        <section className="kv-card" aria-label="Still needed">
          <h2>Still needed</h2>
          {view.missing.length === 0 ? (
            <p className="kv-done">✓ Everything needed is here</p>
          ) : (
            <ul className="kv-missing">
              {view.missing.map((m) => (
                <li key={m.code}>{m.label}</li>
              ))}
            </ul>
          )}
          {view.queued_drafts.length > 0 && (
            <p className="kv-small" style={{ marginTop: 10 }}>
              Kept as separate claims:{' '}
              {view.queued_drafts
                .map((q) => `${categoryLabel(q.claim_category)}${q.claimed_amount ? ` ${formatInr(q.claimed_amount)}` : ''}`)
                .join(', ')}
            </p>
          )}
        </section>
      )}

      <FactsCard facts={view.verified_facts} />

      <div className="kv-actions">
        {!submitted && (
          <button type="button" className="kv-btn kv-btn-primary" onClick={onReview} disabled={!view.ready_for_review || busy}>
            Review claim
          </button>
        )}
        <button type="button" className="kv-btn" onClick={onDownload}>
          Download summary for support
        </button>
        <button type="button" className="kv-btn" onClick={onStartOver} disabled={busy}>
          {submitted ? 'Start a new claim' : 'Start over'}
        </button>
      </div>
    </>
  )
}
