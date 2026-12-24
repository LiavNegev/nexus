"use client";

import { useFormatter, useNow, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Button, Card, Led, type LedTone } from "@/components/ui";
import { cn } from "@/lib/cn";
import { relativeTime } from "@/lib/format";
import { isActive, type ServerJob } from "./follow-job";
import { useServerTexts } from "./server-texts";
import type { ServerControl } from "./use-server-control";

type ItemStatus = ServerJob["items"][number]["status"];

const TONE: Record<ServerJob["status"] | ItemStatus, LedTone> = {
  queued: "off",
  running: "live",
  succeeded: "ok",
  failed: "danger",
  rolled_back: "warning",
  interrupted: "warning",
  skipped: "off",
};
const TEXT: Partial<Record<LedTone, string>> = { ok: "text-success", danger: "text-danger", warning: "text-warning" };

/** The job being followed: what it does now, its log, and how it ended. */
export function JobPanel({ control }: { control: ServerControl }) {
  const t = useTranslations("server.control");
  const { job: state, busy, startedId, dismiss, retry } = control;
  const job = state?.job ?? null;
  const section = useRef<HTMLElement>(null);
  // The button that started it can be far down the page, and the panel is at the top.
  const startedHere = startedId !== null && state?.id === startedId;
  useEffect(() => {
    if (startedHere) section.current?.scrollIntoView({ block: "center" });
  }, [startedHere]);
  // A check shows as "checking…" on its own button; only a failed one needs explaining.
  if (!state || (job?.kind === "check" && (busy || job.status === "succeeded"))) return null;

  const { connection } = state;
  const active = job !== null && isActive(job);
  // Not answering is the expected end of a shutdown, not a problem to wait for.
  const isOff = job?.kind === "shutdown" && (connection === "reconnecting" || connection === "lost");
  const newPanel = job?.kind === "component_update" && job.target === "nexus" && job.status === "succeeded";

  return (
    // data-offline-ok: the panel counts as offline while it restarts, exactly when this is needed.
    <section ref={section} aria-label={t("job.label")} data-offline-ok>
      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{job ? <JobTitle job={job} /> : t("job.label")}</h2>
          {job && !isOff && <Status status={job.status} />}
        </div>

        <div role="status" className="flex flex-col gap-2 text-sm">
          {isOff && <p className="font-medium">{t("job.off")}</p>}
          {!isOff && connection === "reconnecting" && (
            <p className="flex items-center gap-2 font-medium text-warning">
              <Led tone="warning" working />
              {t(job?.kind === "reboot" ? "job.reconnectingReboot" : "job.reconnecting")}
            </p>
          )}
          {!isOff && connection === "lost" && <p className="font-medium text-danger">{t("job.lost")}</p>}
          {connection === "signed_out" && <p className="font-medium text-danger">{t("job.signedOut")}</p>}
          {active && connection === "following" && job.step && <p className="text-muted">{t(`step.${job.step}`)}</p>}
          {job && !active && <Result job={job} />}
        </div>

        {active && !isOff && job.progressPct !== null && (
          <div className="flex items-center gap-3">
            <div role="progressbar" aria-label={t("job.progress")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={job.progressPct} className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${job.progressPct}%` }} />
            </div>
            <span className="w-12 text-end font-mono text-sm tabular-nums">{job.progressPct}%</span>
          </div>
        )}

        {job && job.items.length > 0 && <Items job={job} />}
        {state.log && <Log text={state.log} />}

        <div className="flex flex-wrap justify-end gap-2">
          {connection === "lost" && !isOff && (
            <Button variant="outline" onClick={retry}>
              {t("job.tryAgain")}
            </Button>
          )}
          {(!active || connection !== "following") && (
            <Button variant="outline" onClick={dismiss}>
              {t("close")}
            </Button>
          )}
          {(newPanel || connection === "signed_out") && <Button onClick={() => window.location.reload()}>{t("job.reload")}</Button>}
        </div>
      </Card>
    </section>
  );
}

function JobTitle({ job }: { job: ServerJob }) {
  const t = useTranslations("server.control");
  const component = job.kind === "component_update" && job.target && t.has(`components.${job.target}`) ? t(`components.${job.target}`) : null;
  return <>{t(`kind.${job.kind}`, { name: component ?? job.target ?? "" })}</>;
}

function Status({ status }: { status: ServerJob["status"] | ItemStatus }) {
  const t = useTranslations("server.control.jobStatus");
  const tone = TONE[status];
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-2 text-sm font-medium whitespace-nowrap", TEXT[tone])}>
      <Led tone={tone} working={status === "running"} />
      {t(status)}
    </span>
  );
}

function Result({ job }: { job: ServerJob }) {
  const t = useTranslations("server.control");
  const texts = useServerTexts();
  const format = useFormatter();
  const now = useNow({ updateInterval: 30_000 });
  const newPanel = job.kind === "component_update" && job.target === "nexus" && job.status === "succeeded";
  return (
    <>
      {job.error && <p className="font-medium text-danger">{texts.code(job.error)}</p>}
      {job.status === "rolled_back" && <p>{t("job.rolledBack")}</p>}
      {job.status === "interrupted" && <p>{t("job.interrupted")}</p>}
      {newPanel && <p>{t("job.newPanel")}</p>}
      {job.finishedAt && <p className="text-muted">{t("job.finished", { time: relativeTime(format, new Date(job.finishedAt), now) })}</p>}
    </>
  );
}

function Items({ job }: { job: ServerJob }) {
  const texts = useServerTexts();
  return (
    <ul className="divide-y divide-border rounded-lg border border-border">
      {job.items.map((item) => (
        <li key={item.name} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2 text-sm">
          <span dir="ltr" className="min-w-0 truncate font-medium">
            {item.name}
          </span>
          <Status status={item.status} />
          {item.error && <span className="w-full text-danger">{texts.code(item.error)}</span>}
        </li>
      ))}
    </ul>
  );
}

function Log({ text }: { text: string }) {
  const t = useTranslations("server.control");
  const box = useRef<HTMLPreElement>(null);
  const [pinned, setPinned] = useState(true);
  // Follows the newest line unless the reader scrolled up.
  useEffect(() => {
    if (pinned && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [text, pinned]);
  return (
    <pre
      ref={box}
      dir="ltr"
      tabIndex={0}
      aria-label={t("job.log")}
      onScroll={(event) => {
        const el = event.currentTarget;
        setPinned(el.scrollHeight - el.scrollTop - el.clientHeight < 40);
      }}
      className="max-h-72 overflow-auto overscroll-contain rounded-lg bg-surface-2 p-3 text-start font-mono text-xs leading-relaxed break-words whitespace-pre-wrap"
    >
      {text}
    </pre>
  );
}
