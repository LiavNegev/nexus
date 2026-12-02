"use client";

import { phoneOrder, type Layout, type LayoutBlock } from "@panel/core/spaces/grid";
import type { CSSProperties } from "react";
import { Widget } from "./registry";
import type { WidgetData } from "@panel/core/spaces/widgets";

/** One grid row, in rem. The editor uses the same number so what you build is what you get. */
export const ROW_REM = 4.5;

/**
 * Renders a layout. Wide screens: CSS grid with the layout's columns; `x` is the logical
 * column from the start edge, so a right-to-left page mirrors it for free. Phones: one
 * column, blocks in reading order (y, then x), the same rule the Android app follows.
 */
export function SpaceGrid({ layout, data, reload }: { layout: Layout; data: Record<string, WidgetData>; reload: () => void }) {
  return (
    <div
      className="grid grid-cols-1 gap-3 md:grid-cols-[repeat(var(--cols),minmax(0,1fr))] md:[grid-auto-rows:var(--row)]"
      style={{ "--cols": layout.columns, "--row": `${ROW_REM}rem` } as CSSProperties}
    >
      {phoneOrder(layout.blocks).map((block) => (
        <div
          key={block.id}
          className="min-h-24 min-w-0 md:min-h-0 md:[grid-column:var(--gc)] md:[grid-row:var(--gr)]"
          style={
            {
              "--gc": `${block.grid.x + 1} / span ${block.grid.w}`,
              "--gr": `${block.grid.y + 1} / span ${block.grid.h}`,
              // On phones a tall block keeps some of its height so charts and lists stay readable.
              minHeight: block.type === "heading" ? undefined : `min(${block.grid.h * ROW_REM}rem, 22rem)`,
            } as CSSProperties
          }
        >
          <Widget block={block as LayoutBlock} result={data[block.id]} reload={reload} />
        </div>
      ))}
    </div>
  );
}
