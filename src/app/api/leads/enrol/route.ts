import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { markBought } from '@/lib/leads/payment'

/** The student management site, by its vercel.app address so nothing in front of the domain blocks us. */
const STUDENT_APP = process.env.STUDENT_APP_URL || 'https://cca-admin-ten.vercel.app'

/** Asks the student site as the signed-in admin. It checks with our database who that is. */
async function askStudentApp(
  { supabase }: Awaited<ReturnType<typeof requireRole>>,
  query: string,
  body?: unknown,
): Promise<{ status: number; data: Record<string, unknown> }> {
  const { data } = await supabase.auth.getSession()
  try {
    const res = await fetch(`${STUDENT_APP}/api/crm/enrol${query}`, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: `Bearer ${data.session?.access_token}`, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    })
    return { status: res.status, data: await res.json() }
  } catch (err) {
    console.error('[leads/enrol] the student site did not answer:', err)
    return { status: 502, data: {} }
  }
}

/** GET ?contact=id: the open batches, the usual fees, and whether they are a student already. */
export async function GET(request: Request) {
  try {
    const ctx = await requireRole('admin')
    const contact = new URL(request.url).searchParams.get('contact') ?? ''
    const { status, data } = await askStudentApp(ctx, `?contact=${encodeURIComponent(contact)}`)
    return NextResponse.json(data, { status })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** POST: an admin says the payment arrived. Adds the student, then marks the lead Bought. */
export async function POST(request: Request) {
  try {
    const ctx = await requireRole('admin')
    const body = await request.json().catch(() => null)
    const { status, data } = await askStudentApp(ctx, '', body ?? {})
    if (status !== 200) return NextResponse.json(data, { status })
    // The student site answers 200 only for a contact of its one CRM account; check it is ours.
    const { data: contact, error } = await ctx.supabase
      .from('contacts').select('id').eq('account_id', ctx.accountId).eq('id', body.contact_id).maybeSingle()
    if (error) throw error
    if (!contact) return NextResponse.json({}, { status: 404 })
    // If this part fails, pressing again is safe: nobody is added twice.
    const lead = await markBought(supabaseAdmin(), {
      accountId: ctx.accountId, userId: ctx.userId, contactId: contact.id,
    })
    return NextResponse.json({ ...data, lead })
  } catch (err) {
    return toErrorResponse(err)
  }
}
