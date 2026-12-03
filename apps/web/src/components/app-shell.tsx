"use client";

import type { PanelModule } from "@panel/core/modules";
import { Bell, Boxes, Check, Languages, LayoutDashboard, LogOut, Monitor, Moon, ShieldCheck, Sun, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/cn";
import { themes, type Theme } from "@/lib/theme";
import { ModuleIcon } from "./module-icon";

interface AppShellProps {
  modules: readonly PanelModule[];
  userName: string;
  unreadCount: number;
  /** Admins get the Admin page in the navigation. */
  isAdmin?: boolean;
  children: ReactNode;
}

/** Side-menu groups (redesign brief §3.2). Modules not listed here fall into the last group. */
const GROUPS = [
  { id: "life", modules: ["calendar", "tasks", "finance", "nutrition", "shopping"] },
  { id: "lab", modules: ["server", "apps", "smartHome", "printer"] },
] as const;

function byGroup(modules: readonly PanelModule[]) {
  const listed = new Set<string>(GROUPS.flatMap((g) => g.modules));
  const groups = GROUPS.map((g) => ({
    id: g.id,
    // Keep the group's own order, and only modules this person can see.
    modules: g.modules.flatMap((id) => modules.filter((m) => m.id === id)),
  }));
  return { groups, rest: modules.filter((m) => !listed.has(m.id)) };
}

/** The wordmark, used once: the name in capitals, split after three letters (NEX | US), the end in orange. */
function Wordmark({ name }: { name: string }) {
  const caps = name.toUpperCase();
  return (
    <span dir="ltr" aria-label={name} className="font-mono text-lg font-bold tracking-[0.2em]">
      <span aria-hidden>{caps.slice(0, 3)}</span>
      <span aria-hidden className="text-accent">
        {caps.slice(3)}
      </span>
    </span>
  );
}

export function AppShell({ modules, userName, unreadCount, isAdmin = false, children }: AppShellProps) {
  const t = useTranslations();
  const pathname = usePathname();
  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  // Every module that works is in the phone's bar; planned ones are only in the side menu.
  const mobileModules = modules.filter((m) => m.status !== "planned");
  const { groups, rest } = byGroup(modules);
  const moduleLink = (m: PanelModule) => (
    <NavLink key={m.id} href={m.href} active={isActive(m.href)} label={t(`modules.${m.id}.name`)} dimmed={m.status === "planned"}>
      <ModuleIcon name={m.icon} className="size-5" />
    </NavLink>
  );
  // The phone bar follows the same order as the side menu.
  const ordered = [...groups.flatMap((g) => g.modules), ...rest].filter((m) => mobileModules.includes(m));

  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-e border-border bg-surface desk:flex">
        <div className="px-5 py-5">
          <Wordmark name={t("app.name")} />
        </div>
        <nav aria-label={t("nav.main")} className="flex flex-1 flex-col gap-1 overflow-y-auto px-3 pb-3">
          <NavLink href="/" active={isActive("/")} label={t("nav.home")}>
            <LayoutDashboard aria-hidden className="size-5" />
          </NavLink>
          {groups.map(
            (g) =>
              g.modules.length > 0 && (
                <NavGroup key={g.id} label={t(`nav.groups.${g.id}`)}>
                  {g.modules.map(moduleLink)}
                </NavGroup>
              ),
          )}
          <NavGroup label={t("nav.groups.system")}>
            {rest.map(moduleLink)}
            <NavLink href="/spaces" active={isActive("/spaces")} label={t("nav.spaces")}>
              <Boxes aria-hidden className="size-5" />
            </NavLink>
            {isAdmin && (
              <NavLink href="/admin" active={isActive("/admin")} label={t("nav.admin")}>
                <ShieldCheck aria-hidden className="size-5" />
              </NavLink>
            )}
          </NavGroup>
        </nav>
        <div className="truncate border-t border-border px-5 py-4 text-sm text-muted">{userName}</div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex h-14 items-center gap-1 border-b border-border bg-surface/90 px-4 backdrop-blur">
          <div className="flex-1 font-bold desk:hidden">{t("app.name")}</div>
          <div className="hidden flex-1 desk:block" />
          <Toolbar unreadCount={unreadCount} notificationsActive={isActive("/notifications")} userName={userName} />
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-24 md:px-8 desk:pb-10">{children}</main>
      </div>

      <MobileBar pathname={pathname} label={t("nav.main")}>
        <TabLink href="/" active={isActive("/")} label={t("nav.home")}>
          <LayoutDashboard aria-hidden className="size-5" />
        </TabLink>
        {ordered.map((m) => (
          <TabLink key={m.id} href={m.href} active={isActive(m.href)} label={t(`modules.${m.id}.name`)}>
            <ModuleIcon name={m.icon} className="size-5" />
          </TabLink>
        ))}
        <TabLink href="/spaces" active={isActive("/spaces")} label={t("nav.spaces")}>
          <Boxes aria-hidden className="size-5" />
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

function NavGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="mt-4 flex flex-col gap-1">
      <div aria-hidden className="px-3 pb-1 text-xs font-medium tracking-wide text-muted uppercase">
        {label}
      </div>
      {children}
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
        "relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition",
        // The current page: soft orange row, orange icon and label, and a 3px bar on the start edge.
        active ? "bg-accent-soft text-accent-soft-fg before:absolute before:inset-y-1.5 before:start-0 before:w-[3px] before:rounded-full before:bg-accent" : "hover:bg-surface-2",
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
        "relative flex w-1/5 shrink-0 snap-start flex-col items-center gap-1 px-1 py-2 text-[11px] font-medium sm:w-auto sm:min-w-20 sm:flex-1 sm:shrink",
        // The current tab: orange, with a short bar on its top edge.
        active ? "text-accent before:absolute before:inset-x-1/4 before:top-0 before:h-[3px] before:rounded-b-full before:bg-accent" : "text-muted",
      )}
    >
      {children}
      <span className="max-w-full truncate">{label}</span>
    </Link>
  );
}

const subscribeNever = () => () => {};

const iconButton =
  "relative inline-flex size-10 cursor-pointer items-center justify-center rounded-lg transition hover:bg-surface-2";

function Toolbar({ unreadCount, notificationsActive, userName }: { unreadCount: number; notificationsActive: boolean; userName: string }) {
  const t = useTranslations("nav");
  return (
    <>
      <Link
        href="/notifications"
        aria-current={notificationsActive ? "page" : undefined}
        className={cn(iconButton, notificationsActive && "text-accent")}
        aria-label={unreadCount > 0 ? `${t("notifications")} (${unreadCount})` : t("notifications")}
        title={t("notifications")}
      >
        <Bell aria-hidden className="size-5" />
        {unreadCount > 0 && (
          // Unread is attention, not an error: orange. Red stays for real failures.
          <span aria-hidden className="absolute end-1 top-1 min-w-4 rounded-full bg-accent px-1 text-center font-mono text-[11px] leading-4 font-bold text-accent-fg tabular-nums">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </Link>
      <AccountMenu userName={userName} />
    </>
  );
}

/**
 * Account, language, theme and sign out live behind the account icon, so signing out is never a
 * stray click next to everyday buttons (redesign brief §3.4).
 */
function AccountMenu({ userName }: { userName: string }) {
  const t = useTranslations("nav");
  const tTheme = useTranslations("theme");
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const { theme, setTheme } = useTheme();
  // Remember the page the menu was opened on: moving to another page closes it by itself.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const setOpen = (value: boolean) => setOpenOn(value ? pathname : null);
  const [pending, startTransition] = useTransition();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // next-themes only knows the stored theme in the browser; mark the choice after mount.
  const mounted = useSyncExternalStore(subscribeNever, () => true, () => false);
  const current: Theme = mounted && (themes as readonly string[]).includes(theme ?? "") ? (theme as Theme) : "system";

  // Close on a click outside and on Escape (focus goes back to the button).
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpenOn(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenOn(null);
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Both choices are saved on the account (PATCH /me), which also sets the language cookie.
  const savePreference = (body: { locale?: "he" | "en"; theme?: Theme }) =>
    fetch("/api/v1/me", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  const switchLanguage = () =>
    startTransition(async () => {
      await savePreference({ locale: locale === "he" ? "en" : "he" });
      router.refresh();
    });

  const chooseTheme = (next: Theme) => {
    setTheme(next);
    void savePreference({ theme: next }).then(() => router.refresh());
  };

  const signOut = async () => {
    await authClient.signOut();
    router.replace("/login");
    router.refresh();
  };

  const item = "flex w-full cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-start text-sm hover:bg-surface-2 disabled:opacity-50";
  const ThemeIcons = { system: Monitor, light: Sun, dark: Moon } as const;

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        className={cn(iconButton, (open || pathname === "/account") && "text-accent")}
        aria-label={t("accountMenu")}
        title={t("accountMenu")}
        aria-expanded={open}
        aria-controls="account-menu"
        onClick={() => setOpen(!open)}
      >
        <UserRound aria-hidden className="size-5" />
      </button>
      {open && (
        <div id="account-menu" className="absolute end-0 top-12 z-20 w-64 rounded-lg border border-border bg-surface p-1.5 shadow-lg">
          <div className="truncate px-3 pt-1.5 pb-2 text-xs text-muted">{userName}</div>
          <Link href="/account" className={item} aria-current={pathname === "/account" ? "page" : undefined}>
            <UserRound aria-hidden className="size-4 text-muted" />
            {t("account")}
          </Link>
          <button type="button" className={item} onClick={switchLanguage} disabled={pending}>
            <Languages aria-hidden className="size-4 text-muted" />
            <span className="flex-1">{t("language")}</span>
            <span className="text-muted">{t("switchLanguage")}</span>
          </button>
          <div role="group" aria-label={tTheme("label")} className="my-1 border-y border-border py-1">
            <div aria-hidden className="px-3 pt-1 pb-0.5 text-xs text-muted">{tTheme("label")}</div>
            {themes.map((choice) => {
              const Icon = ThemeIcons[choice];
              return (
                <button key={choice} type="button" className={item} aria-pressed={current === choice} onClick={() => chooseTheme(choice)}>
                  <Icon aria-hidden className="size-4 text-muted" />
                  <span className="flex-1">{tTheme(choice)}</span>
                  {current === choice && <Check aria-hidden className="size-4 text-accent" />}
                </button>
              );
            })}
          </div>
          <button type="button" className={item} onClick={signOut}>
            <LogOut aria-hidden className="size-4 text-muted rtl:-scale-x-100" />
            {t("signOut")}
          </button>
        </div>
      )}
    </div>
  );
}
