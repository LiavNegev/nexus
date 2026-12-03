import type { Database } from "@panel/db";
import { schema } from "@panel/db";
import type { FinanceAccountKind } from "@panel/db/schema";
import { eq } from "drizzle-orm";
import { resolveAnyAccess, type Access, type InstanceAccess, type ShareableModule } from "../authz";
import { listEventsInRange, type EventView } from "../calendar-store";
import { listContainers } from "../docker";
import { israelDay } from "../finance";
import { listAccounts, monthlyTotals } from "../finance-store";
import type { Entity, Room } from "../home-assistant/mapping";
import { getRooms } from "../home-assistant/store";
import { getNutritionDay } from "../nutrition-store";
import type { Goals, Nutrients } from "../nutrition";
import type { PrinterStatus } from "../printer/bambu";
import { getPrinterStatus } from "../printer/store";
import { HOST_STATE_KEY, type DiskUsage, type HostState } from "../server-metrics";
import { getShoppingData, type ShoppingData } from "../shopping-store";
import { getTaskLists, listTasks, TasksError, type TaskListView, type TaskView } from "../tasks-store";
import { isBlockType, moduleForBlock, type BlockType, type LayoutBlock, type Role } from "./grid";

/**
 * Widget data (contract: WidgetData). One registry entry per block type says which module a
 * block reads and how. Every block is authorised on every read: a share can be revoked
 * after the layout was saved, and the widget must then show "no access", not stale data.
 */

export interface WidgetCaller {
  id: string;
  role: Role;
}

export type WidgetError = "not_found" | "unavailable" | "unsupported";

export interface WidgetData {
  type: string;
  permission?: Access;
  data?: unknown;
  error?: WidgetError;
}

// ---- data shapes documented in docs/custom-spaces.md and proposed for the contract ----

export interface NutritionTodayData {
  /** "2026-12-02", the day in Israel. */
  day: string;
  totals: Nutrients;
  /** null until the owner sets goals; a single goal can be null too. */
  goals: Goals | null;
}

export interface FinanceBalanceGroup {
  kind: FinanceAccountKind;
  currency: string;
  /** Sum of the balances of this kind and currency (accounts without a balance count as 0). */
  total: number;
  accounts: number;
}

export interface FinanceSummaryData {
  balances: FinanceBalanceGroup[];
  /** Money in/out this calendar month in Israel, shekels only. */
  month: { month: string; cardSpending: number; bankIncome: number; bankExpenses: number };
  /** The most recent balance reading, ISO date-time, or null. */
  balancesAt: string | null;
}

export interface ServerStatsData {
  sampledAt: string | null;
  cpuPct: number | null;
  cpuCount: number | null;
  memUsed: number | null;
  memTotal: number | null;
  load1: number | null;
  tempC: number | null;
  uptimeS: number | null;
  disks: Pick<DiskUsage, "label" | "total" | "used">[];
  /** null when Docker could not be reached. */
  containers: { total: number; running: number; unhealthy: number; restarting: number } | null;
}

/** tasks.list: the chosen (or default) list and its tasks, in Google's order. */
export interface TasksListData {
  list: TaskListView;
  tasks: TaskView[];
}

export interface CalendarAgendaData {
  events: EventView[];
}

export type ShoppingListData = ShoppingData;

// ---- registry ----

interface LoadContext {
  db: Database;
  caller: WidgetCaller;
  block: LayoutBlock;
  access: InstanceAccess;
  /** Share one slow read (e.g. the Home Assistant snapshot) between blocks of one request. */
  memo<T>(key: string, load: () => Promise<T>): Promise<T>;
}

/** Thrown by a loader when the block's target is gone (deleted room, entity). */
class Missing extends Error {}

interface WidgetDefinition {
  /** The module the block's source must belong to; null = the block has no source. */
  module: ShareableModule | null;
  adminOnly?: boolean;
  load(ctx: LoadContext): Promise<unknown>;
}

const str = (value: unknown, fallback = ""): string => (typeof value === "string" ? value : fallback);

async function loadRooms(ctx: LoadContext): Promise<Room[]> {
  return ctx.memo(`rooms:${ctx.access.ownerId}:${ctx.access.access}`, () => getRooms(ctx.db, ctx.access.ownerId, ctx.access.access));
}

async function financeSummary(ctx: LoadContext): Promise<FinanceSummaryData> {
  const ownerId = ctx.access.ownerId;
  const [accounts, card, bank] = await Promise.all([listAccounts(ctx.db, ownerId), monthlyTotals(ctx.db, ownerId, "card", 1), monthlyTotals(ctx.db, ownerId, "bank", 1)]);
  const groups = new Map<string, FinanceBalanceGroup>();
  let balancesAt: string | null = null;
  for (const a of accounts) {
    const key = `${a.kind}:${a.currency}`;
    const group = groups.get(key) ?? { kind: a.kind, currency: a.currency, total: 0, accounts: 0 };
    group.total += a.balance ?? 0;
    group.accounts += 1;
    groups.set(key, group);
    if (a.balanceAt && (!balancesAt || a.balanceAt > balancesAt)) balancesAt = a.balanceAt;
  }
  const month = israelDay(new Date()).slice(0, 7);
  const cardNow = card.find((m) => m.month === month);
  const bankNow = bank.find((m) => m.month === month);
  return {
    balances: [...groups.values()],
    month: { month, cardSpending: cardNow?.expenses ?? 0, bankIncome: bankNow?.income ?? 0, bankExpenses: bankNow?.expenses ?? 0 },
    balancesAt,
  };
}

async function serverStats(ctx: LoadContext): Promise<ServerStatsData> {
  const [row] = await ctx.db.select().from(schema.systemState).where(eq(schema.systemState.key, HOST_STATE_KEY)).limit(1);
  const host = (row?.value as unknown as HostState | undefined) ?? null;
  const containers = await listContainers().catch(() => null);
  return {
    sampledAt: host?.sampledAt ?? null,
    cpuPct: host?.cpuPct ?? null,
    cpuCount: host?.cpuCount ?? null,
    memUsed: host?.memUsed ?? null,
    memTotal: host?.memTotal ?? null,
    load1: host?.load1 ?? null,
    tempC: host?.tempC ?? null,
    uptimeS: host?.uptimeS ?? null,
    disks: (host?.disks ?? []).map(({ label, total, used }) => ({ label, total, used })),
    containers: containers && {
      total: containers.length,
      running: containers.filter((c) => c.state === "running").length,
      unhealthy: containers.filter((c) => c.health === "unhealthy").length,
      restarting: containers.filter((c) => c.state === "restarting").length,
    },
  };
}

export const WIDGETS: Record<BlockType, WidgetDefinition> = {
  heading: { module: null, load: async () => ({}) },
  "shopping.list": { module: "shopping", load: (ctx) => getShoppingData(ctx.db, ctx.access.ownerId) },
  "calendar.agenda": {
    module: "calendar",
    async load(ctx) {
      const days = Number(ctx.block.config?.days);
      const count = Number.isInteger(days) && days >= 1 && days <= 14 ? days : 3;
      // The server runs in the home's time zone, so midnight here is the user's midnight.
      const now = new Date();
      const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const to = new Date(now.getFullYear(), now.getMonth(), now.getDate() + count);
      return { events: await listEventsInRange(ctx.db, ctx.access.ownerId, from, to) } satisfies CalendarAgendaData;
    },
  },
  "tasks.list": {
    module: "tasks",
    async load(ctx): Promise<TasksListData> {
      const { db, access, block } = ctx;
      const state = await getTaskLists(db, access.ownerId);
      // Not connected / Tasks scope missing: the owner has to (re)connect Google on the calendar page.
      if (!state.connected) throw new Error("tasks not connected");
      const wanted = str(block.config?.taskListId);
      // No list chosen = the owner's first (default) list, like Google's own apps.
      const list = wanted ? state.lists.find((l) => l.id === wanted) : state.lists[0];
      if (!list) throw new Missing();
      try {
        const tasks = await listTasks(db, access.ownerId, list.id, { showCompleted: block.config?.showCompleted === true });
        return { list, tasks };
      } catch (error) {
        if (error instanceof TasksError && error.code === "not_found") throw new Missing();
        throw error;
      }
    },
  },
  "smartHome.room": {
    module: "smartHome",
    async load(ctx) {
      const room = (await loadRooms(ctx)).find((r) => r.id === str(ctx.block.config?.roomId));
      if (!room) throw new Missing();
      return room;
    },
  },
  "smartHome.entity": {
    module: "smartHome",
    async load(ctx) {
      const id = str(ctx.block.config?.entityId);
      let entity: Entity | undefined;
      for (const room of await loadRooms(ctx)) entity ??= room.entities.find((e) => e.entityId === id);
      if (!entity) throw new Missing();
      return entity;
    },
  },
  "printer.status": { module: "printer", load: (ctx): Promise<PrinterStatus> => getPrinterStatus(ctx.db, ctx.access.ownerId) },
  "nutrition.today": {
    module: "nutrition",
    async load(ctx) {
      const today = israelDay(new Date());
      const day = await getNutritionDay(ctx.db, ctx.access.ownerId, today, today);
      return { day: today, totals: day.totals, goals: day.goals } satisfies NutritionTodayData;
    },
  },
  "finance.summary": { module: "finance", load: financeSummary },
  "server.stats": { module: null, adminOnly: true, load: serverStats },
};

/** Loads one block. Never throws: a failing block must not fail the batch. */
export async function loadWidgetData(
  db: Database,
  caller: WidgetCaller,
  block: LayoutBlock,
  memo: LoadContext["memo"] = (_key, load) => load(),
): Promise<WidgetData> {
  const type = block.type;
  if (!isBlockType(type)) return { type, error: "unsupported" };
  const def = WIDGETS[type];
  try {
    if (def.adminOnly && caller.role !== "admin") return { type, error: "not_found" };
    if (type === "heading") return { type, data: {} };

    // Blocks without a source (the host) are authorised by role only.
    let access: InstanceAccess;
    if (def.module === null) {
      access = { instanceId: "", module: "shopping", ownerId: caller.id, access: "owner" };
    } else {
      const instanceId = block.source?.instanceId;
      const found = instanceId ? await resolveAnyAccess(db, caller.id, instanceId, "view") : null;
      // Wrong module for this block type is treated like no access: it must reveal nothing.
      if (!found || found.module !== moduleForBlock(type)) return { type, error: "not_found" };
      access = found;
    }
    const data = await def.load({ db, caller, block, access, memo });
    return def.module === null ? { type, data } : { type, permission: access.access, data };
  } catch (error) {
    if (error instanceof Missing) return { type, error: "not_found" };
    console.warn(`widget ${type} (${block.id}) failed:`, error instanceof Error ? error.message : error);
    return { type, error: "unavailable" };
  }
}

/** Loads many blocks with at most `concurrency` reads in flight; results keyed by block id. */
export async function loadWidgetsData(db: Database, caller: WidgetCaller, blocks: LayoutBlock[], concurrency = 6): Promise<Record<string, WidgetData>> {
  const results: Record<string, WidgetData> = {};
  const memos = new Map<string, Promise<unknown>>();
  const memo = <T>(key: string, load: () => Promise<T>): Promise<T> => {
    let p = memos.get(key) as Promise<T> | undefined;
    if (!p) {
      p = load();
      memos.set(key, p);
    }
    return p;
  };
  let next = 0;
  const worker = async () => {
    for (;;) {
      const block = blocks[next++];
      if (!block) return;
      results[block.id] = await loadWidgetData(db, caller, block, memo);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, blocks.length) }, worker));
  return results;
}
