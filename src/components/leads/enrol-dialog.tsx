'use client'

import { useEffect, useId, useState, type ComponentProps, type FormEvent } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { localDay, type Lead } from '@/lib/leads/follow-ups'

interface EnrolInfo {
  defaults: { full_name: string; phone: string; email: string }
  batches: { name: string; timings: string[] }[]
  methods: string[]
  fees: { inPerson: number; online: number }
  student: { full_name: string; batch: string; amount_paid: number } | null
}

const SELECT =
  'h-9 w-full min-w-0 rounded-lg border border-border bg-muted px-2 text-sm text-foreground outline-none focus-visible:border-primary'

/** An admin confirms that a payment arrived, which adds the person to the student records. */
export function EnrolDialog({
  lead,
  onClose,
  onSaved,
  onOnlyMark,
}: {
  lead: Lead
  onClose: () => void
  onSaved: (lead: Lead) => void
  /** Mark them Bought without adding a student. */
  onOnlyMark: () => void
}) {
  const t = useTranslations('FollowUps.enrol')
  const id = useId()
  const [info, setInfo] = useState<EnrolInfo | null>(null)
  const [failed, setFailed] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [batch, setBatch] = useState('')
  const [fee, setFee] = useState('')

  useEffect(() => {
    let cancelled = false
    fetch(`/api/leads/enrol?contact=${lead.id}`)
      .then((r) => (r.ok ? (r.json() as Promise<EnrolInfo>) : Promise.reject(new Error(String(r.status)))))
      .then((data) => {
        if (cancelled) return
        setInfo(data)
        if (data.batches.length === 1) setBatch(data.batches[0].name)
      })
      .catch((err) => {
        console.error('[EnrolDialog] load failed:', err)
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [lead.id])

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = Object.fromEntries(new FormData(e.currentTarget))
    setSaving(true)
    setError('')
    const res = await fetch('/api/leads/enrol', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...form, contact_id: lead.id }),
    }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setSaving(false)
    if (!res?.ok) {
      setError(data?.error || t('failed'))
      return
    }
    toast.success(t(data.already ? 'already' : 'added', { name: String(form.full_name) }))
    onSaved(data.lead ?? { ...lead, lead_status: 'bought' })
  }

  const text = (name: string, label: string, props: ComponentProps<typeof Input>) => (
    <div className="min-w-0">
      <label htmlFor={`${id}-${name}`} className="mb-1 block text-xs text-muted-foreground">{label}</label>
      <Input id={`${id}-${name}`} name={name} {...props} />
    </div>
  )
  const pick = (name: string, label: string, options: string[], props: ComponentProps<'select'>) => (
    <div className="min-w-0">
      <label htmlFor={`${id}-${name}`} className="mb-1 block text-xs text-muted-foreground">{label}</label>
      <select id={`${id}-${name}`} name={name} required className={SELECT} {...props}>
        <option value="" />
        {options.map((o) => <option key={o}>{o}</option>)}
      </select>
    </div>
  )

  function body() {
    if (failed) return <p className="text-sm text-status-critical">{t('loadFailed')}</p>
    if (!info) return <p className="text-sm text-muted-foreground">{t('loading')}</p>
    if (info.student) {
      const { full_name, batch, amount_paid } = info.student
      return <p className="text-sm text-foreground">{t('inRecords', { name: full_name, batch, paid: amount_paid })}</p>
    }
    if (info.batches.length === 0) return <p className="text-sm text-foreground">{t('noBatch')}</p>
    const { defaults, fees } = info
    const today = localDay(new Date())
    const money = { type: 'number', required: true, min: 1, step: 'any' } as const
    return (
      <form id={`${id}-form`} onSubmit={submit} className="grid grid-cols-2 gap-3">
        <div className="col-span-2">{text('full_name', t('name'), { required: true, minLength: 2, defaultValue: defaults.full_name })}</div>
        {text('phone', t('phone'), { required: true, defaultValue: defaults.phone })}
        {text('email', t('email'), { type: 'email', defaultValue: defaults.email })}
        {pick('batch', t('batch'), info.batches.map((b) => b.name), { value: batch, onChange: (e) => setBatch(e.target.value) })}
        <div key={batch} className="contents">
          {pick('timing', t('class'), info.batches.find((b) => b.name === batch)?.timings ?? [], {
            defaultValue: '',
            onChange: (e) => {
              const usual = e.target.value.endsWith('(Online)') ? fees.online : fees.inPerson
              if (e.target.value && usual > 0) setFee(String(usual))
            },
          })}
        </div>
        {text('amount_paid', t('amount'), money)}
        {text('total_fee', t('fee'), { ...money, value: fee, onChange: (e) => setFee(e.target.value) })}
        {pick('payment_method', t('method'), info.methods, { defaultValue: '' })}
        {text('paid_on', t('paidOn'), { type: 'date', required: true, max: today, defaultValue: today })}
      </form>
    )
  }

  const canAdd = !!info && !info.student && info.batches.length > 0
  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        {body()}
        {error && <p role="alert" className="text-sm text-status-critical">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          {lead.lead_status !== 'bought' && (
            <Button size="lg" variant="outline" disabled={saving} onClick={onOnlyMark}>{t('onlyMark')}</Button>
          )}
          {canAdd && (
            <Button size="lg" type="submit" form={`${id}-form`} disabled={saving}>
              {t(saving ? 'saving' : 'confirm')}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
