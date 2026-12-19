/**
 * Message box with attach, send and the mic. Tapping the mic starts a
 * hands-free voice conversation (see voiceConversation.ts); while it runs, the
 * text box is replaced by the animated voice panel. Attaching still works.
 */

import { useRef, useState, type RefObject } from 'react'
import type { VoicePhase } from '../voiceConversation'
import { MESSAGES, type Lang } from '../i18n'
import { IconFile, IconMic, IconPaperclip, IconSend, IconStop, IconX } from './Icons'

function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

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
  lang?: Lang
}

export function Composer(props: Props) {
  const { disabled, files, showContinue, continueBusy, voice, onSend, onAttach, onRemoveFile, onContinue, onBeforeListen } = props
  const t = MESSAGES[props.lang ?? 'en']
  const phaseLabel = (p: VoicePhase) =>
    p === 'listening' ? t.listening : p === 'speaking' ? t.speaking : p === 'thinking' ? t.thinking : PHASE_LABEL[p]
  const phaseHint = (p: VoicePhase) =>
    p === 'listening' ? t.listeningHint : p === 'speaking' ? t.speakingHint : p === 'thinking' ? t.thinkingHint : PHASE_HINT[p]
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
            {continueBusy ? t.readingDocs : t.continueDocs(files.length)}
          </button>
        </div>
      )}
      {files.length > 0 && (
        <div className="ca-tray" aria-label="Attached documents">
          {files.map((f) => (
            <span key={f.name} className="ca-file">
              <span className="ca-file-ico"><IconFile name={f.name} type={f.type} size={16} /></span>
              <span className="ca-file-meta">
                <span title={f.name}>{f.name}</span>
                <small>{f.type === 'application/pdf' ? 'PDF' : f.type.replace('image/', '').toUpperCase() || 'File'} · {fileSize(f.size)}</small>
              </span>
              <button type="button" className="ca-x" aria-label={`Remove ${f.name}`} onClick={() => onRemoveFile(f.name)} disabled={disabled}>
                <IconX size={15} />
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
          <IconPaperclip size={20} />
        </button>
        {voice.active ? (
          <div className="ca-voice" data-phase={voice.phase} role="status" aria-live="polite">
            <button
              type="button"
              className="ca-orb"
              aria-label={voice.phase === 'speaking' ? 'Stop talking and listen' : phaseLabel(voice.phase)}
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
              <b>{phaseLabel(voice.phase)}</b>
              <span>{voice.transcript || phaseHint(voice.phase)}</span>
            </div>
            <button type="button" className="ca-voice-end" onClick={voice.onStop}>
              <IconStop size={14} /> {t.end}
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
              placeholder={t.placeholder}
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
              <IconMic size={20} />
            </button>
            <button type="submit" className="ca-icon send" aria-label="Send" disabled={disabled || !text.trim()}>
              <IconSend size={19} />
            </button>
          </>
        )}
      </form>
      {voice.error && <p className="ca-err" role="alert">{voice.error}</p>}
      {!voice.supported && <p className="ca-hint">Voice isn’t available in this browser (use Chrome or Edge) — typing works everywhere.</p>}
      {props.note && <p className="ca-note-line">{props.note}</p>}
    </div>
  )
}
