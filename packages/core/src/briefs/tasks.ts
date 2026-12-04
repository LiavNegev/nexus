import type { Database } from "@panel/db";
import { israelDay } from "../finance";
import { getTaskLists, listTasks, type TaskView } from "../tasks-store";
import { emptyBrief, fitItems, type Brief, type BriefContext } from "./types";

// A panel with dozens of lists would make the home page slow; the first lists are what people use.
const MAX_LISTS = 8;

/** Open tasks that are due today or already late, oldest first. Pure, so it is easy to test. */
export function dueTasks(tasks: TaskView[], today: string): { dueToday: TaskView[]; overdue: TaskView[] } {
  const open = tasks.filter((t) => t.status === "needsAction" && t.due);
  const byDue = (a: TaskView, b: TaskView) => (a.due! < b.due! ? -1 : a.due! > b.due! ? 1 : 0);
  return {
    dueToday: open.filter((t) => t.due === today).sort(byDue),
    overdue: open.filter((t) => t.due! < today).sort(byDue),
  };
}

export async function tasksBrief(db: Database, ctx: BriefContext, href: string): Promise<Brief> {
  const state = await getTaskLists(db, ctx.ownerId, ctx.items);
  if (!state.connected) return emptyBrief("tasks", href, { status: "not_configured", reason: "not_connected" });
  const lists = await Promise.all(state.lists.slice(0, MAX_LISTS).map((l) => listTasks(db, ctx.ownerId, l.id)));
  const { dueToday, overdue } = dueTasks(lists.flat(), israelDay(ctx.now));
  const { items, more } = fitItems([...overdue, ...dueToday]);
  return emptyBrief("tasks", href, {
    figures: [
      { key: "dueToday", value: dueToday.length, unit: "count" },
      { key: "overdue", value: overdue.length, unit: "count" },
    ],
    items: items.map((t) => ({ text: t.title || "—", meta: t.due, tone: t.due! < israelDay(ctx.now) ? "danger" : null })),
    more,
    updatedAt: ctx.now.toISOString(),
  });
}
