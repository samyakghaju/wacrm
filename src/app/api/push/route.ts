import { NextResponse } from 'next/server'
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { getT } from '@/lib/i18n/translate'
import { isPushEndpoint } from '@/lib/push/endpoint'
import { sendPush, vapidPublicKey } from '@/lib/push/send'

const t = getT('FollowUps')

/** The key a browser needs before it can ask for alerts. */
export async function GET() {
  try {
    await getCurrentAccount()
    return NextResponse.json({ publicKey: vapidPublicKey() })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** Turn alerts on for this device, and send a test so the person sees it work. */
export async function POST(request: Request) {
  try {
    const { accountId, userId } = await getCurrentAccount()
    const body = await request.json().catch(() => null)
    const p256dh = body?.keys?.p256dh
    const auth = body?.keys?.auth
    if (
      !isPushEndpoint(body?.endpoint) ||
      typeof p256dh !== 'string' || p256dh.length > 200 ||
      typeof auth !== 'string' || auth.length > 100
    ) {
      return NextResponse.json({ error: 'Invalid subscription' }, { status: 400 })
    }

    const { error } = await supabaseAdmin()
      .from('push_subscriptions')
      .upsert(
        { account_id: accountId, user_id: userId, endpoint: body.endpoint, p256dh, auth },
        { onConflict: 'endpoint' }
      )
    if (error) throw error

    if (!body.quiet) {
      await sendPush(
        accountId,
        { title: t('testTitle'), body: t('testBody'), url: '/follow-ups', tag: 'test' },
        [userId]
      )
    }
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE(request: Request) {
  try {
    const { userId } = await getCurrentAccount()
    const body = await request.json().catch(() => null)
    if (typeof body?.endpoint !== 'string') {
      return NextResponse.json({ error: 'Invalid subscription' }, { status: 400 })
    }
    const { error } = await supabaseAdmin()
      .from('push_subscriptions')
      .delete()
      .eq('endpoint', body.endpoint)
      .eq('user_id', userId)
    if (error) throw error
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
