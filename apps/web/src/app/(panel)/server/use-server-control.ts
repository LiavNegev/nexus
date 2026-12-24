"use client";

import type { components } from "@panel/core/api/openapi";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { readView, subscribeView, writeView } from "@/lib/view-state";
import { followJob, isActive, pollJob, type JobState } from "./follow-job";
import { useInterval } from "./use-server-data";

type Schemas = components["schemas"];
export type ServerUpdates = Schemas["ServerUpdates"];
export type ContainerUpdate = Schemas["ContainerUpdate"];
export type UpdateWarning = Schemas["UpdateWarning"];

/** Why a job did not start. `error` is the API's code, or "network" / "failed". */
export interface StartError {
  error: string;
  reason?: string;
  warnings?: UpdateWarning[];
}

/** The job this device follows, kept so that a reload (or a restart of the panel) finds it again. */
const JOB_KEY = "server.job";
const UPDATES_REFRESH_MS = 60_000;
const none = () => null;

/** A wait that ends early when the tab comes back to the front or the network returns. */
function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("online", done);
      resolve();
    };
    const visible = () => {
      if (!document.hidden) done();
    };
    const timer = window.setTimeout(done, ms);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("online", done);
  });
}

/** What can be updated, the job being followed, and the way to start one. */
export function useServerControl(onJobDone: () => void) {
  const [updates, setUpdates] = useState<ServerUpdates | null>(null);
  const [failed, setFailed] = useState(false);
  const [state, setState] = useState<JobState | null>(null);
  const [attempt, setAttempt] = useState(0);
  /** The job started from this page just now; its panel is brought into view. */
  const [startedId, setStartedId] = useState<string | null>(null);
  const jobId = useSyncExternalStore(subscribeView, () => readView(JOB_KEY), none) || null;
  /** Finished and closed here; a slow answer to an older question must not bring it back. */
  const dismissed = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/v1/server/updates", { cache: "no-store" });
      if (!response.ok) throw new Error(String(response.status));
      const next = (await response.json()) as ServerUpdates;
      setUpdates(next);
      setFailed(false);
      // Started on another device, or before this page was opened.
      if (next.activeJob && next.activeJob.id !== dismissed.current && !readView(JOB_KEY)) writeView(JOB_KEY, next.activeJob.id);
    } catch {
      setFailed(true);
    }
  }, []);
  useInterval(refresh, UPDATES_REFRESH_MS, true);

  const done = useRef(onJobDone);
  useEffect(() => {
    done.current = onJobDone;
  });

  const dismiss = useCallback(() => {
    dismissed.current = readView(JOB_KEY);
    writeView(JOB_KEY, "");
  }, []);

  useEffect(() => {
    if (!jobId) return;
    let cancelled = false;
    let sawActive = false;
    void followJob({
      id: jobId,
      poll: pollJob,
      wait,
      now: Date.now,
      cancelled: () => cancelled,
      onState: (next) => {
        sawActive ||= next.job !== null && isActive(next.job);
        setState(next);
      },
    }).then((end) => {
      if (cancelled) return;
      if (end.connection === "gone") dismiss();
      if (end.job && !isActive(end.job)) {
        // A check has nothing to tell but the list itself, unless it failed.
        if (end.job.kind === "check" && end.job.status === "succeeded") dismiss();
        if (sawActive) done.current();
        void refresh();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [jobId, attempt, refresh, dismiss]);

  /** POSTs to /api/v1/server/`path`. Null when the job started (it is then followed), else why not. */
  const start = useCallback(async (path: string, body?: unknown): Promise<StartError | null> => {
    try {
      const response = await fetch(`/api/v1/server/${path}`, {
        method: "POST",
        ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      });
      const answer = (await response.json().catch(() => ({}))) as { jobId?: string } & Partial<StartError>;
      // Also on `busy`: the answer names the running job, so show that one.
      if (answer.jobId) {
        writeView(JOB_KEY, answer.jobId);
        setStartedId(answer.jobId);
      }
      if (response.ok && answer.jobId) return null;
      return { ...answer, error: answer.error ?? "failed" };
    } catch {
      return { error: "network" };
    }
  }, []);

  const job = jobId && state?.id === jobId ? state : null;
  // Remembered but not answered yet counts as busy: better a moment's wait than a second job.
  const busy = jobId !== null && (!job || job.connection === "reconnecting" || (job.job !== null && isActive(job.job)));
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { updates, failed, refresh, job, busy, startedId, start, dismiss, retry };
}

export type ServerControl = ReturnType<typeof useServerControl>;
