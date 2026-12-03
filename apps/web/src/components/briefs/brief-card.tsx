"use client";

import type { BriefTile } from "@panel/core/briefs/types";
import { BriefView } from "./brief-view";
import { useBrief } from "./use-brief";

/** A brief tile on the home page: loads its own data, so a slow module never blocks the others. */
export function BriefCard({ tile, className }: { tile: BriefTile; className?: string }) {
  const { brief, failed, retry } = useBrief(tile.module, tile.instanceId);
  return <BriefView module={tile.module} title={tile.title} sharedBy={tile.sharedBy} brief={brief} failed={failed} onRetry={retry} className={className} />;
}
