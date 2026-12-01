"use client";

import type { JobView } from "@panel/core/apps/store";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { StoreOverview } from "@/lib/apps-api";

export type ApiError = string;

/** The store overview, refreshed often while a job runs and rarely otherwise. */
export function useStore(initial: StoreOverview) {
  const [overview, setOverview] = useState(initial);
  const busy = overview.apps.some((app) => app.job && (app.job.status === "queued" || app.job.status === "running"));

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/v1/apps", { cache: "no-store" });
      if (response.ok) setOverview((await response.json()) as StoreOverview);
    } catch {
      // Keep the last data; the next tick tries again.
    }
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, busy ? 3000 : 30_000);
    return () => clearInterval(timer);
  }, [busy, refresh]);

  /** Sends a store request; resolves to an error code, or null when the job was queued. */
  const send = useCallback(
    async (path: string, body: unknown): Promise<ApiError | null> => {
      try {
        const response = await fetch(`/api/v1/apps/${path}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (!response.ok) {
          const data = (await response.json().catch(() => ({}))) as { error?: string };
          return data.error ?? "failed";
        }
        await refresh();
        return null;
      } catch {
        return "network";
      }
    },
    [refresh],
  );

  return { overview, refresh, send };
}

/** Follows one job's log until it ends, then calls onDone once. */
export function useJob(job: JobView | null, onDone: () => void) {
  const [polled, setLive] = useState<JobView | null>(null);
  // A newer poll of the same job wins over the overview's copy; a new job starts fresh.
  const live = polled && job && polled.id === job.id ? polled : job;
  const id = job?.id ?? null;
  const active = live?.status === "queued" || live?.status === "running";

  useEffect(() => {
    if (!id || !active) return;
    const timer = setInterval(async () => {
      try {
        const response = await fetch(`/api/v1/apps/jobs/${id}`, { cache: "no-store" });
        if (!response.ok) return;
        const next = (await response.json()) as JobView;
        setLive(next);
        if (next.status === "done" || next.status === "failed") onDone();
      } catch {
        // Try again on the next tick.
      }
    }, 1500);
    return () => clearInterval(timer);
  }, [id, active, onDone]);

  return live;
}

const noSubscribe = () => () => {};

/**
 * Builds an app's address on the same host the panel was opened from (LAN IP,
 * Tailscale IP or name). Null during server rendering, so hydration never mismatches.
 */
export function useAppUrl(): (port: number) => string | null {
  const host = useSyncExternalStore(noSubscribe, () => window.location.hostname, () => null);
  return (port) => (host ? `http://${host}:${port}` : null);
}
