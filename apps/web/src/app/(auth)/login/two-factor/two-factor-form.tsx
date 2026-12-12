"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { Button, Card, Input } from "@/components/ui";
import { authClient } from "@/lib/auth-client";

/** better-auth error codes → message keys in auth.twoFactor.errors. Anything else: "failed". */
const ERRORS: Record<string, string> = {
  INVALID_CODE: "invalid",
  INVALID_BACKUP_CODE: "invalidBackup",
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: "tooMany",
  ACCOUNT_TEMPORARILY_LOCKED: "locked",
  INVALID_TWO_FACTOR_COOKIE: "expired",
  TOTP_NOT_ENABLED: "expired",
};
/** After these the pending sign-in is gone: only "start again" helps. */
const FINAL = new Set(["tooMany", "expired"]);

export function TwoFactorForm({ next }: { next: string }) {
  const t = useTranslations("auth.twoFactor");
  const router = useRouter();
  const [backup, setBackup] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const code = String(form.get("code")).replace(/\s+/g, "");
    const trustDevice = form.get("trust") === "on";
    setPending(true);
    setError(null);
    const { error: failure } = backup
      ? await authClient.twoFactor.verifyBackupCode({ code, trustDevice })
      : await authClient.twoFactor.verifyTotp({ code, trustDevice });
    if (failure) {
      setError(ERRORS[failure.code ?? ""] ?? (failure.status === 429 ? "slowDown" : "failed"));
      setPending(false);
      return;
    }
    router.replace(next);
    router.refresh();
  }

  const finished = error !== null && FINAL.has(error);
  return (
    <Card>
      <h1 className="mb-2 text-lg font-semibold">{t("title")}</h1>
      <p className="mb-4 text-sm text-muted">{backup ? t("backupIntro") : t("intro")}</p>
      <form method="post" onSubmit={onSubmit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {backup ? t("backupLabel") : t("codeLabel")}
          {backup ? (
            <Input key="backup" name="code" autoComplete="off" dir="ltr" required maxLength={40} spellCheck={false} />
          ) : (
            <Input key="totp" name="code" inputMode="numeric" autoComplete="one-time-code" dir="ltr" required pattern="[0-9 ]{6,7}" maxLength={7} autoFocus />
          )}
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="trust" className="size-4 accent-[var(--accent)]" />
          {t("trust")}
        </label>
        {error && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
            {t(`errors.${error}`)}
          </p>
        )}
        {finished ? (
          <Link href={next === "/" ? "/login" : `/login?next=${encodeURIComponent(next)}`} className="text-center text-sm font-medium text-text underline underline-offset-4">
            {t("startAgain")}
          </Link>
        ) : (
          <Button type="submit" disabled={pending}>
            {pending ? t("verifying") : t("verify")}
          </Button>
        )}
      </form>
      <button
        type="button"
        className="mt-4 text-sm font-medium text-text underline underline-offset-4"
        onClick={() => {
          setBackup((value) => !value);
          setError(null);
        }}
      >
        {backup ? t("useApp") : t("useBackup")}
      </button>
    </Card>
  );
}
