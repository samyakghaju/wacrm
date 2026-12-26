"use client";

import { useState, type CSSProperties } from "react";
import { useTranslations } from "next-intl";
import { InitialsAvatar } from "@/components/ui/initials-avatar";
import { cn } from "@/lib/utils";
import type { Contact, Tag } from "@/types";

/** What a drag from the contact table carries. */
export const CONTACT_DRAG_TYPE = "application/x-wacrm-contacts";

export function TagFolder({
  tag,
  count,
  faces,
  selected,
  onToggle,
  onDropContacts,
}: {
  tag: Tag;
  count: number;
  /** Contacts on this page that carry the tag. */
  faces: Pick<Contact, "id" | "name" | "avatar_url">[];
  selected: boolean;
  onToggle: () => void;
  /** Left out for people who may not edit contacts. */
  onDropContacts?: (ids: string[]) => void;
}) {
  const t = useTranslations("Contacts.page");
  const [over, setOver] = useState(false);
  const accepts = (e: React.DragEvent) =>
    !!onDropContacts && e.dataTransfer.types.includes(CONTACT_DRAG_TYPE);

  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onToggle}
      onDragOver={(e) => {
        if (!accepts(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        setOver(false);
        if (!accepts(e)) return;
        e.preventDefault();
        try {
          const ids: unknown = JSON.parse(e.dataTransfer.getData(CONTACT_DRAG_TYPE));
          if (Array.isArray(ids)) onDropContacts!(ids.map(String));
        } catch {
          // Not one of our drags.
        }
      }}
      data-over={over || undefined}
      style={{ "--tag": tag.color } as CSSProperties}
      className={cn(
        "group/folder w-40 shrink-0 [&_*]:pointer-events-none snap-start rounded-2xl border border-border bg-card p-3 text-center transition-[border-color,box-shadow,background-color] duration-200 outline-none hover:bg-card-2 focus-visible:ring-2 focus-visible:ring-ring",
        (selected || over) && "border-primary",
        over && "shadow-[0_0_0_1px_var(--primary),0_8px_30px_-6px_var(--primary)]",
      )}
    >
      <span className="relative block h-23 [perspective:500px]" aria-hidden>
        {/* Back of the folder, with its tab */}
        <span className="absolute top-0 left-0.5 h-6 w-13 rounded-t-lg bg-[#cfcfd9] dark:bg-[#2b2a30]" />
        <span className="absolute inset-x-0.5 top-2.5 bottom-0 rounded-lg bg-[#cfcfd9] dark:bg-[#2b2a30]" />
        {/* Sheets, only when something is inside */}
        {count > 1 && (
          <span className="absolute top-2 left-4 h-14 w-20 -rotate-3 rounded-md bg-[color-mix(in_oklab,var(--tag)_35%,white)] transition-transform duration-300 ease-out group-hover/folder:-translate-y-1 group-data-over/folder:-translate-y-2" />
        )}
        {count > 0 && (
          <span className="absolute top-2.5 right-4 h-14 w-20 rotate-2 rounded-md bg-white p-2 transition-transform duration-300 ease-out group-hover/folder:-translate-y-1.5 group-data-over/folder:-translate-y-3">
            <span className="block size-2.5 rounded-[3px] bg-(--tag)" />
          </span>
        )}
        {/* Frosted front, hinged at the bottom */}
        <span className="absolute inset-x-0 bottom-0 flex h-15 origin-bottom items-end rounded-[10px] border border-white/40 bg-linear-to-b from-white/55 to-white/25 p-2 backdrop-blur-[6px] transition-transform duration-300 ease-out group-data-over/folder:[transform:rotateX(-22deg)] dark:border-white/12 dark:from-[#5c5b64]/70 dark:to-[#232227]/85">
          <span className="flex -space-x-1.5">
            {faces.slice(0, 3).map((c) => (
              <InitialsAvatar
                key={c.id}
                id={c.id}
                name={c.name}
                src={c.avatar_url}
                className="size-4.5 text-[7px] ring-2 ring-[#dcdce4] dark:ring-[#2b2a30]"
              />
            ))}
          </span>
        </span>
      </span>
      <span className="mt-2.5 block truncate text-[13px] font-semibold text-foreground">{tag.name}</span>
      <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums">
        {t("folderCount", { count })}
      </span>
    </button>
  );
}
