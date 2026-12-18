import { describe, expect, it } from 'vitest'
import { formatInr, parseDetails } from './parse'

const NOW = new Date(2026, 11, 19) // 19 Dec 2026, local time

describe('parseDetails', () => {
  it.each([
    ['1 Nov 2024, ₹1500', '2024-11-01', 1500],
    ['01-11-2024 1,500', '2024-11-01', 1500],
    ['2024-11-01 Rs 1500', '2024-11-01', 1500],
    ['Nov 1 2024 paid 800 rupees', '2024-11-01', 800],
    ['15th October 2024 amount 3000', '2024-10-15', 3000],
    ['yesterday 1.5k', '2026-12-18', 1500],
    ['kal 2 hazaar', '2026-12-18', 2000],
    ['3 days ago ₹450', '2026-12-16', 450],
    ['dedh hazaar aaj', '2026-12-19', 1500],
    ['१/११/२०२४ १५००', '2024-11-01', 1500],
  ])('%s', (text, date, amount) => {
    expect(parseDetails(text, NOW, { expectingAmount: true })).toMatchObject({ date, amount })
  })

  it('does not mistake the year for the amount', () => {
    expect(parseDetails('1 Nov 2024', NOW)).toEqual({ date: '2024-11-01', amount: undefined, dateError: undefined })
  })

  it('reads a bare number only as a direct answer to "how much did you pay?"', () => {
    expect(parseDetails('1200', NOW, { expectingAmount: true })).toMatchObject({ amount: 1200 })
    expect(parseDetails('1200', NOW)).toMatchObject({ amount: undefined })
    expect(parseDetails('it was 1200', NOW, { expectingAmount: true })).toMatchObject({ amount: undefined })
  })

  it.each([
    ['paid 1200', 1200],
    ['the fees were 800', 800],
    ['amount: 2,500', 2500],
    ['1500/-', 1500],
    ['INR 900', 900],
    ['1 lakh', 100000],
    ['मैंने १५०० रुपये दिए', 1500],
  ])('money cue: %s', (text, amount) => {
    expect(parseDetails(text, NOW).amount).toBe(amount)
  })

  it.each(['I have 2 kids', 'my room number is 302', 'took 3 tablets a day', 'I am 45 years old'])(
    'ignores numbers that are not money: %s',
    (text) => {
      expect(parseDetails(text, NOW, { expectingAmount: true }).amount).toBeUndefined()
    }
  )

  it('ignores phone numbers, even with a money cue', () => {
    expect(parseDetails('call me on 9876543210', NOW, { expectingAmount: true })).toMatchObject({ amount: undefined })
    expect(parseDetails('9876543210', NOW, { expectingAmount: true })).toMatchObject({ amount: undefined, ignoredPhone: true })
    expect(parseDetails('Rs 9876543210', NOW)).toMatchObject({ amount: undefined, ignoredPhone: true })
  })

  it('picks the money number, not another number in the sentence', () => {
    expect(parseDetails('2 kids, paid 1500', NOW).amount).toBe(1500)
  })

  it('rejects future and impossible dates', () => {
    expect(parseDetails('25-12-2026', NOW).dateError).toBe('future')
    expect(parseDetails('31-02-2024', NOW).dateError).toBe('invalid')
  })

  it('finds nothing in unrelated text', () => {
    expect(parseDetails('not sure', NOW)).toEqual({ date: undefined, amount: undefined, dateError: undefined })
  })
})

describe('formatInr', () => {
  it('uses Indian digit grouping', () => {
    expect(formatInr(150000)).toBe('₹1,50,000')
    expect(formatInr('1500.00')).toBe('₹1,500')
  })
})
