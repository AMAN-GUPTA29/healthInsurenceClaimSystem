/**
 * Message box with attach, send and the mic. Tapping the mic starts a
 * hands-free voice conversation (see voiceConversation.ts); while it runs, the
 * text box is replaced by the animated voice panel. Attaching still works.
 */

import { useRef, useState, type RefObject } from 'react'
import type { VoicePhase } from '../voiceConversation'

export interface ComposerVoice {
  supported: boolean
  active: boolean
  phase: VoicePhase
  transcript: string
  error: string | null
  orbRef: RefObject<HTMLDivElement>
  onStart: () => void
  onStop: () => void
  onInterrupt: () => void
}

const PHASE_LABEL: Record<VoicePhase, string> = {
  off: '',
  listening: 'Listening…',
  thinking: 'Thinking…',
  speaking: 'Speaking…',
}
const PHASE_HINT: Record<VoicePhase, string> = {
  off: '',
  listening: 'Speak now — I’ll send it when you pause.',
  thinking: 'One moment…',
  speaking: 'Tap the orb to interrupt.',
}

interface Props {
  disabled: boolean
  files: File[]
  showContinue: boolean
  continueBusy: boolean
  voice: ComposerVoice
  onSend: (text: string) => void
  onAttach: (files: File[]) => void
  onRemoveFile: (name: string) => void
  onContinue: () => void
  onBeforeListen: () => void
  /** Optional one-line notice under the box (e.g. the AI privacy note). */
  note?: string
}

export function Composer(props: Props) {
  const { disabled, files, showContinue, continueBusy, voice, onSend, onAttach, onRemoveFile, onContinue, onBeforeListen } = props
  const [text, setText] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const send = () => {
    if (!text.trim()) return
    onSend(text)
    setText('')
  }

  return (
    <div className="ca-composer">
      {showContinue && (
        <div className="ca-continue">
          <button type="button" className="ca-primary" onClick={onContinue} disabled={continueBusy || disabled}>
            {continueBusy ? 'Reading your documents…' : `Continue with ${files.length} document${files.length === 1 ? '' : 's'}`}
          </button>
        </div>
      )}
      {files.length > 0 && (
        <div className="ca-tray" aria-label="Attached documents">
          {files.map((f) => (
            <span key={f.name} className="ca-file">
              <span>📄 {f.name}</span>
              <button type="button" className="ca-x" aria-label={`Remove ${f.name}`} onClick={() => onRemoveFile(f.name)} disabled={disabled}>
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      <form
        className="ca-bar"
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
      >
        <input
          ref={fileRef}
          type="file"
          hidden
          multiple
          accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
          data-testid="ca-file-input"
          onChange={(e) => {
            const picked = Array.from(e.target.files ?? [])
            if (picked.length) onAttach(picked)
            e.target.value = ''
          }}
        />
        <button type="button" className="ca-icon" aria-label="Attach documents" title="Attach PDF, JPG or PNG" onClick={() => fileRef.current?.click()} disabled={disabled}>
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M21.4 11.1l-8.5 8.5a5 5 0 01-7.1-7.1l8.5-8.5a3.3 3.3 0 014.7 4.7l-8.5 8.5a1.7 1.7 0 01-2.4-2.4l7.8-7.8" />
          </svg>
        </button>
        {voice.active ? (
          <div className="ca-voice" data-phase={voice.phase} role="status" aria-live="polite">
            <button
              type="button"
              className="ca-orb"
              aria-label={voice.phase === 'speaking' ? 'Stop talking and listen' : PHASE_LABEL[voice.phase]}
              onClick={voice.onInterrupt}
            >
              <div className="ca-orb-core" ref={voice.orbRef}>
                <span className="ca-ring r1" />
                <span className="ca-ring r2" />
                <span className="ca-ring r3" />
                <span className="ca-eq" aria-hidden="true">
                  <i /><i /><i /><i /><i />
                </span>
              </div>
            </button>
            <div className="ca-voice-text">
              <b>{PHASE_LABEL[voice.phase]}</b>
              <span>{voice.transcript || PHASE_HINT[voice.phase]}</span>
            </div>
            <button type="button" className="ca-voice-end" onClick={voice.onStop}>
              <span aria-hidden="true">■</span> End
            </button>
          </div>
        ) : (
          <>
            <label htmlFor="ca-input" className="ca-sr">Message</label>
            <textarea
              id="ca-input"
              rows={1}
              value={text}
              maxLength={500}
              placeholder="Type a message, or tap the mic to talk"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  send()
                }
              }}
              disabled={disabled}
            />
            <button
              type="button"
              className="ca-icon ca-mic"
              aria-label="Start voice conversation"
              title={voice.supported ? 'Talk with the assistant — hands-free' : 'Voice isn’t supported in this browser'}
              disabled={disabled || !voice.supported}
              onClick={() => {
                onBeforeListen()
                voice.onStart()
              }}
            >
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <rect x="9" y="2" width="6" height="12" rx="3" />
                <path d="M5 10a7 7 0 0014 0M12 17v5" />
              </svg>
            </button>
            <button type="submit" className="ca-icon send" aria-label="Send" disabled={disabled || !text.trim()}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" />
              </svg>
            </button>
          </>
        )}
      </form>
      {voice.error && <p className="ca-err" role="alert">{voice.error}</p>}
      {!voice.supported && <p className="ca-hint">Voice isn’t available in this browser (use Chrome or Edge) — typing works everywhere.</p>}
      {props.note && <p className="ca-hint ca-note">{props.note}</p>}
    </div>
  )
}
