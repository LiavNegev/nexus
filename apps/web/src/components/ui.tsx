import type { ModuleStatus } from "@panel/core/modules";
import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-xl border border-border bg-surface p-5", className)} {...props} />;
}

type ButtonVariant = "primary" | "ghost" | "outline";

const buttonVariants: Record<ButtonVariant, string> = {
  primary: "bg-accent text-accent-fg hover:opacity-90",
  outline: "border border-border bg-surface hover:bg-surface-2",
  ghost: "hover:bg-surface-2",
};

export function Button({
  className,
  variant = "primary",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return (
    <button
      className={cn(
        "inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-60",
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
  active: "bg-accent-soft text-accent",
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
