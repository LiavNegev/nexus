"use client";

import { CircleCheckBig } from "lucide-react";
import { useTranslations } from "next-intl";
import type { TaskView } from "@panel/core/google-tasks";
import { cn } from "@/lib/cn";

/** A task's due date as a small read-only all-day marker: outlined, not filled like an event. */
export function TaskChip({ task, className }: { task: TaskView; className?: string }) {
  const t = useTranslations("tasks");
  return (
    <div
      title={t("dueChip", { title: task.title })}
      className={cn("flex w-full min-w-0 items-center gap-1 overflow-hidden rounded border border-dashed border-border bg-surface-2/60 px-1.5 py-0.5 text-xs leading-4 text-muted", className)}
    >
      <CircleCheckBig aria-hidden className="size-3 shrink-0" />
      <span dir="auto" className="min-w-0 flex-1 truncate">{task.title || "—"}</span>
    </div>
  );
}
