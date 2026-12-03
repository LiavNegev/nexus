/**
 * Pure layout helpers with no dependencies, so browser code (the renderer, the editor) can
 * import them without pulling in the JSON-Schema validator. Rules: contracts/layout.schema.json.
 */

export type Role = "admin" | "member";

export interface BlockGrid {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LayoutBlock {
  id: string;
  type: string;
  grid: BlockGrid;
  title?: string;
  source?: { instanceId: string };
  config?: Record<string, unknown>;
}

export interface Layout {
  schemaVersion: 1;
  columns: 4 | 8 | 12;
  blocks: LayoutBlock[];
}

export const EMPTY_LAYOUT: Layout = { schemaVersion: 1, columns: 12, blocks: [] };

/** Block type → the module whose instance it reads. null = no source needed. */
export const BLOCK_MODULES = {
  heading: null,
  "shopping.list": "shopping",
  "calendar.agenda": "calendar",
  "tasks.list": "tasks",
  "smartHome.room": "smartHome",
  "smartHome.entity": "smartHome",
  "printer.status": "printer",
  "nutrition.today": "nutrition",
  "finance.summary": "finance",
  "server.stats": null,
  // The module comes from config.module (see moduleForBlock), not from the type.
  brief: null,
} as const;

export type BlockType = keyof typeof BLOCK_MODULES;
export const BLOCK_TYPES = Object.keys(BLOCK_MODULES) as BlockType[];

/** Types only admins may place (the host is not a shareable instance). */
export const ADMIN_ONLY_BLOCKS: readonly string[] = ["server.stats"];

export function isBlockType(type: string): type is BlockType {
  return Object.hasOwn(BLOCK_MODULES, type);
}

/** Modules that have a brief (contract: BriefModule). smartHome and apps opt out. */
export const BRIEF_MODULES = ["calendar", "tasks", "server", "shopping", "finance", "nutrition", "printer"] as const;
export type BriefModule = (typeof BRIEF_MODULES)[number];

export function isBriefModule(value: unknown): value is BriefModule {
  return typeof value === "string" && (BRIEF_MODULES as readonly string[]).includes(value);
}

/**
 * The module an instance must belong to for this block; null if the block has no source.
 * A brief block reads its module from config.module; the server brief has no instance.
 */
export function moduleForBlock(type: string, config?: Record<string, unknown>): string | null {
  if (type === "brief") {
    const module = config?.module;
    return isBriefModule(module) && module !== "server" ? module : null;
  }
  return isBlockType(type) ? BLOCK_MODULES[type] : null;
}

/** Blocks only admins may place: the server stats and the server brief. */
export function isAdminOnlyBlock(block: Pick<LayoutBlock, "type" | "config">): boolean {
  return ADMIN_ONLY_BLOCKS.includes(block.type) || (block.type === "brief" && block.config?.module === "server");
}

export const overlaps = (a: BlockGrid, b: BlockGrid) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Reading order for phones: top to bottom, then start to end. Does not change the input. */
export function phoneOrder<T extends { grid: Pick<BlockGrid, "x" | "y"> }>(blocks: readonly T[]): T[] {
  // Array.prototype.sort is stable, so equal positions keep their layout order.
  return [...blocks].sort((a, b) => a.grid.y - b.grid.y || a.grid.x - b.grid.x);
}

/** True when two layouts are the same document, whatever the key order (jsonb reorders keys). */
export function sameLayout(a: unknown, b: unknown): boolean {
  return canonical(a) === canonical(b);
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

// ---- editing helpers (used by the visual editor; pure, so they are easy to test) ----

export const MAX_BLOCKS = 60;
const MAX_ROW = 200;
const MAX_H = 12;

/** Starting size per block type, in grid cells (width is clamped to the column count). */
export const DEFAULT_SIZE: Record<BlockType, { w: number; h: number }> = {
  heading: { w: 12, h: 1 },
  "shopping.list": { w: 4, h: 4 },
  "calendar.agenda": { w: 6, h: 4 },
  "tasks.list": { w: 4, h: 4 },
  "smartHome.room": { w: 6, h: 4 },
  "smartHome.entity": { w: 3, h: 2 },
  "printer.status": { w: 4, h: 4 },
  "nutrition.today": { w: 4, h: 3 },
  "finance.summary": { w: 4, h: 3 },
  "server.stats": { w: 4, h: 3 },
  brief: { w: 4, h: 3 },
};

/** Whether `grid` fits the columns, stays in the allowed range and touches no other block. */
export function canPlace(blocks: readonly LayoutBlock[], id: string, grid: BlockGrid, columns: number): boolean {
  if (grid.x < 0 || grid.y < 0 || grid.w < 1 || grid.h < 1) return false;
  if (grid.x + grid.w > columns || grid.y > MAX_ROW || grid.h > MAX_H) return false;
  return !blocks.some((b) => b.id !== id && overlaps(b.grid, grid));
}

/** The first free spot (reading order) for a w×h block, or null when none is left. */
export function findFreeSpot(blocks: readonly LayoutBlock[], columns: number, w: number, h: number): BlockGrid | null {
  const width = Math.min(w, columns);
  const bottom = blocks.reduce((m, b) => Math.max(m, b.grid.y + b.grid.h), 0);
  for (let y = 0; y <= Math.min(bottom, MAX_ROW); y++) {
    for (let x = 0; x + width <= columns; x++) {
      const grid = { x, y, w: width, h };
      if (canPlace(blocks, "", grid, columns)) return grid;
    }
  }
  return null;
}

/**
 * Fits blocks to a new column count: clamps width and position, then pushes a block down
 * while it overlaps one that was placed before it (reading order). Keeps every block.
 */
export function reflow<T extends LayoutBlock>(blocks: readonly T[], columns: number): T[] {
  const placed: T[] = [];
  for (const block of phoneOrder(blocks)) {
    const w = Math.min(block.grid.w, columns);
    const grid = { ...block.grid, w, x: Math.min(block.grid.x, columns - w) };
    while (placed.some((p) => overlaps(p.grid, grid)) && grid.y < MAX_ROW) grid.y += 1;
    placed.push({ ...block, grid });
  }
  // Return in the original order so editing does not shuffle the array.
  return blocks.map((b) => placed.find((p) => p.id === b.id)!);
}
