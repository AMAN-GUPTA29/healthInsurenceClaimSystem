/**
 * Read-aloud for the assistant (browser speechSynthesis, feature-detected).
 * The hands-free voice conversation lives in voiceConversation.ts.
 */

import { useCallback, useEffect, useRef } from 'react'

export type VoiceLang = 'en-IN' | 'hi-IN'

/** Text → something that sounds right when spoken. */
export function forSpeech(text: string): string {
  return text
    .replace(/\s*\n+\s*•?\s*/g, '. ') // bullet lines → separate sentences
    .replace(/•\s*/g, '')
    .replace(/([.!?।])\s*\.\s/g, '$1 ')
    .replace(/₹\s?(\d+(?:,\d+)*(?:\.\d+)?)/g, '$1 rupees')
    .replace(/(\d)\.00\b/g, '$1') // "1350.00" → "1350"
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/[“”"]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Split into sentences — at . ! ? । followed by a space, so "13.50" stays whole. */
export function sentences(text: string): string[] {
  return text.split(/(?<=[.!?।])\s+/).map((s) => s.trim()).filter(Boolean)
}

/**
 * Speak long text reliably. Chrome's speech engine stalls after ~15 s of
 * queued speech (the rest is dropped and `end` never fires), so:
 *  - one sentence at a time, the next starting when the previous ends;
 *  - a pause/resume keep-alive every 10 s;
 *  - a watchdog per sentence, so a lost `end` event can never get it stuck.
 * Returns a function that stops speaking.
 */
export function speakChunks(
  text: string,
  { lang, rate = 1, onDone }: { lang: VoiceLang; rate?: number; onDone?: () => void }
): () => void {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined
  const parts = sentences(forSpeech(text))
  let stopped = false
  let watchdog: ReturnType<typeof setTimeout> | undefined
  if (!synth || !parts.length) {
    onDone?.()
    return () => undefined
  }
  const keepAlive = setInterval(() => {
    if (synth.speaking && !synth.paused) {
      synth.pause()
      synth.resume()
    }
  }, 10000)
  const voices = synth.getVoices?.() ?? []
  const voice = voices.find((v) => v.lang === lang) ?? voices.find((v) => v.lang.startsWith(lang.slice(0, 2)))
  const finishAll = () => {
    clearInterval(keepAlive)
    clearTimeout(watchdog)
  }
  const sayPart = (i: number) => {
    if (stopped) return
    if (i >= parts.length) {
      finishAll()
      onDone?.()
      return
    }
    const u = new SpeechSynthesisUtterance(parts[i])
    u.lang = lang
    u.rate = rate
    if (voice) u.voice = voice
    let ended = false
    const next = () => {
      if (ended) return
      ended = true
      clearTimeout(watchdog)
      sayPart(i + 1)
    }
    u.onend = next
    u.onerror = next
    watchdog = setTimeout(next, (4000 + parts[i].length * 110) / Math.max(rate, 0.5))
    synth.speak(u)
  }
  synth.cancel()
  sayPart(0)
  return () => {
    stopped = true
    finishAll()
    synth.cancel()
  }
}

export function useReadAloud() {
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window
  const stopRef = useRef<() => void>(() => undefined)
  const speak = useCallback(
    (text: string, lang: VoiceLang) => {
      if (!supported) return
      stopRef.current()
      stopRef.current = speakChunks(text, { lang })
    },
    [supported]
  )
  const cancel = useCallback(() => {
    stopRef.current()
    if (supported) window.speechSynthesis?.cancel()
  }, [supported])
  useEffect(() => cancel, [cancel])
  return { supported, speak, cancel }
}
