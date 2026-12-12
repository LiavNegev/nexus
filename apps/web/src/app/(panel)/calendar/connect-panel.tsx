"use client";

import type { CalendarState } from "@panel/core/calendar-store";
import type { ServerClientInfo } from "@panel/core/google-oauth";
import { Copy, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useSyncExternalStore, type FormEvent } from "react";
import { Button, Card, Input } from "@/components/ui";

const CALLBACK_PATH = "/api/v1/calendar/oauth/callback";
const START_PATH = "/api/v1/calendar/oauth/start";
const noop = () => () => undefined;

/** The address this page is open at. Empty during server rendering. */
function useOrigin(): string {
  return useSyncExternalStore(
    noop,
    () => window.location.origin,
    () => "",
  );
}

/** Shown until Google is connected: where to paste the OAuth client, and the consent button. */
export function ConnectPanel({
  account,
  serverClient,
  flash,
  onCancel,
}: {
  account: CalendarState["account"];
  serverClient: ServerClientInfo;
  flash: string | null;
  onCancel?: () => void;
}) {
  const t = useTranslations("calendar.connect");
  const origin = useOrigin();
  // With the server-level client there is nothing to paste: the form is only for people who want their own.
  const [showForm, setShowForm] = useState(account === null && !serverClient.configured);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  const redirectUri = origin ? origin + CALLBACK_PATH : "";
  // Google always returns to the address the client was saved with. Starting from another
  // address (the home network instead of Tailscale) would land where you are not logged in.
  const returnUri = account?.redirectUri ?? serverClient.redirectUri;
  const returnOrigin = returnUri ? new URL(returnUri).origin : "";
  const elsewhere = origin !== "" && returnOrigin !== "" && origin !== returnOrigin;
  // Google refuses plain-http redirect addresses, except on localhost.
  const insecure = origin !== "" && !origin.startsWith("https:") && new URL(origin).hostname !== "localhost";

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch("/api/v1/calendar/account", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId: form.get("clientId"), clientSecret: form.get("clientSecret"), redirectUri }),
      });
      if (!response.ok) throw new Error(String(response.status));
      // Straight on to Google's consent screen. This is an API route that answers with a
      // redirect to Google, so it needs a full page navigation, not the client router.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = START_PATH;
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(redirectUri);
      setCopied(true);
    } catch {
      // The address is selectable on screen as a fallback.
    }
  };

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      {flash && (
        <p role="alert" className="rounded-lg bg-danger-soft px-4 py-3 text-sm font-medium text-danger">
          {t(`flash.${flash}`)}
        </p>
      )}
      {account?.lastError && <p className="rounded-lg bg-warning-soft px-4 py-3 text-sm text-warning">{t("lastError", { error: account.lastError })}</p>}

      {account === null && serverClient.configured && !showForm ? (
        <Card className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">{t("serverTitle")}</h2>
          <p className="text-sm text-muted">{t("serverBody")}</p>
          {serverClient.redirectUri === null ? (
            <p className="flex items-start gap-2 rounded-lg bg-warning-soft px-4 py-3 text-sm text-warning">
              <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
              {t("serverNeedsHttps")}
            </p>
          ) : (
            elsewhere && (
              <p className="flex items-start gap-2 rounded-lg bg-warning-soft px-4 py-3 text-sm text-warning">
                <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span>
                  {t("elsewhere")}{" "}
                  <bdi dir="ltr" className="font-medium">
                    {returnOrigin}
                  </bdi>
                </span>
              </p>
            )
          )}
          <div className="flex flex-wrap gap-2">
            {serverClient.redirectUri !== null &&
              (elsewhere ? (
                <a href={`${returnOrigin}/calendar`} className="inline-flex h-10 items-center rounded-lg bg-accent px-4 text-sm font-medium text-accent-fg hover:bg-accent-hover">
                  {t("openThere")}
                </a>
              ) : (
                <a href={START_PATH} className="inline-flex h-10 items-center rounded-lg bg-accent px-4 text-sm font-medium text-accent-fg hover:bg-accent-hover">
                  {t("connectGoogle")}
                </a>
              ))}
            <Button variant="outline" onClick={() => setShowForm(true)}>
              {t("ownClient")}
            </Button>
          </div>
          <p className="text-xs text-muted">{t("tasksNote")}</p>
        </Card>
      ) : account && !showForm ? (
        <Card className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">{t("authorizeTitle")}</h2>
          <p className="text-sm text-muted">{t("authorizeBody")}</p>
          {elsewhere && (
            <p className="flex items-start gap-2 rounded-lg bg-warning-soft px-4 py-3 text-sm text-warning">
              <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>
                {t("elsewhere")}{" "}
                <bdi dir="ltr" className="font-medium">
                  {returnOrigin}
                </bdi>
              </span>
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {elsewhere ? (
              <a href={`${returnOrigin}/calendar`} className="inline-flex h-10 items-center rounded-lg bg-accent px-4 text-sm font-medium text-accent-fg hover:bg-accent-hover">
                {t("openThere")}
              </a>
            ) : (
              <a href={START_PATH} className="inline-flex h-10 items-center rounded-lg bg-accent px-4 text-sm font-medium text-accent-fg hover:bg-accent-hover">
                {t("authorize")}
              </a>
            )}
            <Button variant="outline" onClick={() => setShowForm(true)}>
              {t("changeClient")}
            </Button>
            {onCancel && (
              <Button variant="ghost" onClick={onCancel}>
                {t("back")}
              </Button>
            )}
          </div>
        </Card>
      ) : (
        <Card className="flex flex-col gap-4">
          <div>
            <h2 className="text-lg font-semibold">{t("title")}</h2>
            <p className="mt-1 text-sm text-muted">{t("intro")}</p>
          </div>

          {insecure && (
            <p className="flex items-start gap-2 rounded-lg bg-warning-soft px-4 py-3 text-sm text-warning">
              <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
              {t("insecure")}
            </p>
          )}

          <ol className="list-decimal space-y-1.5 ps-5 text-sm">
            <li>{t("step1")}</li>
            <li>{t("step2")}</li>
            <li>{t("step3")}</li>
            <li>
              {t("step4")}
              <span className="mt-1.5 flex items-center gap-2">
                <code dir="ltr" className="min-w-0 flex-1 rounded-md bg-surface-2 px-2 py-1.5 text-xs break-all select-all">
                  {redirectUri}
                </code>
                <Button type="button" variant="outline" className="h-8 shrink-0 px-2.5" onClick={copy} title={t("copy")} aria-label={t("copy")}>
                  <Copy aria-hidden className="size-3.5" />
                  {copied ? t("copied") : t("copy")}
                </Button>
              </span>
            </li>
            <li>{t("step5")}</li>
          </ol>

          <form method="post" onSubmit={save} className="flex flex-col gap-3">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              {t("clientId")}
              <Input name="clientId" required minLength={10} maxLength={300} dir="ltr" autoComplete="off" />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              {t("clientSecret")}
              <Input name="clientSecret" type="password" required minLength={10} maxLength={300} dir="ltr" autoComplete="off" />
            </label>
            <p className="text-xs text-muted">{t("stored")}</p>
            {failed && (
              <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
                {t("saveFailed")}
              </p>
            )}
            <div className="flex gap-2">
              <Button type="submit" disabled={busy || insecure || !redirectUri}>
                {t("saveAndConnect")}
              </Button>
              {(account || serverClient.configured) && (
                <Button type="button" variant="outline" onClick={() => setShowForm(false)}>
                  {t("back")}
                </Button>
              )}
            </div>
          </form>
        </Card>
      )}
    </div>
  );
}
