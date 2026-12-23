import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { getT } from '@/lib/i18n/translate'
import { sendPush } from '@/lib/push/send'

const t = getT('Notifications')

/**
 * The daily "N people to contact" alert. `vercel.json` calls it at 05:15
 * UTC, 11:00 in Nepal, Monday to Friday. Vercel sends CRON_SECRET as a
 * bearer token by itself; any other scheduler must do the same.
 * Running it twice in a day alerts nobody twice.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret) {
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  }
  const supplied = Buffer.from(request.headers.get('authorization') ?? '')
  const expected = Buffer.from(`Bearer ${secret}`)
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { data, error } = await supabaseAdmin().rpc('create_daily_follow_up_alerts')
  if (error) {
    console.error('[follow-ups] daily alert failed:', error.message)
    return NextResponse.json({ error: 'Failed' }, { status: 500 })
  }

  const byAccount = new Map<string, { users: string[]; count: number }>()
  for (const row of (data ?? []) as { account_id: string; user_id: string; due_count: number }[]) {
    const entry = byAccount.get(row.account_id) ?? { users: [], count: Number(row.due_count) }
    entry.users.push(row.user_id)
    byAccount.set(row.account_id, entry)
  }

  const sent = await Promise.all(
    [...byAccount].map(([accountId, { users, count }]) =>
      sendPush(
        accountId,
        {
          title: t('followUpsTitle'),
          body: t('followUpsBody', { count }),
          url: '/follow-ups',
          tag: 'follow-ups',
        },
        users
      )
    )
  )
  return NextResponse.json({
    accounts: byAccount.size,
    sent: sent.reduce((a, b) => a + b, 0),
  })
}
