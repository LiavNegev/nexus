"use client";

import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { Button, Card, Input } from "@/components/ui";
import type { HaApiError, HaResult } from "@/lib/ha-api";
import type { HaConnection } from "@panel/core/home-assistant/store";

const ERRORS: HaApiError[] = ["invalid_url", "invalid_body", "ha_unreachable", "ha_unauthorized"];

export function ConnectForm({ onConnect }: { onConnect: (url: string, token: string) => Promise<HaResult<HaConnection>> }) {
  const t = useTranslations("smartHome.connect");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    const result = await onConnect(String(form.get("url") ?? "").trim(), String(form.get("token") ?? "").trim());
    setBusy(false);
    if (!result.ok) setError(ERRORS.includes(result.error) ? result.error : "generic");
  };

  return (
    <Card className="max-w-xl">
      <h2 className="text-lg font-semibold">{t("title")}</h2>
      <p className="mt-1 text-sm text-muted">{t("intro")}</p>
      <form method="post" onSubmit={submit} className="mt-4 flex flex-col gap-4">
        <label className="flex flex-col gap-1 text-sm font-medium">
          {t("urlLabel")}
          <Input name="url" type="url" dir="ltr" required maxLength={300} placeholder="http://192.168.1.10:8123" autoComplete="off" />
          <span className="text-xs font-normal text-muted">{t("urlHelp")}</span>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          {t("tokenLabel")}
          <Input name="token" type="password" dir="ltr" required minLength={20} maxLength={1000} autoComplete="off" />
          <span className="text-xs font-normal text-muted">{t("tokenHelp")}</span>
        </label>
        {error && (
          <p role="alert" className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
            {t(`errors.${error}`)}
          </p>
        )}
        <Button type="submit" disabled={busy} className="self-start">
          {busy ? t("saving") : t("submit")}
        </Button>
      </form>
    </Card>
  );
}
