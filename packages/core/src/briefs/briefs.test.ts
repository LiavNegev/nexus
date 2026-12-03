import { describe, expect, it } from "vitest";
import type { EventView } from "../calendar-store";
import type { PrinterStatus } from "../printer/bambu";
import { emptyStatus } from "../printer/bambu";
import type { TaskView } from "../tasks-store";
import { agendaDays } from "./calendar";
import { printerBriefFrom } from "./printer";
import { containerIsDown, serverBriefFrom } from "./server";
import { dueTasks } from "./tasks";
import { fitItems, REFRESH_SECONDS } from "./types";

const GB = 1024 ** 3;
const host = (over: Partial<Parameters<typeof serverBriefFrom>[0] & object> = {}) => ({
  sampledAt: "2026-12-04T10:00:00.000Z",
  cpuPct: 20,
  memUsed: 4 * GB,
  memTotal: 16 * GB,
  uptimeS: 90_000,
  disks: [
    { label: "root", total: 100 * GB, used: 40 * GB, path: "/", free: 60 * GB },
    { label: "data", total: 100 * GB, used: 70 * GB, path: "/data", free: 30 * GB },
  ],
  ...over,
});
const up = { state: "running" as const, health: null, exitCode: 0 };

describe("server brief", () => {
  it("is ok with figures for CPU, memory, the fullest disk and uptime", () => {
    const b = serverBriefFrom(host() as never, [up, { ...up, state: "exited" }]);
    expect(b).toMatchObject({ status: "ok", reason: null, module: "server", refreshSeconds: 30, private: false });
    expect(b.figures).toEqual([
      { key: "cpu", value: 20, unit: "percent", max: 100 },
      { key: "ram", value: 25, unit: "percent", max: 100 },
      { key: "disk", value: 70, unit: "percent", max: 100 },
      { key: "uptime", value: 90_000, unit: "duration_s" },
    ]);
    expect(b.detail).toEqual({ containers: { running: 1, stopped: 1 } });
  });

  it("warns above 85 percent, not at exactly 85", () => {
    expect(serverBriefFrom(host({ cpuPct: 85 }) as never, [up])).toMatchObject({ status: "ok" });
    expect(serverBriefFrom(host({ cpuPct: 86 }) as never, [up])).toMatchObject({ status: "warning", reason: "resource_high" });
    expect(serverBriefFrom(host({ memUsed: 15 * GB }) as never, [up])).toMatchObject({ status: "warning", reason: "resource_high" });
    const fullDisk = host({ disks: [{ label: "d", total: 100 * GB, used: 90 * GB, path: "/", free: 10 * GB }] });
    expect(serverBriefFrom(fullDisk as never, [up])).toMatchObject({ status: "warning", reason: "resource_high" });
  });

  it("warns when a container is unhealthy, restarting or crashed, but not for a finished one-shot job", () => {
    for (const bad of [{ ...up, health: "unhealthy" as const }, { ...up, state: "restarting" as const }, { state: "exited" as const, health: null, exitCode: 1 }]) {
      expect(serverBriefFrom(host() as never, [up, bad])).toMatchObject({ status: "warning", reason: "container_down" });
    }
    expect(containerIsDown({ state: "exited", health: null, exitCode: 0 })).toBe(false);
    expect(containerIsDown({ state: "exited", health: null, exitCode: 137 })).toBe(false);
    expect(serverBriefFrom(host() as never, [up, { state: "exited", health: null, exitCode: 0 }])).toMatchObject({ status: "ok" });
  });

  it("reports unreachable Docker as null containers and a warning, never an error", () => {
    const b = serverBriefFrom(host() as never, null);
    expect(b).toMatchObject({ status: "warning", reason: "unavailable", detail: { containers: null } });
  });

  it("resource_high wins over container_down; no sample yet gives null figures", () => {
    expect(serverBriefFrom(host({ cpuPct: 99 }) as never, [{ ...up, state: "restarting" }]).reason).toBe("resource_high");
    const empty = serverBriefFrom(null, [up]);
    expect(empty.figures.map((f) => f.value)).toEqual([null, null, null, null]);
    expect(empty.updatedAt).toBeNull();
  });
});

describe("printer brief", () => {
  const status = (over: Partial<PrinterStatus>): PrinterStatus => ({ ...emptyStatus(), configured: true, source: "home_assistant", online: true, ...over });

  it("is not_configured when the printer is not set up", () => {
    expect(printerBriefFrom(emptyStatus(), "/printer")).toMatchObject({ status: "not_configured", reason: "not_connected" });
  });

  it("shows job, percent and remaining time while printing, and refreshes faster", () => {
    const b = printerBriefFrom(status({ state: "printing", jobName: "Benchy", progress: 41.6, remainingMinutes: 90 }), "/printer");
    expect(b).toMatchObject({ status: "ok", refreshSeconds: 15 });
    expect(b.detail).toEqual({ state: "printing", jobName: "Benchy", progressPct: 42, remainingS: 5400 });
    expect(b.figures).toEqual([
      { key: "progress", value: 42, unit: "percent", max: 100 },
      { key: "remaining", value: 5400, unit: "duration_s" },
    ]);
    expect(b.items).toEqual([{ text: "Benchy", meta: null, tone: null }]);
  });

  it("idle is ok with no figures and the normal interval", () => {
    const b = printerBriefFrom(status({ state: "idle", jobName: "Old job", progress: 100 }), "/printer");
    expect(b).toMatchObject({ status: "ok", refreshSeconds: REFRESH_SECONDS.printer, figures: [], items: [] });
    expect(b.detail).toMatchObject({ state: "idle", jobName: null });
  });

  it("maps failed to error and offline or unknown to a warning", () => {
    expect(printerBriefFrom(status({ state: "failed" }), "/printer")).toMatchObject({ status: "error", reason: "print_failed" });
    expect(printerBriefFrom(status({ state: "offline" }), "/printer")).toMatchObject({ status: "warning", reason: "offline" });
    expect(printerBriefFrom(status({ state: "unknown" }), "/printer")).toMatchObject({ status: "warning", reason: "unavailable" });
  });
});

describe("tasks and lists", () => {
  const task = (id: string, due: string | null, status: TaskView["status"] = "needsAction"): TaskView => ({ id, listId: "l", title: id, notes: null, status, due, completedAt: null, parentId: null, position: "0" });

  it("separates today from overdue, ignores done and undated tasks", () => {
    const r = dueTasks([task("a", "2026-12-04"), task("b", "2026-12-01"), task("c", "2026-12-09"), task("d", null), task("e", "2026-12-04", "completed")], "2026-12-04");
    expect(r.dueToday.map((t) => t.id)).toEqual(["a"]);
    expect(r.overdue.map((t) => t.id)).toEqual(["b"]);
  });

  it("fitItems keeps three and counts the rest", () => {
    expect(fitItems([1, 2, 3, 4, 5])).toEqual({ items: [1, 2, 3], more: 2 });
    expect(fitItems([1])).toEqual({ items: [1], more: 0 });
  });
});

describe("calendar agenda", () => {
  const event = (id: string, start: string, end: string, extra: Partial<EventView> = {}): EventView => ({
    id, calendarId: "c", title: id, description: null, location: null, allDay: false, start, end, startDate: null, endDate: null, recurring: false, htmlLink: null, colorId: null, ...extra,
  });

  it("splits today and tomorrow, drops events that already ended and keeps all-day ones", () => {
    const now = new Date(2026, 11, 4, 12, 0);
    const at = (d: number, h: number) => new Date(2026, 11, d, h).toISOString();
    const r = agendaDays(
      [
        event("over", at(4, 8), at(4, 9)),
        event("later", at(4, 15), at(4, 16)),
        event("allday", at(4, 0), at(5, 0), { allDay: true, startDate: "2026-12-04", endDate: "2026-12-05" }),
        event("tmrw", at(5, 9), at(5, 10)),
      ],
      now,
    );
    expect(r.today.map((e) => e.id)).toEqual(["later", "allday"]);
    expect(r.tomorrow.map((e) => e.id)).toEqual(["tmrw"]);
  });
});
