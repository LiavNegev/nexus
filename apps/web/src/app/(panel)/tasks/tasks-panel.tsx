"use client";

import { taskRows, type TaskListView, type TaskView } from "@panel/core/google-tasks";
import { ArrowDown, ArrowUp, Check, CircleAlert, Pencil, Plus, RotateCw, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { Button, Card, Input } from "@/components/ui";
import { useDisplayPrefs } from "@/components/display-prefs";
import { useRememberedFlag } from "@/components/use-remembered";
import { cn } from "@/lib/cn";
import { formatNumericDate } from "@/lib/format";
import { textDirection } from "@/lib/text-direction";
import { canEditAll, canEditItem, isOwner, type InstanceView } from "@/lib/instance";
import { parseDateString } from "../calendar/date-utils";
import { callTasks, useTasks, type TasksError } from "./use-tasks";

const START_PATH = "/api/v1/calendar/oauth/start";
const fieldClass = "h-10 w-full rounded-lg border border-border bg-surface px-2 text-sm";
const iconButton = "px-2 h-8";

/**
 * Google Tasks: lists, tasks, completing, editing, reordering. Shows the viewer's own tasks
 * (`instance.instanceId` null) or a shared tasks instance; a view-only share gets no
 * controls that change anything.
 *
 * `connectHref`: where the owner goes to connect Google when Tasks is not enabled yet
 * (the consent flow when a Google client is available, else the calendar page).
 */
export function TasksPanel({ instance, connectHref = START_PATH, initialListId, className }: { instance: InstanceView; connectHref?: string; initialListId?: string; className?: string }) {
  const t = useTranslations("tasks");
  const { dateFormat: dateOrder } = useDisplayPrefs();
  const [showCompleted, setShowCompleted] = useRememberedFlag("tasks.completed", false);
  const state = useTasks(instance.instanceId, showCompleted, initialListId);
  const { lists, connected, listId, tasks, error, setError } = state;
  const [listForm, setListForm] = useState<"new" | "rename" | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const owner = isOwner(instance);
  const current = lists?.find((list) => list.id === listId) ?? null;
  // Per list: with item-level shares one list can be editable and the next one view-only.
  const mayEdit = listId !== null && canEditItem(instance, listId);
  const base = (id: string) => `/lists/${encodeURIComponent(id)}`;
  // Google replies flat; rebuild parent → children by position (the server already orders,
  // this also yields each row's depth and the sibling group its arrows move within).
  const rows = tasks ? taskRows(tasks) : null;
  /** Sibling groups for reordering. Orphans are left out: their real parent is elsewhere. */
  const siblingsOf = (groupParentId: string | null) => (rows ?? []).filter((row) => !row.orphan && row.groupParentId === groupParentId).map((row) => row.task);

  /** Runs a change; on failure shows the error and reloads what is really in Google. */
  const mutate = async (action: () => Promise<{ ok: boolean; error?: TasksError }>, reload: "tasks" | "lists" = "tasks") => {
    setBusy(true);
    setError(null);
    const reply = await action();
    if (!reply.ok) setError(reply.error ?? "failed");
    await (reload === "lists" ? state.loadLists() : Promise.resolve());
    await state.loadTasks();
    setBusy(false);
    return reply.ok;
  };

  const addTask = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const title = String(new FormData(form).get("title") ?? "").trim();
    if (!title || !listId) return;
    if (await mutate(() => callTasks(instance.instanceId, "POST", `${base(listId)}/tasks`, { title }))) form.reset();
  };

  const toggle = (task: TaskView) => {
    const status = task.status === "completed" ? "needsAction" : "completed";
    // Shown at once; the reload that follows confirms or corrects it.
    state.setTasks((items) => items.map((item) => (item.id === task.id ? { ...item, status } : item)));
    void mutate(() => callTasks(instance.instanceId, "PATCH", `${base(task.listId)}/tasks/${encodeURIComponent(task.id)}`, { status }));
  };

  const move = (task: TaskView, direction: -1 | 1) => {
    // Same group as drawn; the server keeps the task's parent, so a move never re-parents it.
    const siblings = siblingsOf(task.parentId);
    const index = siblings.findIndex((item) => item.id === task.id);
    const target = index + direction;
    if (target < 0 || target >= siblings.length) return;
    // "After" the sibling that should end up above the task.
    const previousTaskId = direction === -1 ? (siblings[target - 1]?.id ?? null) : siblings[target]!.id;
    void mutate(() => callTasks(instance.instanceId, "PATCH", `${base(task.listId)}/tasks/${encodeURIComponent(task.id)}`, { previousTaskId }));
  };

  const remove = (task: TaskView) => {
    if (!window.confirm(t("deleteConfirm"))) return;
    void mutate(() => callTasks(instance.instanceId, "DELETE", `${base(task.listId)}/tasks/${encodeURIComponent(task.id)}`));
  };

  const saveTask = async (task: TaskView, form: FormData) => {
    const title = String(form.get("title") ?? "").trim();
    if (!title) return;
    const notes = String(form.get("notes") ?? "").trim();
    const due = String(form.get("due") ?? "");
    const moveToListId = String(form.get("list") ?? task.listId);
    const body: Record<string, unknown> = { title, notes: notes || null, due: due || null };
    if (moveToListId !== task.listId) body.moveToListId = moveToListId;
    if (await mutate(() => callTasks(instance.instanceId, "PATCH", `${base(task.listId)}/tasks/${encodeURIComponent(task.id)}`, body))) setEditing(null);
  };

  const submitList = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = String(new FormData(event.currentTarget).get("title") ?? "").trim();
    if (!title) return;
    const mode = listForm;
    setBusy(true);
    setError(null);
    const reply =
      mode === "rename" && listId
        ? await callTasks(instance.instanceId, "PATCH", base(listId), { title })
        : await callTasks<TaskListView>(instance.instanceId, "POST", "/lists", { title });
    if (!reply.ok) setError(reply.error);
    else {
      if (mode === "new") state.selectList((reply.data as TaskListView).id);
      setListForm(null);
    }
    await state.loadLists();
    setBusy(false);
  };

  const deleteList = async () => {
    if (!current || !window.confirm(t("deleteListConfirm", { title: current.title }))) return;
    await mutate(() => callTasks(instance.instanceId, "DELETE", base(current.id)), "lists");
  };

  const errorBanner = error && (
    // An icon and a way out, not only red text: "Try again" clears the message and asks Google again.
    <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-danger/40 bg-danger-soft px-3 py-2.5 text-sm text-text">
      <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
      <p className="min-w-0 flex-1">{t(`errors.${error}`)}</p>
      <Button
        type="button"
        variant="outline"
        className="h-8 shrink-0 px-3 text-xs"
        disabled={busy}
        onClick={() => {
          setError(null);
          void state.loadLists().then(() => state.loadTasks());
        }}
      >
        <RotateCw aria-hidden className="size-3.5" />
        {t("retry")}
      </Button>
    </div>
  );

  // Nothing loaded yet: "loading" only until the first try has failed; then the error with a way out.
  if (lists === null) return <Card className={cn("flex flex-col gap-3", className)}>{errorBanner ?? <p className="text-muted">{t("loading")}</p>}</Card>;

  if (!connected) {
    return (
      <Card className={cn("flex flex-col gap-3", className)}>
        {owner ? (
          <>
            <p className="text-sm">{t(connectHref === START_PATH ? "reconnect.owner" : "reconnect.ownerConnect")}</p>
            {/* An API route that redirects to Google: a full page navigation, not the client router. */}
            <a href={connectHref} className="glow btn-primary inline-flex h-10 items-center self-start rounded-lg px-4 text-sm font-medium">
              {t(connectHref === START_PATH ? "reconnect.button" : "reconnect.connect")}
            </a>
          </>
        ) : (
          <p className="text-muted">{t("reconnect.grantee")}</p>
        )}
      </Card>
    );
  }

  const localToday = (() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  })();

  return (
    <Card className={cn("flex min-w-0 flex-col gap-3", className)}>
      <div className="flex items-center gap-1.5">
        <select
          aria-label={t("lists")}
          value={listId ?? ""}
          onChange={(event) => {
            state.selectList(event.target.value);
            setEditing(null);
            setListForm(null);
          }}
          // The closed select shows the chosen list's title: give it that title's direction.
          dir={textDirection(current?.title)}
          className={cn(fieldClass, "min-w-0 flex-1 font-medium")}
        >
          {lists.map((list) => (
            <option key={list.id} value={list.id} dir="auto">
              {list.title}
            </option>
          ))}
        </select>
        {(canEditAll(instance) || (mayEdit && current)) && (
          <>
            {canEditAll(instance) && (
              <Button variant="outline" className={iconButton} onClick={() => setListForm("new")} title={t("newList")} aria-label={t("newList")}>
                <Plus aria-hidden className="size-4" />
              </Button>
            )}
            {current && mayEdit && (
              <>
                <Button variant="outline" className={iconButton} onClick={() => setListForm("rename")} title={t("renameList")} aria-label={t("renameList")}>
                  <Pencil aria-hidden className="size-4" />
                </Button>
                <Button variant="outline" className={cn(iconButton, "text-danger")} onClick={deleteList} disabled={busy} title={t("deleteList")} aria-label={t("deleteList")}>
                  <Trash2 aria-hidden className="size-4" />
                </Button>
              </>
            )}
          </>
        )}
      </div>

      {listForm && (
        <form method="post" onSubmit={submitList} className="flex gap-2">
          <Input
            name="title"
            required
            maxLength={200}
            autoFocus
            dir="auto"
            defaultValue={listForm === "rename" ? (current?.title ?? "") : ""}
            placeholder={t("newListPlaceholder")}
            aria-label={t("newListPlaceholder")}
          />
          <Button type="submit" disabled={busy}>
            {t(listForm === "new" ? "createList" : "save")}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setListForm(null)}>
            {t("cancel")}
          </Button>
        </form>
      )}

      {errorBanner}

      {lists.length === 0 ? (
        <p className="text-sm text-muted">{t("noLists")}</p>
      ) : (
        <>
          {mayEdit && listId && (
            <form method="post" onSubmit={addTask} className="flex gap-2">
              <Input name="title" required maxLength={1024} dir="auto" placeholder={t("addPlaceholder")} aria-label={t("addPlaceholder")} />
              <Button type="submit" disabled={busy} className="shrink-0">
                {t("add")}
              </Button>
            </form>
          )}

          {rows === null ? (
            // A failed load already shows the error and "Try again" above; never an endless "loading".
            error ? null : <p className="text-sm text-muted">{t("loading")}</p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-muted">{t("noTasks")}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {rows.map(({ task, depth, groupParentId, orphan }) => {
                const done = task.status === "completed";
                const overdue = !done && task.due !== null && task.due < localToday;
                if (editing === task.id) {
                  return (
                    <li key={task.id} className="py-2">
                      <form method="post"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void saveTask(task, new FormData(event.currentTarget));
                        }}
                        className="flex flex-col gap-2"
                      >
                        <label className="flex flex-col gap-1 text-xs font-medium">
                          {t("title")}
                          <Input name="title" required maxLength={1024} defaultValue={task.title} autoFocus dir="auto" />
                        </label>
                        <label className="flex flex-col gap-1 text-xs font-medium">
                          {t("notes")}
                          <textarea name="notes" maxLength={8192} rows={3} dir="auto" defaultValue={task.notes ?? ""} className="rounded-lg border border-border bg-surface px-3 py-2 text-sm" />
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <label className="flex flex-1 flex-col gap-1 text-xs font-medium">
                            {t("due")}
                            <input type="date" name="due" defaultValue={task.due ?? ""} className={fieldClass} />
                          </label>
                          {lists.filter((list) => canEditItem(instance, list.id)).length > 1 && !task.parentId && (
                            <label className="flex flex-1 flex-col gap-1 text-xs font-medium">
                              {t("moveToList")}
                              <select name="list" defaultValue={task.listId} className={fieldClass}>
                                {lists.filter((list) => canEditItem(instance, list.id)).map((list) => (
                                  <option key={list.id} value={list.id} dir="auto">
                                    {list.id === task.listId ? t("stay") : list.title}
                                  </option>
                                ))}
                              </select>
                            </label>
                          )}
                        </div>
                        <p className="text-xs text-muted">{t("moveToListHint")}</p>
                        <div className="flex gap-2">
                          <Button type="submit" disabled={busy}>
                            {t("save")}
                          </Button>
                          <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                            {t("cancel")}
                          </Button>
                        </div>
                      </form>
                    </li>
                  );
                }
                // Arrows are per sibling group: first child has no ↑, last child no ↓.
                const siblings = orphan ? [] : siblingsOf(groupParentId);
                const position = siblings.findIndex((item) => item.id === task.id);
                return (
                  // The row takes its title's direction: a Hebrew task has its checkbox and
                  // subtask indent on the right even on the English page, and the reverse.
                  <li key={task.id} dir={textDirection(task.title)} className="flex items-start gap-2 py-2" style={depth ? { paddingInlineStart: `${depth * 1.75}rem` } : undefined}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={done}
                      aria-label={t(done ? "markOpen" : "markDone")}
                      disabled={!mayEdit || busy}
                      onClick={() => toggle(task)}
                      className={cn(
                        "mt-0.5 flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full border-2 transition disabled:cursor-default",
                        done ? "border-text bg-text text-bg" : "border-muted hover:border-text",
                      )}
                    >
                      {done && <Check aria-hidden className="size-3" strokeWidth={3} />}
                    </button>
                    <div className="min-w-0 flex-1">
                      <p dir="auto" className={cn("text-start wrap-break-word", done && "text-muted line-through")}>{task.title || "—"}</p>
                      {task.notes && <p dir="auto" className="line-clamp-2 text-start text-xs wrap-break-word text-muted">{task.notes}</p>}
                      {task.due && (
                        <p className={cn("text-xs font-mono tabular-nums", overdue ? "font-medium text-danger" : "text-muted")}>
                          {overdue && `${t("overdue")} · `}
                          {formatNumericDate(parseDateString(task.due), dateOrder)}
                        </p>
                      )}
                    </div>
                    {mayEdit && (
                      <div className="flex shrink-0 items-center">
                        <Button variant="ghost" className={iconButton} disabled={busy || position <= 0} onClick={() => move(task, -1)} title={t("moveUp")} aria-label={t("moveUp")}>
                          <ArrowUp aria-hidden className="size-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          className={iconButton}
                          disabled={busy || position < 0 || position === siblings.length - 1}
                          onClick={() => move(task, 1)}
                          title={t("moveDown")}
                          aria-label={t("moveDown")}
                        >
                          <ArrowDown aria-hidden className="size-4" />
                        </Button>
                        <Button variant="ghost" className={iconButton} onClick={() => setEditing(task.id)} title={t("edit")} aria-label={t("edit")}>
                          <Pencil aria-hidden className="size-4" />
                        </Button>
                        <Button variant="ghost" className={cn(iconButton, "text-danger")} disabled={busy} onClick={() => remove(task)} title={t("delete")} aria-label={t("delete")}>
                          <Trash2 aria-hidden className="size-4" />
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={showCompleted} onChange={(event) => setShowCompleted(event.target.checked)} className="size-4 accent-(--accent)" />
            {t("showCompleted")}
          </label>
        </>
      )}
    </Card>
  );
}
