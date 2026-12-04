import type { components } from "../api/openapi.gen";

/** Modules that have a brief (contract: BriefModule). smartHome and apps opt out. */
export const BRIEF_MODULES = ["calendar", "tasks", "server", "shopping", "finance", "nutrition", "printer"] as const;
export type BriefModule = (typeof BRIEF_MODULES)[number];

export function isBriefModule(value: unknown): value is BriefModule {
  return typeof value === "string" && (BRIEF_MODULES as readonly string[]).includes(value);
}

export type BriefStatus = components["schemas"]["Brief"]["status"];
export type BriefFigure = components["schemas"]["BriefFigure"];
export type BriefItem = components["schemas"]["BriefItem"];
export type BriefTile = components["schemas"]["BriefTile"];

/**
 * contract: Brief. `detail` is typed loosely here (the generated type is `Record<string, never>`,
 * which cannot hold the per-module extras); the shape on the wire is the same.
 */
export interface Brief extends Omit<components["schemas"]["Brief"], "detail" | "module"> {
  module: BriefModule;
  detail: Record<string, unknown> | null;
}

export interface BriefCaller {
  id: string;
  role: "admin" | "member";
}

/** What every builder gets: whose data to read, and a clock the tests can set. */
export interface BriefContext {
  /** Owner of the data (the instance owner, so a shared brief shows the owner's data). */
  ownerId: string;
  /**
   * Which items of the instance the caller may see (calendar ids / task list ids); null = all.
   * An item-level share shows only those items (ADR-022).
   */
  items: ReadonlySet<string> | null;
  now: Date;
}

/** How often a client should ask again, per module (ADR-020). */
export const REFRESH_SECONDS: Record<BriefModule, number> = {
  server: 30,
  printer: 30,
  shopping: 60,
  tasks: 120,
  nutrition: 120,
  calendar: 300,
  finance: 600,
};

/** A brief with nothing to show yet; builders spread their own fields over it. */
export function emptyBrief(module: BriefModule, href: string, overrides: Partial<Brief> = {}): Brief {
  return {
    module,
    instanceId: null,
    status: "ok",
    reason: null,
    figures: [],
    items: [],
    more: 0,
    updatedAt: null,
    href,
    refreshSeconds: REFRESH_SECONDS[module],
    private: false,
    detail: null,
    ...overrides,
  };
}

/** CPU, memory or disk above this percentage turns the server brief into a warning (and its bar yellow). */
export const RESOURCE_HIGH_PCT = 85;

export const MAX_ITEMS = 3;

/** Splits a full list into the items that fit on a card and the "+N more". */
export function fitItems<T>(all: T[]): { items: T[]; more: number } {
  return { items: all.slice(0, MAX_ITEMS), more: Math.max(0, all.length - MAX_ITEMS) };
}
