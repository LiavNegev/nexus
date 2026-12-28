"use client";

import { getModule } from "@panel/core/modules";
import type { NavItem } from "@panel/core/preferences";
import { LayoutDashboard, Settings, Share2, ShieldCheck, type LucideProps } from "lucide-react";
import { useTranslations } from "next-intl";
import { ModuleIcon } from "./module-icon";

// What each item of the bottom bar is, for the bar itself and for the screen that arranges it.

const PAGES = {
  home: { href: "/", Icon: LayoutDashboard },
  shared: { href: "/shared", Icon: Share2 },
  admin: { href: "/admin", Icon: ShieldCheck },
  settings: { href: "/settings", Icon: Settings },
} as const;
const isPage = (item: NavItem): item is keyof typeof PAGES => item in PAGES;

export const navItemHref = (item: NavItem): string => (isPage(item) ? PAGES[item].href : getModule(item)!.href);

export function NavItemIcon({ item, ...props }: { item: NavItem } & LucideProps) {
  if (!isPage(item)) return <ModuleIcon {...props} name={getModule(item)!.icon} />;
  const { Icon } = PAGES[item];
  return <Icon aria-hidden {...props} />;
}

export function useNavItemLabel(): (item: NavItem) => string {
  const t = useTranslations();
  return (item) => (isPage(item) ? t(`nav.${item}`) : t(`modules.${item}.name`));
}
