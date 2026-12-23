/*
 * Where the user was, kept in this browser only: each screen's mode (tab, filter, open list, view)
 * and the last screen. Pure logic, so it can be unit-tested; the React side is
 * components/use-remembered.ts (modes) and components/last-screen.tsx (the last screen).
 *
 * A saved value is only a hint: readers check it against what exists now and fall back to their
 * default. Everything is cleared on sign-out and on every signed-out page.
 */

const PREFIX = "nx.view.";
const SCREEN_KEY = "nx.screen";
/** Choices remembered before this file existed, under their own keys (calendar view and toggles, server sort). */
const OLDER_KEYS = ["panel.calendar.view", "panel.calendar.hideRoutines", "panel.calendar.showTasks", "panel.server.sort"];

/** Reopening within this time returns to the last screen; later, the app opens Home. */
export const REOPEN_WINDOW_MS = 3 * 60 * 60_000;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

function storage(): Store | null {
  try {
    return window.localStorage;
  } catch {
    return null; // blocked (private mode): choices then last for this visit only
  }
}

// Read once, then served from memory: another tab of the panel must not change this one's mode.
const memory = new Map<string, string | null>();
const listeners = new Set<() => void>();

export function subscribeView(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function readView(key: string, store: Store | null = storage()): string | null {
  if (!memory.has(key)) {
    let saved: string | null = null;
    try {
      saved = store?.getItem(PREFIX + key) ?? null;
    } catch {
      // unreadable: nothing saved
    }
    memory.set(key, saved);
  }
  return memory.get(key) ?? null;
}

export function writeView(key: string, value: string, store: Store | null = storage()): void {
  memory.set(key, value);
  try {
    store?.setItem(PREFIX + key, value);
  } catch {
    // full or blocked: remembered for this visit only
  }
  listeners.forEach((listener) => listener());
}

/** The option saved as `saved`, or the default when there is none or it is not offered any more. */
export function pickOption<T>(saved: string | null, fallback: T, options: readonly T[]): T {
  if (saved === null) return fallback;
  const found = options.findIndex((option) => String(option) === saved);
  return found < 0 ? fallback : options[found]!;
}

export interface LastScreen {
  path: string;
  at: number;
}

export function saveLastScreen(path: string, now = Date.now(), store: Store | null = storage()): void {
  try {
    store?.setItem(SCREEN_KEY, JSON.stringify({ path, at: now } satisfies LastScreen));
  } catch {
    // not remembered: the next visit opens Home
  }
}

/** The last screen, however old; null when there is none or it is not a path of this app. */
export function readLastScreen(store: Store | null = storage()): LastScreen | null {
  try {
    const value = JSON.parse(store?.getItem(SCREEN_KEY) ?? "null") as LastScreen | null;
    if (!value || typeof value.path !== "string" || typeof value.at !== "number") return null;
    // Same-origin paths only ("//host" would leave the panel).
    return /^\/(?![/\\])/.test(value.path) ? value : null;
  } catch {
    return null;
  }
}

export const isRecent = (screen: LastScreen, now = Date.now()) => now - screen.at >= 0 && now - screen.at < REOPEN_WINDOW_MS;

/** What to try, in order, to reopen a screen: itself, then its module's main page. Home is the caller's last resort. */
export function reopenTargets(path: string, screens: readonly string[]): string[] {
  const pathname = path.split(/[?#]/)[0]!;
  if (pathname === "/") return [];
  const root = screens.find((href) => href !== "/" && (pathname === href || pathname.startsWith(`${href}/`)));
  // Not one of this account's screens (admin rights gone, a module removed): Home.
  if (!root) return [];
  return path === root ? [path] : [path, root];
}

/** Forgets every remembered mode and the last screen (sign-out). Other saved data is not touched. */
export function clearViewState(store: Store | null = storage()): void {
  memory.clear();
  try {
    if (store) {
      const keys = Array.from({ length: store.length }, (_, index) => store.key(index)).filter((key) => key !== null);
      for (const key of keys) if (key.startsWith(PREFIX) || key === SCREEN_KEY || OLDER_KEYS.includes(key)) store.removeItem(key);
    }
  } catch {
    // Storage unavailable: nothing was saved either.
  }
  listeners.forEach((listener) => listener());
}
