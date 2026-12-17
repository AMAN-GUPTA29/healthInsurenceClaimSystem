import type { PolicyFact } from '../../types/kavach'

/** Verified policy facts, shown apart from generated prose, each with the
 *  exact policy field it was read from. */
export function FactsCard({ facts, title = 'Verified from your policy' }: { facts: PolicyFact[]; title?: string }) {
  if (facts.length === 0) return null
  return (
    <section className="kv-facts" aria-label={title}>
      <h3>{title}</h3>
      <dl>
        {facts.map((f) => (
          <div key={`${f.source}-${f.label}`}>
            <dt>{f.label}</dt>
            <dd>
              {f.value}
              <span className="kv-source">{f.source}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
