/** What Meta attaches to the first message after a tap on a Click-to-WhatsApp ad. */
export interface AdReferral {
  source_id?: string
  source_type?: string
  source_url?: string
  headline?: string
  body?: string
}

/** The `contacts` columns to fill from a referral, or null if it names no ad. */
export function adReferralPatch(
  referral: AdReferral | undefined,
  receivedAt: string
) {
  const id = referral?.source_id?.trim()
  if (!id) return null
  const url = referral?.source_url?.trim() ?? ''
  return {
    ad_source_id: id,
    ad_headline: (referral?.headline || referral?.body || '').trim().slice(0, 200) || null,
    // Rendered as a link later, so only web addresses are kept.
    ad_source_url: /^https?:\/\//i.test(url) ? url : null,
    ad_clicked_at: receivedAt,
  }
}
