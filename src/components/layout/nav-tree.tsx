"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  NAV_GROUPS,
  isActivePath,
  type NavCountKey,
  type NavItem,
} from "@/components/layout/nav";
import { cn } from "@/lib/utils";

type Counts = Partial<Record<NavCountKey, number>>;

function CountPill({ item, counts }: { item: NavItem; counts: Counts }) {
  const t = useTranslations("Sidebar");
  const count = item.count ? counts[item.count] : undefined;
  if (!count) return null;
  const label =
    item.count === "inbox"
      ? t("unreadConversations", { count })
      : item.count === "notifications"
        ? t("unreadNotifications", { count })
        : undefined;
  return (
    <span
      aria-label={label}
      className={cn(
        "min-w-5 rounded-md px-1.5 py-0.5 text-center text-[11px] leading-none tabular-nums",
        // Blue only where a person has to act.
        item.count === "contacts"
          ? "bg-foreground/6 text-muted-foreground"
          : "bg-primary-soft-2 text-primary",
      )}
    >
      {count > 999 ? "999+" : count}
    </span>
  );
}

function Row({ item, counts, nested }: { item: NavItem; counts: Counts; nested?: boolean }) {
  const t = useTranslations("Sidebar");
  const active = isActivePath(usePathname(), item.href);
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex h-10 items-center gap-2.5 rounded-lg px-2.5 text-[13px] font-medium transition-colors lg:h-8",
        active
          ? "bg-accent text-foreground"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {nested && (
        <span
          aria-hidden
          className="absolute top-0 -left-2.5 h-1/2 w-2 rounded-bl-md border-b border-l border-border"
        />
      )}
      <item.icon className="size-4 shrink-0" />
      <span className="flex-1 truncate">{t(item.labelKey)}</span>
      {item.beta && <span className="text-[11px] text-muted-foreground">{t("beta")}</span>}
      <CountPill item={item} counts={counts} />
    </Link>
  );
}

/** Every page, grouped; used by the desktop panel and the phone drawer. */
export function NavTree({ counts }: { counts: Counts }) {
  const t = useTranslations("Sidebar");
  return (
    <nav aria-label={t("primaryNav")} className="min-h-0 flex-1 space-y-3 overflow-y-auto pb-2">
      {NAV_GROUPS.map((group) =>
        group.items.length === 1 ? (
          <Row key={group.id} item={group.items[0]} counts={counts} />
        ) : (
          <div key={group.id}>
            <p className="px-2.5 pb-1 text-xs text-muted-foreground">{t(group.labelKey)}</p>
            <ul className="ml-3.5 pl-2.5">
              {group.items.map((item, i) => (
                <li key={item.href} className="relative">
                  {i < group.items.length - 1 && (
                    <span aria-hidden className="absolute inset-y-0 -left-2.5 border-l border-border" />
                  )}
                  <Row item={item} counts={counts} nested />
                </li>
              ))}
            </ul>
          </div>
        ),
      )}
    </nav>
  );
}
