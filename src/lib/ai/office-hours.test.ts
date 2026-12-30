import { expect, it } from 'vitest'
import { isOfficeHours } from './office-hours'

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
