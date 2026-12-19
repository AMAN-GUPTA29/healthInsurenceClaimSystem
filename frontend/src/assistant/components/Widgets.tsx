/** Rich cards shown inside assistant messages: categories, document read-out, review, result. */

import { Link } from 'react-router-dom'
import type { ClaimCategory, ClaimResponse } from '../../types'
import type { ExtractResult, MemberClaimsSummary } from '../api'
import { categoryLabel, type CategoryOption } from '../categories'
import type { MemberIdentity } from '../identity'
import { formatDate, formatInr } from '../parse'
import type { Draft } from '../useClaimAssistant'
import { localCategoryHint, localCategoryLabel, MESSAGES, type Lang } from '../i18n'
import { CategoryIcon, IconArrowRight, IconCheck, IconAlert, IconFile, IconSparkle } from './Icons'

const DOC_LABEL: Record<string, string> = {
  PRESCRIPTION: 'Prescription', HOSPITAL_BILL: 'Hospital / clinic bill', PHARMACY_BILL: 'Pharmacy bill',
  LAB_REPORT: 'Lab report', DIAGNOSTIC_REPORT: 'Diagnostic report', DENTAL_REPORT: 'Dental report',
  DISCHARGE_SUMMARY: 'Discharge summary', PRE_AUTH_LETTER: 'Pre-authorisation letter', UNKNOWN: 'Unrecognised document',
}

const BILLS = new Set(['HOSPITAL_BILL', 'PHARMACY_BILL', 'DENTAL_REPORT', 'DISCHARGE_SUMMARY'])

export function CategoryGrid({ options, disabled, onPick, lang = 'en' }: {
  options: CategoryOption[]; disabled: boolean; onPick: (c: ClaimCategory) => void; lang?: Lang
}) {
  return (
    <div className="ca-cats" role="group" aria-label="Claim categories">
      {options.map((c) => (
        <button key={c.value} type="button" className="ca-cat" disabled={disabled} onClick={() => onPick(c.value)}>
          <span className="ico" aria-hidden="true"><CategoryIcon value={c.value} /></span>
          <b>{localCategoryLabel(lang, c.value, c.label)}</b>
          <span>{localCategoryHint(lang, c.value, c.hint)}</span>
        </button>
      ))}
    </div>
  )
}

export function ExtractCard({ data, lang = 'en' }: { data: ExtractResult; lang?: Lang }) {
  const t = MESSAGES[lang]
  return (
    <section className="ca-card" aria-label="What I read from your documents">
      <h3><IconSparkle size={15} /> {t.readTitle}</h3>
      <ul className="ca-docs">
        {data.documents.map((d) => (
          <li key={d.file_name} className="ca-doc">
            <span className="ca-doc-ico"><IconFile name={d.file_name} /></span>
            <div style={{ minWidth: 0 }}>
              <b>{DOC_LABEL[d.document_type] ?? d.document_type}</b>
              <small>
                {d.file_name}
                {d.document_date && ` · ${formatDate(d.document_date)}`}
                {d.amount && ` · ${formatInr(d.amount)}`}
              </small>
            </div>
            {!d.readable ? (
              <span className="ca-badge bad"><IconAlert size={12} />{t.notReadable}</span>
            ) : BILLS.has(d.document_type) && d.amount === null ? (
              <span className="ca-badge bad"><IconAlert size={12} />{t.amountNotReadable}</span>
            ) : (
              <span className="ca-badge ok"><IconCheck size={12} />{t.readable}</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

export function ReviewCard({ who, draft, files, busy, onSubmit, lang = 'en' }: {
  who: MemberIdentity; draft: Draft; files: File[]; busy: boolean; onSubmit: () => void; lang?: Lang
}) {
  const t = MESSAGES[lang]
  const src = (s?: string) => (s ? <span className="ca-src">{s === 'you' ? t.youToldMe : t.fromSource(s)}</span> : null)
  return (
    <section className="ca-card" aria-label="Review your claim">
      <h3>{t.reviewTitle}</h3>
      <dl className="ca-kv">
        <dt>{t.member}</dt><dd>{who.name} · {who.member_id}</dd>
        <dt>{t.policy}</dt><dd>{who.policy_id}</dd>
        <dt>{t.claimFor}</dt><dd>{localCategoryLabel(lang, draft.category, categoryLabel(draft.category))}</dd>
        <dt>{t.treatmentDate}</dt><dd>{formatDate(draft.date)}{src(draft.dateSource)}</dd>
        <dt>{t.documents}</dt>
        <dd>
          {files.length ? (
            <span className="ca-doclist">
              {files.map((f) => (
                <span key={f.name} title={f.name}><IconFile name={f.name} type={f.type} size={13} />{f.name}</span>
              ))}
            </span>
          ) : '—'}
        </dd>
      </dl>
      <div className="ca-total">
        <span>{t.claimedAmount}</span>
        <div>
          <strong>{formatInr(draft.amount)}</strong>
          {src(draft.amountSource)}
        </div>
      </div>
      <div className="ca-actions">
        <button type="button" className="ca-primary" onClick={onSubmit} disabled={busy}>
          {busy ? t.submittingBtn : t.submitClaim}
          {!busy && <IconArrowRight size={18} />}
        </button>
      </div>
      <p className="ca-note">{t.changeHint}</p>
    </section>
  )
}

const DECISION_LABEL: Record<string, string> = {
  APPROVED: 'Approved', PARTIAL: 'Partly approved', REJECTED: 'Not approved',
  MANUAL_REVIEW: 'Needs manual review — not a rejection', PENDING: 'Pending',
}

export function ResultCard({ result, lang = 'en' }: { result: ClaimResponse; lang?: Lang }) {
  const t = MESSAGES[lang]
  const decision = result.decision
  const label = decision
    ? (lang === 'hi' ? t.decision[decision.decision] : DECISION_LABEL[decision.decision]) ?? decision.decision
    : result.status.replace(/_/g, ' ').toLowerCase()
  const reasons = decision?.explanation_detail?.key_reasons ?? []
  return (
    <section className="ca-card" aria-label="Claim result">
      <div className="ca-result-head">
        <div>
          <div className="ca-src" style={{ marginLeft: 0 }}>{t.claimId}</div>
          <b>{result.claim_id}</b>
        </div>
        <span className={`ca-decision ${decision?.decision ?? 'PENDING'}`}>{label}</span>
      </div>
      <div className="ca-amounts">
        <div><span>{t.claimed}</span><strong>{formatInr(result.claimed_amount)}</strong></div>
        {decision?.approved_amount !== undefined && decision?.approved_amount !== null && decision.decision !== 'REJECTED' && (
          <div className={`main ${decision.decision}`}>
            <span>{decision.decision === 'MANUAL_REVIEW' ? t.provisional : t.approved}</span>
            <strong>{formatInr(decision.approved_amount)}</strong>
          </div>
        )}
      </div>
      {reasons.length > 0 && (
        <ul className="ca-reasons">
          {reasons.slice(0, 4).map((r) => <li key={r}>{r}</li>)}
        </ul>
      )}
      <div className="ca-actions">
        <Link to={`/claims/${result.claim_id}`} className="ca-ghost">
          {t.viewDetails} <IconArrowRight size={15} />
        </Link>
      </div>
    </section>
  )
}

const SHORT_DECISION: Record<string, string> = {
  APPROVED: 'Approved', PARTIAL: 'Partly approved', REJECTED: 'Not approved', MANUAL_REVIEW: 'Under review',
}

/** "My claims" — numbers straight from the server's claims summary. */
export function MyClaimsCard({ summary, lang = 'en' }: { summary: MemberClaimsSummary; lang?: Lang }) {
  const hi = lang === 'hi'
  const y = summary.current_year
  const limit = Number(y.annual_limit ?? 0)
  const used = Number(y.used)
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0
  const earlier = summary.years_with_claims.filter((yr) => yr.policy_year !== y.policy_year && yr.claims > 0)
  return (
    <section className="ca-card" aria-label="My claims">
      <h3>{hi ? `मेरे क्लेम · पॉलिसी वर्ष ${y.policy_year}` : `My claims · policy year ${y.policy_year}`}</h3>
      <div className="ca-limit">
        <div className="ca-limit-top">
          <span>{hi ? 'इस साल बाकी' : 'Left this year'}</span>
          <strong>{formatInr(y.remaining)}</strong>
        </div>
        <div className="ca-meter" role="meter" aria-valuemin={0} aria-valuemax={limit} aria-valuenow={used} aria-label="OPD limit used">
          <i style={{ width: `${pct}%` }} />
        </div>
        <div className="ca-limit-sub">
          {hi ? `${formatInr(y.annual_limit)} में से ${formatInr(y.used)} इस्तेमाल` : `${formatInr(y.used)} used of ${formatInr(y.annual_limit)}`}
          {Number(y.pending_review) > 0 && <> · {formatInr(y.pending_review)} {hi ? 'समीक्षा में' : 'pending review'}</>}
        </div>
      </div>
      <div className="ca-stats">
        <div><strong>{summary.total_claims}</strong><span>{hi ? 'कुल क्लेम' : 'Claims made'}</span></div>
        <div><strong>{summary.approved + summary.partially_approved}</strong><span>{hi ? 'अप्रूव्ड' : 'Approved'}</span></div>
        <div><strong>{summary.under_review}</strong><span>{hi ? 'समीक्षा में' : 'Under review'}</span></div>
        <div><strong>{summary.rejected + summary.stopped}</strong><span>{hi ? 'अस्वीकृत / रुके' : 'Not approved / stopped'}</span></div>
      </div>
      {earlier.length > 0 && (
        <p className="ca-note" style={{ marginTop: 0 }}>
          {hi ? 'पिछले पॉलिसी वर्ष' : 'Earlier policy years'}: {earlier.map((yr) => `${yr.policy_year} — ${formatInr(yr.used)} used (${yr.claims} claim${yr.claims === 1 ? '' : 's'})`).join('; ')}.
        </p>
      )}
      {summary.recent_claims.length > 0 && (
        <ul className="ca-recent">
          {summary.recent_claims.map((c) => (
            <li key={c.claim_id}>
              <span className="ca-doc-ico"><CategoryIcon value={c.category} size={17} /></span>
              <div style={{ minWidth: 0 }}>
                <b>{localCategoryLabel(lang, c.category, categoryLabel(c.category))}</b>
                <small>{formatDate(c.treatment_date)} · {hi ? 'क्लेम' : 'claimed'} {formatInr(c.claimed_amount)}</small>
              </div>
              <span className={`ca-decision ${c.decision ?? 'PENDING'}`}>
                {c.decision ? (hi ? MESSAGES.hi.decision[c.decision] : SHORT_DECISION[c.decision]) ?? c.decision : hi ? 'रुका' : 'Stopped'}
                {c.approved_amount && (c.decision === 'APPROVED' || c.decision === 'PARTIAL') ? ` · ${formatInr(c.approved_amount)}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
