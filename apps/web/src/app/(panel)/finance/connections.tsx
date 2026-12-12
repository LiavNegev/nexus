"use client";

import type { ProviderDefinition } from "@panel/core/finance";
import type { ConnectionView } from "@panel/core/finance-store";
import { CircleAlert, CircleCheck, CircleDashed, LoaderCircle, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { Button, Card, Input } from "@/components/ui";
import { cn } from "@/lib/cn";
import { relativeTime } from "@/lib/format";
import type { Finance, FinanceError } from "./use-finance";

export function Connections({ finance, providers }: { finance: Finance; providers: ProviderDefinition[] }) {
  const t = useTranslations("finance");
  const { connections } = finance.state;
  const [adding, setAdding] = useState(connections.length === 0);
  const [error, setError] = useState<FinanceError | null>(null);

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <p className="text-sm text-muted">{t("connectionsIntro")}</p>
      {error && (
        <p role="alert" className="rounded-lg bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">
          {t(`requestErrors.${error}`)}
        </p>
      )}

      {connections.map((connection) => (
        <ConnectionCard key={connection.id} connection={connection} provider={providers.find((p) => p.id === connection.provider)} finance={finance} onError={setError} />
      ))}

      {adding ? (
        <ConnectionForm
          providers={providers}
          onCancel={connections.length ? () => setAdding(false) : undefined}
          onSubmit={async (body) => {
            const result = await finance.request("POST", "/connections", body);
            setError(result);
            if (!result) setAdding(false);
          }}
        />
      ) : (
        <Button className="self-start" onClick={() => setAdding(true)}>
          <Plus aria-hidden className="size-4" />
          {t("addConnection")}
        </Button>
      )}
    </div>
  );
}

function StatusLine({ connection }: { connection: ConnectionView }) {
  const t = useTranslations("finance");
  const working = connection.status === "queued" || connection.status === "syncing";
  const Icon = working ? LoaderCircle : connection.status === "ok" ? CircleCheck : connection.status === "error" ? CircleAlert : CircleDashed;
  const tone = connection.status === "ok" ? "text-success" : connection.status === "error" ? "text-danger" : "text-muted";
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-sm font-medium", tone)}>
      <Icon aria-hidden className={cn("size-4", working && "animate-spin")} />
      {t(`status.${connection.status}`)}
    </span>
  );
}

function ConnectionCard({
  connection,
  provider,
  finance,
  onError,
}: {
  connection: ConnectionView;
  provider: ProviderDefinition | undefined;
  finance: Finance;
  onError: (error: FinanceError | null) => void;
}) {
  const t = useTranslations("finance");
  const format = useFormatter();
  const now = useNow();
  const [editing, setEditing] = useState(false);
  const working = connection.status === "queued" || connection.status === "syncing";
  const run = async (method: string, path: string, body?: unknown) => onError(await finance.request(method, path, body));
  const errorKey = connection.lastErrorType && t.has(`errors.${connection.lastErrorType}`) ? `errors.${connection.lastErrorType}` : "errors.unknown";

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-semibold">{connection.label}</div>
          <div className="text-sm text-muted">
            {t(`providers.${connection.provider}`)}
            {provider?.experimental && ` · ${t("experimental")}`}
          </div>
        </div>
        <StatusLine connection={connection} />
      </div>

      {connection.status === "error" && (
        <div className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          <p className="font-medium">{t(errorKey)}</p>
          {connection.lastErrorMessage && (
            <p className="mt-1 text-xs break-words opacity-90" dir="auto">
              {connection.lastErrorMessage}
            </p>
          )}
        </div>
      )}

      <div className="text-xs text-muted" suppressHydrationWarning>
        {connection.lastSuccessAt ? t("lastSuccess", { time: relativeTime(format, new Date(connection.lastSuccessAt), now) }) : t("neverSynced")}
      </div>

      {editing && provider ? (
        <CredentialFields
          provider={provider}
          submitLabel={t("saveAndSync")}
          onCancel={() => setEditing(false)}
          onSubmit={async (credentials) => {
            await run("PATCH", `/connections/${connection.id}`, { credentials });
            setEditing(false);
          }}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" disabled={working} onClick={() => run("POST", `/connections/${connection.id}/sync`)}>
            <RefreshCw aria-hidden className={cn("size-4", working && "animate-spin")} />
            {t("syncNow")}
          </Button>
          <Button variant="outline" onClick={() => setEditing(true)}>
            {t("updateLogin")}
          </Button>
          <label className="ms-auto flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={connection.autoSync}
              onChange={(event) => run("PATCH", `/connections/${connection.id}`, { autoSync: event.target.checked })}
              className="size-4 accent-(--accent)"
            />
            {t("autoSync")}
          </label>
          <Button
            variant="ghost"
            className="size-9 px-0 text-muted hover:text-danger"
            title={t("delete")}
            aria-label={`${t("delete")}: ${connection.label}`}
            onClick={() => {
              if (window.confirm(t("deleteConfirm", { name: connection.label }))) void run("DELETE", `/connections/${connection.id}`);
            }}
          >
            <Trash2 aria-hidden className="size-4" />
          </Button>
        </div>
      )}
    </Card>
  );
}

/** The login fields of one provider. Values go straight to the server and are not kept in the page. */
function CredentialFields({
  provider,
  submitLabel,
  onSubmit,
  onCancel,
  before,
}: {
  provider: ProviderDefinition;
  submitLabel: string;
  onSubmit: (credentials: Record<string, string>, form: FormData) => Promise<void>;
  onCancel?: () => void;
  before?: React.ReactNode;
}) {
  const t = useTranslations("finance");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const credentials = Object.fromEntries(provider.fields.map((field) => [field.name, String(form.get(`cred.${field.name}`) ?? "")]));
    setBusy(true);
    await onSubmit(credentials, form);
    setBusy(false);
  };

  return (
    <form method="post" onSubmit={submit} className="flex flex-col gap-3" autoComplete="off">
      {before}
      {provider.fields.map((field) => (
        <label key={field.name} className="flex flex-col gap-1.5 text-sm font-medium">
          {t(`fields.${field.name}`)}
          <Input name={`cred.${field.name}`} type={field.secret ? "password" : "text"} required maxLength={200} dir="ltr" autoComplete={field.secret ? "new-password" : "off"} />
        </label>
      ))}
      <p className="text-xs text-muted">{t("credentialsNote")}</p>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            {t("cancel")}
          </Button>
        )}
      </div>
    </form>
  );
}

function ConnectionForm({
  providers,
  onSubmit,
  onCancel,
}: {
  providers: ProviderDefinition[];
  onSubmit: (body: { provider: string; label: string; credentials: Record<string, string> }) => Promise<void>;
  onCancel?: () => void;
}) {
  const t = useTranslations("finance");
  const [providerId, setProviderId] = useState(providers[0]?.id ?? "yahav");
  const provider = providers.find((p) => p.id === providerId) ?? providers[0];
  if (!provider) return null;

  return (
    <Card className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">{t("addConnection")}</h2>
      <CredentialFields
        // Switching provider gives a fresh, empty form.
        key={provider.id}
        provider={provider}
        submitLabel={t("saveAndSync")}
        onCancel={onCancel}
        onSubmit={(credentials, form) =>
          onSubmit({ provider: provider.id, label: String(form.get("label") ?? "").trim() || t(`providers.${provider.id}`), credentials })
        }
        before={
          <>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              {t("provider")}
              <select value={providerId} onChange={(event) => setProviderId(event.target.value as typeof providerId)} className="h-10 rounded-lg border border-border bg-surface px-2 text-sm">
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {t(`providers.${p.id}`)}
                    {p.experimental ? ` (${t("experimental")})` : ""}
                  </option>
                ))}
              </select>
            </label>
            {provider.experimental && <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">{t("experimentalNote")}</p>}
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              {t("label")}
              <Input name="label" maxLength={60} placeholder={t(`providers.${provider.id}`)} />
            </label>
          </>
        }
      />
    </Card>
  );
}
