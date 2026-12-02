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
} as const;

export type BlockType = keyof typeof BLOCK_MODULES;
export const BLOCK_TYPES = Object.keys(BLOCK_MODULES) as BlockType[];

/** Types only admins may place (the host is not a shareable instance). */
export const ADMIN_ONLY_BLOCKS: readonly string[] = ["server.stats"];

export function isBlockType(type: string): type is BlockType {
  return Object.hasOwn(BLOCK_MODULES, type);
}

/** The module an instance must belong to for this block type; null if the block has no source. */
export function moduleForBlock(type: string): string | null {
  return isBlockType(type) ? BLOCK_MODULES[type] : null;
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
