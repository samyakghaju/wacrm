"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Bell, BellRing, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const base64 = key.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function saveDevice(subscription: PushSubscription, quiet = false): Promise<Response> {
  return fetch("/api/push", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...subscription.toJSON(), quiet }),
  });
}

/** Alerts on this phone or computer, also while the CRM is closed. */
export function PushToggle() {
  const t = useTranslations("FollowUps");
  const [state, setState] = useState<"loading" | "iphone" | "unsupported" | "on" | "off">("loading");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const detect = async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        // Safari on iPhone has no PushManager until the site is on the Home Screen.
        return /iPhone|iPad|iPod/.test(navigator.userAgent) ? "iphone" : "unsupported";
      }
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = await registration?.pushManager.getSubscription();
      if (!subscription || Notification.permission !== "granted") return "off";
      // Saved again on every visit: the server forgets a device whose
      // owner left the account, and this one may have joined another.
      const saved = await saveDevice(subscription, true);
      return saved.ok ? "on" : "off";
    };
    detect()
      .catch(() => "unsupported" as const)
      .then((next) => {
        if (!cancelled) setState(next);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function turnOn() {
    // Asked first: browsers want the question to follow the tap directly.
    if ((await Notification.requestPermission()) !== "granted") {
      toast.error(t("alertsBlocked"));
      return;
    }
    const res = await fetch("/api/push");
    const { publicKey } = await res.json();
    if (!res.ok) throw new Error("key request failed");
    if (!publicKey) {
      toast.error(t("alertsNotSetUp"));
      return;
    }
    await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
    const registration = await navigator.serviceWorker.ready;
    // A subscription made with an old key cannot be reused.
    await (await registration.pushManager.getSubscription())?.unsubscribe();
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(publicKey),
    });
    const saved = await saveDevice(subscription);
    if (!saved.ok) {
      await subscription.unsubscribe();
      throw new Error("saving failed");
    }
    setState("on");
  }

  async function turnOff() {
    const registration = await navigator.serviceWorker.getRegistration("/");
    const subscription = await registration?.pushManager.getSubscription();
    if (subscription) {
      const removed = await fetch("/api/push", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: subscription.endpoint }),
      });
      if (!removed.ok) throw new Error("removing failed");
      await subscription.unsubscribe();
    }
    setState("off");
  }

  async function toggle() {
    setBusy(true);
    try {
      await (state === "on" ? turnOff() : turnOn());
    } catch (err) {
      console.error("[PushToggle]", err);
      toast.error(t("alertsFailed"));
    } finally {
      setBusy(false);
    }
  }

  if (state === "loading" || state === "unsupported") return null;
  if (state === "iphone") {
    return <p className="max-w-sm text-xs text-muted-foreground">{t("alertsIphone")}</p>;
  }
  const Icon = busy ? Loader2 : state === "on" ? BellRing : Bell;
  return (
    <Button
      size="lg"
      variant={state === "on" ? "outline" : "default"}
      aria-pressed={state === "on"}
      disabled={busy}
      onClick={toggle}
    >
      <Icon className={busy ? "animate-spin" : undefined} />
      {t(state === "on" ? "alertsOn" : "alertsOff")}
    </Button>
  );
}
