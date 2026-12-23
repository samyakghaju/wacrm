import webpush from 'web-push'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { isPushEndpoint } from './endpoint'

export interface PushPayload {
  title: string
  body: string
  /** Page to open on tap, e.g. `/follow-ups`. */
  url: string
  /** A newer alert with the same tag replaces the older one. */
  tag: string
}

/** Null when phone alerts have not been set up on this server. */
export function vapidPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY
    ? process.env.VAPID_PUBLIC_KEY
    : null
}

/**
 * Alert every device in an account, or only those of `userIds`.
 * Never throws: an alert must not be able to break what triggered it.
 */
export async function sendPush(
  accountId: string,
  payload: PushPayload,
  userIds?: string[]
): Promise<number> {
  try {
    const publicKey = vapidPublicKey()
    if (!publicKey) return 0

    const db = supabaseAdmin()
    let query = db
      .from('push_subscriptions')
      .select('id, user_id, endpoint, p256dh, auth')
      .eq('account_id', accountId)
    if (userIds) query = query.in('user_id', userIds)
    const { data: devices, error } = await query
    if (error) throw error
    if (!devices?.length) return 0

    // Someone removed from the account must stop getting its messages.
    const { data: members, error: memberError } = await db
      .from('profiles')
      .select('user_id')
      .eq('account_id', accountId)
    if (memberError) throw memberError
    const current = new Set((members ?? []).map((m) => m.user_id))

    const options = {
      vapidDetails: {
        subject: process.env.VAPID_SUBJECT || 'mailto:admin@example.com',
        publicKey,
        privateKey: process.env.VAPID_PRIVATE_KEY!,
      },
      TTL: 60 * 60 * 12,
      timeout: 8000,
      urgency: 'high' as const,
    }
    const body = JSON.stringify(payload)
    const gone: string[] = []
    let sent = 0

    await Promise.all(
      devices.map(async (d) => {
        if (!current.has(d.user_id) || !isPushEndpoint(d.endpoint)) {
          gone.push(d.id)
          return
        }
        try {
          await webpush.sendNotification(
            { endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } },
            body,
            options
          )
          sent++
        } catch (err) {
          const status = (err as { statusCode?: number }).statusCode
          // The device turned alerts off or no longer exists.
          if (status === 404 || status === 410) gone.push(d.id)
          else console.error('[push] send failed:', status ?? err)
        }
      })
    )

    if (gone.length) await db.from('push_subscriptions').delete().in('id', gone)
    return sent
  } catch (err) {
    console.error('[push] failed:', err)
    return 0
  }
}
