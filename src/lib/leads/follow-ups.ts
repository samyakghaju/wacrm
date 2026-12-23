import type { Contact, LeadStatus } from '@/types'

/** Must match follow_up_slot() and update_lead() in migration 061. */
export const FOLLOW_UP_TIME_ZONE = 'Asia/Kathmandu'

export type Lead = Pick<
  Contact,
  | 'id'
  | 'name'
  | 'phone'
  | 'wa_username'
  | 'wa_user_id'
  | 'awaiting_reply_since'
  | 'next_follow_up_at'
  | 'ad_source_id'
  | 'ad_headline'
  | 'ad_source_url'
> & { lead_status: LeadStatus }

export const LEAD_COLUMNS =
  'id, name, phone, wa_username, wa_user_id, lead_status, awaiting_reply_since, next_follow_up_at, ad_source_id, ad_headline, ad_source_url'

/** `YYYY-MM-DD` of a moment as people in Nepal see it. */
export function localDay(moment: Date | string): string {
  // en-CA writes dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: FOLLOW_UP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(moment))
}

export function formatDay(moment: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: FOLLOW_UP_TIME_ZONE,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date(moment))
}

/** Which list a lead belongs in, or null if nothing is planned for it. */
export function leadGroup(
  lead: Pick<Lead, 'lead_status' | 'awaiting_reply_since' | 'next_follow_up_at'>,
  now: Date = new Date()
): 'replyNow' | 'dueToday' | 'upcoming' | null {
  if (lead.lead_status === 'bought' || lead.lead_status === 'lost') return null
  if (lead.awaiting_reply_since) return 'replyNow'
  if (!lead.next_follow_up_at) return null
  return localDay(lead.next_follow_up_at) <= localDay(now) ? 'dueToday' : 'upcoming'
}
