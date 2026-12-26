"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type RefObject } from "react";
import { useTranslations } from "next-intl";
import { PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { NAV_GROUPS, activeNav, type NavGroup } from "@/components/layout/nav";
import { NavSearch } from "@/components/layout/nav-search";
import { NavTree } from "@/components/layout/nav-tree";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useNavCounts } from "@/hooks/use-nav-counts";
import { cn } from "@/lib/utils";

const RAIL_BUTTON =
  "relative flex size-9 items-center justify-center rounded-[10px] border border-transparent text-muted-foreground transition-colors hover:bg-muted hover:text-foreground";

interface SidebarProps {
  /** Phone drawer, opened by the header's menu button. */
  open: boolean;
  onClose: () => void;
  /** Desktop panel beside the icon rail. */
  panelOpen: boolean;
  onTogglePanel: () => void;
  searchRef: RefObject<HTMLInputElement | null>;
  onSearchDone: () => void;
}

export function Sidebar({
  open,
  onClose,
  panelOpen,
  onTogglePanel,
  searchRef,
  onSearchDone,
}: SidebarProps) {
  const t = useTranslations("Sidebar");
  const pathname = usePathname();
  const counts = useNavCounts();
  const drawerSearchRef = useRef<HTMLInputElement>(null);
  const activeGroup = activeNav(pathname)?.group.id;
  const waiting = (counts.inbox ?? 0) + (counts.notifications ?? 0) + (counts.followUps ?? 0);

  // Picking a page is what the drawer was opened for.
  useEffect(() => {
    onClose();
  }, [pathname, onClose]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const railLink = (group: NavGroup) => (
    <Tooltip key={group.id}>
      <TooltipTrigger
        render={
          <Link
            href={group.items[0].href}
            aria-label={t(group.labelKey)}
            className={cn(
              RAIL_BUTTON,
              activeGroup === group.id && "border-border bg-accent text-foreground",
            )}
          />
        }
      >
        <group.icon className="size-[18px]" />
        {group.id === "messages" && waiting > 0 && (
          <span
            aria-hidden
            className="absolute top-1 right-1 size-2 rounded-full bg-primary ring-2 ring-sidebar"
          />
        )}
      </TooltipTrigger>
      <TooltipContent side="right">{t(group.labelKey)}</TooltipContent>
    </Tooltip>
  );
  const toggleLabel = t(panelOpen ? "hidePanel" : "showPanel");
  const ToggleIcon = panelOpen ? PanelLeftClose : PanelLeftOpen;

  return (
    <>
      {/* Desktop: icon rail */}
      <div className="hidden w-14 shrink-0 flex-col items-center gap-1.5 border-r border-border py-3 lg:flex">
        {NAV_GROUPS.map(railLink)}
        <button
          type="button"
          onClick={onTogglePanel}
          aria-label={toggleLabel}
          aria-expanded={panelOpen}
          title={toggleLabel}
          className={cn(RAIL_BUTTON, "mt-auto")}
        >
          <ToggleIcon className="size-[18px]" />
        </button>
      </div>

      {/* Desktop: panel. Its width closes; what is inside keeps its size. */}
      <aside
        inert={!panelOpen}
        className={cn(
          "hidden shrink-0 overflow-hidden transition-[width,opacity] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] lg:block",
          panelOpen ? "w-60 opacity-100" : "w-0 opacity-0",
        )}
      >
        <div className="flex h-full w-60 flex-col gap-3 border-r border-border p-3">
          <NavSearch inputRef={searchRef} onDone={onSearchDone}>
            <NavTree counts={counts} />
          </NavSearch>
        </div>
      </aside>

      {/* Phone: drawer */}
      <button
        type="button"
        tabIndex={-1}
        aria-hidden
        onClick={onClose}
        className={cn(
          "fixed inset-0 z-30 bg-black/60 transition-opacity lg:hidden",
          open ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      />
      <aside
        inert={!open}
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-72 max-w-[85vw] flex-col gap-3 border-r border-border bg-sidebar p-3 transition-transform duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] lg:hidden",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label={t("closeMenu")}
          className="flex size-10 shrink-0 items-center justify-center self-end rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="size-5" />
        </button>
        <NavSearch inputRef={drawerSearchRef} onDone={onClose}>
          <NavTree counts={counts} />
        </NavSearch>
      </aside>
    </>
  );
}
