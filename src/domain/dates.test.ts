import { describe, expect, it } from 'vitest'
import { activationMoment, ageFromCustomerId, formatListDate, localDayKey, parseLocalDay, relativeDue, toDateTimeLocal } from './dates'
import { NOW } from './testFixtures'

describe('customer age', () => {
  it('calculates age on either side of a birthday, including the 60th', () => {
    expect(ageFromCustomerId('6610290000000', NOW)).toBe(59)
    expect(ageFromCustomerId('6610280000000', NOW)).toBe(60)
    expect(ageFromCustomerId('6610270000000', NOW)).toBe(60)
    expect(ageFromCustomerId('9908169875084', NOW)).toBe(27)
  })
  it('quarantines missing, malformed, impossible and future dates', () => {
    expect(ageFromCustomerId('', NOW)).toBeNull()
    expect(ageFromCustomerId('8406778994089', NOW)).toBeNull()
    expect(ageFromCustomerId('9913320000000', NOW)).toBeNull()
    expect(ageFromCustomerId('9902290000000', NOW)).toBeNull()
    expect(ageFromCustomerId('2612310000000', NOW)).toBeNull()
    expect(ageFromCustomerId('900101', NOW)).toBeNull()
  })
  it('handles a genuine leap day and two-digit centuries', () => {
    expect(ageFromCustomerId('0002290000000', NOW)).toBe(26)
    expect(ageFromCustomerId('6801010000000', NOW)).toBe(58)
  })
})

describe('local date formatting', () => {
  it('does not interpret list dates as UTC timestamps', () => {
    expect(localDayKey(NOW)).toBe('2026-10-28')
    expect(toDateTimeLocal(NOW)).toBe('2026-10-28T10:00')
    expect(formatListDate('2026-09-01')).toContain('Sep')
    expect(formatListDate('2026-02-31')).toBe('—')
    expect(formatListDate(null)).toBe('—')
  })
  it('formats due and future callbacks in local time', () => {
    expect(relativeDue(new Date(NOW.getTime() - 23 * 60000).toISOString(), NOW)).toBe('23m overdue')
    expect(relativeDue(new Date(NOW.getTime() + 60 * 60000).toISOString(), NOW)).toContain('Today')
    expect(relativeDue('invalid', NOW)).toBe('Invalid date')
  })
})

describe('corrected activation dates', () => {
  it('reads only a real local calendar day', () => {
    expect(localDayKey(parseLocalDay('2026-03-05')!)).toBe('2026-03-05')
    expect(localDayKey(parseLocalDay('2028-02-29')!)).toBe('2028-02-29')
    expect(parseLocalDay('2027-02-29')).toBeNull()
    expect(parseLocalDay('2026-02-31')).toBeNull()
    expect(parseLocalDay('2026-3-5')).toBeNull()
    expect(parseLocalDay('')).toBeNull()
  })
  it('keeps the recorded time of day, caps a moment that has not happened yet and refuses a later day', () => {
    const now = new Date(2026, 10, 18, 12, 0)
    // An activation logged at 08:30 stays at 08:30 on the day it is moved to.
    expect(activationMoment('2026-09-04', new Date(2026, 10, 18, 8, 30), now)).toEqual(new Date(2026, 8, 4, 8, 30))
    // Today is never moved into the future by a time of day that has not arrived.
    expect(activationMoment('2026-11-18', new Date(2026, 10, 18, 16, 45), now)).toEqual(now)
    expect(activationMoment('2026-11-19', new Date(2026, 10, 18, 8, 0), now)).toBeNull()
    expect(activationMoment('2026-02-30', null, now)).toBeNull()
  })
})
