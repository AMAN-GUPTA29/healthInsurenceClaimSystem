/**
 * Message composer: editable text, attach, push-to-talk, stop, send.
 * Speech only ever fills the text box — the member reviews and sends.
 */

import { useRef } from 'react'
import { useSpeechInput, type SpeechLang } from '../../hooks/useSpeech'

interface Props {
  value: string
  onChange: (v: string) => void
  onSend: () => void
  onAttach: (files: File[]) => void
  onStopAudio: () => void
  speaking: boolean
  disabled: boolean
  busy: boolean
  speechLang: SpeechLang
  uploads: string[]
  note: string | null
}

const ACCEPT = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png'

export function Composer({ value, onChange, onSend, onAttach, onStopAudio, speaking, disabled, busy, speechLang, uploads, note }: Props) {
  const fileRef = useRef<HTMLInputElement>(null)
  const textRef = useRef<HTMLTextAreaElement>(null)
  const baseRef = useRef('')
  const speech = useSpeechInput((transcript) => {
    const base = baseRef.current
    onChange(base ? `${base} ${transcript}` : transcript)
  })
  const listening = speech.state === 'listening'

  const toggleMic = () => {
    if (listening) {
      speech.stop()
      textRef.current?.focus()
      return
    }
    onStopAudio()
    baseRef.current = value.trim()
    speech.start(speechLang)
  }

  const stopAll = () => {
    if (listening) speech.stop()
    onStopAudio()
  }

  return (
    <div className="kv-composer-wrap">
      {uploads.length > 0 && (
        <div className="kv-inline-files" role="status" aria-live="polite">
          {uploads.map((name) => (
            <span key={name} className="kv-file-chip">
              <span>Checking {name}…</span>
            </span>
          ))}
        </div>
      )}
      <form
        className="kv-composer"
        onSubmit={(e) => {
          e.preventDefault()
          if (listening) speech.stop()
          onSend()
        }}
      >
        <input
          ref={fileRef}
          type="file"
          accept={ACCEPT}
          multiple
          hidden
          data-testid="kavach-file-input"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? [])
            if (files.length) onAttach(files)
            e.target.value = ''
          }}
        />
        <button
          type="button"
          className="kv-iconbtn"
          aria-label="Attach a bill or prescription"
          title="Attach a bill or prescription (PDF, JPG, PNG)"
          onClick={() => fileRef.current?.click()}
          disabled={disabled || busy}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M21.4 11.1l-8.5 8.5a5 5 0 01-7.1-7.1l8.5-8.5a3.3 3.3 0 014.7 4.7l-8.5 8.5a1.7 1.7 0 01-2.4-2.4l7.8-7.8" />
          </svg>
        </button>
        <label htmlFor="kv-input" className="kv-sr">
          Message
        </label>
        <textarea
          id="kv-input"
          ref={textRef}
          className="kv-textarea"
          rows={1}
          value={value}
          placeholder={listening ? 'Listening… speak now' : 'Type or tap the mic…'}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              if (!busy && value.trim()) onSend()
            }
          }}
          disabled={disabled}
          maxLength={1000}
        />
        <button
          type="button"
          className="kv-iconbtn"
          aria-label={listening ? 'Stop listening' : 'Speak your message'}
          aria-pressed={listening}
          title={speech.supported ? 'Push to talk — your words appear in the box to review before sending' : 'Voice input isn’t supported in this browser — please type'}
          onClick={toggleMic}
          disabled={disabled || !speech.supported}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <rect x="9" y="2" width="6" height="12" rx="3" />
            <path d="M5 10a7 7 0 0014 0M12 17v5" />
          </svg>
        </button>
        {(listening || speaking) && (
          <button type="button" className="kv-iconbtn" aria-label="Stop" title="Stop" onClick={stopAll}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <rect x="5" y="5" width="14" height="14" rx="2" />
            </svg>
          </button>
        )}
        <button type="submit" className="kv-iconbtn kv-send" aria-label="Send message" disabled={disabled || busy || !value.trim()}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" />
          </svg>
        </button>
      </form>
      {speech.error && (
        <p className="kv-inline-error" role="alert">
          {speech.error}
        </p>
      )}
      {!speech.supported && <p className="kv-composer-note">Voice input isn’t available in this browser — typing works everywhere.</p>}
      {note && <p className="kv-composer-note">{note}</p>}
    </div>
  )
}
