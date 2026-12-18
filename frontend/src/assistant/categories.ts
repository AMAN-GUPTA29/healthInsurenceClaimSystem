import type { ClaimCategory } from '../types'

export interface CategoryOption {
  value: ClaimCategory
  label: string
  hint: string
  icon: string
}

/** The six OPD claim categories the existing claim API accepts. */
export const CATEGORIES: CategoryOption[] = [
  { value: 'CONSULTATION', label: 'Doctor consultation', hint: 'Prescription + clinic bill', icon: '🩺' },
  { value: 'DIAGNOSTIC', label: 'Tests & scans', hint: 'Prescription + report + bill', icon: '🧪' },
  { value: 'PHARMACY', label: 'Medicines', hint: 'Prescription + pharmacy bill', icon: '💊' },
  { value: 'DENTAL', label: 'Dental', hint: 'Dental clinic bill', icon: '🦷' },
  { value: 'VISION', label: 'Eye care', hint: 'Prescription + bill', icon: '👓' },
  { value: 'ALTERNATIVE_MEDICINE', label: 'Ayurveda / AYUSH', hint: 'Prescription + bill', icon: '🌿' },
]

export function categoryLabel(value: ClaimCategory | undefined): string {
  return CATEGORIES.find((c) => c.value === value)?.label ?? '—'
}
