"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type RefObject } from "react";
import { useTranslations } from "next-intl";
import { Search } from "lucide-react";
import { NAV_ITEMS } from "@/components/layout/nav";
import { InitialsAvatar } from "@/components/ui/initials-avatar";
import { contactSearchFilter } from "@/lib/contacts/search-filter";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { contactHandle } from "@/lib/whatsapp/wa-identity";
import type { Contact } from "@/types";

type Hit = Pick<
  Contact,
  "id" | "name" | "phone" | "company" | "avatar_url" | "wa_username" | "wa_user_id"
>;

function Marked({ text, query }: { text: string; query: string }) {
  const at = text.toLowerCase().indexOf(query.toLowerCase());
  if (!query || at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark className="rounded-[3px] bg-primary-soft-2 text-inherit">
        {text.slice(at, at + query.length)}
      </mark>
      {text.slice(at + query.length)}
    </>
  );
}

/** Finds contacts and pages. `children` is what shows while nothing is typed. */
export function NavSearch({
  inputRef,
  onDone,
  children,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  /** Called after a result is opened. */
  onDone?: () => void;
  children: React.ReactNode;
}) {
  const t = useTranslations("Sidebar");
  const router = useRouter();
  const [value, setValue] = useState("");
  const [found, setFound] = useState<{ query: string; hits: Hit[] } | null>(null);
  const [active, setActive] = useState(0);
  const query = value.trim();

  useEffect(() => {
    if (!query) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const filter = contactSearchFilter(query, { includeEmail: true });
      const { data } = filter
        ? await createClient()
            .from("contacts")
            .select("id, name, phone, company, avatar_url, wa_username, wa_user_id")
            .or(filter)
            .order("created_at", { ascending: false })
            .limit(7)
        : { data: [] };
      if (!cancelled) setFound({ query, hits: (data ?? []) as Hit[] });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const results = useMemo(() => {
    const pages = NAV_ITEMS.map((item) => ({ item, label: t(item.labelKey) }))
      .filter(({ label }) => label.toLowerCase().includes(query.toLowerCase()))
      .slice(0, 3)
      .map(({ item, label }) => ({
        key: item.href,
        href: item.href,
        title: label,
        detail: t("resultPage"),
        icon: (
          <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-muted">
            <item.icon className="size-3.5" />
          </span>
        ),
      }));
    const contacts = (found?.hits ?? []).map((c) => ({
      key: c.id,
      href: `/contacts?contact=${c.id}`,
      title: c.name || contactHandle(c),
      detail: [c.name ? contactHandle(c) : null, c.company].filter(Boolean).join(" · "),
      icon: <InitialsAvatar id={c.id} name={c.name} src={c.avatar_url} />,
    }));
    return [...contacts, ...pages];
  }, [found, query, t]);

  function clear() {
    setValue("");
    setFound(null);
    setActive(0);
  }

  function open(href: string) {
    clear();
    inputRef.current?.blur();
    router.push(href);
    onDone?.();
  }

  const current = Math.min(active, results.length - 1);

  return (
    <>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label={t("searchLabel")}
          aria-expanded={!!query}
          aria-controls="nav-search-results"
          aria-activedescendant={query && results[current] ? `nav-hit-${current}` : undefined}
          autoComplete="off"
          placeholder={t("search")}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              // The phone drawer also listens for Escape.
              if (value) e.stopPropagation();
              if (value) clear();
              else {
                e.currentTarget.blur();
                onDone?.();
              }
            } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              if (!results.length) return;
              const step = e.key === "ArrowDown" ? 1 : -1;
              setActive((current + step + results.length) % results.length);
            } else if (e.key === "Enter" && query && results[current]) {
              open(results[current].href);
            }
          }}
          className="h-9 w-full rounded-lg border border-border bg-card-2 pr-14 pl-8 text-base text-foreground transition-[border-color,box-shadow] outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-3 focus:ring-primary-soft lg:h-8 lg:text-[13px]"
        />
        <kbd className="pointer-events-none absolute top-1/2 right-2 hidden -translate-y-1/2 rounded-[5px] border border-border px-1.5 py-0.5 font-sans text-[10px] text-muted-foreground lg:block">
          {value ? "Esc" : "Ctrl K"}
        </kbd>
      </div>

      {query ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <p className="px-2 pt-1 pb-2 text-xs text-muted-foreground">{t("topResults")}</p>
          <ul id="nav-search-results" role="listbox" aria-label={t("topResults")} className="space-y-0.5">
            {results.map((r, i) => (
              <li
                key={r.key}
                id={`nav-hit-${i}`}
                role="option"
                aria-selected={i === current}
                onMouseMove={() => setActive(i)}
                // Keeps focus in the field until the result has opened.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => open(r.href)}
                className={cn(
                  "flex cursor-pointer items-center gap-2.5 rounded-lg border border-transparent px-2 py-1.5",
                  i === current && "border-primary/45 bg-primary-soft",
                )}
              >
                {r.icon}
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-medium text-foreground">
                    <Marked text={r.title} query={query} />
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">{r.detail}</span>
                </span>
              </li>
            ))}
          </ul>
          {results.length === 0 && found?.query === query && (
            <p className="px-2 py-3 text-[13px] text-muted-foreground">{t("noResults", { query })}</p>
          )}
        </div>
      ) : (
        children
      )}
    </>
  );
}
