/**
 * Kavach AI brand: an original shield mark (navy shield, cyan check, small AI
 * sparkle) and the wordmark. Pure SVG — crisp at any size, no assets.
 * A Paytm Build for India Hackathon prototype; not an official Paytm product.
 */

import { useId } from 'react'

export function KavachMark({ size = 36, title }: { size?: number; title?: string }) {
  const id = useId().replace(/:/g, '')
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      className="kv-mark"
    >
      <defs>
        <linearGradient id={`kv-shield-${id}`} x1="8" y1="3" x2="32" y2="37" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#0A3D8F" />
          <stop offset="1" stopColor="#002970" />
        </linearGradient>
      </defs>
      {/* shield */}
      <path
        d="M20 3.2 33.5 8v10.6c0 8.4-5.6 15.1-13.5 18.2C12.1 33.7 6.5 27 6.5 18.6V8L20 3.2Z"
        fill={`url(#kv-shield-${id})`}
      />
      {/* inner rim */}
      <path
        d="M20 6.6 30.4 10.3v8.3c0 6.6-4.3 12-10.4 14.7-6.1-2.7-10.4-8.1-10.4-14.7v-8.3L20 6.6Z"
        fill="none"
        stroke="#00BAF2"
        strokeOpacity=".35"
        strokeWidth="1"
      />
      {/* check */}
      <path d="m13.6 19.6 4.4 4.4 8.6-9" fill="none" stroke="#00BAF2" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      {/* AI sparkle */}
      <path d="M31.6 1.5l.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9.9-2.3Z" fill="#00BAF2" />
    </svg>
  )
}

export function KavachWordmark({ tagline }: { tagline?: string }) {
  return (
    <span className="kv-wordmark">
      <span className="kv-name">
        Kavach<span className="kv-ai">AI</span>
      </span>
      {tagline && <span className="kv-tagline">{tagline}</span>}
    </span>
  )
}

export const KAVACH_TAGLINE = 'Your AI Insurance Companion'
export const HACKATHON_LABEL = 'Paytm Build for India Hackathon · prototype'
