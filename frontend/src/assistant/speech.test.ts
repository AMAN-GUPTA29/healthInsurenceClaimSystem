import { afterEach, describe, expect, it, vi } from 'vitest'
import { speakChunks } from './speech'

class SilentUtterance {
  lang = ''
  rate = 1
  voice: unknown = null
  onend: (() => void) | null = null
  onerror: (() => void) | null = null
  constructor(public text: string) {}
}

describe('speakChunks', () => {
  const w = window as unknown as Record<string, unknown>
  afterEach(() => {
    vi.useRealTimers()
    delete w.speechSynthesis
    delete w.SpeechSynthesisUtterance
  })

  it('never gets stuck when the browser drops a sentence and never fires "end" (Chrome long-speech bug)', () => {
    vi.useFakeTimers()
    const spoken: string[] = []
    w.SpeechSynthesisUtterance = SilentUtterance
    w.speechSynthesis = {
      speak: (u: SilentUtterance) => spoken.push(u.text), // never calls onend
      cancel: vi.fn(), pause: vi.fn(), resume: vi.fn(), getVoices: () => [], speaking: true, paused: false,
    }
    const onDone = vi.fn()
    speakChunks('Your claim is approved. ₹1,350 will be transferred to you.', { lang: 'en-IN', onDone })
    expect(spoken).toEqual(['Your claim is approved.'])
    vi.advanceTimersByTime(10_000)
    expect(spoken).toEqual(['Your claim is approved.', '1,350 rupees will be transferred to you.'])
    vi.advanceTimersByTime(10_000)
    expect(onDone).toHaveBeenCalledTimes(1) // the mic would reopen
  })

  it('keeps long speech alive with pause/resume and stops cleanly', () => {
    vi.useFakeTimers()
    const synth = { speak: vi.fn(), cancel: vi.fn(), pause: vi.fn(), resume: vi.fn(), getVoices: () => [], speaking: true, paused: false }
    w.SpeechSynthesisUtterance = SilentUtterance
    w.speechSynthesis = synth
    const stop = speakChunks(`${'this sentence keeps going '.repeat(8)}end.`, { lang: 'en-IN' })
    vi.advanceTimersByTime(10_000)
    expect(synth.pause).toHaveBeenCalled()
    expect(synth.resume).toHaveBeenCalled()
    stop()
    expect(synth.cancel).toHaveBeenCalledTimes(2) // once at start, once on stop
  })
})
