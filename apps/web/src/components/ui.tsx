import type { ModuleStatus } from "@panel/core/modules";
import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("card p-5", className)} {...props} />;
}

type ButtonVariant = "primary" | "ghost" | "outline";

const buttonVariants: Record<ButtonVariant, string> = {
  primary: "btn-primary",
  outline: "border border-border bg-surface hover:bg-surface-2 disabled:text-muted disabled:hover:bg-surface",
  ghost: "hover:bg-surface-2 disabled:text-muted disabled:hover:bg-transparent",
};

export function Button({
  className,
  variant = "primary",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return (
    <button
      className={cn(
        "glow inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition disabled:cursor-not-allowed",
        buttonVariants[variant],
        className,
      )}
      {...props}
    />
  );
}

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm placeholder:text-muted",
        className,
      )}
      {...props}
    />
  );
}

const statusStyles: Record<ModuleStatus, string> = {
  active: "bg-success-soft text-success",
  building: "bg-warning-soft text-warning",
  planned: "bg-surface-2 text-muted",
};

export function StatusBadge({ status, label }: { status: ModuleStatus; label: string }) {
  return (
    <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap", statusStyles[status])}>
      {label}
    </span>
  );
}

export type LedTone = "ok" | "live" | "warning" | "danger" | "off";

const ledTones: Record<LedTone, string> = {
  ok: "bg-success text-success led-glow",
  // Live: something happening right now that deserves attention (a print in progress).
  live: "bg-accent text-accent-ink led-glow",
  warning: "bg-warning text-warning led-glow",
  danger: "bg-danger text-danger led-glow",
  // Stopped: a hollow ring, no glow.
  off: "border-[1.5px] border-muted",
};

/**
 * An 8px status "LED". Colour is never the only signal: always put a text label next to it.
 * `working` adds a slow pulse for things that are busy right now (printing, a backup running);
 * it is off when the person prefers reduced motion.
 */
export function Led({ tone, working = false, className }: { tone: LedTone; working?: boolean; className?: string }) {
  return <span aria-hidden className={cn("inline-block size-2 shrink-0 rounded-full", ledTones[tone], working && "led-pulse", className)} />;
}
