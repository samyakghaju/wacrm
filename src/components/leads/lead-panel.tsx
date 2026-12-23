"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { PhoneCall } from "lucide-react";
import { LeadControls } from "@/components/leads/lead-controls";
import { LEAD_COLUMNS, type Lead } from "@/lib/leads/follow-ups";
import { createClient } from "@/lib/supabase/client";

/** The follow-up part of the inbox's contact sidebar. */
export function LeadPanel({ contactId }: { contactId: string }) {
  const t = useTranslations("FollowUps");
  const [lead, setLead] = useState<Lead | null>(null);

  const load = useCallback(async () => {
    const { data } = await createClient()
      .from("contacts")
      .select(LEAD_COLUMNS)
      .eq("id", contactId)
      .maybeSingle();
    return data as Lead | null;
  }, [contactId]);

  useEffect(() => {
    let cancelled = false;
    const refresh = () =>
      void load().then((row) => {
        if (!cancelled) setLead(row);
      });
    refresh();
    // A reply sent from this screen moves the date.
    const timer = setInterval(refresh, 30_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [load]);

  if (!lead || lead.id !== contactId) return null;

  return (
    <>
      <div className="my-4 border-t border-border" />
      <div className="flex items-center gap-2 px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
        <PhoneCall className="h-3 w-3" />
        {t("nextContact")}
      </div>
      <div className="mt-2">
        <LeadControls lead={lead} onSaved={setLead} />
      </div>
      {lead.ad_source_id && (
        <p className="mt-2 px-1 text-xs break-words text-muted-foreground">
          {t("fromAd", {
            ad: lead.ad_headline || t("unnamedAd", { id: lead.ad_source_id }),
          })}
        </p>
      )}
    </>
  );
}
