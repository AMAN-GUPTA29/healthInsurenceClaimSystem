import type { AttachmentStatus, KavachLanguage } from '../../types/kavach'

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})

/** Display-only formatting of a decimal string (never used for arithmetic). */
export function formatInr(amount: string | null | undefined): string {
  if (amount === null || amount === undefined || amount === '') return '—'
  const n = Number(amount)
  return Number.isFinite(n) ? inr.format(n) : amount
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) return iso
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

export const STATUS_LABEL: Record<AttachmentStatus, { text: string; tone: 'ok' | 'warn' | 'bad' | 'info' }> = {
  checking: { text: 'Checking…', tone: 'info' },
  ok: { text: 'Looks good', tone: 'ok' },
  unreadable: { text: 'Hard to read', tone: 'warn' },
  wrong_type: { text: 'Not needed', tone: 'warn' },
  duplicate: { text: 'Duplicate', tone: 'warn' },
  failed: { text: 'Couldn’t check', tone: 'bad' },
  unsupported: { text: 'Unsupported', tone: 'bad' },
}

export const LANGUAGE_LABEL: Record<KavachLanguage, string> = {
  en: 'English',
  hi: 'हिन्दी',
  hinglish: 'Hinglish',
}

export function speechLangFor(lang: KavachLanguage): 'hi-IN' | 'en-IN' {
  return lang === 'hi' ? 'hi-IN' : 'en-IN'
}

/** Page wording only. Categories, documents and start messages come from
 *  the policy via GET /kavach/catalog — nothing policy-specific lives here. */
export const WELCOME: Record<KavachLanguage, { title: string; subtitle: string; pick: string; resume: { label: string; text: string } }> = {
  en: {
    title: 'What did you pay for?',
    subtitle: 'Tell me in your own words — or pick what it was for below.',
    pick: 'Covered under your policy',
    resume: { label: 'Resume my claim', text: 'Continue my claim' },
  },
  hinglish: {
    title: 'Aapne kis cheez ke paise diye?',
    subtitle: 'Apne shabdon mein bataiye — ya neeche se chuniye.',
    pick: 'Aapki policy mein covered',
    resume: { label: 'Mera claim continue karo', text: 'Mera claim continue karo' },
  },
  hi: {
    title: 'आपने किस चीज़ के पैसे दिए?',
    subtitle: 'अपने शब्दों में बताइए — या नीचे से चुनिए।',
    pick: 'आपकी पॉलिसी में कवर',
    resume: { label: 'मेरा क्लेम जारी रखो', text: 'मेरा क्लेम जारी रखो' },
  },
}
