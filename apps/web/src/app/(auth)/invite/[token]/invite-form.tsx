"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { Button, Card, Input } from "@/components/ui";

export function InviteForm({ token, email, google }: { token: string; email: string | null; google: { enabled: boolean; httpsUrl: string | null } }) {
  const t = useTranslations("invite");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/v1/invites/${encodeURIComponent(token)}/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: form.get("name"), email: form.get("email"), password: form.get("password") }),
      });
      if (response.ok) {
        router.replace("/");
        router.refresh();
        return;
      }
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      setError(body.error === "email_taken" || body.error === "email_mismatch" || body.error === "not_found" || body.error === "registration_closed" ? body.error : "failed");
    } catch {
      setError("failed");
    }
    setBusy(false);
  };

  // Starts Google sign-in with the invite attached (server side, in a cookie), then follows Google's address.
  const acceptWithGoogle = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/invite/${encodeURIComponent(token)}/google`, { method: "POST" });
      const body = (await response.json().catch(() => ({}))) as { url?: string };
      if (response.ok && body.url) {
        window.location.assign(body.url);
        return;
      }
    } catch {
      // fall through to the generic message
    }
    setError("google_failed");
    setBusy(false);
  };

  return (
    <Card>
      <h1 className="text-lg font-semibold">{t("title")}</h1>
      <p className="mt-1 mb-4 text-sm text-muted">{t("intro")}</p>
      <form method="post" onSubmit={submit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("name")}
          <Input name="name" autoComplete="name" required maxLength={80} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("email")}
          <Input name="email" type="email" autoComplete="username" dir="ltr" required maxLength={200} defaultValue={email ?? ""} readOnly={email !== null} />
          {email !== null && <span className="text-xs font-normal text-muted">{t("restricted")}</span>}
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("password")}
          <Input name="password" type="password" autoComplete="new-password" dir="ltr" required minLength={10} maxLength={200} />
          <span className="text-xs font-normal text-muted">{t("passwordHint")}</span>
        </label>
        {error && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
            {t(`errors.${error}`)}
          </p>
        )}
        <Button type="submit" disabled={busy}>
          {busy ? t("submitting") : t("submit")}
        </Button>
      </form>
      {google.enabled && (
        <div className="mt-4 border-t border-border pt-4">
          {google.httpsUrl ? (
            <p className="text-sm text-muted">
              {t("googleNeedsHttps")}{" "}
              <a href={google.httpsUrl} className="font-medium text-text underline underline-offset-4">
                {t("googleOpenHttps")}
              </a>
            </p>
          ) : (
            <>
              <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={acceptWithGoogle}>
                {t("acceptWithGoogle")}
              </Button>
              {email !== null && <p className="mt-2 text-xs text-muted">{t("googleRestricted")}</p>}
            </>
          )}
        </div>
      )}
    </Card>
  );
}
