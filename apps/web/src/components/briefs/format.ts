/** Two largest units of a duration, e.g. "3d 4h", "2h 10m", "12m" (short, language-aware). */
export function formatDuration(locale: string, seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const unit = (value: number, name: "day" | "hour" | "minute") => new Intl.NumberFormat(locale, { style: "unit", unit: name, unitDisplay: "narrow" }).format(value);
  if (days > 0) return [unit(days, "day"), hours > 0 ? unit(hours, "hour") : ""].filter(Boolean).join(" ");
  if (hours > 0) return [unit(hours, "hour"), minutes > 0 ? unit(minutes, "minute") : ""].filter(Boolean).join(" ");
  return unit(minutes, "minute");
}

const DATE_TIME = /^\d{4}-\d{2}-\d{2}T/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export type MetaKind = "time" | "date" | "text";

/** Item meta is a machine value (contract: BriefItem): a date-time, a date, or plain text such as a quantity. */
export function metaKind(meta: string): MetaKind {
  return DATE_TIME.test(meta) ? "time" : DATE_ONLY.test(meta) ? "date" : "text";
}
