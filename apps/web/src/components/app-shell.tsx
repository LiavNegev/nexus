"use client";

import type { PanelModule } from "@panel/core/modules";
import { Bell, Languages, LayoutDashboard, LayoutGrid, LogOut, Moon, ShieldCheck, Sun } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { setLocale } from "@/lib/actions";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/cn";
import { ModuleIcon } from "./module-icon";

interface AppShellProps {
  modules: readonly PanelModule[];
  userName: string;
  unreadCount: number;
  /** Admins get the Admin page in the navigation. */
  isAdmin?: boolean;
  children: ReactNode;
}

export function AppShell({ modules, userName, unreadCount, isAdmin = false, children }: AppShellProps) {
  const t = useTranslations();
  const pathname = usePathname();
  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  // Every module that works is in the phone's bar; planned ones are only in the side menu.
  const mobileModules = modules.filter((m) => m.status !== "planned");

  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-e border-border bg-surface desk:flex">
        <div className="px-5 py-5 text-lg font-bold">{t("app.name")}</div>
        <nav className="flex flex-1 flex-col gap-1 overflow-y-auto px-3 pb-3">
          <NavLink href="/" active={isActive("/")} label={t("nav.home")}>
            <LayoutDashboard aria-hidden className="size-5" />
          </NavLink>
          {modules.map((m) => (
            <NavLink
              key={m.id}
              href={m.href}
              active={isActive(m.href)}
              label={t(`modules.${m.id}.name`)}
              dimmed={m.status === "planned"}
            >
              <ModuleIcon name={m.icon} className="size-5" />
            </NavLink>
          ))}
          <NavLink href="/spaces" active={isActive("/spaces")} label={t("nav.spaces")}>
            <LayoutGrid aria-hidden className="size-5" />
          </NavLink>
          {isAdmin && (
            <NavLink href="/admin" active={isActive("/admin")} label={t("nav.admin")}>
              <ShieldCheck aria-hidden className="size-5" />
            </NavLink>
          )}
        </nav>
        <div className="truncate border-t border-border px-5 py-4 text-sm text-muted">{userName}</div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex h-14 items-center gap-1 border-b border-border bg-surface/90 px-4 backdrop-blur">
          <div className="flex-1 font-bold desk:hidden">{t("app.name")}</div>
          <div className="hidden flex-1 desk:block" />
          <Toolbar unreadCount={unreadCount} notificationsActive={isActive("/notifications")} />
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-24 md:px-8 desk:pb-10">{children}</main>
      </div>

      <MobileBar pathname={pathname} label={t("nav.main")}>
        <TabLink href="/" active={isActive("/")} label={t("nav.home")}>
          <LayoutDashboard aria-hidden className="size-5" />
        </TabLink>
        {mobileModules.map((m) => (
          <TabLink key={m.id} href={m.href} active={isActive(m.href)} label={t(`modules.${m.id}.name`)}>
            <ModuleIcon name={m.icon} className="size-5" />
          </TabLink>
        ))}
        <TabLink href="/spaces" active={isActive("/spaces")} label={t("nav.spaces")}>
          <LayoutGrid aria-hidden className="size-5" />
        </TabLink>
        {isAdmin && (
          <TabLink href="/admin" active={isActive("/admin")} label={t("nav.admin")}>
            <ShieldCheck aria-hidden className="size-5" />
          </TabLink>
        )}
      </MobileBar>
    </div>
  );
}

function NavLink({
  href,
  active,
  label,
  dimmed,
  children,
}: {
  href: string;
  active: boolean;
  label: string;
  dimmed?: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition",
        active ? "bg-accent-soft text-accent" : "hover:bg-surface-2",
        dimmed && !active && "text-muted",
      )}
    >
      {children}
      {label}
    </Link>
  );
}

/**
 * The phone's bottom bar: five tabs fit the screen and the rest are a swipe away. A soft
 * fade on an edge says there is more that way; the open page's tab is kept in view.
 */
function MobileBar({ pathname, label, children }: { pathname: string; label: string; children: ReactNode }) {
  // A language switch flips the direction without changing the path: measure again then too.
  const locale = useLocale();
  const scroller = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ before: false, after: false });

  const measure = useCallback(() => {
    const element = scroller.current;
    if (!element) return;
    // In Hebrew scrollLeft runs from 0 to negative numbers; its size is what counts.
    const position = Math.abs(element.scrollLeft);
    const max = element.scrollWidth - element.clientWidth;
    setMore({ before: position > 2, after: position < max - 2 });
  }, []);

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    element.querySelector<HTMLElement>("[aria-current=page]")?.scrollIntoView({ inline: "nearest", block: "nearest" });
    measure();
  }, [pathname, locale, measure]);

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [measure]);

  return (
    <nav aria-label={label} className="fixed inset-x-0 bottom-0 z-10 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] desk:hidden">
      <div ref={scroller} onScroll={measure} className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain">
        {children}
      </div>
      <div aria-hidden className={cn("pointer-events-none absolute inset-y-0 start-0 w-8 from-surface transition-opacity ltr:bg-linear-to-r rtl:bg-linear-to-l", more.before ? "opacity-100" : "opacity-0")} />
      <div aria-hidden className={cn("pointer-events-none absolute inset-y-0 end-0 w-8 from-surface transition-opacity ltr:bg-linear-to-l rtl:bg-linear-to-r", more.after ? "opacity-100" : "opacity-0")} />
    </nav>
  );
}

function TabLink({ href, active, label, children }: { href: string; active: boolean; label: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        // A fifth of the screen each: five in view, the rest one swipe away. On a wide screen
        // (a phone turned sideways) they all fit side by side.
        "flex w-1/5 shrink-0 snap-start flex-col items-center gap-1 px-1 py-2 text-[11px] font-medium sm:w-auto sm:min-w-20 sm:flex-1 sm:shrink",
        active ? "text-accent" : "text-muted",
      )}
    >
      {children}
      <span className="max-w-full truncate">{label}</span>
    </Link>
  );
}

const iconButton =
  "relative inline-flex size-10 cursor-pointer items-center justify-center rounded-lg transition hover:bg-surface-2";

function Toolbar({ unreadCount, notificationsActive }: { unreadCount: number; notificationsActive: boolean }) {
  const t = useTranslations("nav");
  const locale = useLocale();
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const [pending, startTransition] = useTransition();

  const switchLanguage = () =>
    startTransition(async () => {
      await setLocale(locale === "he" ? "en" : "he");
      router.refresh();
    });

  const signOut = async () => {
    await authClient.signOut();
    router.replace("/login");
    router.refresh();
  };

  return (
    <>
      <Link
        href="/notifications"
        className={cn(iconButton, notificationsActive && "text-accent")}
        aria-label={t("notifications")}
        title={t("notifications")}
      >
        <Bell aria-hidden className="size-5" />
        {unreadCount > 0 && (
          <span className="absolute end-1 top-1 min-w-4 rounded-full bg-danger px-1 text-center text-[10px] leading-4 font-bold text-white">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </Link>
      <button
        type="button"
        className={iconButton}
        onClick={switchLanguage}
        disabled={pending}
        aria-label={t("switchLanguage")}
        title={t("switchLanguage")}
      >
        <Languages aria-hidden className="size-5" />
      </button>
      <button
        type="button"
        className={iconButton}
        onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
        aria-label={t("themeDark")}
        title={`${t("themeLight")} / ${t("themeDark")}`}
      >
        <Sun aria-hidden className="hidden size-5 dark:block" />
        <Moon aria-hidden className="size-5 dark:hidden" />
      </button>
      <button type="button" className={iconButton} onClick={signOut} aria-label={t("signOut")} title={t("signOut")}>
        <LogOut aria-hidden className="size-5 rtl:-scale-x-100" />
      </button>
    </>
  );
}
