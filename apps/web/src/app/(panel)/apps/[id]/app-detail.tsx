"use client";

import type { JobView } from "@panel/core/apps/store";
import type { FieldDef } from "@panel/core/apps/types";
import { ArrowRight, ExternalLink, Play, RefreshCw, RotateCw, Square } from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AppIconView } from "@/components/app-icon";
import { Button, Card, Input } from "@/components/ui";
import type { StoreApp, StoreOverview } from "@/lib/apps-api";
import { cn } from "@/lib/cn";
import { StateBadge } from "../app-store";
import { useAppUrl, useJob, useStore, type ApiError } from "../use-apps";

type Send = ReturnType<typeof useStore>["send"];

export function AppDetail({ appId, initial }: { appId: string; initial: StoreOverview }) {
  const t = useTranslations("apps");
  const locale = useLocale() as "he" | "en";
  const { overview, refresh, send } = useStore(initial);
  const app = overview.apps.find((candidate) => candidate.id === appId)!;
  const job = useJob(app.job, refresh);
  const busy = job?.status === "queued" || job?.status === "running";
  const installed = app.install !== null && app.install.status !== "failed";

  return (
    <div className="flex flex-col gap-6">
      <Link href="/apps" className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-muted hover:text-text">
        <ArrowRight aria-hidden className="size-4 ltr:-scale-x-100" />
        {t("back")}
      </Link>

      <div className="flex flex-wrap items-center gap-4">
        <AppIconView icon={{ kind: "icon", slug: app.icon }} size={56} />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold">{app.name}</h1>
          <p className="text-muted">{app.tagline[locale]}</p>
        </div>
        <StateBadge app={app} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
        <div className="flex flex-col gap-4">
          <Card className="flex flex-col gap-3">
            <p>{app.description[locale]}</p>
            {app.suggestion && <p className="rounded-lg bg-surface-2 px-3 py-2 text-sm text-text">{app.suggestion[locale]}</p>}
            {app.state === "running-elsewhere" && !app.install && <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">{t("runningElsewhereHint")}</p>}
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
              <Fact label={t("categoryLabel")}>{t(`category.${app.category}`)}</Fact>
              <Fact label={t("memory")}>{t("memoryValue", { mb: app.memoryMb })}</Fact>
              <Fact label={t("homepage")}>
                <a href={app.homepage} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-text underline underline-offset-4" dir="ltr">
                  {new URL(app.homepage).hostname}
                  <ExternalLink aria-hidden className="size-3.5" />
                </a>
              </Fact>
            </dl>
            {app.notes && (
              <div className="rounded-lg bg-surface-2 px-3 py-2 text-sm">
                <span className="font-medium">{t("firstSteps")}: </span>
                {app.notes[locale]}
              </div>
            )}
          </Card>
          {job && <JobLog job={job} />}
        </div>

        <div className="flex flex-col gap-4">
          {installed ? (
            <>
              <Manage app={app} busy={busy} send={send} />
              <Uninstall app={app} busy={busy} send={send} />
            </>
          ) : (
            <>
              <Install app={app} busy={busy} send={send} />
              {/* A failed install can also be cleaned up instead of retried. */}
              {app.install?.status === "failed" && <Uninstall app={app} busy={busy} send={send} />}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-muted">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}

function ErrorText({ error }: { error: ApiError | null }) {
  const t = useTranslations("apps.errors");
  if (!error) return null;
  return (
    <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
      {t.has(error) ? t(error) : t("failed")}
    </p>
  );
}

function Install({ app, busy, send }: { app: StoreApp; busy: boolean; send: Send }) {
  const t = useTranslations("apps");
  const locale = useLocale() as "he" | "en";
  const [values, setValues] = useState<Record<string, string | boolean>>(() =>
    Object.fromEntries(app.fields.map((field) => [field.key, field.type === "password" ? "" : field.default])),
  );
  const [port, setPort] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [sending, setSending] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSending(true);
    const result = await send(`${app.id}/install`, { password, fields: values, webPort: port ? Number(port) : null });
    setSending(false);
    setError(result);
    if (!result) setPassword("");
  };

  return (
    <Card>
      <h2 className="mb-4 text-lg font-semibold">{app.install?.status === "failed" ? t("retryInstall") : t("install")}</h2>
      <form method="post" onSubmit={submit} className="flex flex-col gap-4">
        {app.fields.map((field) => (
          <FieldInput key={field.key} field={field} locale={locale} value={values[field.key]!} onChange={(value) => setValues({ ...values, [field.key]: value })} />
        ))}
        {app.webPortFixed ? (
          <p className="text-sm text-muted">{t("portFixed", { port: app.defaultWebPort })}</p>
        ) : (
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t("port")}
            <Input type="number" min={1024} max={65535} inputMode="numeric" value={port} onChange={(event) => setPort(event.target.value)} placeholder={String(app.defaultWebPort)} dir="ltr" />
            <span className="text-xs font-normal text-muted">{t("portHint")}</span>
          </label>
        )}
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("password")}
          <Input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
          <span className="text-xs font-normal text-muted">{t("passwordHint")}</span>
        </label>
        <ErrorText error={error} />
        <Button type="submit" disabled={busy || sending || !password}>
          {t("install")}
        </Button>
      </form>
    </Card>
  );
}

function FieldInput({ field, locale, value, onChange }: { field: FieldDef; locale: "he" | "en"; value: string | boolean; onChange: (value: string | boolean) => void }) {
  if (field.type === "boolean") {
    return (
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" checked={value === true} onChange={(event) => onChange(event.target.checked)} className="size-4 accent-[var(--accent)]" />
        {field.label[locale]}
      </label>
    );
  }
  return (
    <label className="flex flex-col gap-1.5 text-sm font-medium">
      {field.label[locale]}
      {field.type === "enum" ? (
        <select value={String(value)} onChange={(event) => onChange(event.target.value)} className="h-10 rounded-lg border border-border bg-surface px-2 text-sm">
          {field.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label[locale]}
            </option>
          ))}
        </select>
      ) : (
        <Input
          type={field.type === "password" ? "password" : "text"}
          autoComplete={field.type === "password" ? "new-password" : "off"}
          required={field.type === "password"}
          minLength={field.type === "password" ? field.minLength : undefined}
          maxLength={field.type === "string" ? (field.maxLength ?? 64) : 128}
          value={String(value)}
          onChange={(event) => onChange(event.target.value)}
          dir="ltr"
        />
      )}
    </label>
  );
}

function Manage({ app, busy, send }: { app: StoreApp; busy: boolean; send: Send }) {
  const t = useTranslations("apps");
  const appUrl = useAppUrl();
  const [error, setError] = useState<ApiError | null>(null);
  const install = app.install!;
  const url = install.ports.web !== undefined ? appUrl(install.ports.web) : null;
  const run = async (action: "start" | "stop" | "restart" | "update") => setError(await send(`${app.id}/action`, { action }));

  return (
    <Card className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">{t("manage")}</h2>
      {url && install.status === "running" && (
        <a href={url} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-medium text-accent-fg hover:bg-accent-hover">
          {t("openApp")}
          <ExternalLink aria-hidden className="size-4" />
        </a>
      )}
      <dl className="grid grid-cols-2 gap-3 text-sm">
        {Object.entries(install.ports).map(([name, port]) => (
          <Fact key={name} label={t("portNamed", { name })}>
            <span dir="ltr">{port}</span>
          </Fact>
        ))}
      </dl>
      <div className="grid grid-cols-2 gap-2">
        {install.status === "stopped" ? (
          <Button variant="outline" disabled={busy} onClick={() => run("start")}>
            <Play aria-hidden className="size-4" />
            {t("action.start")}
          </Button>
        ) : (
          <Button variant="outline" disabled={busy} onClick={() => run("stop")}>
            <Square aria-hidden className="size-4" />
            {t("action.stop")}
          </Button>
        )}
        <Button variant="outline" disabled={busy || install.status === "stopped"} onClick={() => run("restart")}>
          <RotateCw aria-hidden className="size-4" />
          {t("action.restart")}
        </Button>
        <Button variant={app.updateAvailable ? undefined : "outline"} className="col-span-2" disabled={busy} onClick={() => run("update")}>
          <RefreshCw aria-hidden className="size-4" />
          {app.updateAvailable ? t("updateNow") : t("action.update")}
        </Button>
      </div>
      <p className="text-xs text-muted">{app.updateAvailable ? t("updateWaiting") : t("updateHint")}</p>
      <ErrorText error={error} />
    </Card>
  );
}

function Uninstall({ app, busy, send }: { app: StoreApp; busy: boolean; send: Send }) {
  const t = useTranslations("apps");
  const [deleteData, setDeleteData] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const nameOk = !deleteData || confirmName.trim().toLowerCase() === app.name.toLowerCase();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const result = await send(`${app.id}/uninstall`, { password, deleteData, confirmName: deleteData ? confirmName : undefined });
    setError(result);
    if (!result) setPassword("");
  };

  return (
    <Card>
      <h2 className="mb-1 text-lg font-semibold">{t("uninstall")}</h2>
      <p className="mb-4 text-sm text-muted">{t("uninstallHint")}</p>
      <form method="post" onSubmit={submit} className="flex flex-col gap-3">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={deleteData} onChange={(event) => setDeleteData(event.target.checked)} className="size-4 accent-[var(--danger)]" />
          {t("deleteData")}
        </label>
        {deleteData && (
          <label className="flex flex-col gap-1.5 text-sm font-medium text-danger">
            {t("typeName", { name: app.name })}
            <Input value={confirmName} onChange={(event) => setConfirmName(event.target.value)} dir="ltr" autoComplete="off" />
          </label>
        )}
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("password")}
          <Input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        <ErrorText error={error} />
        <Button type="submit" variant="outline" className={cn("text-danger", deleteData && "border-danger")} disabled={busy || !password || !nameOk}>
          {deleteData ? t("uninstallAndDelete") : t("uninstall")}
        </Button>
      </form>
    </Card>
  );
}

function JobLog({ job }: { job: JobView }) {
  const t = useTranslations("apps");
  const box = useRef<HTMLPreElement>(null);
  const active = job.status === "queued" || job.status === "running";

  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [job.log]);

  return (
    <Card className="flex flex-col gap-2 p-4">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="font-semibold">{t("log", { action: t(`action.${job.action}`) })}</span>
        <span className={cn("font-medium", job.status === "failed" ? "text-danger" : job.status === "done" ? "text-success" : "text-warning")}>
          {t(`jobStatus.${job.status}`)}
        </span>
      </div>
      <pre
        ref={box}
        dir="ltr"
        aria-live={active ? "polite" : undefined}
        className="max-h-80 overflow-auto rounded-lg bg-surface-2 p-3 text-start font-mono text-xs leading-relaxed whitespace-pre-wrap"
      >
        {job.log || t("waiting")}
      </pre>
      {job.error && <p className="text-sm text-danger" dir="auto">{job.error}</p>}
    </Card>
  );
}
