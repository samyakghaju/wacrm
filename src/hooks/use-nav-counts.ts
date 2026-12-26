"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import type { NavCountKey } from "@/components/layout/nav";
import { useAuth } from "@/hooks/use-auth";
import { useTotalUnread } from "@/hooks/use-total-unread";
import { useUnreadNotifications } from "@/hooks/use-unread-notifications";
import { localDay } from "@/lib/leads/follow-ups";
import { createClient } from "@/lib/supabase/client";

/** Numbers beside the menu entries. A count that fails to load stays hidden. */
export function useNavCounts(): Partial<Record<NavCountKey, number>> {
  const { accountId } = useAuth();
  const pathname = usePathname();
  const inbox = useTotalUnread();
  const notifications = useUnreadNotifications();
  const [loaded, setLoaded] = useState<{ contacts?: number; followUps?: number }>({});

  // Counted again on every page change, which is when they are looked at.
  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    const supabase = createClient();
    // The last moment of today in Nepal: the same list as "Contact today".
    const endOfToday = `${localDay(new Date())}T23:59:59+05:45`;
    void Promise.all([
      supabase
        .from("contacts")
        .select("id", { count: "exact", head: true })
        .eq("account_id", accountId),
      supabase
        .from("contacts")
        .select("id", { count: "exact", head: true })
        .eq("account_id", accountId)
        .not("lead_status", "in", "(bought,lost)")
        .or(`awaiting_reply_since.not.is.null,next_follow_up_at.lte.${endOfToday}`),
    ]).then(([contacts, followUps]) => {
      if (cancelled) return;
      setLoaded({
        contacts: contacts.error ? undefined : (contacts.count ?? undefined),
        followUps: followUps.error ? undefined : (followUps.count ?? undefined),
      });
    });
    return () => {
      cancelled = true;
    };
  }, [accountId, pathname]);

  return { inbox, notifications, ...loaded };
}
