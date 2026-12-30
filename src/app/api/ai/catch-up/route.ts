import { timingSafeEqual } from 'node:crypto'
import { after, NextResponse } from 'next/server'
import { catchUp } from '@/lib/ai/late-answers'
import { officeDay } from '@/lib/ai/office-hours'

export const maxDuration = 300

/** One answer can take about a minute when Google is slow, so stop well before the limit. */
const WORK_MS = 200_000
/** 15 minutes of waiting for closing time, and then a few hundred chats. */
const MAX_HOPS = 12

/**
 * When the office closes, the AI answers the chats nobody got to that day. `vercel.json`
 * calls this Monday to Friday. The free Vercel plan picks any minute of the hour, so an
 * early call waits for closing time, and a second one an hour later picks up what is left.
 * A run that needs longer than Vercel allows calls this address again to go on.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  const supplied = Buffer.from(request.headers.get('authorization') ?? '')
  const expected = Buffer.from(`Bearer ${secret}`)
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const day = officeDay()
  if (!day) return NextResponse.json({ started: false })
  const url = new URL(request.url)
  const hop = Number(url.searchParams.get('hop')) || 0

  after(async () => {
    const deadline = Date.now() + WORK_MS
    const early = day.closes.getTime() - Date.now()
    if (early > 0) await new Promise((resolve) => setTimeout(resolve, Math.min(early, WORK_MS)))
    const finished = early < WORK_MS && (await catchUp({ from: day.opens, to: day.closes, deadline }))
    if (finished || hop >= MAX_HOPS) return
    const host = process.env.VERCEL_PROJECT_PRODUCTION_URL
    const next = new URL(`${url.pathname}?hop=${hop + 1}`, host ? `https://${host}` : url.origin)
    const res = await fetch(next, { headers: { authorization: `Bearer ${secret}` } })
    if (!res.ok) console.error(`[ai catch-up] could not go on: ${res.status}`)
  })
  return NextResponse.json({ started: true }, { status: 202 })
}
