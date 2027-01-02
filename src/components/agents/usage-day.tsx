'use client';

import { useEffect, useState } from 'react';
import { format, parseISO, addDays } from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/dashboard/skeleton';
import { BarChart } from '@/components/tremor/bar-chart';
import type { DaySummary } from '@/lib/ai/usage-day';
import { formatCompactNumber } from '@/lib/currency';
import { Stat } from './usage-stat';

type Day = DaySummary & {
  date: string;
  new_contacts: number;
  tags: { name: string; color: string; people: number }[];
};

export const dayKey = (d: Date) => format(d, 'yyyy-MM-dd');

/** Everything that happened on one day, with a picker to go to any other day. */
export function UsageDay({ date, onDate }: { date: string; onDate: (date: string) => void }) {
  const t = useTranslations('Agents.usage.day');
  const locale = useLocale();
  const [day, setDay] = useState<Day | null>(null);
  const [failedDate, setFailedDate] = useState<string | null>(null);
  const today = dayKey(new Date());

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({ date, tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
    fetch(`/api/ai/usage/day?${params}`, { cache: 'no-store' })
      .then((r) => (r.ok ? (r.json() as Promise<Day>) : Promise.reject(new Error(String(r.status)))))
      .then((data) => {
        if (cancelled) return;
        setDay(data);
        setFailedDate(null);
      })
      .catch((err) => {
        console.error('[UsageDay] load failed:', err);
        if (!cancelled) setFailedDate(date);
      });
    return () => {
      cancelled = true;
    };
  }, [date]);

  const move = (days: number) => onDate(dayKey(addDays(parseISO(date), days)));
  const hour = (h: number) => new Date(2000, 0, 1, h).toLocaleTimeString(locale, { hour: 'numeric' });

  function body() {
    if (failedDate === date) return <p className="py-6 text-sm text-status-critical">{t('failed')}</p>;
    if (day?.date !== date) return <Skeleton className="h-[320px] w-full" />;
    const { messages, ai } = day;
    const [customers, replies] = [t('customers'), t('replies')];
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label={t('fromCustomers')} value={String(messages.customers)} />
          <Stat label={t('fromAi')} value={String(messages.ai)} />
          <Stat label={t('fromPeople')} value={String(messages.people)} />
          <Stat label={t('automatic')} value={String(messages.automatic)} />
          <Stat label={t('chats')} value={String(day.chats)} />
          <Stat label={t('newContacts')} value={String(day.new_contacts)} />
          <Stat label={t('unanswered')} value={String(day.unanswered)} />
          <Stat label={t('notDelivered')} value={String(day.failed)} />
        </div>

        <div>
          <p className="mb-2 text-xs font-medium text-muted-foreground">{t('byHour')}</p>
          <BarChart
            data={day.hours.map((h) => ({ hour: hour(h.hour), [customers]: h.customers, [replies]: h.replies }))}
            index="hour"
            categories={[customers, replies]}
            colors={['violet', 'emerald']}
            allowDecimals={false}
            yAxisWidth={32}
            className="h-[200px]"
          />
        </div>

        <div>
          <p className="mb-2 text-xs font-medium text-muted-foreground">{t('tags')}</p>
          {day.tags.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('noTags')}</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {day.tags.map((tag) => (
                <li key={tag.name} className="flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs text-foreground">
                  <span aria-hidden className="h-2 w-2 rounded-full" style={{ backgroundColor: tag.color }} />
                  {tag.name}
                  <span className="tabular-nums text-muted-foreground">{tag.people}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <p className="mb-2 text-xs font-medium text-muted-foreground">
            {t('aiCalls', { count: ai.calls, tokens: formatCompactNumber(ai.tokens) })}
          </p>
          {ai.models.length > 0 && (
            <ul className="divide-y divide-border rounded-md border border-border">
              {ai.models.map((m) => (
                <li key={m.model} className="flex justify-between gap-3 px-3 py-2 text-sm">
                  <span className="min-w-0 truncate text-foreground">{m.model}</span>
                  <span className="flex-shrink-0 tabular-nums text-muted-foreground">{t('calls', { count: m.calls })}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    );
  }

  return (
    <section aria-label={t('title')} className="space-y-4 rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-base font-semibold text-foreground">
          {date === today
            ? t('today')
            : parseISO(date).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        </p>
        <div className="flex min-w-0 items-center gap-2">
          {date !== today && (
            <Button variant="outline" onClick={() => onDate(today)}>{t('today')}</Button>
          )}
          <Button variant="outline" size="icon" aria-label={t('previous')} onClick={() => move(-1)}>
            <ChevronLeft />
          </Button>
          <Input
            type="date"
            aria-label={t('pick')}
            className="w-40 min-w-0 shrink"
            max={today}
            value={date}
            onChange={(e) => e.target.value && e.target.value <= today && onDate(e.target.value)}
          />
          <Button variant="outline" size="icon" aria-label={t('next')} disabled={date >= today} onClick={() => move(1)}>
            <ChevronRight />
          </Button>
        </div>
      </div>
      {body()}
    </section>
  );
}
