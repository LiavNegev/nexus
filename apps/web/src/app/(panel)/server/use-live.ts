"use client";

import type { components } from "@panel/core/api/openapi";
import { useCallback, useEffect, useRef, useState } from "react";
import { mergePoints } from "@/components/time-window";

type LivePoint = components["schemas"]["LivePoint"];

export const LIVE_SPAN_MS = 5 * 60_000;
/** Drawn this much behind the server, so the next sample (every 2 s) has arrived before its place comes on screen. */
const DELAY_MS = 2_500;
const TICK_MS = 1_000;
/** Samples come every 2 s; this long without one means the connection is dead, even if the browser has not noticed. */
const SILENT_MS = 12_000;
const RETRY_MS = 4_000;

export type LiveStatus = "connecting" | "live" | "reconnecting";

/**
 * Live CPU and memory of the host or one container, from GET /server/live. The stream is closed
 * while the tab is hidden (the server only samples while someone watches) and opened again after.
 */
export function useLive(enabled: boolean, container?: string) {
  const [points, setPoints] = useState<LivePoint[]>([]);
  const [status, setStatus] = useState<LiveStatus>("connecting");
  const [held, setHeld] = useState(false);
  /** The time at the right edge as last rendered; the charts glide on from here by themselves. */
  const [edge, setEdge] = useState(0);
  const heldRef = useRef(false);
  /** This device's clock minus the server's. */
  const skew = useRef(0);
  const edgeNow = useCallback(() => Date.now() - skew.current - DELAY_MS, []);

  const hold = useCallback(
    (next: boolean) => {
      if (heldRef.current === next) return;
      heldRef.current = next;
      setHeld(next);
      setEdge(edgeNow());
    },
    [edgeNow],
  );

  useEffect(() => {
    if (!enabled) return;
    let source: EventSource | null = null;
    let retry = 0;
    let heardAt = 0;
    let bestSkew = Infinity;

    const add = (incoming: LivePoint[]) => setPoints((buffer) => mergePoints(buffer, incoming, edgeNow() - LIVE_SPAN_MS - 60_000));
    const close = () => {
      window.clearTimeout(retry);
      source?.close();
      source = null;
    };
    const open = () => {
      close();
      heardAt = Date.now();
      bestSkew = Infinity;
      source = new EventSource(`/api/v1/server/live${container ? `?${new URLSearchParams({ container })}` : ""}`);
      source.addEventListener("history", (event) => {
        heardAt = Date.now();
        add((JSON.parse((event as MessageEvent<string>).data) as { points: LivePoint[] }).points);
        if (!heldRef.current) setEdge(edgeNow());
      });
      source.addEventListener("sample", (event) => {
        const point = JSON.parse((event as MessageEvent<string>).data) as LivePoint;
        heardAt = Date.now();
        // The fastest delivery is the best guess of the clock difference; the rest is network delay.
        bestSkew = Math.min(bestSkew, heardAt - point.t);
        skew.current = bestSkew;
        setStatus("live");
        add([point]);
      });
      source.onerror = () => {
        setStatus("reconnecting");
        // The browser retries a dropped stream itself, but gives up for good on an HTTP error.
        if (source?.readyState === EventSource.CLOSED) {
          close();
          retry = window.setTimeout(open, RETRY_MS);
        }
      };
    };

    const onVisibility = () => {
      if (document.hidden) close();
      else open();
    };
    const tick = window.setInterval(() => {
      if (document.hidden) return;
      if (!heldRef.current) setEdge(edgeNow());
      if (source && Date.now() - heardAt > SILENT_MS) {
        setStatus("reconnecting");
        open();
      }
    }, TICK_MS);
    document.addEventListener("visibilitychange", onVisibility);
    onVisibility();
    return () => {
      close();
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisibility);
      // Next time starts clean: old readings would show as a line that stops in the middle.
      setPoints([]);
      setStatus("connecting");
      setEdge(0);
      heldRef.current = false;
      setHeld(false);
    };
  }, [enabled, container, edgeNow]);

  return { points, status, held, edge, edgeNow, hold };
}
