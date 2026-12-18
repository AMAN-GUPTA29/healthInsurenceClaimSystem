/**
 * Conversational claims assistant (chat + voice), in two modes:
 *   /assistant     guided — replies scripted in the browser, no AI per message
 *   /assistant/ai  AI     — each message answered by POST /api/v1/assistant/chat
 * Both share login, document reading, review and submit.
 *
 * First visit: Member ID -> GET /api/v1/members/{id} -> member + policy saved in IndexedDB.
 * Then a guided chat collects category, treatment date and amount. Documents
 * are read (POST /api/v1/documents/extract) ONLY if the date or amount wasn't
 * given. The claim is filed with the EXISTING POST /api/v1/claims.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { Composer } from '../assistant/components/Composer'
import { LoginCard } from '../assistant/components/LoginCard'
import { Stepper } from '../assistant/components/Stepper'
import { CategoryGrid, ExtractCard, ResultCard, ReviewCard } from '../assistant/components/Widgets'
import { useReadAloud, type VoiceLang } from '../assistant/speech'
import { assistantStyles } from '../assistant/styles'
import { categoryLabel } from '../assistant/categories'
import { EMERGENCY_NUMBER } from '../assistant/config'
import { formatDate, formatInr } from '../assistant/parse'
import { useClaimAssistant, type AssistantMode, type ChatMessage, type Draft } from '../assistant/useClaimAssistant'
import { isVoiceStop, isVoiceSubmit, useVoiceConversation } from '../assistant/voiceConversation'

const DOC_NAMES: Record<string, string> = {
  PRESCRIPTION: 'prescription', HOSPITAL_BILL: 'bill', PHARMACY_BILL: 'pharmacy bill', LAB_REPORT: 'lab report',
  DIAGNOSTIC_REPORT: 'test report', DENTAL_REPORT: 'dental bill', DISCHARGE_SUMMARY: 'discharge summary',
  PRE_AUTH_LETTER: 'pre-authorisation letter',
}

/** The claim, read back before "yes, submit" is accepted. */
function readBack(draft: Draft, documents: number): string {
  return (
    `Here's your claim: ${draft.category ? categoryLabel(draft.category).toLowerCase() : 'no category yet'}, ` +
    `treatment on ${formatDate(draft.date)}, ${formatInr(draft.amount)}, with ${documents} document${documents === 1 ? '' : 's'}. ` +
    'Say “yes, submit” to file it, or tell me what to change.'
  )
}

export function AssistantPage({ mode = 'guided' }: { mode?: AssistantMode }) {
  const a = useClaimAssistant(mode)
  const [voiceLang, setVoiceLang] = useState<VoiceLang>('en-IN')
  const [readAloud, setReadAloud] = useState(false)
  const tts = useReadAloud()
  const endRef = useRef<HTMLDivElement>(null)
  const spoken = useRef<string | null>(null)
  const stopVoice = useRef<() => void>(() => undefined)

  // How each assistant message sounds in voice mode — cards are put into words.
  const describe = useCallback(
    (m: ChatMessage): string => {
      if (m.saved) return ''
      if (m.widget === 'review') return readBack(a.draft, a.files.length)
      if (m.widget === 'categories') {
        return `${m.text} You can say: doctor consultation, tests and scans, medicines, dental, eye care, or Ayurveda.`
      }
      if (m.widget === 'extract' && m.extract) {
        const docs = m.extract.documents.map((d) =>
          [DOC_NAMES[d.document_type] ?? 'document', d.document_date && `dated ${formatDate(d.document_date)}`,
            d.amount && formatInr(d.amount), !d.readable && 'not readable'].filter(Boolean).join(', ')
        )
        return `I read your documents: ${docs.join('; ') || 'nothing useful'}.`
      }
      if (m.widget === 'result' && a.result?.decision) {
        const d = a.result.decision
        const verdict = d.decision === 'MANUAL_REVIEW' ? 'sent for manual review' : d.decision.toLowerCase().replace('_', ' ')
        return `${m.text} Your claim was ${verdict}${d.approved_amount && d.decision !== 'REJECTED' ? `, ${formatInr(d.approved_amount)}` : ''}.`
      }
      return m.text
    },
    [a.draft, a.files.length, a.result]
  )

  // "yes, submit" (typed or spoken) files the claim — only on the review step,
  // i.e. once the review card is shown / the claim has been read back.
  const handleText = (text: string) => {
    if (a.step === 'review' && isVoiceSubmit(text) && a.submitByVoice(text)) return
    a.sendText(text)
  }

  const conv = useVoiceConversation({
    lang: voiceLang,
    messages: a.messages,
    busy: a.busy !== null,
    describe,
    rate: a.urgent ? 1.15 : 1,
    onUtterance: (heard) => {
      if (isVoiceStop(heard)) return stopVoice.current()
      handleText(heard)
    },
  })
  stopVoice.current = conv.stop

  // Leaving the member (switch member) ends the voice conversation.
  useEffect(() => {
    if (!a.identity && conv.active) conv.stop()
  }, [a.identity, conv])

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' })
  }, [a.messages.length, a.busy])

  // Optional read-aloud of each new assistant message (off by default).
  useEffect(() => {
    const last = a.messages[a.messages.length - 1]
    if (!last || last.role !== 'assistant' || last.id === spoken.current) return
    spoken.current = last.id
    if (readAloud && !conv.active) tts.speak(last.text, voiceLang)
  }, [a.messages, readAloud, tts, voiceLang, conv.active])

  if (!a.identityReady) {
    return (
      <div className="ca-root">
        <style>{assistantStyles}</style>
      </div>
    )
  }

  const who = a.identity
  const inputLocked = a.busy !== null
  const showContinue = !!who && a.files.length > 0 && ['details', 'documents', 'reading', 'need_info'].includes(a.step)

  return (
    <div className="ca-root">
      <style>{assistantStyles}</style>
      <header className="ca-header">
        <div className="ca-brand">
          <div className="ca-logo" aria-hidden="true">🛡️</div>
          <div>
            <b>Claims Assistant</b>
            <span>{mode === 'ai' ? 'AI chat — ask about your policy or file a claim' : 'Chat or speak to file an OPD claim'}</span>
          </div>
        </div>
        <nav className="ca-modes" aria-label="Assistant mode">
          <NavLink to="/assistant" end className={({ isActive }) => (isActive ? 'on' : '')}>Guided</NavLink>
          <NavLink to="/assistant/ai" className={({ isActive }) => (isActive ? 'on' : '')}>✨ AI chat</NavLink>
        </nav>
        {who && (
          <>
            {a.urgent && <span className="ca-urgent-badge">● Urgent</span>}
            <span className="ca-chip" title={`Policy ${who.policy_id}`}>
              <span className="ca-dot" aria-hidden="true" />
              <strong>{who.name}</strong>
              <span className="ca-hide-sm">· {who.member_id} · {who.policy_id}</span>
            </span>
            <label className="ca-sr" htmlFor="ca-voice">Voice language</label>
            <select
              id="ca-voice"
              className="ca-ghost"
              value={voiceLang}
              onChange={(e) => setVoiceLang(e.target.value as VoiceLang)}
              title="Language for the microphone and read-aloud"
            >
              <option value="en-IN">🎙 English</option>
              <option value="hi-IN">🎙 हिन्दी</option>
            </select>
            {tts.supported && (
              <button
                type="button"
                className="ca-ghost"
                aria-pressed={readAloud}
                onClick={() => {
                  if (readAloud) tts.cancel()
                  setReadAloud(!readAloud)
                }}
              >
                🔊 Read aloud
              </button>
            )}
            <button type="button" className="ca-ghost" onClick={a.newClaim} disabled={inputLocked}>New claim</button>
            <button type="button" className="ca-ghost" onClick={() => void a.switchMember()} disabled={inputLocked}>Switch member</button>
          </>
        )}
        <Link to="/" className="ca-link ca-hide-sm">Claims console ↗</Link>
        {/* Inside the sticky header so it is always visible and never covered. */}
          {who && a.urgent && (
          <div className="ca-urgent-banner" role="alert">
            <span aria-hidden="true">🚑</span>
            <span>
              <b>If anyone is hurt, call {EMERGENCY_NUMBER} now.</b> I’ll keep your claim moving — share what you have and
              I’ll process it right away.
            </span>
            <a className="ca-call" href={`tel:${EMERGENCY_NUMBER}`}>Call {EMERGENCY_NUMBER}</a>
          </div>
        )}
      </header>

      {!who ? (
        <LoginCard busy={a.busy === 'login'} error={a.loginError} onSubmit={(id) => void a.login(id)} />
      ) : (
        <>
          <Stepper step={a.step} />
          <main className="ca-main">
            <div className="ca-thread" aria-live="polite">
              {a.messages.map((m, i) => {
                // Only the latest review card is live (older ones would show stale values).
                const liveReview =
                  m.widget === 'review' && (a.step === 'review' || a.step === 'submitting') && isLastOfKind(a.messages, i, 'review')
                return (
                  <div key={m.id} className={`ca-row ${m.role}`}>
                    {m.role === 'assistant' && <div className="ca-avatar" aria-hidden="true">🛡️</div>}
                    <div className="ca-bubble-wrap">
                      {m.saved ? (
                        <div className="ca-saved">✓ {m.text}</div>
                      ) : (
                        <div className={`ca-bubble ${m.tone ?? ''}`}>{m.text}</div>
                      )}
                      {m.widget === 'categories' && (
                        <CategoryGrid options={a.categories} disabled={a.step !== 'category'} onPick={a.chooseCategory} />
                      )}
                      {m.widget === 'extract' && m.extract && <ExtractCard data={m.extract} />}
                      {liveReview && (
                        <ReviewCard who={who} draft={a.draft} files={a.files} busy={a.busy === 'submitting'} onSubmit={() => void a.submit()} />
                      )}
                      {m.widget === 'result' && a.result && <ResultCard result={a.result} />}
                    </div>
                  </div>
                )
              })}
              {a.busy === 'thinking' && <Typing text="Thinking…" />}
              {a.busy === 'reading' && <Typing text="Reading your documents…" />}
              {a.busy === 'submitting' && <Typing text="Submitting your claim — this can take a minute…" />}
              <div ref={endRef} />
            </div>
            <Composer
              disabled={inputLocked}
              files={a.files}
              showContinue={showContinue}
              continueBusy={a.busy === 'reading'}
              voice={{
                supported: conv.supported,
                active: conv.active,
                phase: conv.phase,
                transcript: conv.transcript,
                error: conv.error,
                orbRef: conv.orbRef,
                onStart: () => conv.start(a.step === 'review' ? readBack(a.draft, a.files.length) : undefined),
                onStop: conv.stop,
                onInterrupt: conv.interrupt,
              }}
              onSend={handleText}
              onAttach={a.addFiles}
              onRemoveFile={a.removeFile}
              onContinue={() => void a.continueWithDocuments()}
              onBeforeListen={tts.cancel}
              note={
                mode === 'ai'
                  ? 'Your messages are answered by AI using the policy terms. Your name and Member ID are not sent with them — avoid typing personal details.'
                  : undefined
              }
            />
          </main>
        </>
      )}
    </div>
  )
}

function isLastOfKind(messages: { widget?: string }[], index: number, kind: string): boolean {
  for (let j = messages.length - 1; j >= 0; j--) if (messages[j].widget === kind) return j === index
  return false
}

function Typing({ text }: { text: string }) {
  return (
    <div className="ca-row assistant" role="status">
      <div className="ca-avatar" aria-hidden="true">🛡️</div>
      <div className="ca-typing">
        <span /><span /><span /> {text}
      </div>
    </div>
  )
}
