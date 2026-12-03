import { cn } from "@/lib/cn";

const SEGMENTS = 20;

/**
 * A 20-block meter for the server page (redesign brief §4): gray normally, yellow from `warnAt`,
 * red from `dangerAt`. The number is always shown as text next to it by the caller, so colour is
 * never the only signal.
 */
export function SegmentedMeter({
  value,
  min = 0,
  max = 100,
  warnAt = 80,
  dangerAt = 90,
  label,
  valueText,
  className,
}: {
  value: number;
  min?: number;
  max?: number;
  warnAt?: number;
  dangerAt?: number;
  /** What a screen reader hears, e.g. "CPU 42%". */
  label: string;
  valueText?: string;
  className?: string;
}) {
  const clamped = Math.min(max, Math.max(min, value));
  const fraction = (clamped - min) / (max - min);
  // Any value above the minimum lights at least one block.
  const lit = clamped > min ? Math.max(1, Math.round(fraction * SEGMENTS)) : 0;
  const fill = value >= dangerAt ? "bg-danger" : value >= warnAt ? "bg-warning" : "bg-muted";
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(clamped)}
      aria-valuetext={valueText}
      // Always fills from the start edge, in Hebrew too.
      className={cn("grid h-2.5 grid-cols-20 gap-[2px]", className)}
    >
      {Array.from({ length: SEGMENTS }, (_, i) => (
        <span key={i} className={cn("rounded-[2px]", i < lit ? fill : "bg-border")} />
      ))}
    </div>
  );
}
