/**
 * Kavach AI — conversational OPD claim assistant (Team RakshAI extension).
 *
 * The page is a thin client: every fact, amount, date, missing item and
 * result shown here comes from the server's session view. Draft state lives
 * server-side, so a refresh resumes exactly where the member left off.
 * Submission happens only through the Review sheet's explicit button.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ClaimSummary } from '../components/kavach/ClaimSummary'
import { Composer } from '../components/kavach/Composer'
import { FactsCard } from '../components/kavach/FactsCard'
import { ResultCard } from '../components/kavach/ResultCard'
import { ReviewSheet, todayIso } from '../components/kavach/ReviewSheet'
import { LANGUAGE_LABEL, WELCOME, formatInr, speechLangFor } from '../components/kavach/format'
import { kavachStyles } from '../components/kavach/styles'
import { useSpeechOutput } from '../hooks/useSpeech'
import { KavachApiError, kavachApi, newClientId } from '../services/kavachApi'
import type {
  DraftEdit,
  KavachCatalogView,
  KavachLanguage,
  KavachSessionView,
  KavachStatusView,
  ReviewView,
} from '../types/kavach'

type Busy = null | 'starting' | 'thinking' | 'checking' | 'submitting'
interface PendingMessage {
  cmid: string
  text: string
  error?: string
}

const BUSY_TEXT: Record<Exclude<Busy, null>, string> = {
  starting: 'Starting a secure session…',
  thinking: 'Kavach is thinking…',
  checking: 'Checking your document…',
  submitting: 'Submitting to the claims engine…',
}
const UNSENT_KEY = 'kavach.unsent'

function readUnsent(): string {
  try {
    return localStorage.getItem(UNSENT_KEY) ?? ''
  } catch {
    return ''
  }
}
function writeUnsent(value: string) {
  try {
    if (value) localStorage.setItem(UNSENT_KEY, value)
    else localStorage.removeItem(UNSENT_KEY)
  } catch {
    /* storage unavailable (private mode) — nothing to persist */
  }
}

function errorText(e: unknown): string {
  return e instanceof KavachApiError ? e.message : 'Something went wrong. Please retry.'
}

function ShieldMark() {
  return (
    <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
      <path d="M16 2l11 4v8.5c0 7.3-4.7 13.3-11 15.5C9.7 27.8 5 21.8 5 14.5V6l11-4z" fill="#0e7490" />
      <path d="M11 16.5l3.4 3.4L21.5 12.8" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function KavachPage() {
  const [status, setStatus] = useState<KavachStatusView | null>(null)
  const [catalog, setCatalog] = useState<KavachCatalogView | null>(null)
  const [view, setView] = useState<KavachSessionView | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busy, setBusy] = useState<Busy>('starting')
  const [text, setText] = useState<string>(readUnsent)
  const [pending, setPending] = useState<PendingMessage[]>([])
  const [uploads, setUploads] = useState<string[]>([])
  const [actionError, setActionError] = useState<string | null>(null)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [review, setReview] = useState<ReviewView | null>(null)
  const [reviewLoading, setReviewLoading] = useState(false)
  const [reviewError, setReviewError] = useState<string | null>(null)
  const [readAloud, setReadAloud] = useState(false)
  const confirmingRef = useRef(false)
  const idemRef = useRef<string>('')
  const autoOpenedRef = useRef<number>(-1)
  const spokenRef = useRef<Set<string>>(new Set())
  const endRef = useRef<HTMLDivElement>(null)
  const tts = useSpeechOutput()

  const language: KavachLanguage = view?.language ?? 'en'
  const sessionId = view?.session_id

  const boot = useCallback(async (opts: { new?: boolean } = {}) => {
    setBusy('starting')
    setLoadError(null)
    try {
      const [s, v] = await Promise.all([kavachApi.status(), kavachApi.start(opts)])
      setStatus(s)
      setView(v)
      setPending([])
      // Don't read out history that existed before this page load.
      v.messages.forEach((m) => spokenRef.current.add(m.id))
    } catch (e) {
      setLoadError(errorText(e))
    } finally {
      setBusy(null)
    }
  }, [])

  useEffect(() => {
    void boot()
  }, [boot])

  useEffect(() => {
    writeUnsent(text)
  }, [text])

  // Categories, required documents and start messages come from the policy,
  // in the member's language — reloaded whenever the language changes.
  useEffect(() => {
    if (!sessionId) return
    let cancelled = false
    kavachApi
      .catalog(language)
      .then((c) => {
        if (!cancelled) setCatalog(c)
      })
      .catch(() => {
        if (!cancelled) setCatalog(null)
      })
    return () => {
      cancelled = true
    }
  }, [sessionId, language])

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' })
  }, [view?.messages.length, pending.length, busy])

  // Read-aloud (off by default): speak each new assistant message once.
  useEffect(() => {
    if (!view) return
    const latest = [...view.messages].reverse().find((m) => m.role === 'assistant')
    if (!latest || spokenRef.current.has(latest.id)) return
    spokenRef.current.add(latest.id)
    if (readAloud) tts.speak(latest.text, speechLangFor(latest.language ?? language))
  }, [view, readAloud, tts, language])

  const loadReview = useCallback(async (sid: string, version: number) => {
    setReviewLoading(true)
    setReviewError(null)
    try {
      const r = await kavachApi.review(sid, version)
      setReview(r)
      idemRef.current = newClientId('idem')
    } catch (e) {
      setReview(null)
      setReviewError(errorText(e))
    } finally {
      setReviewLoading(false)
    }
  }, [])

  const openReview = useCallback(() => {
    if (!view) return
    setReviewOpen(true)
    void loadReview(view.session_id, view.draft_version)
  }, [view, loadReview])

  // "haan, submit" in chat may open the review sheet — never submit.
  useEffect(() => {
    if (view?.review_requested && view.ready_for_review && !reviewOpen && autoOpenedRef.current !== view.draft_version) {
      autoOpenedRef.current = view.draft_version
      openReview()
    }
  }, [view, reviewOpen, openReview])

  const send = useCallback(
    async (raw?: string, retryOf?: PendingMessage) => {
      if (!sessionId) return
      const message = (raw ?? retryOf?.text ?? text).trim()
      if (!message) return
      const cmid = retryOf?.cmid ?? newClientId('m')
      tts.cancel()
      setActionError(null)
      setPending((p) => [...p.filter((x) => x.cmid !== cmid), { cmid, text: message }])
      if (!raw && !retryOf) setText('')
      setBusy('thinking')
      try {
        let v: KavachSessionView
        try {
          v = await kavachApi.send(sessionId, message, cmid)
        } catch (e) {
          if (e instanceof KavachApiError && e.status === 409) v = await kavachApi.send(sessionId, message, cmid)
          else throw e
        }
        setView(v)
        setPending((p) => p.filter((x) => x.cmid !== cmid))
      } catch (e) {
        setPending((p) => p.map((x) => (x.cmid === cmid ? { ...x, error: errorText(e) } : x)))
      } finally {
        setBusy(null)
      }
    },
    [sessionId, text, tts]
  )

  const attach = useCallback(
    async (files: File[]) => {
      if (!sessionId) return
      setActionError(null)
      setUploads(files.map((f) => f.name))
      setBusy('checking')
      try {
        setView(await kavachApi.upload(sessionId, files))
      } catch (e) {
        setActionError(errorText(e))
      } finally {
        setUploads([])
        setBusy(null)
      }
    },
    [sessionId]
  )

  const removeDoc = useCallback(
    async (fileId: string) => {
      if (!sessionId) return
      setActionError(null)
      try {
        setView(await kavachApi.removeDocument(sessionId, fileId))
      } catch (e) {
        setActionError(errorText(e))
      }
    },
    [sessionId]
  )

  const saveEdits = useCallback(
    async (edit: DraftEdit) => {
      if (!view) return
      setReviewError(null)
      try {
        const v = await kavachApi.editDraft(view.session_id, view.draft_version, edit)
        setView(v)
        autoOpenedRef.current = v.draft_version
        await loadReview(v.session_id, v.draft_version)
      } catch (e) {
        setReviewError(errorText(e))
      }
    },
    [view, loadReview]
  )

  const confirm = useCallback(async () => {
    if (!view || !review?.confirmation_token || confirmingRef.current) return
    confirmingRef.current = true
    setBusy('submitting')
    setReviewError(null)
    try {
      const v = await kavachApi.confirm(view.session_id, review.draft_version, review.confirmation_token, idemRef.current)
      setView(v)
      setReviewOpen(false)
      setReview(null)
    } catch (e) {
      if (e instanceof KavachApiError && e.status === 0 && view) {
        // Uncertain outcome: reconcile with the server before anything else.
        try {
          const v = await kavachApi.get(view.session_id)
          setView(v)
          if (v.submission) {
            setReviewOpen(false)
            return
          }
        } catch {
          /* fall through to the error */
        }
      }
      setReviewError(errorText(e))
    } finally {
      confirmingRef.current = false
      setBusy(null)
    }
  }, [view, review])

  const changeLanguage = useCallback(
    async (lang: KavachLanguage) => {
      if (!sessionId) return
      try {
        setView(await kavachApi.setLanguage(sessionId, lang))
      } catch (e) {
        setActionError(errorText(e))
      }
    },
    [sessionId]
  )

  const download = useCallback(async () => {
    if (!sessionId) return
    try {
      const blob = await kavachApi.summary(sessionId)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'kavach-claim-summary.txt'
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      setActionError(errorText(e))
    }
  }, [sessionId])

  const startOver = useCallback(() => {
    setText('')
    void boot({ new: true })
  }, [boot])

  const lastResultIndex = useMemo(
    () => (view ? view.messages.map((m) => m.kind).lastIndexOf('result') : -1),
    [view]
  )
  const visiblePending = pending.filter((p) => !view?.messages.some((m) => m.client_message_id === p.cmid))
  const welcome = WELCOME[language]
  const hasDraft = !!view && (view.draft.claim_category !== null || view.documents.length > 0)
  const unavailable = !!view && !view.assistant_available

  if (!view) {
    return (
      <div className="kv-root">
        <style>{kavachStyles}</style>
        <div className="kv-center" role={loadError ? 'alert' : 'status'}>
          {loadError ? (
            <>
              <h1 style={{ fontSize: 22 }}>Kavach can’t reach the server</h1>
              <p className="kv-small">{loadError}</p>
              <div className="kv-actions" style={{ marginTop: 16 }}>
                <button type="button" className="kv-btn kv-btn-primary" onClick={() => void boot()}>
                  Retry
                </button>
                <Link to="/claims/new" className="kv-btn">
                  Use the standard claim form
                </Link>
              </div>
            </>
          ) : (
            <p>{BUSY_TEXT.starting}</p>
          )}
        </div>
      </div>
    )
  }

  const summaryProps = {
    view,
    catalog,
    busy: busy !== null,
    onRemove: removeDoc,
    onReview: openReview,
    onDownload: download,
    onStartOver: startOver,
  }

  return (
    <div className="kv-root">
      <style>{kavachStyles}</style>
      <header className="kv-header">
        <div className="kv-brand">
          <ShieldMark />
          <div>
            <div className="kv-brand-name">Kavach AI</div>
            <div className="kv-brand-by">OPD claim assistant · by RakshAI</div>
          </div>
        </div>
        <div className="kv-header-controls">
          <label className="kv-sr" htmlFor="kv-lang">
            Reply language
          </label>
          <select id="kv-lang" className="kv-select" value={language} onChange={(e) => void changeLanguage(e.target.value as KavachLanguage)}>
            {(Object.keys(LANGUAGE_LABEL) as KavachLanguage[]).map((l) => (
              <option key={l} value={l}>
                {LANGUAGE_LABEL[l]}
              </option>
            ))}
          </select>
          {tts.supported && (
            <button
              type="button"
              className="kv-toggle"
              aria-pressed={readAloud}
              onClick={() => {
                if (readAloud) tts.cancel()
                setReadAloud(!readAloud)
              }}
            >
              🔊 Read aloud
            </button>
          )}
          <Link to="/claims/new" className="kv-link-light">
            Standard form
          </Link>
        </div>
      </header>

      <div className="kv-demo" role="note">
        <span className="kv-pill kv-pill-mode">{view.mode === 'offline_demo' ? 'Offline demo' : 'Live'}</span>
        <span>
          <strong>Synthetic demo</strong> — fictional member {view.member.name} · {view.member.policy_name} ({view.member.policy_id}) ·{' '}
          {view.member.insurer}. Not a real insurer; no money moves.
        </span>
        <span>{view.mode_label}</span>
      </div>

      <details className="kv-mobile-summary">
        <summary>
          <span>Your claim</span>
          <span className="kv-small">
            {view.draft.claimed_amount ? formatInr(view.draft.claimed_amount) : 'Not started'} ·{' '}
            {view.submission ? 'submitted' : view.missing.length === 0 && hasDraft ? 'ready' : `${view.missing.length} to do`}
          </span>
        </summary>
        <div className="kv-aside-inner">
          <ClaimSummary {...summaryProps} />
        </div>
      </details>

      <main className="kv-main">
        <section className="kv-chat" aria-label="Conversation with Kavach AI">
          <div className="kv-messages" aria-live="polite" aria-relevant="additions">
            {unavailable && (
              <div className="kv-error-box" role="alert">
                The assistant is unavailable: {view.assistant_unavailable_reason}{' '}
                <Link to="/claims/new">Use the standard claim form</Link>.
              </div>
            )}
            {view.messages.length === 0 && visiblePending.length === 0 && (
              <div className="kv-welcome">
                <h1>{welcome.title}</h1>
                <p>{welcome.subtitle}</p>
                {hasDraft && (
                  <div className="kv-chips">
                    <button type="button" className="kv-chip" onClick={() => void send(welcome.resume.text)} disabled={busy !== null || unavailable}>
                      {welcome.resume.label}
                    </button>
                  </div>
                )}
                {catalog && catalog.categories.some((c) => c.covered) && (
                  <div className="kv-pick">
                    <h2>{welcome.pick}</h2>
                    <div className="kv-cats">
                      {catalog.categories
                        .filter((c) => c.covered)
                        .map((c) => (
                          <button
                            key={c.category}
                            type="button"
                            className="kv-cat"
                            onClick={() => void send(c.start_message)}
                            disabled={busy !== null || unavailable}
                          >
                            <strong>{c.label}</strong>
                            <span>{c.required_documents.map((d) => d.label).join(' + ')}</span>
                            {c.sub_limit && <span>Up to {formatInr(c.sub_limit)} a year · co-pay {c.copay_percent}%</span>}
                          </button>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            )}
            {view.messages.map((m, i) => (
              <div key={m.id} className={`kv-msg kv-msg-${m.role} kv-msg-${m.kind}`}>
                <div className="kv-bubble" lang={m.language === 'hi' ? 'hi' : undefined}>
                  {m.text}
                </div>
                {m.role === 'assistant' && m.facts.length > 0 && <FactsCard facts={m.facts} />}
                {m.kind === 'result' && i === lastResultIndex && view.submission && <ResultCard submission={view.submission} />}
                {m.kind === 'error' && i === view.messages.length - 1 && i > 0 && view.messages[i - 1].role === 'user' && (
                  <div className="kv-msg-meta">
                    <button type="button" className="kv-linkbtn" onClick={() => void send(view.messages[i - 1].text)} disabled={busy !== null}>
                      Try again
                    </button>
                  </div>
                )}
              </div>
            ))}
            {visiblePending.map((p) => (
              <div key={p.cmid} className="kv-msg kv-msg-user">
                <div className="kv-bubble">{p.text}</div>
                {p.error && (
                  <div className="kv-msg-meta" role="alert">
                    <span>Not sent — {p.error}</span>
                    <button type="button" className="kv-linkbtn" onClick={() => void send(undefined, p)} disabled={busy !== null}>
                      Retry
                    </button>
                  </div>
                )}
              </div>
            ))}
            {busy && busy !== 'starting' && (
              <div className="kv-typing" role="status">
                <span className="kv-dot" />
                {BUSY_TEXT[busy]}
              </div>
            )}
            <div ref={endRef} />
          </div>
          <Composer
            value={text}
            onChange={setText}
            onSend={() => void send()}
            onAttach={(files) => void attach(files)}
            onStopAudio={tts.cancel}
            speaking={tts.speaking}
            disabled={unavailable}
            busy={busy !== null}
            speechLang={speechLangFor(language)}
            uploads={uploads}
            note={[actionError, tts.notice, status?.processing_notice].filter(Boolean)[0] ?? null}
          />
        </section>

        <aside className="kv-aside" aria-label="Claim summary">
          <ClaimSummary {...summaryProps} />
        </aside>
      </main>

      {reviewOpen && (
        <ReviewSheet
          review={review}
          catalog={catalog}
          loading={reviewLoading}
          error={reviewError}
          submitting={busy === 'submitting'}
          onClose={() => {
            setReviewOpen(false)
            setReview(null)
          }}
          onSave={saveEdits}
          onConfirm={() => void confirm()}
          today={todayIso()}
        />
      )}
    </div>
  )
}
