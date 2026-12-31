import { expect, it } from 'vitest'
import { isOfficeHours, nextOfficeDay, officeDay, officeDayNote } from './office-hours'

const at = (nepalTime: string) => isOfficeHours(new Date(`${nepalTime}+05:45`))

it('is from 10 am until 5 pm in Nepal', () => {
  expect(at('2026-12-30T09:59:59')).toBe(false)
  expect(at('2026-12-30T10:00:00')).toBe(true)
  expect(at('2026-12-30T16:59:59')).toBe(true)
  expect(at('2026-12-30T17:00:00')).toBe(false)
  expect(at('2026-12-31T02:00:00')).toBe(false)
})

it('is Monday to Friday only', () => {
  expect(at('2026-12-28T12:00:00')).toBe(true)
  expect(at('2027-01-01T12:00:00')).toBe(true)
  expect(at('2027-01-02T12:00:00')).toBe(false)
  expect(at('2027-01-03T12:00:00')).toBe(false)
})

it('knows when the office opens and closes that day', () => {
  // 11 pm UTC on Tuesday is already Wednesday in Nepal.
  expect(officeDay(new Date('2026-12-29T23:00:00Z'))).toEqual({
    opens: new Date('2026-12-30T10:00:00+05:45'),
    closes: new Date('2026-12-30T17:00:00+05:45'),
  })
  expect(officeDay(new Date('2027-01-02T12:00:00+05:45'))).toBeNull()
})

it('names the next office day, skipping the weekend', () => {
  const thursday = new Date('2026-12-31T21:40:00+05:45')
  const friday = new Date('2027-01-01T21:40:00+05:45')
  const sunday = new Date('2027-01-03T09:00:00+05:45')
  expect([thursday, friday, sunday].map(nextOfficeDay)).toEqual(['2027-01-01', '2027-01-04', '2027-01-04'])
  expect(officeDayNote(thursday)).toBe('It is now Thursday, 31 December 2026, 21:40, in Nepal. The next office day is tomorrow, Friday.')
  expect(officeDayNote(friday)).toBe('It is now Friday, 1 January 2027, 21:40, in Nepal. The next office day is Monday, not tomorrow.')
  expect(officeDayNote(sunday)).toContain('tomorrow, Monday')
})
