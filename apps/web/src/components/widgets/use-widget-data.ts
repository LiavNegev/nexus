"use client";

import type { LayoutBlock } from "@panel/core/spaces/grid";
import type { WidgetData } from "@panel/core/spaces/widgets";
import { useCallback, useEffect, useRef, useState } from "react";
import { getWidgetData } from "@/lib/spaces-api";

export const REFRESH_MS = 30_000;

/**
 * Data for all blocks of a layout with ONE request, refreshed every 30 s while the tab is
 * visible. Only what changes the data (id, type, source, config) triggers a new request:
 * moving or resizing a block in the editor does not.
 */
export function useWidgetData(blocks: LayoutBlock[], options: { delayMs?: number } = {}) {
  const [data, setData] = useState<Record<string, WidgetData>>({});
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [failed, setFailed] = useState(false);
  const wanted = blocks.filter((b) => b.type !== "heading").map(({ id, type, source, config }) => ({ id, type, source, config }));
  const key = JSON.stringify(wanted);
  const keyRef = useRef(key);
  // Declared before the loading effect, so the ref is current when that effect runs.
  useEffect(() => {
    keyRef.current = key;
  }, [key]);

  const load = useCallback(async () => {
    const requested = keyRef.current;
    const list = JSON.parse(requested) as LayoutBlock[];
    if (list.length === 0) return;
    const reply = await getWidgetData(list.map((b) => ({ ...b, grid: { x: 0, y: 0, w: 1, h: 1 } })));
    // A newer set of blocks was requested meanwhile: this answer is out of date.
    if (requested !== keyRef.current) return;
    if (reply.ok) {
      setData(reply.data.data);
      setUpdatedAt(new Date());
      setFailed(false);
    } else {
      setFailed(true);
    }
  }, []);

  const delay = options.delayMs ?? 0;
  useEffect(() => {
    const first = setTimeout(() => void load(), delay);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [key, delay, load]);

  return { data, reload: load, updatedAt, failed };
}
