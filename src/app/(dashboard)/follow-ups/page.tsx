"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { formatDistanceToNow } from "date-fns";
import { Loader2, MessageSquare, Phone } from "lucide-react";
import { LeadControls } from "@/components/leads/lead-controls";
import { PushToggle } from "@/components/leads/push-toggle";
import { Button, buttonVariants } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { getDateLocale } from "@/i18n/date-locale";
import { LEAD_COLUMNS, formatDay, leadGroup, localDay, type Lead } from "@/lib/leads/follow-ups";
import { createClient } from "@/lib/supabase/client";
import { contactHandle } from "@/lib/whatsapp/wa-identity";

const LIMIT = 200;
const GROUPS = ["replyNow", "dueToday", "upcoming"] as const;

type Row = Lead & {
  conversations?: { id: string; last_message_text: string | null }[];
};
interface AdRow {
  ad_source_id: string;
  ad_headline: string | null;
  leads: number;
  interested: number;
  bought: number;
}

export default function FollowUpsPage() {
  const t = useTranslations("FollowUps");
  const locale = useLocale();
  const { accountId } = useAuth();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [ads, setAds] = useState<AdRow[]>([]);
  const [full, setFull] = useState({ replyNow: false, planned: false });
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    if (!accountId) return;
    const supabase = createClient();
    const columns = `${LEAD_COLUMNS}, conversations(id, last_message_text)`;
    const [waiting, planned, adRes] = await Promise.all([
      supabase
        .from("contacts")
        .select(columns)
        .eq("account_id", accountId)
        .not("awaiting_reply_since", "is", null)
        .order("awaiting_reply_since", { ascending: true })
        .limit(LIMIT),
      supabase
        .from("contacts")
        .select(columns)
        .eq("account_id", accountId)
        .is("awaiting_reply_since", null)
        .not("next_follow_up_at", "is", null)
        .order("next_follow_up_at", { ascending: true })
        .limit(LIMIT),
      supabase.rpc("lead_ad_summary", { p_account_id: accountId }),
    ]);
    if (waiting.error || planned.error) {
      console.error("[follow-ups] load failed:", waiting.error ?? planned.error);
      setFailed(true);
      return;
    }
    setFailed(false);
    setRows([...waiting.data, ...planned.data] as unknown as Row[]);
    setFull({
      replyNow: waiting.data.length === LIMIT,
      planned: planned.data.length === LIMIT,
    });
    if (!adRes.error) setAds((adRes.data ?? []) as AdRow[]);
  }, [accountId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const timer = setInterval(() => void load(), 60_000);
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  const groups = useMemo(() => {
    const out: Record<(typeof GROUPS)[number], Row[]> = { replyNow: [], dueToday: [], upcoming: [] };
    for (const row of rows ?? []) {
      const group = leadGroup(row);
      if (group) out[group].push(row);
    }
    return out;
  }, [rows]);

  const onSaved = useCallback((lead: Lead) => {
    setRows((prev) => prev?.map((r) => (r.id === lead.id ? { ...r, ...lead } : r)) ?? prev);
  }, []);

  if (failed && !rows) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-3">
        <p className="text-sm text-destructive">{t("loadFailed")}</p>
        <Button variant="outline" onClick={() => void load()}>
          {t("retry")}
        </Button>
      </div>
    );
  }
  if (!rows) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  const lastFullGroup = groups.upcoming.length > 0 ? "upcoming" : "dueToday";

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">{t("title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("description")}</p>
        </div>
        <PushToggle />
      </div>

      {GROUPS.map((group) => (
        <section key={group} aria-labelledby={`group-${group}`}>
          <h2 id={`group-${group}`} className="text-base font-semibold text-foreground">
            {t(group)}{" "}
            <span className="font-normal text-muted-foreground">{groups[group].length}</span>
          </h2>
          {groups[group].length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">{t(`${group}Empty`)}</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {groups[group].map((lead) => (
                <LeadCard key={lead.id} lead={lead} group={group} locale={locale} onSaved={onSaved} />
              ))}
            </ul>
          )}
          {((group === "replyNow" && full.replyNow) || (group === lastFullGroup && full.planned)) && (
            <p className="mt-2 text-xs text-muted-foreground">{t("showingFirst", { count: LIMIT })}</p>
          )}
        </section>
      ))}

      {ads.length > 0 && (
        <section aria-labelledby="group-ads">
          <h2 id="group-ads" className="text-base font-semibold text-foreground">{t("ads")}</h2>
          <div className="mt-3 overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted text-left text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">{t("adColumn")}</th>
                  <th className="px-3 py-2 text-right font-medium">{t("leadsColumn")}</th>
                  <th className="px-3 py-2 text-right font-medium">{t("interestedColumn")}</th>
                  <th className="px-3 py-2 text-right font-medium">{t("boughtColumn")}</th>
                </tr>
              </thead>
              <tbody>
                {ads.map((ad) => (
                  <tr key={ad.ad_source_id} className="border-t border-border text-foreground">
                    <td className="px-3 py-2">{ad.ad_headline || t("unnamedAd", { id: ad.ad_source_id })}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{ad.leads}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{ad.interested}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{ad.bought}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

function LeadCard({
  lead,
  group,
  locale,
  onSaved,
}: {
  lead: Row;
  group: (typeof GROUPS)[number];
  locale: string;
  onSaved: (lead: Lead) => void;
}) {
  const t = useTranslations("FollowUps");
  const name = lead.name || contactHandle(lead);
  const chat = lead.conversations?.[0];
  const date = lead.next_follow_up_at ? formatDay(lead.next_follow_up_at, locale) : "";
  const isLate =
    !!lead.next_follow_up_at && localDay(lead.next_follow_up_at) < localDay(new Date());
  const when =
    group === "replyNow"
      ? t("waitingSince", {
          time: formatDistanceToNow(new Date(lead.awaiting_reply_since!), {
            locale: getDateLocale(locale),
          }),
        })
      : t(isLate ? "overdue" : "dueOn", { date });

  return (
    <li className="grid gap-4 rounded-xl border border-border bg-card p-4 sm:grid-cols-[1fr_18rem]">
      <div className="min-w-0">
        <p className="font-semibold break-words text-foreground">{name}</p>
        <p className={group === "replyNow" || isLate ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
          {when}
        </p>
        {chat?.last_message_text && (
          <p className="mt-2 line-clamp-2 text-sm break-words text-foreground">{chat.last_message_text}</p>
        )}
        {lead.ad_source_id && (
          <p className="mt-1 text-xs break-words text-muted-foreground">
            {t("fromAd", { ad: lead.ad_headline || t("unnamedAd", { id: lead.ad_source_id }) })}
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          {chat && (
            <Link href={`/inbox?c=${chat.id}`} className={buttonVariants({ size: "lg" })}>
              <MessageSquare />
              {t("openChat")}
            </Link>
          )}
          {lead.phone && (
            <a
              href={`tel:+${lead.phone.replace(/\D/g, "")}`}
              aria-label={t("call", { name })}
              className={buttonVariants({ size: "lg", variant: "outline" })}
            >
              <Phone />
              {lead.phone}
            </a>
          )}
        </div>
      </div>
      <LeadControls lead={lead} onSaved={onSaved} />
    </li>
  );
}
