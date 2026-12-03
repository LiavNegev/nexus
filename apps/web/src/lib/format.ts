const UNITS = ["B", "KB", "MB", "GB", "TB", "PB"];
// Left-to-right mark: keeps "11.5 GB" from being flipped to "GB 11.5" inside Hebrew text.
const LRM = String.fromCharCode(0x200e);

/** 1536 -> "1.5 KB". Binary units, as Docker and `free` report them. */
export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return "–";
  let value = Math.max(0, bytes);
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1;
  return `${LRM}${value.toFixed(digits)} ${UNITS[unit]}`;
}

export function formatPercent(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "–";
  return `${value.toFixed(digits)}%`;
}

/** 987654 seconds -> "11 days, 10 hr" in the given locale. */
export function formatDuration(seconds: number | null | undefined, locale: string): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return "–";
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const parts = days > 0 ? { days, hours } : hours > 0 ? { hours, minutes } : { minutes };
  type DurationFormatter = new (locale: string, options: { style: string }) => { format(parts: object): string };
  const DurationFormat = (Intl as unknown as { DurationFormat?: DurationFormatter }).DurationFormat;
  if (DurationFormat) return new DurationFormat(locale, { style: "short" }).format(parts);
  return days > 0 ? `${days}d ${hours}h` : hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

/**
 * Relative time ("3 days ago") without the redundant count that Hebrew locale
 * data appends to dual and singular forms ("לפני שבוע (1)" -> "לפני שבוע").
 */
export function relativeTime(format: { relativeTime(date: Date, now: Date): string }, date: Date, now: Date): string {
  return format.relativeTime(date, now).replace(/\s*\(\d+\)/, "");
}

export type DateOrder = "dmy" | "mdy" | "ymd";

/**
 * A numeric date in the person's chosen order (Settings > Display): "15/11/26", "11/15/26" or
 * "26-11-15". Year-less forms drop the year. `utc` reads the day in UTC for values that are plain
 * calendar days stored as midnight UTC. Digits only, so it reads the same in Hebrew and English.
 */
export function formatNumericDate(date: Date, order: DateOrder, year: "full" | "short" | "none" = "none", utc = false): string {
  const y = utc ? date.getUTCFullYear() : date.getFullYear();
  const m = String((utc ? date.getUTCMonth() : date.getMonth()) + 1).padStart(2, "0");
  const d = String(utc ? date.getUTCDate() : date.getDate()).padStart(2, "0");
  const yy = year === "full" ? String(y) : String(y % 100).padStart(2, "0");
  if (order === "ymd") return year === "none" ? `${m}-${d}` : `${yy}-${m}-${d}`;
  if (order === "mdy") return year === "none" ? `${m}/${d}` : `${m}/${d}/${yy}`;
  return year === "none" ? `${d}/${m}` : `${d}/${m}/${yy}`;
}
