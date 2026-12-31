"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { EnrolDialog } from "@/components/leads/enrol-dialog";
import { canManageMembers, canSendMessages } from "@/lib/auth/roles";
import { localDay, type Lead } from "@/lib/leads/follow-ups";
import { createClient } from "@/lib/supabase/client";
import { LEAD_STATUSES, type LeadStatus } from "@/types";

const FIELD =
  "h-9 w-full min-w-0 rounded-lg border border-border bg-muted px-2 text-sm text-foreground outline-none focus-visible:border-primary disabled:opacity-60";

/** Status, next date and "I contacted them" for one lead. */
export function LeadControls({
  lead,
  onSaved,
}: {
  lead: Lead;
  onSaved: (lead: Lead) => void;
}) {
  const t = useTranslations("FollowUps");
  const id = useId();
  const { accountRole } = useAuth();
  const canEdit = accountRole ? canSendMessages(accountRole) : false;
  // Only an admin confirms that money arrived.
  const canApprove = accountRole ? canManageMembers(accountRole) : false;
  const [enrolling, setEnrolling] = useState(false);
  const [saving, setSaving] = useState(false);
  // "Not now" is only saved together with the date the customer gave.
  const [pendingNotNow, setPendingNotNow] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);

  const today = localDay(new Date());
  const savedDay = lead.next_follow_up_at ? localDay(lead.next_follow_up_at) : "";
  const day = draft ?? (pendingNotNow ? "" : savedDay);
  const canSetDate = draft !== null && draft >= today && (pendingNotNow || draft !== savedDay);

  async function save(change: {
    p_status?: LeadStatus;
    p_date?: string;
    p_contacted?: boolean;
  }) {
    setSaving(true);
    const { data, error } = await createClient().rpc("update_lead", {
      p_contact_id: lead.id,
      ...change,
    });
    setSaving(false);
    const row = (data as Lead[] | null)?.[0];
    if (error || !row) {
      console.error("[LeadControls] save failed:", error?.message);
      toast.error(t("saveFailed"));
      return;
    }
    setPendingNotNow(false);
    setDraft(null);
    onSaved(row);
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <div className="min-w-0">
          <label htmlFor={`${id}-status`} className="mb-1 block text-xs text-muted-foreground">
            {t("status")}
          </label>
          <select
            id={`${id}-status`}
            className={FIELD}
            disabled={!canEdit || saving}
            value={pendingNotNow ? "not_now" : lead.lead_status}
            onChange={(e) => {
              const status = e.target.value as LeadStatus;
              if (status === "bought" && canApprove) {
                setEnrolling(true);
              } else if (status === "not_now") {
                setPendingNotNow(true);
                setDraft(null);
              } else {
                setPendingNotNow(false);
                void save({ p_status: status });
              }
            }}
          >
            {LEAD_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`statuses.${s}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor={`${id}-date`} className="mb-1 block text-xs text-muted-foreground">
            {t("nextContact")}
          </label>
          <input
            id={`${id}-date`}
            type="date"
            min={today}
            className={FIELD}
            disabled={!canEdit || saving}
            value={day}
            onChange={(e) => setDraft(e.target.value)}
          />
        </div>
      </div>
      {pendingNotNow && !draft && (
        <p className="text-xs text-primary">{t("pickDate")}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {canSetDate && (
          <Button
            size="lg"
            disabled={saving}
            onClick={() =>
              save({ p_date: draft!, ...(pendingNotNow ? { p_status: "not_now" as const } : {}) })
            }
          >
            {t("setDate")}
          </Button>
        )}
        {canEdit && lead.lead_status !== "bought" && lead.lead_status !== "lost" && (
          <Button
            size="lg"
            variant="outline"
            disabled={saving}
            onClick={() => save({ p_contacted: true })}
          >
            {t("contacted")}
          </Button>
        )}
        {canApprove && lead.lead_status !== "lost" && (
          <Button size="lg" variant="outline" disabled={saving} onClick={() => setEnrolling(true)}>
            {t(lead.lead_status === "bought" ? "enrol.open" : "enrol.title")}
          </Button>
        )}
      </div>
      {enrolling && (
        <EnrolDialog
          lead={lead}
          onClose={() => setEnrolling(false)}
          onSaved={(row) => {
            setEnrolling(false);
            onSaved(row);
          }}
          onOnlyMark={() => {
            setEnrolling(false);
            void save({ p_status: "bought" });
          }}
        />
      )}
    </div>
  );
}
