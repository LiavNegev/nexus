"use client";

import type { PanelModule } from "@panel/core/modules";
import { Bell, CloudOff, Languages, LayoutDashboard, LogOut, Monitor, Moon, RefreshCw, Settings, Share2, ShieldCheck, Sun, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/cn";
import { themes, type Theme } from "@/lib/theme";
import { BrandLockup } from "./brand-lockup";
import { LastScreen } from "./last-screen";
import { clearSavedData, LiveData, useLiveData } from "./live-data";
import { ModuleIcon } from "./module-icon";
import { PageLoaderMark } from "./nexus-mark";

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
  // Every screen reachable from the shell is preloaded at start (live-data.tsx).
  const screens = ["/", "/shared", ...modules.map((m) => m.href), ...(isAdmin ? ["/admin"] : []), "/notifications", "/settings"];

  return (
    <LiveData hrefs={screens}>
    <LastScreen screens={screens} />
    {/* data-nx-shell marks a signed-in app page: only those are saved for offline use (public/sw.js). */}
    <div className="flex min-h-dvh" data-nx-shell="">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-e border-border bg-surface desk:flex">
        <div className="px-5 py-5">
          <Link href="/" aria-label={t("brand.home")} className="inline-flex rounded-lg">
            <BrandLockup size="sidebar" />
          </Link>
        </div>
        <nav aria-label={t("nav.main")} className="flex flex-1 flex-col gap-1 overflow-y-auto px-3 pb-3">
          <NavLink href="/" active={isActive("/")} label={t("nav.home")}>
            <LayoutDashboard aria-hidden className="size-5" />
          </NavLink>
          <NavLink href="/shared" active={isActive("/shared")} label={t("nav.shared")}>
            <Share2 aria-hidden className="size-5" />
          </NavLink>
          {groups.map(
            (g) =>
              g.modules.length > 0 && (
                <NavGroup key={g.id} label={t(`nav.groups.${g.id}`)}>
                  {g.modules.map(moduleLink)}
                </NavGroup>
              ),
          )}
          {(rest.length > 0 || isAdmin) && (
            <NavGroup label={t("nav.groups.system")}>
              {rest.map(moduleLink)}
              {isAdmin && (
                <NavLink href="/admin" active={isActive("/admin")} label={t("nav.admin")}>
                  <ShieldCheck aria-hidden className="size-5" />
                </NavLink>
              )}
            </NavGroup>
          )}
        </nav>
        <div className="truncate border-t border-border px-5 py-4 text-sm text-muted">{userName}</div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex h-14 items-center gap-1 border-b border-border bg-surface/90 px-4 backdrop-blur">
          <div className="flex-1 desk:hidden">
            <Link href="/" aria-label={t("brand.home")} className="inline-flex rounded-lg">
              <BrandLockup size="bar" />
            </Link>
          </div>
          <div className="hidden flex-1 desk:block" />
          <Toolbar unreadCount={unreadCount} notificationsActive={isActive("/notifications")} userName={userName} />
        </header>

        <main className="relative mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-24 md:px-8 desk:pb-10">
          <OfflineBanner />
          <RefreshCover />
          {children}
        </main>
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
        <TabLink href="/shared" active={isActive("/shared")} label={t("nav.shared")}>
          <Share2 aria-hidden className="size-5" />
        </TabLink>
        {isAdmin && (
          <TabLink href="/admin" active={isActive("/admin")} label={t("nav.admin")}>
            <ShieldCheck aria-hidden className="size-5" />
          </TabLink>
        )}
      </MobileBar>
    </div>
    </LiveData>
  );
}

/** Offline: the last saved data stays on screen; say so, with the time it was saved. */
function OfflineBanner() {
  const t = useTranslations("loading");
  const format = useFormatter();
  const { offline, savedAt } = useLiveData();
  if (!offline) return null;
  return (
    <div role="status" className="mb-4 flex items-center gap-2 rounded-lg border border-warning/40 bg-warning-soft px-3 py-2 text-sm text-warning">
      <CloudOff aria-hidden className="size-4 shrink-0" />
      <span className="font-semibold">{t("offlineTitle")}</span>
      {savedAt && (
        <span>
          {"· "}
          {t.rich("offlineSavedAt", {
            time: format.dateTime(new Date(savedAt), { dateStyle: "short", timeStyle: "short" }),
            mono: (chunks) => <span className="font-mono tabular-nums">{chunks}</span>,
          })}
        </span>
      )}
    </div>
  );
}

/** A manual refresh of the current page: the page loader over the page until the new data is in. */
function RefreshCover() {
  const t = useTranslations("loading");
  const { refreshing } = useLiveData();
  if (!refreshing) return null;
  return (
    <div role="status" className="absolute inset-0 z-[5] grid place-items-start justify-center bg-bg/70 pt-[18vh]">
      <span className="sr-only">{t("refreshing")}</span>
      <PageLoaderMark />
    </div>
  );
}

function NavGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="mt-6 flex flex-col gap-1">
      <div aria-hidden className="px-3 pb-1 text-xs text-muted">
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
        // Keyboard focus shows the glow (centred) instead of an outline box around the row.
        "glow flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition focus-visible:outline-none",
        // The current page: soft orange row, orange icon and label, a 3px bar on the start edge and a steady glow.
        active ? "bg-accent-soft text-accent-soft-fg" : "hover:bg-surface-2",
        dimmed && !active && "text-muted",
      )}
    >
      {active && <span aria-hidden className="absolute inset-y-1.5 start-0 w-[3px] rounded-full bg-accent" />}
      {children}
      {label}
    </Link>
  );
}

/**
 * The phone's bottom bar: five tabs fit the screen and the rest are a swipe away. A soft
 * fade on an edge says there is more that way; the open page's tab is kept in view.
 *
 * The bar has one arrangement in every language, the Hebrew one: Home on the far right, the rest
 * to its left. It is always laid out right to left (`dir` on the nav), whatever the page's
 * direction, so only the labels change with the language and the bar never moves.
 */
function MobileBar({ pathname, label, children }: { pathname: string; label: string; children: ReactNode }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ before: false, after: false });

  const measure = useCallback(() => {
    const element = scroller.current;
    if (!element) return;
    // Right to left, scrollLeft runs from 0 to negative numbers; its size is what counts.
    const position = Math.abs(element.scrollLeft);
    const max = element.scrollWidth - element.clientWidth;
    setMore({ before: position > 2, after: position < max - 2 });
  }, []);

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    element.querySelector<HTMLElement>("[aria-current=page]")?.scrollIntoView({ inline: "nearest", block: "nearest" });
    measure();
  }, [pathname, measure]);

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [measure]);

  return (
    <nav dir="rtl" aria-label={label} className="fixed inset-x-0 bottom-0 z-10 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] desk:hidden">
      <div ref={scroller} onScroll={measure} className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain">
        {children}
      </div>
      <div aria-hidden className={cn("pointer-events-none absolute inset-y-0 start-0 w-8 bg-linear-to-l from-surface transition-opacity", more.before ? "opacity-100" : "opacity-0")} />
      <div aria-hidden className={cn("pointer-events-none absolute inset-y-0 end-0 w-8 bg-linear-to-r from-surface transition-opacity", more.after ? "opacity-100" : "opacity-0")} />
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
        "glow flex w-1/5 shrink-0 snap-start flex-col items-center gap-1 px-1 py-2 text-[11px] font-medium sm:w-auto sm:min-w-20 sm:flex-1 sm:shrink",
        // The current tab: orange, with a short bar on its top edge.
        active ? "text-accent-ink" : "text-muted",
      )}
    >
      {active && <span aria-hidden className="absolute inset-x-1/4 top-0 h-[3px] rounded-b-full bg-accent" />}
      {children}
      <span dir="auto" className="max-w-full truncate">{label}</span>
    </Link>
  );
}

const subscribeNever = () => () => {};

const iconButton =
  "glow relative inline-flex size-10 cursor-pointer items-center justify-center rounded-lg transition hover:bg-surface-2";

/**
 * The header's controls, counted from the end edge: Notifications · Language · Theme · Account. Language and
 * theme are one click each, as before the first redesign (round 2 §1); only signing out sits
 * behind the account icon, so it is never a stray click next to everyday buttons.
 */
function Toolbar({ unreadCount, notificationsActive, userName }: { unreadCount: number; notificationsActive: boolean; userName: string }) {
  const t = useTranslations("nav");
  const tTheme = useTranslations("theme");
  const locale = useLocale();
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [pending, startTransition] = useTransition();
  // next-themes only knows the stored theme in the browser; render the icon after mount.
  const mounted = useSyncExternalStore(subscribeNever, () => true, () => false);
  const current: Theme = mounted && (themes as readonly string[]).includes(theme ?? "") ? (theme as Theme) : "system";
  const ThemeIcon = current === "light" ? Sun : current === "dark" ? Moon : Monitor;
  const themeLabel = `${tTheme("label")}: ${tTheme(current)}`;

  // Both choices are saved on the account (PATCH /me), which also sets the language cookie.
  const savePreference = (body: { locale?: "he" | "en"; theme?: Theme }) =>
    fetch("/api/v1/me", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  const switchLanguage = () =>
    startTransition(async () => {
      await savePreference({ locale: locale === "he" ? "en" : "he" });
      router.refresh();
    });

  const cycleTheme = () => {
    const next = themes[(themes.indexOf(current) + 1) % themes.length];
    setTheme(next);
    void savePreference({ theme: next }).then(() => router.refresh());
  };

  const { refresh, refreshing } = useLiveData();

  return (
    <>
      <AccountMenu userName={userName} />
      <button type="button" className={iconButton} onClick={refresh} disabled={refreshing} aria-label={t("refresh")} title={t("refresh")}>
        <RefreshCw aria-hidden className={cn("size-5", refreshing && "motion-safe:animate-spin")} />
      </button>
      <button type="button" className={iconButton} onClick={cycleTheme} aria-label={themeLabel} title={themeLabel}>
        <ThemeIcon aria-hidden className="size-5" />
      </button>
      <button type="button" className={iconButton} onClick={switchLanguage} disabled={pending} aria-label={t("switchLanguage")} title={t("switchLanguage")} data-needs-server="">
        <Languages aria-hidden className="size-5" />
      </button>
      <Link
        href="/notifications"
        aria-current={notificationsActive ? "page" : undefined}
        className={cn(iconButton, notificationsActive && "text-accent-ink")}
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
    </>
  );
}

/** The account icon opens a small menu: the account page and sign out. */
function AccountMenu({ userName }: { userName: string }) {
  const t = useTranslations("nav");
  const router = useRouter();
  const pathname = usePathname();
  // Remember the page the menu was opened on: moving to another page closes it by itself.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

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

  const signOut = async () => {
    // Saved pages hold this account's data: forget them before anything else.
    await clearSavedData();
    await authClient.signOut();
    router.replace("/login");
    router.refresh();
  };

  const item = "flex w-full cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-start text-sm hover:bg-surface-2";

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        className={cn(iconButton, (open || pathname === "/settings") && "text-accent-ink")}
        aria-label={t("accountMenu")}
        title={t("accountMenu")}
        aria-expanded={open}
        aria-controls="account-menu"
        onClick={() => setOpenOn(open ? null : pathname)}
      >
        <UserRound aria-hidden className="size-5" />
      </button>
      {open && (
        <div id="account-menu" className="absolute end-0 top-12 z-20 w-60 rounded-lg border border-border bg-surface p-1.5 shadow-lg">
          <div className="truncate px-3 pt-1.5 pb-2 text-xs text-muted">{userName}</div>
          <Link href="/settings" className={item} aria-current={pathname === "/settings" ? "page" : undefined}>
            <Settings aria-hidden className="size-4 text-muted" />
            {t("settings")}
          </Link>
          <div className="my-1 border-t border-border" />
          <button type="button" className={item} onClick={signOut}>
            <LogOut aria-hidden className="size-4 text-muted rtl:-scale-x-100" />
            {t("signOut")}
          </button>
        </div>
      )}
    </div>
  );
}
