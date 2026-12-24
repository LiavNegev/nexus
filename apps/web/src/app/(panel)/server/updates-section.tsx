"use client";

import type { components } from "@panel/core/api/openapi";
import type { AppIcon } from "@panel/core/app-icons";
import { ChevronDown, RefreshCw, RotateCw, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { useId, useState, type ReactNode } from "react";
import { AppIconView } from "@/components/app-icon";
import { Button, Card } from "@/components/ui";
import { useRememberedFlag } from "@/components/use-remembered";
import { cn } from "@/lib/cn";
import { relativeTime } from "@/lib/format";
import type { ContainerView } from "@/lib/server-data";
import { useServerTexts } from "./server-texts";
import { ConfirmStart, inUpdateAll, UpdateAllDialog, UpdateContainerDialog } from "./update-dialogs";
import type { ContainerUpdate, ServerControl, ServerUpdates } from "./use-server-control";
import { Versions } from "./versions";

type Component = components["schemas"]["ServerComponent"];
type Debian = components["schemas"]["DebianUpdates"];
type Dialog = { kind: "all" } | { kind: "debian" } | { kind: "container"; name: string } | { kind: "component"; id: Component["id"] };

const GUIDE = "docs/deploy/host-service.md";

/** Everything on the server that can be updated from here: containers, the parts of the panel itself, Debian. */
export function UpdatesSection({ control, containers, onPower }: { control: ServerControl; containers: ContainerView[]; onPower: () => void }) {
  const t = useTranslations("server.control");
  const texts = useServerTexts();
  const format = useFormatter();
  const now = useNow({ updateInterval: 10_000 });
  const { updates, failed, busy, job, start, refresh } = control;
  const [dialog, setDialog] = useState<Dialog | null>(null);
  /** The answer to the last request made outside a dialog, or "busy" from one. */
  const [notice, setNotice] = useState<string | null>(null);

  const available = updates?.host.available ?? false;
  const disabled = !available || busy;
  const checking = busy && job?.job?.kind === "check";
  const open = (next: Dialog) => {
    setNotice(null);
    setDialog(next);
  };
  const check = async () => {
    setNotice(null);
    const error = await start("updates/check");
    if (error) setNotice(texts.start(error));
  };
  const dialogProps = { control, onClose: () => setDialog(null), onBusy: () => setNotice(texts.code("busy")) };

  return (
    <section id="updates" className="scroll-mt-20">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h2 className="text-lg font-semibold">{t("title")}</h2>
          {updates?.host.dryRun && (
            <span className="rounded-full bg-warning-soft px-2.5 py-0.5 text-xs font-medium text-warning" title={t("simulationHint")}>
              {t("simulation")}
            </span>
          )}
          {updates?.checkedAt && <span className="text-sm text-muted">{t("checked", { time: relativeTime(format, new Date(updates.checkedAt), now) })}</span>}
        </div>
        <Button variant="outline" className="h-9" disabled={disabled} onClick={() => void check()}>
          <RefreshCw aria-hidden className={cn("size-4", checking && "animate-spin")} />
          {t(checking ? "checking" : "check")}
        </Button>
      </div>

      <div className="flex flex-col gap-4">
        {notice && (
          <p role="status" className="rounded-lg bg-surface-2 px-4 py-3 text-sm">
            {notice}
          </p>
        )}
        {!updates && !failed && <Card className="text-sm text-muted">{t("loading")}</Card>}
        {!updates && failed && (
          <Card className="flex flex-wrap items-center justify-between gap-3 text-sm">
            {t("loadFailed")}
            <Button variant="outline" onClick={() => void refresh()}>
              {t("job.tryAgain")}
            </Button>
          </Card>
        )}
        {updates && !available && (
          <Card className="text-sm">
            <p className="font-medium">{t("hostMissing")}</p>
            <p className="mt-1 text-muted">
              {t.rich("hostMissingBody", {
                guide: () => (
                  <code dir="ltr" className="rounded bg-surface-2 px-1 font-mono text-xs">
                    {GUIDE}
                  </code>
                ),
              })}
            </p>
          </Card>
        )}
        {updates && (available || updates.containers.length > 0) && <Containers updates={updates} containers={containers} disabled={disabled} open={open} />}
        {updates && updates.components.length > 0 && <Components items={updates.components} disabled={disabled} open={open} />}
        {updates?.debian && <DebianCard debian={updates.debian} disabled={disabled} open={() => open({ kind: "debian" })} onPower={onPower} />}
      </div>

      {updates && dialog?.kind === "all" && <UpdateAllDialog {...dialogProps} containers={updates.containers} />}
      {dialog?.kind === "container" && <UpdateContainerDialog {...dialogProps} name={dialog.name} />}
      {dialog?.kind === "component" && (
        <ConfirmStart {...dialogProps} path={`updates/components/${dialog.id}`} title={t("plan.title", { name: t(`components.${dialog.id}`) })} confirm={t("update")}>
          <p>{t(`componentBody.${dialog.id}`)}</p>
          <p className="text-muted">{t("componentDetached")}</p>
        </ConfirmStart>
      )}
      {updates?.debian && dialog?.kind === "debian" && (
        <ConfirmStart {...dialogProps} path="updates/debian" title={t("debian.confirm", { count: updates.debian.packages.length })} confirm={t("debian.install")}>
          <p>{t("debian.confirmBody")}</p>
          {updates.debian.restartsDocker && <p className="rounded-lg bg-warning-soft px-3 py-2 font-medium">{t("debian.restartsDocker")}</p>}
        </ConfirmStart>
      )}
    </section>
  );
}

function Containers({ updates, containers, disabled, open }: { updates: ServerUpdates; containers: ContainerView[]; disabled: boolean; open: (dialog: Dialog) => void }) {
  const t = useTranslations("server.control");
  const waiting = updates.containers.filter((c) => c.status === "available");
  const rest = updates.containers.filter((c) => c.status !== "available");
  const unknown = rest.filter((c) => c.status === "unknown").length;
  const together = waiting.filter(inUpdateAll).length;
  const views = new Map(containers.map((c) => [c.name, c]));

  return (
    <Card className="p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h3 className="font-semibold">{t("containers")}</h3>
          <p className="text-xs text-muted">{waiting.length > 0 ? t("waiting", { count: waiting.length }) : unknown === 0 ? t("allCurrent") : t("noneFound")}</p>
        </div>
        {together > 0 && (
          <Button className="h-9" disabled={disabled} onClick={() => open({ kind: "all" })}>
            {t("updateAllCount", { count: together })}
          </Button>
        )}
      </div>
      {waiting.length > 0 && (
        <ul className="divide-y divide-border">
          {waiting.map((c) => (
            <ContainerItem key={c.name} item={c} view={views.get(c.name)}>
              {c.blocked === null && (
                <Button variant="outline" className="h-9" disabled={disabled} aria-label={t("updateNamed", { name: c.name })} onClick={() => open({ kind: "container", name: c.name })}>
                  {t("update")}
                </Button>
              )}
            </ContainerItem>
          ))}
        </ul>
      )}
      {rest.length > 0 && (
        <Disclosure id="server.updates.rest" label={t("restCount", { count: rest.length })} className={waiting.length > 0 ? "border-t border-border" : undefined}>
          <ul className="divide-y divide-border border-t border-border">
            {rest.map((c) => (
              <ContainerItem key={c.name} item={c} view={views.get(c.name)}>
                <span className="text-xs text-muted">{t(`status.${c.status}`)}</span>
              </ContainerItem>
            ))}
          </ul>
        </Disclosure>
      )}
    </Card>
  );
}

function ContainerItem({ item, view, children }: { item: ContainerUpdate; view: { icon: AppIcon; storeApp: string | null } | undefined; children: ReactNode }) {
  const t = useTranslations("server.control");
  const tServer = useTranslations("server");
  const texts = useServerTexts();
  return (
    <li className="flex items-center gap-3 px-4 py-2.5">
      {view && <AppIconView icon={view.icon} className="text-xl" />}
      <div className="min-w-0 flex-1">
        <div dir="ltr" className="w-fit max-w-full truncate font-medium">
          {item.name}
        </div>
        <Versions current={item.currentVersion} next={item.status === "available" ? item.newVersion : null} />
        {item.blocked && (
          <p className="text-xs text-muted">
            {texts.blocked(item.blocked)}{" "}
            {item.blocked === "store_app" && view?.storeApp && (
              <Link href={`/apps/${encodeURIComponent(view.storeApp)}`} className="font-medium text-text underline underline-offset-4">
                {tServer("openInStore")}
              </Link>
            )}
          </p>
        )}
        {!item.blocked && item.status === "available" && item.warnings.length > 0 && <p className="text-xs text-warning">{t("needsAnswer")}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </li>
  );
}

function Components({ items, disabled, open }: { items: Component[]; disabled: boolean; open: (dialog: Dialog) => void }) {
  const t = useTranslations("server.control");
  const texts = useServerTexts();
  return (
    <Card className="p-0">
      <h3 className="border-b border-border px-4 py-3 font-semibold">{t("componentsTitle")}</h3>
      <ul className="divide-y divide-border">
        {items.map((c) => (
          <li key={c.id} className="flex items-center gap-3 px-4 py-2.5">
            <div className="min-w-0 flex-1">
              <div className="font-medium">{t(`components.${c.id}`)}</div>
              {c.installed && <Versions current={c.currentVersion} next={c.status === "available" ? c.newVersion : null} />}
              {c.blocked && <p className="text-xs text-muted">{texts.blocked(c.blocked)}</p>}
            </div>
            {c.installed && c.status === "available" && !c.blocked ? (
              <Button variant="outline" className="h-9 shrink-0" disabled={disabled} aria-label={t("updateNamed", { name: t(`components.${c.id}`) })} onClick={() => open({ kind: "component", id: c.id })}>
                {t("update")}
              </Button>
            ) : (
              <span className="shrink-0 text-xs text-muted">{t(c.installed ? `status.${c.status}` : "notInstalled")}</span>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function DebianCard({ debian, disabled, open, onPower }: { debian: Debian; disabled: boolean; open: () => void; onPower: () => void }) {
  const t = useTranslations("server.control");
  const texts = useServerTexts();
  const format = useFormatter();
  const now = useNow({ updateInterval: 30_000 });
  // Security updates first: they are the reason to hurry.
  const packages = [...debian.packages].sort((a, b) => Number(b.security) - Number(a.security) || a.name.localeCompare(b.name));
  const security = packages.filter((p) => p.security).length;

  return (
    <Card className="p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div>
          <h3 className="font-semibold">{t("debian.title")}</h3>
          <p className="text-xs text-muted">
            {packages.length === 0 ? t("debian.none") : t("debian.count", { count: packages.length })}
            {security > 0 && ` · ${t("debian.security", { count: security })}`}
            {debian.checkedAt && ` · ${t("checked", { time: relativeTime(format, new Date(debian.checkedAt), now) })}`}
          </p>
        </div>
        {packages.length > 0 && (
          <Button variant="outline" className="h-9" disabled={disabled || debian.blocked !== null} onClick={open}>
            {t("debian.install")}
          </Button>
        )}
      </div>
      {(debian.rebootRequired || debian.blocked || (debian.restartsDocker && packages.length > 0)) && (
        <div className="flex flex-col gap-2 px-4 pb-3 text-sm">
          {debian.rebootRequired && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-warning-soft px-3 py-2">
              <span className="flex items-center gap-2 font-medium">
                <RotateCw aria-hidden className="size-4 shrink-0" />
                {t("debian.rebootRequired")}
              </span>
              <Button variant="ghost" className="h-8 px-3" disabled={disabled} onClick={onPower}>
                {t("power.open")}
              </Button>
            </div>
          )}
          {debian.blocked && <p className="rounded-lg bg-surface-2 px-3 py-2">{texts.blocked(debian.blocked)}</p>}
          {debian.restartsDocker && packages.length > 0 && <p className="text-muted">{t("debian.restartsDocker")}</p>}
        </div>
      )}
      {packages.length > 0 && (
        <Disclosure id="server.updates.packages" label={t("debian.list")} className="border-t border-border">
          <ul className="max-h-96 divide-y divide-border overflow-y-auto border-t border-border">
            {packages.map((p) => (
              <li key={p.name} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-4 py-2 text-sm">
                <span className="flex min-w-0 items-center gap-2">
                  <span dir="ltr" className="font-medium break-all">
                    {p.name}
                  </span>
                  {p.security && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-danger-soft px-2 py-0.5 text-xs font-medium text-danger">
                      <ShieldAlert aria-hidden className="size-3" />
                      {t("debian.securityTag")}
                    </span>
                  )}
                </span>
                {p.currentVersion ? <Versions current={p.currentVersion} next={p.newVersion} /> : <span className="flex items-baseline gap-1.5 text-xs text-muted">{t("debian.newPackage")} <Versions current={p.newVersion} next={null} /></span>}
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
    </Card>
  );
}

/** A list that opens in place; open or closed is remembered on the device. */
function Disclosure({ id, label, className, children }: { id: string; label: string; className?: string; children: ReactNode }) {
  const [isOpen, setOpen] = useRememberedFlag(id, false);
  const panel = useId();
  return (
    <div className={className}>
      <button type="button" aria-expanded={isOpen} aria-controls={panel} onClick={() => setOpen(!isOpen)} className="flex w-full cursor-pointer items-center justify-between gap-2 px-4 py-2.5 text-start text-sm font-medium text-muted hover:text-text">
        {label}
        <ChevronDown aria-hidden className={cn("size-4 transition-transform", isOpen && "rotate-180")} />
      </button>
      <div id={panel}>{isOpen && children}</div>
    </div>
  );
}
