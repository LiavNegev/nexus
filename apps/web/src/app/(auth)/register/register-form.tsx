"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { Button, Card, Input } from "@/components/ui";

export function RegisterForm() {
  const t = useTranslations("auth.register");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/v1/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: form.get("name"), email: form.get("email"), password: form.get("password") }),
      });
      if (response.ok) {
        router.replace("/");
        router.refresh();
        return;
      }
      const body = (await response.json().catch(() => ({}))) as { error?: string; reasons?: string[] };
      if (body.error === "weak_password") setError(`${t("errors.weak_password")} ${(body.reasons ?? []).map((reason) => t(`reasons.${reason}`)).join(" ")}`.trim());
      else setError(t(`errors.${body.error === "email_taken" || body.error === "registration_closed" ? body.error : response.status === 429 ? "rate_limited" : "failed"}`));
    } catch {
      setError(t("errors.failed"));
    }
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
          <Input name="email" type="email" autoComplete="username" dir="ltr" required maxLength={200} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("password")}
          <Input name="password" type="password" autoComplete="new-password" dir="ltr" required minLength={10} maxLength={200} />
          <span className="text-xs font-normal text-muted">{t("passwordHint")}</span>
        </label>
        {error && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
            {error}
          </p>
        )}
        <Button type="submit" disabled={busy}>
          {busy ? t("submitting") : t("submit")}
        </Button>
      </form>
      <p className="mt-4 text-center text-sm text-muted">
        {t("haveAccount")}{" "}
        <Link href="/login" className="font-medium text-text underline underline-offset-4">
          {t("toLogin")}
        </Link>
      </p>
    </Card>
  );
}
