import { cn } from "@/lib/cn";

/** `tone` colours the fill: live = something running now (orange), warning/danger = over a limit. */
export function ProgressBar({ value, className, tone = "default", label }: { value: number | null; className?: string; tone?: "default" | "live" | "warning" | "danger"; label?: string }) {
  const pct = value === null || !Number.isFinite(value) ? 0 : Math.max(0, Math.min(100, value));
  return (
    <div className={cn("h-2 w-full overflow-hidden rounded-full bg-surface-2", className)} role="progressbar" aria-label={label} aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn("h-full rounded-full", { default: "bg-muted", live: "bg-accent", warning: "bg-warning", danger: "bg-danger" }[tone])} style={{ width: `${pct}%` }} />
    </div>
  );
}
