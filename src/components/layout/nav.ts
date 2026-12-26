import {
  Bell,
  Bot,
  GitBranch,
  LayoutDashboard,
  MessageSquare,
  PhoneCall,
  Radio,
  Settings,
  Users,
  Workflow,
  Zap,
} from "lucide-react";

export type NavCountKey = "inbox" | "followUps" | "notifications" | "contacts";

export interface NavItem {
  href: string;
  /** Key in the `Sidebar` messages. */
  labelKey: string;
  icon: typeof LayoutDashboard;
  count?: NavCountKey;
  beta?: boolean;
}

export interface NavGroup {
  id: string;
  labelKey: string;
  icon: typeof LayoutDashboard;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    id: "home",
    labelKey: "dashboard",
    icon: LayoutDashboard,
    items: [{ href: "/dashboard", labelKey: "dashboard", icon: LayoutDashboard }],
  },
  {
    id: "messages",
    labelKey: "groupMessages",
    icon: MessageSquare,
    items: [
      { href: "/inbox", labelKey: "inbox", icon: MessageSquare, count: "inbox" },
      { href: "/follow-ups", labelKey: "followUps", icon: PhoneCall, count: "followUps" },
      { href: "/notifications", labelKey: "notifications", icon: Bell, count: "notifications" },
    ],
  },
  {
    id: "customers",
    labelKey: "groupCustomers",
    icon: Users,
    items: [
      { href: "/contacts", labelKey: "contacts", icon: Users, count: "contacts" },
      { href: "/pipelines", labelKey: "pipelines", icon: GitBranch },
      { href: "/broadcasts", labelKey: "broadcasts", icon: Radio },
    ],
  },
  {
    id: "automation",
    labelKey: "groupAutomation",
    icon: Zap,
    items: [
      { href: "/automations", labelKey: "automations", icon: Zap },
      { href: "/flows", labelKey: "flows", icon: Workflow, beta: true },
      { href: "/agents", labelKey: "aiAgents", icon: Bot },
    ],
  },
  {
    id: "settings",
    labelKey: "settings",
    icon: Settings,
    items: [{ href: "/settings", labelKey: "settings", icon: Settings }],
  },
];

export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

export function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function activeNav(pathname: string): { group: NavGroup; item: NavItem } | null {
  for (const group of NAV_GROUPS) {
    const item = group.items.find((i) => isActivePath(pathname, i.href));
    if (item) return { group, item };
  }
  return null;
}
