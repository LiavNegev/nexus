"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { Button, Card, Input } from "@/components/ui";
import { authClient } from "@/lib/auth-client";

export function LoginForm({ next, google, googleError, canRegister }: { next: string; google: { enabled: boolean; httpsUrl: string | null }; googleError: string | null; canRegister: boolean }) {
  const t = useTranslations("auth");
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function continueWithGoogle() {
    setPending(true);
    // next goes through Google and back as the callback URL (same-origin path only, checked by better-auth too).
    const { error } = await authClient.signIn.social({ provider: "google", callbackURL: next, newUserCallbackURL: next, errorCallbackURL: "/login" });
    if (error) {
      setFailed(true);
      setPending(false);
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setFailed(false);
    const { data, error } = await authClient.signIn.email({
      email: String(form.get("email")),
      password: String(form.get("password")),
    });
    if (error) {
      setFailed(true);
      setPending(false);
      return;
    }
    // Two-step sign-in is on: the password was right, the code comes next (ADR-018).
    if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
      router.replace(next === "/" ? "/login/two-factor" : `/login/two-factor?next=${encodeURIComponent(next)}`);
      return;
    }
    router.replace(next);
    router.refresh();
  }

  return (
    <Card>
      <h1 className="mb-4 text-lg font-semibold">{t("signInTitle")}</h1>
      <form method="post" onSubmit={onSubmit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("email")}
          <Input name="email" type="email" autoComplete="username" dir="ltr" required />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("password")}
          <Input name="password" type="password" autoComplete="current-password" dir="ltr" required />
        </label>
        {failed && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
            {t("invalid")}
          </p>
        )}
        <Button type="submit" disabled={pending}>
          {pending ? t("signingIn") : t("signIn")}
        </Button>
      </form>
      {googleError && (
        <p role="alert" className="mt-4 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {t(`google.errors.${googleError}`)}
        </p>
      )}
      {google.enabled && (
        <div className="mt-4 border-t border-border pt-4">
          {google.httpsUrl ? (
            <p className="text-sm text-muted">
              {t("google.needsHttps")}{" "}
              <a href={google.httpsUrl} className="font-medium text-text underline underline-offset-4">
                {t("google.openHttps")}
              </a>
            </p>
          ) : (
            <Button type="button" variant="outline" className="w-full" disabled={pending} onClick={continueWithGoogle}>
              {t("google.continue")}
            </Button>
          )}
        </div>
      )}
      {/* Only offered while the admin has registration open (Settings > Registration). */}
      {canRegister && (
        <p className="mt-4 text-center text-sm text-muted">
          <Link href="/register" className="font-medium text-text underline underline-offset-4">
            {t("register.link")}
          </Link>
        </p>
      )}
    </Card>
  );
}
