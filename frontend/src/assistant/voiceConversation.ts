/**
 * Hands-free voice conversation for the assistant.
 *
 *   tap mic → listening → member pauses → utterance auto-sent → thinking
 *          → assistant reply spoken → listening again → …   (tap End, or say "stop")
 *
 * - The mic is never open while the assistant speaks, so it can't hear itself.
 * - Every new assistant message (and its card, described in words by the page)
 *   is spoken once. While the app is busy (AI reply, reading documents,
 *   submitting) the mic stays closed and it waits.
 * - About 8–10 s of silence ends the conversation (the browser's "no-speech").
 * - Browser speech APIs only: audio never reaches this app's backend.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { forSpeech, speakChunks, type VoiceLang } from './speech'

export type VoicePhase = 'off' | 'listening' | 'thinking' | 'speaking'

interface RecognitionLike {
  lang: string
  interimResults: boolean
  continuous: boolean
  start: () => void
  stop: () => void
  abort: () => void
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
}
type RecognitionCtor = new () => RecognitionLike

function getRecognition(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

const ERRORS: Record<string, string> = {
  'not-allowed': 'Microphone permission was denied. Allow it in your browser settings, or type instead.',
  'service-not-allowed': 'Voice is blocked in this browser. Please type instead.',
  'audio-capture': 'No microphone was found. Please type instead.',
  network: 'Voice needs an internet connection in this browser.',
}

export interface SpokenMessage {
  id: string
  role: 'assistant' | 'user'
}

export { forSpeech } from './speech'

interface Options<M extends SpokenMessage> {
  lang: VoiceLang
  messages: M[]
  busy: boolean
  /** How to say a message out loud (the page adds words for cards). */
  describe: (message: M) => string
  /** Called with each finished utterance. */
  onUtterance: (text: string) => void
  /** Speaking rate (1 = normal). Urgent mode talks a little faster. */
  rate?: number
}

export function useVoiceConversation<M extends SpokenMessage>({ lang, messages, busy, describe, onUtterance, rate = 1 }: Options<M>) {
  const Ctor = getRecognition()
  const synthOk = typeof window !== 'undefined' && 'speechSynthesis' in window
  const [phase, setPhaseState] = useState<VoicePhase>('off')
  const [transcript, setTranscript] = useState('')
  const [error, setError] = useState<string | null>(null)

  const phaseRef = useRef<VoicePhase>('off')
  const setPhase = (p: VoicePhase) => {
    phaseRef.current = p
    setPhaseState(p)
  }
  const recRef = useRef<RecognitionLike | null>(null)
  const stopSpeechRef = useRef<() => void>(() => undefined) // stops the current reply
  const sessionRef = useRef(0) // invalidates callbacks of an aborted listen/speak
  const spokenUpTo = useRef(0)
  const latest = useRef({ lang, describe, onUtterance, messages, rate, busy })
  latest.current = { lang, describe, onUtterance, messages, rate, busy }

  // ── live microphone level → CSS variable on the orb ─────────────────────
  const orbRef = useRef<HTMLDivElement | null>(null)
  const meter = useRef<{ stream?: MediaStream; ctx?: AudioContext; raf?: number }>({})

  const startMeter = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined') return
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const ctx = new AudioContext()
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 512
      ctx.createMediaStreamSource(stream).connect(analyser)
      const buf = new Uint8Array(analyser.fftSize)
      let smooth = 0
      const tick = () => {
        analyser.getByteTimeDomainData(buf)
        let sum = 0
        for (const v of buf) sum += ((v - 128) / 128) ** 2
        const rms = Math.min(1, Math.sqrt(sum / buf.length) * 4)
        smooth = smooth * 0.7 + rms * 0.3
        orbRef.current?.style.setProperty('--lvl', phaseRef.current === 'listening' ? smooth.toFixed(3) : '0')
        meter.current.raf = requestAnimationFrame(tick)
      }
      meter.current = { stream, ctx, raf: requestAnimationFrame(tick) }
    } catch {
      /* no level meter — the CSS animation still runs */
    }
  }, [])

  const stopMeter = useCallback(() => {
    const m = meter.current
    if (m.raf) cancelAnimationFrame(m.raf)
    m.stream?.getTracks().forEach((t) => t.stop())
    void m.ctx?.close().catch(() => undefined)
    meter.current = {}
    orbRef.current?.style.setProperty('--lvl', '0')
  }, [])

  // ── listen / speak ──────────────────────────────────────────────────────
  const closeMic = useCallback(() => {
    sessionRef.current++
    const rec = recRef.current
    recRef.current = null
    rec?.abort()
  }, [])

  const stop = useCallback(() => {
    closeMic()
    stopSpeechRef.current()
    if (synthOk) window.speechSynthesis?.cancel()
    stopMeter()
    setTranscript('')
    setPhase('off')
  }, [closeMic, stopMeter, synthOk])

  const listen = useCallback(() => {
    if (!Ctor || phaseRef.current === 'off') return
    closeMic()
    const session = sessionRef.current
    const rec = new Ctor()
    rec.lang = latest.current.lang
    rec.interimResults = true
    rec.continuous = false
    let finalText = ''
    let interim = ''
    let failure = ''
    rec.onresult = (e) => {
      if (session !== sessionRef.current) return
      interim = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]
        if (r.isFinal) finalText += r[0].transcript
        else interim += r[0].transcript
      }
      setTranscript((finalText + interim).trim())
    }
    rec.onerror = (e) => {
      failure = e.error
    }
    rec.onend = () => {
      if (session !== sessionRef.current) return
      recRef.current = null
      const heard = (finalText || interim).trim()
      setTranscript('')
      if (heard) {
        setPhase('thinking')
        latest.current.onUtterance(heard)
        return
      }
      if (failure === '') return listen() // ended without a result (browser quirk) — keep listening
      if (failure === 'aborted') return
      // Silence ends the conversation rather than leaving the mic open.
      setError(
        failure === 'no-speech'
          ? 'Voice mode ended after a quiet moment — tap the mic to talk again.'
          : ERRORS[failure] ?? 'Voice stopped. Tap the mic to try again, or type instead.'
      )
      stop()
    }
    recRef.current = rec
    setPhase('listening')
    try {
      rec.start()
    } catch {
      setError('Could not start the microphone. Please type instead.')
      stop()
    }
  }, [Ctor, closeMic, stop])

  const speak = useCallback(
    (text: string) => {
      closeMic()
      stopSpeechRef.current()
      const session = sessionRef.current
      if (!synthOk || !forSpeech(text)) {
        setPhase('thinking')
        setTimeout(() => session === sessionRef.current && listen(), 0)
        return
      }
      setPhase('speaking')
      stopSpeechRef.current = speakChunks(text, {
        lang: latest.current.lang,
        rate: latest.current.rate,
        // While the app is still working (e.g. a claim takes ~1 min to process),
        // keep the mic closed and wait for the result instead of listening.
        onDone: () => {
          if (session !== sessionRef.current) return
          if (latest.current.busy) setPhase('thinking')
          else listen()
        },
      })
    },
    [closeMic, listen, synthOk]
  )

  /** Start the conversation. `intro` is spoken first (e.g. the claim read-back). */
  const start = useCallback(
    (intro?: string) => {
      if (!Ctor) return
      setError(null)
      spokenUpTo.current = latest.current.messages.length
      setPhase('thinking')
      void startMeter()
      if (intro) speak(intro)
      else listen()
    },
    [Ctor, listen, speak, startMeter]
  )

  /** Tap the orb while it talks: stop talking and listen. */
  const interrupt = useCallback(() => {
    if (phaseRef.current !== 'speaking') return
    stopSpeechRef.current()
    listen()
  }, [listen, synthOk])

  // React to the chat: speak every new assistant message — also while the app
  // is busy ("Submitting your claim…"), and the result when it comes back.
  useEffect(() => {
    if (phaseRef.current === 'off') return
    if (messages.length < spokenUpTo.current) spokenUpTo.current = 0 // chat was reset (new claim)
    const fresh = messages.slice(spokenUpTo.current).filter((m) => m.role === 'assistant')
    spokenUpTo.current = messages.length
    if (fresh.length) {
      speak(fresh.map((m) => latest.current.describe(m)).join(' '))
      return
    }
    if (busy) {
      if (phaseRef.current === 'listening') closeMic()
      if (phaseRef.current !== 'speaking') setPhase('thinking')
      return
    }
    if (phaseRef.current === 'thinking') listen()
  }, [messages, busy, closeMic, listen, speak, synthOk])

  useEffect(
    () => () => {
      sessionRef.current++
      recRef.current?.abort()
      stopSpeechRef.current()
      if (synthOk) window.speechSynthesis?.cancel()
      stopMeter()
    },
    [stopMeter, synthOk]
  )

  return {
    supported: Ctor !== null,
    active: phase !== 'off',
    phase,
    transcript,
    error,
    orbRef,
    start,
    stop,
    interrupt,
  }
}

const SUBMIT_WORDS = new Set(['yes', 'yeah', 'yep', 'haan', 'han', 'ha', 'ji', 'ok', 'okay', 'submit', 'sure'])
const FILLER = new Set(['please', 'file', 'send', 'it', 'the', 'claim', 'karo', 'kar', 'do', 'kardo', 'go', 'ahead', 'and', 'now'])

/** "yes", "yes submit", "haan submit karo", "okay file it" — and nothing that also says no. */
export function isVoiceSubmit(text: string): boolean {
  const words = text.toLowerCase().replace(/[^a-z\u0900-\u097f\s]/g, ' ').split(/\s+/).filter(Boolean)
    .map((w) => ({ 'हाँ': 'haan', 'हां': 'haan', 'जी': 'ji', 'सबमिट': 'submit', 'करो': 'karo', 'कर': 'kar', 'दो': 'do' } as Record<string, string>)[w] ?? w)
  if (!words.length || words.length > 6) return false
  return words.some((w) => SUBMIT_WORDS.has(w)) && words.every((w) => SUBMIT_WORDS.has(w) || FILLER.has(w))
}

/** "stop", "stop listening", "bas", "band karo", "bye" — ends voice mode. */
export function isVoiceStop(text: string): boolean {
  return /^\s*(stop( listening| talking)?|bas( karo)?|band karo|ruko|that'?s all|bye|goodbye|बस|बंद करो)\s*[.!]?\s*$/i.test(text)
}
