/**
 * Assistant wording that is a business statement rather than something the
 * code does. PAYOUT_ETA: how long an APPROVED amount usually takes to reach
 * the member. This system has no payment step (the pipeline stops at the
 * decision) — keep this in line with the real payout process.
 * Backend equivalent for the AI chat: ASSISTANT_PAYOUT_ETA.
 */
export const PAYOUT_ETA: string = import.meta.env.VITE_PAYOUT_ETA ?? '1–2 minutes'

export const EMERGENCY_NUMBER = '112'
