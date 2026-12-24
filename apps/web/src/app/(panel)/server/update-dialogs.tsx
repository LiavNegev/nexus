"use client";

import type { components } from "@panel/core/api/openapi";
import { useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";
import { Modal } from "@/components/modal";
import { Button } from "@/components/ui";
import { formatBytes } from "@/lib/format";
import { useServerTexts } from "./server-texts";
import type { ContainerUpdate, ServerControl, StartError, UpdateWarning } from "./use-server-control";
import { Versions } from "./versions";

type Schemas = components["schemas"];
type Plan = Schemas["ContainerUpdatePlan"];

/** What "Update all" takes: the rest needs a decision, so each of those is updated on its own. */
export const inUpdateAll = (c: ContainerUpdate) => c.status === "available" && c.blocked === null && c.warnings.length === 0;

function Problem({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
      {children}
    </p>
  );
}

function Actions({ onClose, onConfirm, confirm, disabled }: { onClose: () => void; onConfirm: () => void; confirm: string; disabled: boolean }) {
  const t = useTranslations("server.control");
  return (
    <div className="mt-1 flex justify-end gap-2">
      <Button variant="outline" onClick={onClose}>
        {t("cancel")}
      </Button>
      <Button onClick={onConfirm} disabled={disabled}>
        {confirm}
      </Button>
    </div>
  );
}

/** Starts a job from a dialog: closes it when the job runs (also when another one already did), else says why not. */
function useStart(control: ServerControl, onClose: () => void, onBusy: () => void) {
  const [error, setError] = useState<StartError | null>(null);
  const [sending, setSending] = useState(false);
  const run = async (path: string, body?: unknown): Promise<StartError | null> => {
    setSending(true);
    setError(null);
    const result = await control.start(path, body);
    setSending(false);
    if (result?.error === "busy") onBusy();
    if (!result || result.error === "busy") onClose();
    else setError(result);
    if (result?.error === "up_to_date") void control.refresh();
    return result;
  };
  return { error, sending, run };
}

interface DialogProps {
  control: ServerControl;
  onClose: () => void;
  onBusy: () => void;
}

/** A plain question before a job: Debian updates and the components. */
export function ConfirmStart({ control, onClose, onBusy, path, title, confirm, children }: DialogProps & { path: string; title: string; confirm: string; children: ReactNode }) {
  const texts = useServerTexts();
  const { error, sending, run } = useStart(control, onClose, onBusy);
  return (
    <Modal title={title} onClose={onClose}>
      <div className="mt-3 flex flex-col gap-3 text-sm">
        {children}
        {error && <Problem>{texts.start(error)}</Problem>}
        <Actions onClose={onClose} onConfirm={() => void run(path)} confirm={confirm} disabled={sending} />
      </div>
    </Modal>
  );
}

export function UpdateAllDialog({ containers, ...props }: DialogProps & { containers: ContainerUpdate[] }) {
  const t = useTranslations("server.control");
  const texts = useServerTexts();
  const included = containers.filter(inUpdateAll);
  const left = containers.filter((c) => c.status === "available" && !inUpdateAll(c));
  return (
    <ConfirmStart {...props} path="updates/all" title={t("all.title", { count: included.length })} confirm={t("updateAll")}>
      <p>{t("all.body")}</p>
      <ul className="flex flex-col gap-1 rounded-lg bg-surface-2 px-3 py-2">
        {included.map((c) => (
          <li key={c.name} className="flex flex-wrap justify-between gap-x-3">
            <span dir="ltr" className="font-medium">
              {c.name}
            </span>
            <Versions current={c.currentVersion} next={c.newVersion} />
          </li>
        ))}
      </ul>
      {left.length > 0 && (
        <div>
          <p className="font-medium">{t("all.left")}</p>
          <ul className="mt-1 flex flex-col gap-1 text-muted">
            {left.map((c) => (
              <li key={c.name}>
                <bdi className="font-medium text-text">{c.name}</bdi>: {c.blocked ? texts.blocked(c.blocked) : t("all.needsAnswer")}
              </li>
            ))}
          </ul>
        </div>
      )}
    </ConfirmStart>
  );
}

/** One container: shows what the update would do, and asks to accept each warning. */
export function UpdateContainerDialog({ name, control, onClose, onBusy }: DialogProps & { name: string }) {
  const t = useTranslations("server.control");
  const texts = useServerTexts();
  const { error, sending, run } = useStart(control, onClose, onBusy);
  const [loaded, setLoaded] = useState<{ plan: Plan | null; error: string | null }>({ plan: null, error: null });
  const [version, setVersion] = useState(0);
  const [accepted, setAccepted] = useState<UpdateWarning[]>([]);
  const { plan } = loaded;
  // The start can name warnings the plan did not have yet (the Compose file changed meanwhile).
  const warnings = [...new Set([...(plan?.container.warnings ?? []), ...(error?.warnings ?? [])])];

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/v1/server/updates/containers/${encodeURIComponent(name)}`, { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json()) as Plan & { error?: string };
        if (!cancelled) setLoaded(response.ok ? { plan: body, error: null } : { plan: null, error: body.error ?? "failed" });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ plan: null, error: "network" });
      });
    return () => {
      cancelled = true;
    };
  }, [name, version]);

  const confirm = async () => {
    const result = await run(`updates/containers/${encodeURIComponent(name)}`, { acceptWarnings: accepted });
    if (result?.error === "warnings_not_accepted") {
      // Something changed since the plan was shown: accepting starts over, with the new plan.
      setAccepted([]);
      setVersion((n) => n + 1);
    }
  };

  const blocked = plan?.container.blocked ?? null;
  const current = plan?.container.status === "current";
  const saved = plan?.mounts.filter((m) => m.backedUp) ?? [];
  const unsaved = plan?.mounts.filter((m) => !m.backedUp) ?? [];

  return (
    <Modal title={t("plan.title", { name })} onClose={onClose}>
      <div className="mt-3 flex flex-col gap-4 text-sm">
        {!plan && !loaded.error && <p className="text-muted">{t("plan.loading")}</p>}
        {loaded.error && <Problem>{texts.code(loaded.error)}</Problem>}
        {plan && (
          <>
            <Versions current={plan.container.currentVersion} next={plan.container.newVersion} />
            {blocked && <Problem>{texts.blocked(blocked)}</Problem>}
            {!blocked && current && <p className="font-medium">{texts.code("up_to_date")}</p>}
            {!blocked && !current && (
              <>
                <ol className="flex list-decimal flex-col gap-1 ps-5">
                  <li>{t("plan.stop")}</li>
                  <li>{saved.length > 0 ? t("plan.backup", { size: formatBytes(plan.backupBytes), free: formatBytes(plan.freeBytes) }) : t("plan.noBackup")}</li>
                  {plan.databaseDump && <li>{t("plan.dump")}</li>}
                  <li>{t(plan.healthCheck ? "plan.health" : "plan.noHealth")}</li>
                  <li>{t("plan.rollback")}</li>
                </ol>
                {plan.backupBytes > plan.freeBytes && <Problem>{texts.code("no_space")}</Problem>}
                {saved.length > 0 && <Mounts title={t("plan.saved")} mounts={saved} />}
                {unsaved.length > 0 && <Mounts title={t("plan.unsaved")} mounts={unsaved} />}
                {warnings.length > 0 && (
                  <fieldset className="flex flex-col gap-2 rounded-lg bg-warning-soft p-3">
                    <legend className="sr-only">{t("plan.accept")}</legend>
                    <p aria-hidden className="font-medium">
                      {t("plan.accept")}
                    </p>
                    {warnings.map((warning) => (
                      <label key={warning} className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          className="mt-0.5 size-4 shrink-0 accent-(--accent)"
                          checked={accepted.includes(warning)}
                          onChange={(event) => setAccepted(event.target.checked ? [...accepted, warning] : accepted.filter((w) => w !== warning))}
                        />
                        {t(`warning.${warning}`)}
                      </label>
                    ))}
                  </fieldset>
                )}
              </>
            )}
          </>
        )}
        {error && <Problem>{texts.start(error)}</Problem>}
        {plan && !blocked && !current ? (
          <Actions onClose={onClose} onConfirm={() => void confirm()} confirm={t("update")} disabled={sending || warnings.some((w) => !accepted.includes(w))} />
        ) : (
          <div className="flex justify-end">
            <Button variant="outline" onClick={onClose}>
              {t("close")}
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}

function Mounts({ title, mounts }: { title: string; mounts: Plan["mounts"] }) {
  const t = useTranslations("server.control");
  return (
    <div>
      <p className="font-medium">{title}</p>
      <ul className="mt-1 flex flex-col gap-1.5">
        {mounts.map((mount) => (
          <li key={mount.destination} className="flex flex-col rounded-lg bg-surface-2 px-3 py-1.5">
            <span className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span dir="ltr" className="min-w-0 font-mono text-xs break-all" title={mount.source}>
                {mount.destination}
              </span>
              {mount.bytes !== null && <span className="font-mono text-xs text-muted tabular-nums">{formatBytes(mount.bytes)}</span>}
            </span>
            {mount.reason && <span className="text-xs text-muted">{t(`mount.${mount.reason}`)}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
