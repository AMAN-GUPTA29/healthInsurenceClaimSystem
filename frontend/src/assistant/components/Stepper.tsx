import type { Step } from '../useClaimAssistant'

const STEPS: Array<{ label: string; covers: Step[] }> = [
  { label: 'Category', covers: ['category'] },
  { label: 'Date & amount', covers: ['details', 'need_info'] },
  { label: 'Documents', covers: ['documents', 'reading'] },
  { label: 'Review', covers: ['review', 'submitting'] },
  { label: 'Result', covers: ['result'] },
]

export function Stepper({ step }: { step: Step }) {
  const current = STEPS.findIndex((s) => s.covers.includes(step))
  return (
    <ol className="ca-steps" aria-label="Claim progress" style={{ listStyle: 'none', margin: 0 }}>
      {STEPS.map((s, i) => (
        <li
          key={s.label}
          className={`ca-step ${i === current ? 'active' : ''} ${i < current ? 'done' : ''}`}
          aria-current={i === current ? 'step' : undefined}
        >
          <i>{i < current ? '✓' : i + 1}</i>
          {s.label}
        </li>
      ))}
    </ol>
  )
}
