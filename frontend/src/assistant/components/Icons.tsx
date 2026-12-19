/**
 * Lightweight inline SVG icons for Kavach AI (24px grid, 1.8 stroke, round caps).
 * No icon library dependency. Decorative by default (aria-hidden).
 */

import type { ReactNode, SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement> & { size?: number }

function Svg({ size = 20, children, ...rest }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  )
}

export const IconPaperclip = (p: IconProps) => (
  <Svg {...p}><path d="M21.4 11.1l-8.5 8.5a5 5 0 01-7.1-7.1l8.5-8.5a3.3 3.3 0 014.7 4.7l-8.5 8.5a1.7 1.7 0 01-2.4-2.4l7.8-7.8" /></Svg>
)
export const IconMic = (p: IconProps) => (
  <Svg {...p}><rect x="9" y="2.5" width="6" height="12" rx="3" /><path d="M5 10.5a7 7 0 0014 0M12 17.5v4" /></Svg>
)
export const IconSend = (p: IconProps) => (
  <Svg {...p}><path d="M5 12h13M13 6l6 6-6 6" /></Svg>
)
export const IconSpeaker = (p: IconProps) => (
  <Svg {...p}><path d="M11 5 6 9H3v6h3l5 4V5Z" /><path d="M15.5 8.5a5 5 0 010 7M18.5 5.5a9 9 0 010 13" /></Svg>
)
export const IconPlus = (p: IconProps) => (
  <Svg {...p}><path d="M12 5v14M5 12h14" /></Svg>
)
export const IconLogout = (p: IconProps) => (
  <Svg {...p}><path d="M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3M10 16l-4-4 4-4M6 12h10" /></Svg>
)
export const IconGrid = (p: IconProps) => (
  <Svg {...p}><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" /></Svg>
)
export const IconGlobe = (p: IconProps) => (
  <Svg {...p}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18" /></Svg>
)
export const IconSparkle = (p: IconProps) => (
  <Svg {...p}><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z" /><path d="M19 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8Z" /></Svg>
)
export const IconCompass = (p: IconProps) => (
  <Svg {...p}><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z" /></Svg>
)
export const IconX = (p: IconProps) => (
  <Svg {...p}><path d="M6 6l12 12M18 6 6 18" /></Svg>
)
export const IconCheck = (p: IconProps) => (
  <Svg {...p}><path d="m5 12.5 4.5 4.5L19 7.5" /></Svg>
)
export const IconAlert = (p: IconProps) => (
  <Svg {...p}><path d="M12 3.5 2.5 20h19L12 3.5Z" /><path d="M12 10v4.5M12 17.5h.01" /></Svg>
)
export const IconPhone = (p: IconProps) => (
  <Svg {...p}><path d="M5 3.5h3.5l1.8 4.5-2.3 1.4a11 11 0 005.6 5.6l1.4-2.3 4.5 1.8V18a2 2 0 01-2 2A16 16 0 013 5.5a2 2 0 012-2Z" /></Svg>
)
export const IconStop = (p: IconProps) => (
  <Svg {...p}><rect x="6.5" y="6.5" width="11" height="11" rx="2.5" fill="currentColor" stroke="none" /></Svg>
)
export const IconArrowRight = (p: IconProps) => (
  <Svg {...p}><path d="M5 12h14M13 6l6 6-6 6" /></Svg>
)
export const IconWallet = (p: IconProps) => (
  <Svg {...p}><path d="M4 7.5A2.5 2.5 0 016.5 5H18v3" /><rect x="4" y="7.5" width="16.5" height="11.5" rx="2.5" /><path d="M16 13.25h2.5" /></Svg>
)
export const IconLock = (p: IconProps) => (
  <Svg {...p}><rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8 10.5V7.5a4 4 0 018 0v3" /></Svg>
)

/** Document type icon: PDF or image, from the file name / MIME type. */
export function IconFile({ name, type, size = 18 }: { name: string; type?: string; size?: number }) {
  const isImage = (type ?? '').startsWith('image/') || /\.(png|jpe?g)$/i.test(name)
  return isImage ? (
    <Svg size={size}><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="m20.5 16-5-5-8 8.5" /></Svg>
  ) : (
    <Svg size={size}><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5Z" /><path d="M14 3v5h5" /><path d="M9 14h6M9 17h4" /></Svg>
  )
}

/** One consistent outline icon per claim category. */
export function CategoryIcon({ value, size = 22 }: { value: string; size?: number }) {
  switch (value) {
    case 'CONSULTATION': // stethoscope
      return (
        <Svg size={size}>
          <path d="M6 3.5v5a4 4 0 008 0v-5" /><path d="M10 12.5v2.5a5 5 0 0010 0v-1.5" /><circle cx="20" cy="11.5" r="2" />
        </Svg>
      )
    case 'DIAGNOSTIC': // flask
      return (
        <Svg size={size}>
          <path d="M9.5 3.5h5M10.5 3.5v5.2L5 18.5a1.5 1.5 0 001.3 2h11.4a1.5 1.5 0 001.3-2l-5.5-9.8V3.5" /><path d="M7.5 14.5h9" />
        </Svg>
      )
    case 'PHARMACY': // capsule
      return (
        <Svg size={size}>
          <rect x="2.8" y="8.2" width="18.4" height="7.6" rx="3.8" transform="rotate(-45 12 12)" /><path d="m8.6 8.6 6.8 6.8" />
        </Svg>
      )
    case 'DENTAL': // tooth
      return (
        <Svg size={size}>
          <path d="M7.5 3.5c-2.5 0-4 2-4 4.5 0 3 1.5 4.5 2 7 .5 2.5 1 5.5 2.5 5.5s1.5-3.5 2.5-5.5c.5-1 1-1 1.5-1s1 0 1.5 1c1 2 1 5.5 2.5 5.5s2-3 2.5-5.5c.5-2.5 2-4 2-7 0-2.5-1.5-4.5-4-4.5-2 0-3 1-4.5 1s-2.5-1-4.5-1Z" />
        </Svg>
      )
    case 'VISION': // eye
      return (
        <Svg size={size}>
          <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="3" />
        </Svg>
      )
    case 'ALTERNATIVE_MEDICINE': // leaf
      return (
        <Svg size={size}>
          <path d="M5 19c0-8 5-14 15-14 0 10-6 15-14 15" /><path d="M5 19c3-4 6-6.5 10-8.5" />
        </Svg>
      )
    default:
      return <IconSparkle size={size} />
  }
}
