import { describe, expect, it } from 'vitest'
import { adReferralPatch } from './ad-referral'
import { leadGroup, localDay } from './follow-ups'
import { isPushEndpoint } from '@/lib/push/endpoint'

const AT = '2026-12-23T08:00:00.000Z'

describe('adReferralPatch', () => {
  it('keeps the ad and its headline', () => {
    expect(
      adReferralPatch({ source_id: '120', source_url: 'https://fb.me/x', headline: 'Course' }, AT)
    ).toEqual({
      ad_source_id: '120',
      ad_headline: 'Course',
      ad_source_url: 'https://fb.me/x',
      ad_clicked_at: AT,
    })
  })
  it('ignores a message that did not come from an ad', () => {
    expect(adReferralPatch(undefined, AT)).toBeNull()
    expect(adReferralPatch({ headline: 'No id' }, AT)).toBeNull()
  })
  it('drops an address that is not a web page', () => {
    expect(adReferralPatch({ source_id: '1', source_url: 'javascript:alert(1)' }, AT)?.ad_source_url).toBeNull()
  })
})

describe('leadGroup', () => {
  // 23:30 on Dec 23 in Nepal, still 17:45 the same day in UTC.
  const now = new Date('2026-12-23T17:45:00Z')
  const lead = { lead_status: 'contacted' as const, awaiting_reply_since: null, next_follow_up_at: null }

  it('goes by the day in Nepal, not in UTC', () => {
    expect(localDay('2026-12-23T18:30:00Z')).toBe('2026-12-24')
    expect(leadGroup({ ...lead, next_follow_up_at: '2026-12-23T18:30:00Z' }, now)).toBe('upcoming')
    expect(leadGroup({ ...lead, next_follow_up_at: '2026-12-23T05:15:00Z' }, now)).toBe('dueToday')
  })
  it('keeps overdue people on today’s list', () => {
    expect(leadGroup({ ...lead, next_follow_up_at: '2026-12-01T05:15:00Z' }, now)).toBe('dueToday')
  })
  it('puts a waiting customer first and leaves closed leads out', () => {
    const both = { awaiting_reply_since: AT, next_follow_up_at: AT }
    expect(leadGroup({ lead_status: 'new', ...both }, now)).toBe('replyNow')
    expect(leadGroup({ lead_status: 'bought', ...both }, now)).toBeNull()
    expect(leadGroup(lead, now)).toBeNull()
  })
})

describe('isPushEndpoint', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://web.push.apple.com/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
  ])('accepts %s', (url) => expect(isPushEndpoint(url)).toBe(true))
  it.each([
    'http://fcm.googleapis.com/x',
    'https://169.254.169.254/latest',
    'https://fcm.googleapis.com.evil.test/x',
    'https://evilpush.apple.com/x',
    'https://a@fcm.googleapis.com/x',
    'https://fcm.googleapis.com:8080/x',
    null,
  ])('rejects %s', (url) => expect(isPushEndpoint(url)).toBe(false))
})
