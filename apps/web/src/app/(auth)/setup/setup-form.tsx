"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { Button, Card, Input } from "@/components/ui";
import { createFirstUser, type SetupState } from "@/lib/actions";

export function SetupForm() {
  const t = useTranslations("auth");
  const [state, action, pending] = useActionState<SetupState, FormData>(createFirstUser, null);

  return (
    <Card>
      <h1 className="text-lg font-semibold">{t("setupTitle")}</h1>
      <p className="mt-1 mb-4 text-sm text-muted">{t("setupIntro")}</p>
      <form action={action} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("name")}
          <Input name="name" autoComplete="name" required maxLength={80} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("email")}
          <Input name="email" type="email" autoComplete="username" dir="ltr" required />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("password")}
          <Input name="password" type="password" autoComplete="new-password" dir="ltr" required minLength={10} />
          <span className="text-xs font-normal text-muted">{t("passwordHint")}</span>
        </label>
        {state && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
            {t(state.error === "closed" ? "setupClosed" : "setupFailed")}
          </p>
        )}
        <Button type="submit" disabled={pending}>
          {pending ? t("creating") : t("createAccount")}
        </Button>
      </form>
    </Card>
  );
}
