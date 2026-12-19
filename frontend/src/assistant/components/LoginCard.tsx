import { useState } from 'react'
import { HACKATHON_LABEL, KAVACH_TAGLINE, KavachMark, KavachWordmark } from './Brand'
import { IconArrowRight, IconLock } from './Icons'

interface Props {
  busy: boolean
  error: string | null
  onSubmit: (memberId: string) => void
}

/** First-visit sign-in: just the Member ID. No password — the ID and its policy are saved in this browser. */
export function LoginCard({ busy, error, onSubmit }: Props) {
  const [value, setValue] = useState('')
  return (
    <div className="ca-login">
      <form
        className="ca-login-card"
        onSubmit={(e) => {
          e.preventDefault()
          onSubmit(value)
        }}
      >
        <div className="ca-login-brand">
          <KavachMark size={56} />
          <KavachWordmark tagline={KAVACH_TAGLINE} />
        </div>
        <h1>Insurance claims made simpler.</h1>
        <p>Get personalised assistance with your health insurance claims through voice or chat.</p>
        <div className="ca-field">
          <label htmlFor="ca-member">Member ID</label>
          <input
            id="ca-member"
            autoFocus
            autoComplete="off"
            spellCheck={false}
            placeholder="e.g. EMP001"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            disabled={busy}
            maxLength={20}
          />
        </div>
        {error && <p className="ca-err" role="alert" style={{ marginBottom: 12 }}>{error}</p>}
        <button type="submit" className="ca-primary" disabled={busy || !value.trim()}>
          {busy ? 'Checking…' : 'Continue'}
          {!busy && <IconArrowRight size={18} />}
        </button>
        <p className="ca-privacy"><IconLock size={14} /> Your Member ID and policy are remembered in this browser only.</p>
        <div className="ca-login-foot"><span className="kv-proto">{HACKATHON_LABEL}</span></div>
      </form>
    </div>
  )
}
