/**
 * Browser speech for Kavach — feature-detected, never assumed.
 *
 * - Recognition: SpeechRecognition / webkitSpeechRecognition with hi-IN or
 *   en-IN. The transcript is handed back for the member to review and edit;
 *   nothing is ever auto-sent. Audio is processed by the browser; this app
 *   never receives or stores raw audio.
 * - Synthesis: optional read-aloud via speechSynthesis with a voice that
 *   matches the language, if the device has one. Off by default.
 *
 * Recording stops on unmount (navigation) and any read-aloud is cancelled
 * before the microphone starts, so the assistant never hears itself.
 */

import { useCallback, useEffect, useRef, useState } from 'react'

export type SpeechLang = 'hi-IN' | 'en-IN'
export type ListenState = 'idle' | 'listening' | 'error'

interface RecognitionResultLike {
  isFinal: boolean
  0: { transcript: string }
}
interface RecognitionEventLike {
  resultIndex: number
  results: ArrayLike<RecognitionResultLike>
}
interface RecognitionLike {
  lang: string
  interimResults: boolean
  continuous: boolean
  maxAlternatives: number
  start: () => void
  stop: () => void
  abort: () => void
  onresult: ((e: RecognitionEventLike) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
}
type RecognitionCtor = new () => RecognitionLike

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

const ERROR_TEXT: Record<string, string> = {
  'not-allowed': 'Microphone permission was denied. You can allow it in the browser’s site settings, or type instead.',
  'service-not-allowed': 'Speech recognition is blocked in this browser. Please type instead.',
  'no-speech': 'I didn’t hear anything. Tap the mic and try again.',
  'audio-capture': 'No microphone was found. Please type instead.',
  network: 'Speech recognition needs a network connection in this browser. Please type instead.',
  aborted: '',
}

export function useSpeechInput(onTranscript: (text: string, isFinal: boolean) => void) {
  const Ctor = recognitionCtor()
  const supported = Ctor !== null
  const [state, setState] = useState<ListenState>('idle')
  const [error, setError] = useState<string | null>(null)
  const recRef = useRef<RecognitionLike | null>(null)
  const callbackRef = useRef(onTranscript)
  callbackRef.current = onTranscript

  const stop = useCallback(() => {
    recRef.current?.stop()
  }, [])

  const start = useCallback(
    (lang: SpeechLang) => {
      if (!Ctor) return
      if (typeof window !== 'undefined' && window.speechSynthesis) window.speechSynthesis.cancel()
      recRef.current?.abort()
      const rec = new Ctor()
      rec.lang = lang
      rec.interimResults = true
      rec.continuous = false
      rec.maxAlternatives = 1
      let finalText = ''
      rec.onresult = (e) => {
        let interim = ''
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i]
          if (r.isFinal) finalText += r[0].transcript
          else interim += r[0].transcript
        }
        callbackRef.current((finalText + interim).trim(), interim === '')
      }
      rec.onerror = (e) => {
        const msg = ERROR_TEXT[e.error] ?? 'Speech recognition stopped unexpectedly. Please type instead.'
        if (msg) {
          setError(msg)
          setState('error')
        }
      }
      rec.onend = () => {
        recRef.current = null
        setState((s) => (s === 'error' ? 'error' : 'idle'))
      }
      setError(null)
      recRef.current = rec
      try {
        rec.start()
        setState('listening')
      } catch {
        setError('Could not start the microphone. Please type instead.')
        setState('error')
      }
    },
    [Ctor]
  )

  // Stop recording when the component unmounts (e.g. navigation away).
  useEffect(() => () => recRef.current?.abort(), [])

  return { supported, state, error, start, stop, clearError: () => setError(null) }
}

export function useSpeechOutput() {
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window
  const [speaking, setSpeaking] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const cancel = useCallback(() => {
    if (supported) window.speechSynthesis.cancel()
    setSpeaking(false)
  }, [supported])

  const speak = useCallback(
    (text: string, lang: SpeechLang) => {
      if (!supported) return
      const synth = window.speechSynthesis
      synth.cancel()
      const voices = synth.getVoices()
      const prefix = lang.slice(0, 2)
      const voice =
        voices.find((v) => v.lang === lang) ?? voices.find((v) => v.lang.toLowerCase().startsWith(prefix))
      if (!voice && voices.length > 0) {
        setNotice(
          prefix === 'hi'
            ? 'No Hindi voice is installed on this device, so read-aloud is unavailable for Hindi.'
            : 'No matching voice is installed on this device.'
        )
        return
      }
      setNotice(null)
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = lang
      if (voice) utterance.voice = voice
      utterance.onend = () => setSpeaking(false)
      utterance.onerror = () => setSpeaking(false)
      setSpeaking(true)
      synth.speak(utterance)
    },
    [supported]
  )

  useEffect(() => () => {
    if (supported) window.speechSynthesis.cancel()
  }, [supported])

  return { supported, speaking, notice, speak, cancel }
}
