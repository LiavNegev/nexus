"use client";

import { canPlace, type BlockGrid, type Layout, type LayoutBlock } from "@panel/core/spaces/grid";
import type { WidgetData } from "@panel/core/spaces/widgets";
import { GripVertical } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState, type CSSProperties } from "react";
import { Widget } from "@/components/widgets/registry";
import { cn } from "@/lib/cn";

/**
 * Row pitch = the view's row height (4.5rem) + its gap (0.75rem). Tiles are inset by half the
 * gap on each side, so a tile here is exactly as big as the block is on the real page.
 */
const PITCH_REM = 5.25;
const MIN_ROWS = 6;

type Mode = "move" | "resize";
interface DragState {
  id: string;
  mode: Mode;
  grid: BlockGrid;
  valid: boolean;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/**
 * The editing surface: the real grid, with live widgets inside non-interactive tiles.
 * Pointer events only (no drag library): the grip moves a block, the corner resizes it, both
 * snap to cells. The caller also offers buttons and arrow keys for the same moves.
 */
export function EditorGrid({
  layout,
  selectedId,
  data,
  onSelect,
  onGrid,
  onKey,
}: {
  layout: Layout;
  selectedId: string | null;
  data: Record<string, WidgetData>;
  onSelect: (id: string | null) => void;
  /** Called only with a grid that fits and overlaps nothing. */
  onGrid: (id: string, grid: BlockGrid) => void;
  onKey: (id: string, event: React.KeyboardEvent) => void;
}) {
  const t = useTranslations("spaces.editor");
  const tg = useTranslations("spaces");
  const gridRef = useRef<HTMLDivElement>(null);
  const start = useRef<{ id: string; mode: Mode; px: number; py: number; grid: BlockGrid; cellW: number; rowH: number; dir: 1 | -1 } | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const columns = layout.columns;
  const bottom = layout.blocks.reduce((m, b) => Math.max(m, b.grid.y + b.grid.h), 0);
  const rows = Math.max(MIN_ROWS, bottom + 2);

  const set = (next: DragState | null) => {
    dragRef.current = next;
    setDrag(next);
  };

  function begin(event: React.PointerEvent<HTMLElement>, block: LayoutBlock, mode: Mode) {
    const container = gridRef.current;
    if (!container) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const rect = container.getBoundingClientRect();
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    // In a right-to-left page the start edge is on the right: a drag to the left moves toward the end.
    const dir = getComputedStyle(container).direction === "rtl" ? -1 : 1;
    start.current = { id: block.id, mode, px: event.clientX, py: event.clientY, grid: block.grid, cellW: rect.width / columns, rowH: PITCH_REM * rem, dir };
    onSelect(block.id);
  }

  function move(event: React.PointerEvent) {
    const s = start.current;
    if (!s) return;
    const dx = Math.round(((event.clientX - s.px) * s.dir) / s.cellW);
    const dy = Math.round((event.clientY - s.py) / s.rowH);
    const grid: BlockGrid =
      s.mode === "move"
        ? { ...s.grid, x: clamp(s.grid.x + dx, 0, columns - s.grid.w), y: clamp(s.grid.y + dy, 0, 200) }
        : { ...s.grid, w: clamp(s.grid.w + dx, 1, columns - s.grid.x), h: clamp(s.grid.h + dy, 1, 12) };
    set({ id: s.id, mode: s.mode, grid, valid: canPlace(layout.blocks, s.id, grid, columns) });
  }

  function end() {
    const current = dragRef.current;
    const s = start.current;
    start.current = null;
    set(null);
    if (current && s && current.valid && JSON.stringify(current.grid) !== JSON.stringify(s.grid)) onGrid(current.id, current.grid);
  }

  const cancel = () => {
    start.current = null;
    set(null);
  };

  return (
    <div
      ref={gridRef}
      role="group"
      aria-label={tg("gridLabel")}
      className="relative grid rounded-xl border border-border"
      style={
        {
          gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${rows}, ${PITCH_REM}rem)`,
          backgroundImage: "linear-gradient(to right, var(--color-border) 1px, transparent 1px), linear-gradient(to bottom, var(--color-border) 1px, transparent 1px)",
          backgroundSize: `calc(100% / ${columns}) ${PITCH_REM}rem`,
        } as CSSProperties
      }
      onClick={() => onSelect(null)}
    >
      {layout.blocks.map((block) => {
        const dragging = drag?.id === block.id ? drag : null;
        const grid = dragging?.grid ?? block.grid;
        const selected = selectedId === block.id;
        const name = block.title || (block.type === "heading" ? String(block.config?.text ?? "") : "") || block.type;
        return (
          <div
            key={block.id}
            tabIndex={0}
            role="button"
            aria-pressed={selected}
            aria-label={t("select", { name })}
            onClick={(e) => {
              e.stopPropagation();
              onSelect(block.id);
            }}
            onKeyDown={(e) => {
              if (e.target === e.currentTarget) onKey(block.id, e);
            }}
            className="relative min-h-0 min-w-0 p-[0.375rem] outline-none"
            style={{ gridColumn: `${grid.x + 1} / span ${grid.w}`, gridRow: `${grid.y + 1} / span ${grid.h}`, zIndex: dragging ? 20 : selected ? 10 : 1 }}
          >
            <div
              className={cn(
                "relative h-full overflow-hidden rounded-xl ring-2 transition-shadow",
                dragging && !dragging.valid ? "ring-danger" : selected ? "ring-accent" : "ring-transparent hover:ring-border",
                dragging && "opacity-80 shadow-lg",
              )}
            >
              {/* The live widget, not clickable here: moving it must never press its buttons. */}
              <div className="pointer-events-none h-full" inert aria-hidden>
                <Widget block={block} result={data[block.id]} reload={() => {}} />
              </div>
              {dragging && !dragging.valid && <div className="absolute inset-0 flex items-center justify-center bg-danger-soft/70 text-sm font-medium text-danger">{t("overlap")}</div>}
              <button
                type="button"
                aria-label={t("dragHandle")}
                title={t("dragHandle")}
                tabIndex={-1}
                onPointerDown={(e) => begin(e, block, "move")}
                onPointerMove={move}
                onPointerUp={end}
                onPointerCancel={cancel}
                className={cn("absolute start-1 top-1 flex size-7 cursor-grab touch-none items-center justify-center rounded-md bg-surface/90 text-muted shadow active:cursor-grabbing", !selected && "opacity-70")}
              >
                <GripVertical aria-hidden className="size-4" />
              </button>
              <div
                role="presentation"
                title={t("resizeHandle")}
                onPointerDown={(e) => begin(e, block, "resize")}
                onPointerMove={move}
                onPointerUp={end}
                onPointerCancel={cancel}
                className="absolute end-0 bottom-0 flex size-6 cursor-nwse-resize touch-none items-end justify-end rounded-ee-xl bg-surface/90 p-1 rtl:cursor-nesw-resize"
              >
                <span aria-hidden className="block size-2.5 border-e-2 border-b-2 border-muted" />
              </div>
              <span className="sr-only" aria-live={selected ? "polite" : "off"}>
                {selected ? t("position", { x: grid.x + 1, y: grid.y + 1, w: grid.w, h: grid.h }) : ""}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
