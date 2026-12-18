/**
 * Reads a treatment date and an amount out of what the member typed or said.
 * Runs entirely in the browser — no AI call. Handles:
 *   dates:   01-11-2024, 1/11/2024, 2024-11-01, 1 Nov 2024, Nov 1 2024, 1st November,
 *            today / aaj, yesterday / kal (as yesterday), "3 days ago"
 *   amounts: only when it looks like money (see takeAmount) — ₹1500, Rs 1,500, 1.5k,
 *            2 hazaar, dedh hazaar, 800 rupees, "paid 1500"; a bare "1500" only as a direct answer
 *   Devanagari digits (१५००) are normalised first.
 */

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5,
  jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
}
const MONTH_RE = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|')

export interface ParsedDetails {
  date?: string // ISO yyyy-mm-dd
  amount?: number
  dateError?: 'future' | 'invalid'
  /** A 10+ digit number was seen and ignored (looks like a phone number). */
  ignoredPhone?: boolean
}

function iso(y: number, m: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

export function todayIso(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function shiftDays(base: string, days: number): string {
  const [y, m, d] = base.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  return dt.toISOString().slice(0, 10)
}

function normalise(text: string): string {
  return text
    .replace(/[०-९]/g, (c) => String('०१२३४५६७८९'.indexOf(c)))
    .replace(/रुपये|रुपए|रूपये/g, ' rupees ')
    .replace(/हजार|हज़ार/g, ' hazaar ')
    .replace(/डेढ़|डेढ/g, ' dedh ')
    .replace(/ढाई/g, ' dhai ')
    .replace(/कल/g, ' kal ')
    .replace(/आज/g, ' aaj ')
    .toLowerCase()
}

/** Returns the date found (if any) and the text with that date removed. */
function takeDate(text: string, today: string): { date?: string; error?: 'future' | 'invalid'; rest: string } {
  const year = Number(today.slice(0, 4))
  const patterns: Array<[RegExp, (m: RegExpMatchArray) => string | null]> = [
    [/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/, (m) => iso(+m[1], +m[2], +m[3])],
    [/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/, (m) => iso(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2], +m[1])],
    [new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+)?(${MONTH_RE})\\.?,?\\s*(\\d{4})?\\b`), (m) =>
      iso(m[3] ? +m[3] : year, MONTHS[m[2]], +m[1])],
    [new RegExp(`\\b(${MONTH_RE})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s*(\\d{4})?\\b`), (m) =>
      iso(m[3] ? +m[3] : year, MONTHS[m[1]], +m[2])],
    [/\b(\d{1,2})\s*(?:days?|din)\s*(?:ago|pehle|pahle)\b/, (m) => shiftDays(today, -Number(m[1]))],
    [/\b(day before yesterday|parso|parson)\b/, () => shiftDays(today, -2)],
    [/\b(yesterday|kal)\b/, () => shiftDays(today, -1)],
    [/\b(today|aaj)\b/, () => today],
  ]
  for (const [re, build] of patterns) {
    const m = text.match(re)
    if (m) {
      const value = build(m)
      const rest = text.replace(m[0], ' ')
      if (!value) return { error: 'invalid', rest }
      if (value > today) return { error: 'future', rest }
      return { date: value, rest }
    }
  }
  return { rest: text }
}

const NUM = String.raw`(\d[\d,]*(?:\.\d+)?)`
const UNIT = String.raw`(k|thousand|hazaa?r|lakh)`
const MONEY_WORDS = String.raw`(?:paid|pay|amount|amt|fees?|cost|costs|charged|charges|spent|total|bill(?:\s+(?:of|was|is))?|price|kharcha|diye|diya)`

/** A real amount: 10+ digits is a phone number, not money. */
function toAmount(num: string, unit?: string): { value?: number; phone?: boolean } {
  const digits = num.replace(/[,.]/g, '')
  if (digits.length >= 10) return { phone: true }
  let value = Number(num.replace(/,/g, ''))
  if (unit === 'k' || unit === 'thousand' || unit === 'hazaar' || unit === 'hazar') value *= 1000
  if (unit === 'lakh') value *= 100000
  return Number.isFinite(value) && value > 0 ? { value: Math.round(value * 100) / 100 } : {}
}

/**
 * Strict amount reading — a number only counts when it looks like money:
 *   1. a currency mark: ₹1500, Rs 1500, INR 1500, 1500 rupees, 1500/-
 *   2. a unit: 1.5k, 2 thousand, 2 hazaar, 1 lakh, dedh/dhai hazaar
 *   3. a money word before it: "paid 1500", "amount 1500", "fees were 800"
 *   4. or, only when the assistant just asked for the amount, a reply that
 *      is nothing but the number ("1500").
 * Anything else ("I have 2 kids", "room 302") is ignored.
 */
function takeAmount(text: string, expectingAmount: boolean): { amount?: number; phone?: boolean } {
  if (/\bdedh\s*(hazaa?r|thousand)\b/.test(text)) return { amount: 1500 }
  if (/\b(dhai|adhai)\s*(hazaa?r|thousand)\b/.test(text)) return { amount: 2500 }
  const rules: RegExp[] = [
    new RegExp(String.raw`(?:₹|\brs\.?|\binr)\s*${NUM}\s*${UNIT}?\b`),
    new RegExp(String.raw`${NUM}\s*${UNIT}?\s*(?:rupees?|rupaye|rs\b\.?|inr\b|/-)`),
    new RegExp(String.raw`${NUM}\s*${UNIT}\b`),
    new RegExp(String.raw`\b${MONEY_WORDS}\b[^\d]{0,20}?${NUM}\s*${UNIT}?\b`),
  ]
  let sawPhone = false
  for (const re of rules) {
    const m = text.match(re)
    if (!m) continue
    const got = toAmount(m[1], m[2])
    if (got.phone) {
      sawPhone = true
      continue
    }
    if (got.value !== undefined) return { amount: got.value }
  }
  if (expectingAmount) {
    const only = text.replace(/[\s,.;:!?-]+$/g, '').replace(/^[\s,.;:!?-]+/g, '')
    const m = only.match(/^(\d[\d,]*(?:\.\d+)?)$/)
    if (m) {
      const got = toAmount(m[1])
      if (got.phone) sawPhone = true
      else if (got.value !== undefined) return { amount: got.value }
    }
  }
  return sawPhone ? { phone: true } : {}
}

export interface ParseOptions {
  /** True when the assistant has just asked "how much did you pay?" */
  expectingAmount?: boolean
}

export function parseDetails(text: string, now: Date = new Date(), options: ParseOptions = {}): ParsedDetails {
  const today = todayIso(now)
  const { date, error, rest } = takeDate(normalise(text), today)
  const { amount, phone } = takeAmount(rest, options.expectingAmount ?? false)
  return { date, amount, dateError: error, ...(phone ? { ignoredPhone: true } : {}) }
}

export function formatInr(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  const n = Number(value)
  if (!Number.isFinite(n)) return String(value)
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(n)
}

export function formatDate(isoDate: string | null | undefined): string {
  if (!isoDate) return '—'
  const [y, m, d] = isoDate.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}
