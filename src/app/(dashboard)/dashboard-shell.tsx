"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { AuthProvider, useAuth } from "@/hooks/use-auth";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { AccountAccessAlert } from "@/components/layout/account-access-alert";
import { PresenceHeartbeat } from "@/components/presence/presence-heartbeat";
import { BrowserNotificationsListener } from "@/components/notifications/browser-notifications-listener";

// Auth-gated dashboard shell. Extracted from the layout so the layout
// itself can stay a server component and export metadata (noindex) —
// client components can't export Next's metadata object.

const PANEL_KEY = "wacrm.navPanel";

function readPanel(): boolean {
  try {
    return localStorage.getItem(PANEL_KEY) !== "closed";
  } catch {
    return true;
  }
}

function DashboardShellInner({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const t = useTranslations("DashboardShell");

  // Sidebar drawer state — only used on mobile. On lg+ the sidebar is
  // always visible and this stays at `false` (ignored by the component).
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const closeSidebar = useCallback(() => setSidebarOpen(false), []);

  // The inbox brings its own list, so the menu panel starts closed there
  // and that choice is not remembered. Everywhere else it is.
  const inInbox = usePathname().startsWith("/inbox");
  // Not rendered on the server: `loading` is true until the session is read.
  const [panel, setPanel] = useState(() => typeof window === "undefined" || readPanel());
  const [inboxPanel, setInboxPanel] = useState(false);
  const panelOpen = inInbox ? inboxPanel : panel;
  const searchRef = useRef<HTMLInputElement>(null);
  // Set while the panel is open only because someone pressed Ctrl+K.
  const [peeking, setPeeking] = useState(false);

  const togglePanel = useCallback(() => {
    setPeeking(false);
    if (inInbox) {
      setInboxPanel((v) => !v);
      return;
    }
    const next = !panel;
    setPanel(next);
    try {
      localStorage.setItem(PANEL_KEY, next ? "open" : "closed");
    } catch {
      // Private browsing: the choice lasts for this tab.
    }
  }, [inInbox, panel]);

  const endPeek = useCallback(() => setPeeking(false), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "k") return;
      if (!window.matchMedia("(min-width: 1024px)").matches) return;
      e.preventDefault();
      setPeeking(true);
      // After the panel stops being inert; an inert field refuses focus.
      requestAnimationFrame(() => requestAnimationFrame(() => searchRef.current?.focus()));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!loading && !user) {
      router.push("/login");
    }
  }, [user, loading, router]);

  if (loading) {
    return (
      <div className="flex h-dvh items-center justify-center app-stage">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <p className="text-sm text-muted-foreground">{t("loading")}</p>
        </div>
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="h-dvh overflow-hidden app-stage lg:px-4 lg:pt-5 lg:pb-4">
      {/* Reports this tab's online/away presence once we know a user is
          signed in. Headless — renders nothing. */}
      <PresenceHeartbeat />
      {/* Desktop alerts for new customer messages (opt-in via Settings →
          Your profile). Headless — renders nothing. */}
      <BrowserNotificationsListener />
      <div className="flex h-full flex-col overflow-hidden app-frame lg:rounded-2xl lg:border lg:border-border">
        <Header onOpenSidebar={() => setSidebarOpen(true)} />
        <div className="flex min-h-0 flex-1">
          <Sidebar
            open={sidebarOpen}
            onClose={closeSidebar}
            panelOpen={panelOpen || peeking}
            onTogglePanel={panelOpen || !peeking ? togglePanel : endPeek}
            searchRef={searchRef}
            onSearchDone={endPeek}
          />
          {/* Thinner horizontal padding on mobile so cards have room to breathe. */}
          <main className="min-w-0 flex-1 overflow-y-auto p-4 sm:p-6">
            {/* Above every page: writes are being rejected and here's why.
                Renders nothing unless the account/role failed to resolve. */}
            <AccountAccessAlert />
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}

export function DashboardShell({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <DashboardShellInner>{children}</DashboardShellInner>
    </AuthProvider>
  );
}
