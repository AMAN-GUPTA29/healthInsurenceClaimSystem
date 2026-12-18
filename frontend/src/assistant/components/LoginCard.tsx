import { useState } from 'react'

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
        <div className="ca-logo" aria-hidden="true">🛡️</div>
        <h1>Claims Assistant</h1>
        <p>File an OPD claim by chatting or speaking. Start with your Member ID.</p>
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
        </button>
        <p className="ca-note">Your Member ID and policy are remembered in this browser only.</p>
      </form>
    </div>
  )
}
