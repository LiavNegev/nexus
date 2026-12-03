"use client";

import type { Brief } from "@panel/core/briefs/types";
import { BriefView } from "@/components/briefs/brief-view";
import type { WidgetProps } from "./types";

/** A module brief placed in a space: the home page's card, fed by the space's own batch of widget data. */
export function BriefWidget({ block, data, reload }: WidgetProps<Brief>) {
  return <BriefView module={data.module} title={block.title} brief={data} failed={false} onRetry={reload} />;
}
