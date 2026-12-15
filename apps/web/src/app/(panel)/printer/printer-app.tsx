"use client";

import type { PrinterStatus } from "@panel/core/printer/bambu";
import { Box, CircleAlert, Pause, Play, Square } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Card, Led, type LedTone } from "@/components/ui";
import { cn } from "@/lib/cn";
import * as api from "@/lib/printer-api";
import type { PrinterApiError } from "@/lib/printer-api";

type Access = "owner" | "edit" | "view";
const POLL_MS = 10_000;

const STATE_STYLE: Record<PrinterStatus["state"], string> = {
  idle: "bg-surface-2 text-muted",
  preparing: "bg-warning-soft text-warning",
  printing: "bg-accent-soft text-accent-soft-fg",
  paused: "bg-warning-soft text-warning",
  finished: "bg-success-soft text-success",
  failed: "bg-danger-soft text-danger",
  offline: "bg-surface-2 text-muted",
  unknown: "bg-surface-2 text-muted",
};

/** The LED in the state chip; printing pulses (only when motion is welcome). Failed shows an alert icon instead. */
const STATE_LED: Record<PrinterStatus["state"], LedTone> = {
  idle: "off",
  preparing: "warning",
  printing: "live",
  paused: "warning",
  finished: "ok",
  failed: "danger",
  offline: "off",
  unknown: "off",
};

function Notice({ title, hint, action }: { title: string; hint?: string; action?: React.ReactNode }) {
  return (
    <Card className="flex max-w-xl flex-col items-start gap-2">
      <p className="font-semibold">{title}</p>
      {hint && <p className="text-sm text-muted">{hint}</p>}
      {action}
    </Card>
  );
}

function Setup({ instance, onSaved }: { instance: string | null; onSaved: (s: PrinterStatus) => void }) {
  const t = useTranslations("printer.setup");
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Array<{ entityPrefix: string; name: string }> | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const find = async () => {
    setBusy(true);
    setMessage(null);
    const result = await api.discover(instance);
    setBusy(false);
    if (!result.ok) return setMessage(result.error === "ha_unreachable" ? "notConnected" : "saveFailed");
    setFound(result.data.printers);
    setMessage(result.data.printers.length === 0 ? "none" : null);
  };

  const use = async (prefix: string) => {
    setBusy(true);
    const result = await api.saveSettings(instance, prefix);
    setBusy(false);
    if (result.ok) onSaved(result.data);
    else setMessage(result.error === "ha_not_connected" ? "notConnected" : "saveFailed");
  };

  return (
    <Card className="flex max-w-xl flex-col gap-3">
      <h2 className="text-lg font-semibold">{t("title")}</h2>
      <p className="text-sm text-muted">{t("intro")}</p>
      <details className="text-sm">
        <summary className="cursor-pointer font-medium">{t("guideTitle")}</summary>
        <ol className="mt-2 list-decimal space-y-1 ps-5 text-muted">
          {(t.raw("guide") as string[]).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ol>
      </details>
      {message && (
        <p role="alert" className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
          {t(message)}
        </p>
      )}
      {found && found.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">{t("pick")}</p>
          {found.map((p) => (
            <div key={p.entityPrefix} className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
              <div className="min-w-0">
                <p className="truncate font-medium">{p.name}</p>
                <p dir="ltr" className="truncate text-xs text-muted">{p.entityPrefix}</p>
              </div>
              <Button disabled={busy} onClick={() => void use(p.entityPrefix)}>{busy ? t("saving") : t("use")}</Button>
            </div>
          ))}
        </div>
      )}
      <Button variant={found ? "outline" : "primary"} className="self-start" disabled={busy} onClick={() => void find()}>
        {busy && !found ? t("finding") : t("find")}
      </Button>
    </Card>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-mono font-medium tabular-nums" dir="auto">{children}</dd>
    </div>
  );
}

const fmt = (n: number | null | undefined) => (n === null || n === undefined ? "–" : String(Math.round(n * 10) / 10));

function StatusCard({ status, instance, canControl, onStatus }: { status: PrinterStatus; instance: string | null; canControl: boolean; onStatus: (s: PrinterStatus) => void }) {
  const t = useTranslations("printer");
  const locale = useLocale();
  const [busy, setBusy] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  // Refresh the camera snapshot every 10 s while the tab is visible.
  useEffect(() => {
    if (!status.camera) return;
    const id = setInterval(() => document.visibilityState === "visible" && setTick((n) => n + 1), POLL_MS);
    return () => clearInterval(id);
  }, [status.camera]);

  const act = async (action: "pause" | "resume" | "stop") => {
    setBusy(true);
    setError(null);
    setConfirmStop(false);
    const result = await api.runAction(instance, action);
    setBusy(false);
    if (result.ok) onStatus(result.data);
    else setError(result.error === "capability_unavailable" ? "unavailable" : "failed");
  };

  const mins = status.remainingMinutes;
  const timeLeft = mins === null ? "–" : mins >= 60 ? t("hoursMinutes", { hours: Math.floor(mins / 60), minutes: mins % 60 }) : t("minutes", { minutes: mins });
  const temp = (v: { current?: number | null; target?: number | null } | undefined) => t("temperature", { current: fmt(v?.current), target: fmt(v?.target) });
  const caps = status.capabilities;
  const anyCap = caps.pause || caps.resume || caps.stop;
  const noControlAtAll = !anyCap && status.state !== "offline";
  const updated = status.updatedAt ? new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "medium" }).format(new Date(status.updatedAt)) : "–";

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <Card className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center gap-3">
          <span className={cn("inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-medium", STATE_STYLE[status.state])}>
            {status.state === "failed" ? <CircleAlert aria-hidden className="size-4" /> : <Led tone={STATE_LED[status.state]} working={status.state === "printing"} />}
            {t(`state.${status.state}`)}
          </span>
          <p className="min-w-0 truncate font-semibold" dir="auto">{status.jobName ?? t("noJob")}</p>
        </div>
        {!status.online && <p className="text-sm text-muted">{t("offlineNote")}</p>}

        <div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted">{t("progress")}</span>
            <span className="font-mono font-medium tabular-nums">{status.progress === null ? "–" : `${Math.round(status.progress)}%`}</span>
          </div>
          <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={status.progress ?? undefined} className="mt-1 h-2.5 overflow-hidden rounded-full bg-surface-2">
            <div className="h-full bg-muted transition-[inline-size] motion-reduce:transition-none" style={{ inlineSize: `${status.progress ?? 0}%` }} />
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label={t("timeLeft")}>{timeLeft}</Stat>
          <Stat label={t("layer")}>{status.layer ? t("layerOf", { current: status.layer.current ?? 0, total: status.layer.total ?? 0 }) : "–"}</Stat>
          <Stat label={t("nozzle")}><span dir="ltr">{temp(status.temperatures.nozzle)}</span></Stat>
          <Stat label={t("bed")}><span dir="ltr">{temp(status.temperatures.bed)}</span></Stat>
        </dl>

        {status.ams.length > 0 && (
          <div>
            <h3 className="text-sm font-medium text-muted">{t("ams")}</h3>
            <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {status.ams.map((tray) => (
                <li key={tray.slot} className={cn("flex items-center gap-2 rounded-lg border px-2.5 py-2", tray.active ? "border-accent" : "border-border")}>
                  <span className="size-6 shrink-0 rounded-full border border-border" style={{ backgroundColor: tray.color ?? "transparent" }} aria-hidden />
                  <div className="min-w-0 text-xs">
                    <p className="truncate font-medium">{tray.material ?? t("unknownMaterial")}</p>
                    <p className="text-muted">{t("slot", { slot: tray.slot })}{tray.remainingPct !== null && ` · ${Math.round(tray.remainingPct)}%`}</p>
                    {tray.active && <p className="text-accent-ink">{t("active")}</p>}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {canControl && anyCap && (
          <div className="flex flex-wrap items-center gap-2">
            {caps.pause && <Button variant="outline" disabled={busy} onClick={() => void act("pause")}><Pause className="size-4" />{t("controls.pause")}</Button>}
            {caps.resume && <Button variant="outline" disabled={busy} onClick={() => void act("resume")}><Play className="size-4" />{t("controls.resume")}</Button>}
            {caps.stop && !confirmStop && <Button variant="outline" disabled={busy} onClick={() => setConfirmStop(true)}><Square className="size-4" />{t("controls.stop")}</Button>}
            {caps.stop && confirmStop && (
              <div role="alertdialog" className="flex flex-wrap items-center gap-2 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
                <span>{t("controls.stopConfirm")}</span>
                <Button className="h-8" disabled={busy} onClick={() => void act("stop")}>{t("controls.stopYes")}</Button>
                <Button variant="ghost" className="h-8" onClick={() => setConfirmStop(false)}>{t("controls.cancel")}</Button>
              </div>
            )}
          </div>
        )}
        {error && <p role="alert" className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">{t(`controls.${error}`)}</p>}
        {canControl && noControlAtAll && <p className="text-xs text-muted">{t("controls.noControl")}</p>}

        <p className="text-xs text-muted">{t("updated", { time: updated })}</p>
      </Card>

      {status.camera && (
        <Card className="self-start p-3">
          <h3 className="mb-2 px-2 text-sm font-medium text-muted">{t("camera")}</h3>
          {/* eslint-disable-next-line @next/next/no-img-element -- a live snapshot from our own API, not an optimizable asset */}
          <img src={api.printerUrl("/camera", instance, { t: String(tick) })} alt={t("cameraAlt")} className="aspect-video w-full rounded-lg bg-surface-2 object-contain" />
        </Card>
      )}
    </div>
  );
}

export function PrinterApp({ instance, access, initial }: { instance: string | null; access: Access; initial: PrinterStatus | null }) {
  const t = useTranslations("printer");
  const tModule = useTranslations("modules.printer");
  const [status, setStatus] = useState<PrinterStatus | null>(initial);
  const [problem, setProblem] = useState<PrinterApiError | null>(initial ? null : "ha_unreachable");
  const alive = useRef(true);

  const load = useCallback(async () => {
    const result = await api.getStatus(instance);
    if (!alive.current) return;
    if (result.ok) {
      setStatus(result.data);
      setProblem(null);
    } else setProblem(result.error);
  }, [instance]);

  useEffect(() => {
    alive.current = true;
    const first = initial ? undefined : setTimeout(() => void load(), 0);
    return () => {
      clearTimeout(first);
      alive.current = false;
    };
  }, [initial, load]);

  const configured = status?.configured === true;
  useEffect(() => {
    if (!configured) return;
    const id = setInterval(() => document.visibilityState === "visible" && void load(), POLL_MS);
    const onVisible = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [configured, load]);

  let body: React.ReactNode;
  if (status && !status.configured) {
    body = access === "owner" ? <Setup instance={instance} onSaved={(s) => { setStatus(s); setProblem(null); }} /> : <Notice title={t("notSetUpViewer")} />;
  } else if (!status) {
    const key = problem === "ha_unauthorized" ? "unauthorized" : "unreachable";
    body = <Notice title={t(key)} hint={t(`${key}Hint`)} action={<Button variant="outline" onClick={() => void load()}>{t("retry")}</Button>} />;
  } else {
    body = (
      <>
        {problem && <Notice title={t(problem === "ha_unauthorized" ? "unauthorized" : "unreachable")} hint={t(problem === "ha_unauthorized" ? "unauthorizedHint" : "unreachableHint")} />}
        <StatusCard status={status} instance={instance} canControl={access !== "view"} onStatus={setStatus} />
      </>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-4">
        <span className="rounded-xl bg-surface-2 p-3 text-muted"><Box className="size-7" /></span>
        <div className="min-w-0">
          <h1 className="type-page-title">{tModule("name")}</h1>
          <p className="mt-1 text-muted">{tModule("description")}</p>
        </div>
      </div>
      {body}
    </div>
  );
}
