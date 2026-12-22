import { CircleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { ReloadButton } from "./reload-button";

/*
 * Page skeletons for the routes' loading.tsx files. Next.js shows a loading.tsx while the page's
 * server data is on its way and swaps in the real page the moment it is ready (no added delay).
 *
 * Timing is pure CSS (globals.css, "Loading states"), so it works the same on a first load before
 * any script has run and on in-app navigation:
 *   - 0-200 ms: nothing new is drawn (nx-delayed), so a fast page never flashes a skeleton;
 *   - 200 ms-10 s: the skeleton, in the shape of the real page, breathing softly;
 *   - after 10 s: the skeleton steps aside for "taking too long" and a reload button.
 * A load that fails outright is handled by the error.tsx files, not here.
 */
export function PageLoading({ children, className }: { children: ReactNode; className?: string }) {
  const t = useTranslations("loading");
  return (
    <div role="status" aria-live="polite" className={cn("nx-delayed", className)}>
      <span className="sr-only">{t("label")}</span>
      <div aria-hidden className="nx-until-timeout">
        {children}
      </div>
      <div className="nx-after-timeout">
        <LoadProblem title={t("slowTitle")} body={t("slowBody")} action={<ReloadButton label={t("retry")} />} />
      </div>
    </div>
  );
}

/** The "could not load" card shared by the timeout above and the error.tsx pages. */
export function LoadProblem({ title, body, action }: { title: string; body: string; action: ReactNode }) {
  return (
    <div role="alert" className="card flex max-w-xl items-start gap-3 p-4">
      <CircleAlert aria-hidden className="mt-0.5 size-5 shrink-0 text-danger" />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-3">
        <div>
          <p className="font-semibold">{title}</p>
          <p className="mt-1 text-sm text-muted">{body}</p>
        </div>
        {action}
      </div>
    </div>
  );
}

/** One grey placeholder shape. Size it with classes (h-4 w-1/2 ...). */
export function Bone({ className }: { className?: string }) {
  return <div className={cn("nx-bone", className)} />;
}

/** A page heading: title on the start side, optional action pill(s) on the end side. */
export function TitleBone({ actions = 0, subtitle = false }: { actions?: number; subtitle?: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-col gap-2">
        <Bone className="h-8 w-44" />
        {subtitle && <Bone className="h-4 w-64 max-w-full" />}
      </div>
      {actions > 0 && (
        <div className="flex gap-2">
          {Array.from({ length: actions }, (_, i) => (
            <Bone key={i} className="h-10 w-24 rounded-lg" />
          ))}
        </div>
      )}
    </div>
  );
}

/** A row of tab or segment pills. */
export function TabsBone({ count = 3 }: { count?: number }) {
  return (
    <div className="flex gap-2">
      {Array.from({ length: count }, (_, i) => (
        <Bone key={i} className="h-9 w-24 rounded-lg" />
      ))}
    </div>
  );
}

/** A card with a title line and a few text lines. */
export function CardBone({ lines = 3, className, title = true }: { lines?: number; className?: string; title?: boolean }) {
  const widths = ["w-full", "w-5/6", "w-2/3", "w-3/4", "w-1/2"];
  return (
    <div className={cn("card flex flex-col gap-3 p-4", className)}>
      {title && <Bone className="h-5 w-1/3" />}
      {Array.from({ length: lines }, (_, i) => (
        <Bone key={i} className={cn("h-3.5", widths[i % widths.length])} />
      ))}
    </div>
  );
}

/** A KPI tile: small label, big number. */
export function KpiBone({ className }: { className?: string }) {
  return (
    <div className={cn("card flex flex-col gap-3 p-4", className)}>
      <Bone className="h-3 w-1/2" />
      <Bone className="h-8 w-2/3" />
    </div>
  );
}

/** A list of rows inside one card (shopping items, tasks, users ...). */
export function ListBone({ rows = 6, leading = "check", className }: { rows?: number; leading?: "check" | "dot" | "icon" | "none"; className?: string }) {
  const widths = ["w-2/3", "w-1/2", "w-3/4", "w-2/5", "w-3/5"];
  return (
    <div className={cn("card divide-y divide-border/60", className)}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3">
          {leading === "check" && <Bone className="size-5 shrink-0 rounded-md" />}
          {leading === "dot" && <Bone className="size-2.5 shrink-0 rounded-full" />}
          {leading === "icon" && <Bone className="size-9 shrink-0 rounded-lg" />}
          <Bone className={cn("h-4", widths[i % widths.length])} />
          <Bone className="ms-auto h-4 w-12 shrink-0" />
        </div>
      ))}
    </div>
  );
}

/** Cards in a responsive grid. */
export function GridBone({ count = 6, className, lines = 2 }: { count?: number; className?: string; lines?: number }) {
  return (
    <div className={cn("grid gap-3 sm:grid-cols-2 xl:grid-cols-3", className)}>
      {Array.from({ length: count }, (_, i) => (
        <CardBone key={i} lines={lines} />
      ))}
    </div>
  );
}

/** A chart area inside a card. */
export function ChartBone({ className }: { className?: string }) {
  return (
    <div className={cn("card flex flex-col gap-4 p-4", className)}>
      <Bone className="h-5 w-1/4" />
      <Bone className="h-48 w-full rounded-lg" />
    </div>
  );
}
