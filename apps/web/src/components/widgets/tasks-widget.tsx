"use client";

import type { TasksListData } from "@panel/core/spaces/widgets";
import { Check } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { withInstance } from "@/lib/instance";
import type { WidgetProps } from "./types";
import { WidgetFrame } from "./widget-frame";

export function TasksWidget({ block, title, data, permission, reload, href }: WidgetProps<TasksListData>) {
  const t = useTranslations("widgets.tasks");
  const tw = useTranslations("widgets");
  const format = useFormatter();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const canEdit = permission !== "view";
  const open = data.tasks.filter((task) => task.status === "needsAction").length;

  async function toggle(id: string, done: boolean) {
    setBusy(id);
    setFailed(false);
    try {
      const path = `/api/v1/tasks/lists/${encodeURIComponent(data.list.id)}/tasks/${encodeURIComponent(id)}`;
      const response = await fetch(withInstance(path, block.source?.instanceId ?? null), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: done ? "needsAction" : "completed" }),
      });
      if (!response.ok) setFailed(true);
      else reload();
    } catch {
      setFailed(true);
    } finally {
      setBusy(null);
    }
  }

  return (
    <WidgetFrame title={title} href={href}>
      <p className="mb-1 text-xs text-muted">
        {data.list.title} · {t("open", { count: open })}
      </p>
      {data.tasks.length === 0 ? (
        <p className="text-muted">{t("empty")}</p>
      ) : (
        <ul className="flex flex-col">
          {data.tasks.map((task) => {
            const done = task.status === "completed";
            return (
              <li key={task.id} className={cn("flex items-center gap-2 py-0.5", task.parentId && "ps-5")}>
                <button
                  type="button"
                  disabled={!canEdit || busy === task.id}
                  onClick={() => void toggle(task.id, done)}
                  aria-pressed={done}
                  aria-label={t("check", { name: task.title })}
                  className={cn("flex size-5 shrink-0 items-center justify-center rounded-full border border-border", done && "border-text bg-text text-bg", canEdit && "cursor-pointer")}
                >
                  {done && <Check aria-hidden className="size-3.5" />}
                </button>
                <span className={cn("min-w-0 flex-1 truncate", done && "text-muted line-through")}>{task.title}</span>
                {task.due && (
                  <span className="shrink-0 text-xs text-muted">
                    {format.dateTime(new Date(`${task.due}T00:00:00`), { day: "numeric", month: "short" })}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {failed && <p className="mt-1 text-xs text-danger">{tw("failed")}</p>}
    </WidgetFrame>
  );
}
