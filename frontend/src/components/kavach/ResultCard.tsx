import { Link } from 'react-router-dom'
import type { SubmissionView } from '../../types/kavach'
import { formatInr } from './format'

const DECISION: Record<string, { label: string; tone: string }> = {
  APPROVED: { label: 'Approved by the demo engine', tone: 'kv-tone-ok' },
  PARTIAL: { label: 'Partly approved', tone: 'kv-tone-info' },
  REJECTED: { label: 'Not payable under this policy', tone: 'kv-tone-bad' },
  MANUAL_REVIEW: { label: 'A person will review this — not a rejection', tone: 'kv-tone-warn' },
}

export function ResultCard({ submission }: { submission: SubmissionView }) {
  if (submission.status === 'processing') {
    return (
      <div className="kv-result" role="status">
        <strong>Processing claim {submission.claim_id}…</strong>
        <span className="kv-small">The local claims engine is checking documents and policy rules.</span>
      </div>
    )
  }
  if (submission.status === 'failed') {
    return (
      <div className="kv-result" role="alert">
        <strong>Couldn’t process the claim.</strong>
        <span className="kv-small">Nothing was filed. Your draft is saved — review and confirm again.</span>
      </div>
    )
  }
  const decision = submission.decision ? DECISION[submission.decision] : null
  return (
    <section className="kv-result" aria-label="Claim result">
      <div className="kv-result-head">
        <div>
          <div className="kv-small">Local demo claim ID</div>
          <strong>{submission.claim_id}</strong>
        </div>
        <span className={`kv-decision ${decision?.tone ?? 'kv-tone-warn'}`}>
          {decision?.label ?? 'Stopped before a decision'}
        </span>
      </div>
      <div className="kv-amounts">
        <div>
          <span>Claimed</span>
          <strong>{formatInr(submission.claimed_amount)}</strong>
        </div>
        {submission.approved_amount !== null && (
          <div>
            <span>{submission.decision === 'MANUAL_REVIEW' ? 'Provisional' : 'Approved'}</span>
            <strong>{formatInr(submission.approved_amount)}</strong>
          </div>
        )}
      </div>
      {submission.deductions.length > 0 && (
        <div>
          <div className="kv-small">Deductions applied by the engine</div>
          <ul className="kv-list">
            {submission.deductions.map((d) => (
              <li key={d.label}>
                {d.label}: {formatInr(d.amount)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {submission.stopped_reason && <p className="kv-warning">{submission.stopped_reason}</p>}
      {submission.reasons.length > 0 && (
        <div>
          <div className="kv-small">Reasons from the engine</div>
          <ul className="kv-list">
            {submission.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}
      {submission.next_action && <p className="kv-small">Next: {submission.next_action}</p>}
      <p className="kv-small">{submission.notice}</p>
      {submission.detail_path && (
        <Link to={submission.detail_path} className="kv-linkbtn">
          View full decision trace
        </Link>
      )}
    </section>
  )
}
