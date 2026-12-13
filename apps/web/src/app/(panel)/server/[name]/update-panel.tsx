"use client";

import type { JobView } from "@panel/core/apps/store";
import { ArrowUpCircle, CircleAlert, CircleCheck, LoaderCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Button, Card } from "@/components/ui";
import type { ContainerView } from "@/lib/server-data";

const POLL_MS = 1500;
const KNOWN_ERRORS = ["busy", "no_update", "protected", "pinned", "not_installed", "not_found"];

type Phase = { kind: "idle" } | { kind: "starting" } | { kind: "job"; job: JobView | null; jobId: string } | { kind: "rejected"; error: string };

export type ContainerUpdate = ReturnType<typeof useContainerUpdate>;

/**
 * The update's state lives with the page, not the panel: while the agent swaps the containers the
 * name briefly does not exist, and the page must keep showing the progress through that moment.
 */
export function useContainerUpdate(name: string, onDone: () => Promise<void>) {
  const t = useTranslations("server");
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const jobId = phase.kind === "job" ? phase.jobId : null;

  useEffect(() => {
    if (!jobId) return;
    let stopped = false;
    const poll = async () => {
      while (!stopped) {
        try {
          const response = await fetch(`/api/v1/apps/jobs/${jobId}`, { cache: "no-store" });
          if (response.ok) {
            const job = (await response.json()) as JobView;
            if (stopped) return;
            setPhase({ kind: "job", jobId, job });
            if (job.status === "done" || job.status === "failed") {
              await onDone();
              return;
            }
          }
        } catch {
          // A missed poll is retried; the job runs on regardless.
        }
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      }
    };
    void poll();
    return () => {
      stopped = true;
    };
  }, [jobId, onDone]);

  const start = async () => {
    setPhase({ kind: "starting" });
    try {
      const response = await fetch(`/api/v1/server/containers/${encodeURIComponent(name)}/update`, { method: "POST" });
      const body = (await response.json().catch(() => ({}))) as { jobId?: string; error?: string };
      if (!response.ok || !body.jobId) {
        const code = body.error ?? `HTTP ${response.status}`;
        setPhase({ kind: "rejected", error: KNOWN_ERRORS.includes(code) ? t(`update.errors.${code}`) : code });
        return;
      }
      setPhase({ kind: "job", jobId: body.jobId, job: null });
    } catch (error) {
      setPhase({ kind: "rejected", error: error instanceof Error ? error.message : String(error) });
    }
  };

  const job = phase.kind === "job" ? phase.job : null;
  const busy = phase.kind === "starting" || (phase.kind === "job" && (!job || job.status === "queued" || job.status === "running"));
  return { phase, job, busy, start };
}

/**
 * "Update" for a container with a newer image. Nothing runs until the dialog is confirmed; then the
 * app agent does the work and this panel follows its job log. It stays on screen after the update,
 * when the container no longer has one waiting, so the outcome remains readable.
 */
export function UpdatePanel({ container, update }: { container: ContainerView; update: ContainerUpdate }) {
  const t = useTranslations("server");
  const dialog = useRef<HTMLDialogElement>(null);
  const logBox = useRef<HTMLPreElement>(null);
  const { phase, job, busy } = update;
  // Newest log line in view, like a terminal.
  useEffect(() => {
    if (logBox.current) logBox.current.scrollTop = logBox.current.scrollHeight;
  }, [job?.log]);

  if (container.protected) {
    // The panel's own containers are updated on the server, never from inside the panel.
    if (!container.updateAvailable) return null;
    return (
      <Card className="flex items-start gap-3">
        <ArrowUpCircle aria-hidden className="mt-0.5 size-5 shrink-0 text-accent" />
        <div className="min-w-0">
          <div className="font-medium">{t("updateAvailableTitle")}</div>
          <div className="text-sm text-muted">
            {t.rich("updateByHand", { code: (chunks) => <code dir="ltr" className="rounded bg-surface-2 px-1 font-mono text-xs">{chunks}</code> })}
          </div>
        </div>
      </Card>
    );
  }
  if (!container.updateAvailable && phase.kind === "idle") return null;

  const start = () => {
    dialog.current?.close();
    void update.start();
  };
  const logTail = job?.log.trim().split("\n").slice(-12).join("\n");

  return (
    <Card className="flex flex-col gap-3 border-accent/40">
      <div className="flex flex-wrap items-center gap-3">
        <ArrowUpCircle aria-hidden className="size-5 shrink-0 text-accent" />
        <div className="min-w-0 flex-1">
          <div className="font-medium">{t(job?.status === "done" ? "update.doneTitle" : "updateAvailableTitle")}</div>
          {job?.status !== "done" && <div className="text-sm text-muted">{t(container.storeApp ? "update.storeHint" : "update.hint")}</div>}
        </div>
        {container.updateAvailable && (phase.kind === "idle" || phase.kind === "rejected" || job?.status === "failed") && (
          <Button className="h-11" onClick={() => dialog.current?.showModal()}>
            {t("update.button")}
          </Button>
        )}
      </div>

      {(busy || job) && (
        <div role="status" aria-live="polite" className="flex flex-col gap-2">
          <p className="flex items-center gap-2 text-sm font-medium">
            {busy ? (
              <LoaderCircle aria-hidden className="size-4 shrink-0 animate-spin" />
            ) : job?.status === "done" ? (
              <CircleCheck aria-hidden className="size-4 shrink-0 text-success" />
            ) : (
              <CircleAlert aria-hidden className="size-4 shrink-0 text-danger" />
            )}
            <span className={job?.status === "failed" ? "text-danger" : undefined}>
              {job?.status === "done"
                ? t("update.done")
                : job?.status === "failed"
                  ? t("update.failed", { error: job.error ?? "" })
                  : job?.status === "running"
                    ? t("update.running")
                    : t("update.queued")}
            </span>
          </p>
          {logTail && (
            <pre ref={logBox} dir="ltr" className="max-h-56 overflow-auto rounded-lg bg-surface-2 p-3 font-mono text-xs leading-5 whitespace-pre-wrap break-all">
              {logTail}
            </pre>
          )}
        </div>
      )}
      {phase.kind === "rejected" && (
        <p role="alert" className="text-sm text-danger">
          {t("update.rejected", { error: phase.error })}
        </p>
      )}

      <dialog ref={dialog} className="m-auto w-[min(92vw,26rem)] card p-5 text-text backdrop:bg-black/50" aria-labelledby="update-title">
        <h2 id="update-title" className="text-lg font-semibold">
          {t("update.confirmTitle", { name: container.name })}
        </h2>
        <dl className="mt-3 text-sm">
          <dt className="text-muted">{t("update.currentImage")}</dt>
          <dd dir="ltr" className="mt-0.5 text-start font-mono break-all">
            {container.image}
          </dd>
        </dl>
        <p className="mt-3 text-sm text-muted">{t(container.storeApp ? "update.confirmStoreBody" : "update.confirmBody")}</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" className="h-11" onClick={() => dialog.current?.close()}>
            {t("actions.cancel")}
          </Button>
          <Button className="h-11" onClick={start}>
            {t("update.confirm")}
          </Button>
        </div>
      </dialog>
    </Card>
  );
}
