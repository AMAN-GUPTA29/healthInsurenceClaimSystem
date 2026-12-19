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
import { KAVACH_TAGLINE, KavachMark, KavachWordmark } from '../assistant/components/Brand'
import { Composer } from '../assistant/components/Composer'
import { IconAlert, IconWallet, IconPaperclip, IconGrid, IconLogout, IconPhone, IconPlus, IconSparkle, IconCompass, IconSpeaker } from '../assistant/components/Icons'
import { LoginCard } from '../assistant/components/LoginCard'
import { Stepper } from '../assistant/components/Stepper'
import { CategoryGrid, ExtractCard, MyClaimsCard, ResultCard, ReviewCard } from '../assistant/components/Widgets'
import { useReadAloud, type VoiceLang } from '../assistant/speech'
import { assistantStyles } from '../assistant/styles'
import { categoryLabel } from '../assistant/categories'
import { localCategoryLabel, MESSAGES, type Lang } from '../assistant/i18n'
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
function readBack(draft: Draft, documents: number, lang: Lang): string {
  const t = MESSAGES[lang]
  const cat = draft.category ? localCategoryLabel(lang, draft.category, categoryLabel(draft.category)) : t.noCategoryYet
  return t.readBack(cat, formatDate(draft.date), formatInr(draft.amount), documents)
}

export function AssistantPage({ mode = 'guided' }: { mode?: AssistantMode }) {
  const [voiceLang, setVoiceLang] = useState<VoiceLang>('en-IN')
  const a = useClaimAssistant(mode, voiceLang === 'hi-IN' ? 'hi' : 'en')
  const t = MESSAGES[a.lang]
  // Keep the voice in the conversation's language (Hindi text, Hindi voice).
  useEffect(() => {
    setVoiceLang(a.lang === 'hi' ? 'hi-IN' : 'en-IN')
  }, [a.lang])
  const [readAloud, setReadAloud] = useState(false)
  const tts = useReadAloud()
  const endRef = useRef<HTMLDivElement>(null)
  const spoken = useRef<string | null>(null)
  const stopVoice = useRef<() => void>(() => undefined)

  // How each assistant message sounds in voice mode — cards are put into words.
  const describe = useCallback(
    (m: ChatMessage): string => {
      if (m.saved) return ''
      if (m.widget === 'summary') return m.text
      if (m.widget === 'review') return readBack(a.draft, a.files.length, a.lang)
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
  // Header status — reflects the real app / voice state, nothing simulated.
  const status: { text: string; kind: '' | 'busy' | 'voice' } = conv.active
    ? { text: conv.phase === 'listening' ? 'Listening' : conv.phase === 'speaking' ? 'Speaking' : 'Thinking', kind: 'voice' }
    : a.busy === 'thinking' ? { text: 'Thinking', kind: 'busy' }
    : a.busy === 'reading' ? { text: 'Reading documents', kind: 'busy' }
    : a.busy === 'submitting' ? { text: 'Submitting claim', kind: 'busy' }
    : { text: 'Online', kind: '' }
  const initials = who ? who.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() : ''
  const showContinue = !!who && a.files.length > 0 && ['details', 'documents', 'reading', 'need_info'].includes(a.step)

  return (
    <div className="ca-root">
      <style>{assistantStyles}</style>
      <header className="ca-header">
        <div className="ca-brand">
          <KavachMark size={36} title="Kavach AI" />
          <KavachWordmark tagline={KAVACH_TAGLINE} />
          {who && (
            <span className={`ca-status ${status.kind} ca-hide-sm`} role="status" aria-live="polite">
              {status.text}
            </span>
          )}
        </div>
        <nav className="ca-modes" aria-label="Assistant mode">
          <NavLink to="/assistant" end className={({ isActive }) => (isActive ? 'on' : '')}><IconCompass size={15} />Guided</NavLink>
          <NavLink to="/assistant/ai" className={({ isActive }) => (isActive ? 'on' : '')}><IconSparkle size={15} />AI chat</NavLink>
        </nav>
        {who && (
          <>
            {a.urgent && <span className="ca-urgent-badge">● Urgent</span>}
            <span className="ca-chip" title={`${who.name} · ${who.member_id} · Policy ${who.policy_id}`}>
              <span className="ca-initials" aria-hidden="true">{initials}</span>
              <span className="ca-chip-text">
                <strong>{who.name}</strong>
                <small className="ca-hide-sm">{who.member_id} · {who.policy_id}</small>
              </span>
            </span>
            <label className="ca-sr" htmlFor="ca-voice">Voice language</label>
            <select
              id="ca-voice"
              className="ca-ghost"
              value={voiceLang}
              onChange={(e) => setVoiceLang(e.target.value as VoiceLang)}
              title="Language for the microphone and read-aloud"
            >
              <option value="en-IN">English</option>
              <option value="hi-IN">हिन्दी</option>
            </select>
            {tts.supported && (
              <button
                type="button"
                className="ca-ghost ca-icon-only"
                aria-pressed={readAloud}
                aria-label="Read aloud"
                title="Read replies aloud"
                onClick={() => {
                  if (readAloud) tts.cancel()
                  setReadAloud(!readAloud)
                }}
              >
                <IconSpeaker size={17} />
              </button>
            )}
            <button type="button" className="ca-ghost ca-icon-only" aria-label="My claims" title="My claims — used and left this year"
              onClick={() => void a.showMyClaims()} disabled={inputLocked}>
              <IconWallet size={17} />
            </button>
            <button type="button" className="ca-ghost" aria-label="New claim" onClick={a.newClaim} disabled={inputLocked}>
              <IconPlus size={16} /><span className="ca-hide-md">New claim</span>
            </button>
            <button type="button" className="ca-ghost ca-switch" aria-label="Switch member" onClick={() => void a.switchMember()} disabled={inputLocked}>
              <IconLogout size={16} /><span className="ca-hide-md">Switch member</span>
            </button>
          </>
        )}
        <Link to="/" className="ca-ghost ca-icon-only ca-hide-sm" title="Claims console" aria-label="Claims console"><IconGrid size={17} /></Link>
        {/* Inside the sticky header so it is always visible and never covered. */}
          {who && a.urgent && (
          <div className="ca-urgent-banner" role="alert">
            <IconAlert size={18} />
            <span>
              <b>If anyone is hurt, call {EMERGENCY_NUMBER} now.</b> I’ll keep your claim moving — share what you have and
              I’ll process it right away.
            </span>
            <a className="ca-call" href={`tel:${EMERGENCY_NUMBER}`}><IconPhone size={15} />Call {EMERGENCY_NUMBER}</a>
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
                    {m.role === 'assistant' && <div className="ca-avatar" aria-hidden="true"><KavachMark size={20} /></div>}
                    <div className="ca-bubble-wrap">
                      {m.saved ? (
                        <div className="ca-saved">✓ {m.text}</div>
                      ) : (
                        <div className={`ca-bubble ${m.tone ?? ''}`}>
                          {m.role === 'user' && m.text.startsWith('📎 ') ? (
                            <span className="ca-attach-line"><IconPaperclip size={15} />{m.text.slice(3)}</span>
                          ) : (
                            m.text
                          )}
                        </div>
                      )}
                      {m.widget === 'categories' && (
                        <CategoryGrid options={a.categories} disabled={a.step !== 'category'} onPick={a.chooseCategory} lang={a.lang} />
                      )}
                      {m.widget === 'extract' && m.extract && <ExtractCard data={m.extract} lang={a.lang} />}
                      {liveReview && (
                        <ReviewCard who={who} draft={a.draft} files={a.files} busy={a.busy === 'submitting'} onSubmit={() => void a.submit()} lang={a.lang} />
                      )}
                      {m.widget === 'result' && a.result && <ResultCard result={a.result} lang={a.lang} />}
                      {m.widget === 'summary' && m.summary && <MyClaimsCard summary={m.summary} lang={a.lang} />}
                    </div>
                  </div>
                )
              })}
              {a.busy === 'thinking' && <Typing text={t.thinking} />}
              {a.busy === 'reading' && <Typing text={t.readingDocs} />}
              {a.busy === 'submitting' && <Typing text={t.submittingWait} />}
              <div ref={endRef} />
            </div>
            <Composer
              lang={a.lang}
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
                onStart: () => conv.start(a.step === 'review' ? readBack(a.draft, a.files.length, a.lang) : undefined),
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
                  ? t.aiNote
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
      <div className="ca-avatar" aria-hidden="true"><KavachMark size={20} /></div>
      <div className="ca-typing">
        <span /><span /><span /> {text}
      </div>
    </div>
  )
}
