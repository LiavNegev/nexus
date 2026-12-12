"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, type FormEvent, type ReactNode } from "react";
import { Button, Input } from "@/components/ui";

/** One small form's feedback line: green for done, red for a problem. */
function Notice({ kind, children }: { kind: "ok" | "error"; children: ReactNode }) {
  return (
    <p role={kind === "error" ? "alert" : "status"} className={kind === "error" ? "rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger" : "rounded-lg bg-success-soft px-3 py-2 text-sm text-success"}>
      {children}
    </p>
  );
}

type Feedback = { kind: "ok" | "error"; text: string } | null;

const json = (body: unknown): RequestInit => ({ headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** Display name and username: both go through PATCH /me, which only ever touches the caller's own row. */
export function ProfileForm({ name, username }: { name: string; username: string | null }) {
  const t = useTranslations("settings.profile");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const handle = String(form.get("username") ?? "").trim();
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/v1/me", { method: "PATCH", ...json({ name: String(form.get("name") ?? "").trim(), username: handle === "" ? null : handle }) });
      if (response.ok) {
        setFeedback({ kind: "ok", text: t("saved") });
        router.refresh();
      } else {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        setFeedback({ kind: "error", text: body.error === "username_taken" ? t("taken") : response.status === 400 ? t("invalid") : t("failed") });
      }
    } catch {
      setFeedback({ kind: "error", text: t("failed") });
    }
    setBusy(false);
  };

  return (
    <form method="post" onSubmit={submit} className="flex flex-col gap-4">
      <h3 className="font-semibold">{t("title")}</h3>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t("name")}
        <Input name="name" defaultValue={name} required maxLength={80} autoComplete="name" />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t("username")}
        <Input name="username" defaultValue={username ?? ""} dir="ltr" maxLength={32} autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder={t("usernamePlaceholder")} />
        <span className="text-xs font-normal text-muted">{t("usernameHint")}</span>
      </label>
      {feedback && <Notice kind={feedback.kind}>{feedback.text}</Notice>}
      <Button type="submit" disabled={busy} className="self-start">
        {busy ? t("saving") : t("save")}
      </Button>
    </form>
  );
}

export function EmailForm({ email }: { email: string }) {
  const t = useTranslations("settings.email");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/v1/me/email", { method: "POST", ...json({ email: String(data.get("email") ?? "").trim(), currentPassword: data.get("currentPassword") }) });
      const body = (await response.json().catch(() => ({}))) as { error?: string; status?: string; email?: string };
      if (response.ok) {
        form.reset();
        setFeedback({ kind: "ok", text: body.status === "verification_sent" ? t("sent", { email: body.email ?? "" }) : t("changed") });
        if (body.status === "changed") router.refresh();
      } else {
        const key = body.error === "wrong_password" ? "wrongPassword" : body.error === "email_taken" ? "taken" : response.status === 429 ? "tooMany" : response.status === 400 ? "invalid" : "failed";
        setFeedback({ kind: "error", text: t(key) });
      }
    } catch {
      setFeedback({ kind: "error", text: t("failed") });
    }
    setBusy(false);
  };

  return (
    <form method="post" onSubmit={submit} className="flex flex-col gap-4">
      <h3 className="font-semibold">{t("title")}</h3>
      <p className="text-sm text-muted">
        {t("current")} <bdi dir="ltr" className="font-mono">{email}</bdi>
      </p>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t("new")}
        <Input name="email" type="email" dir="ltr" required maxLength={200} autoComplete="off" />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t("password")}
        <Input name="currentPassword" type="password" dir="ltr" required maxLength={200} autoComplete="current-password" />
      </label>
      {feedback && <Notice kind={feedback.kind}>{feedback.text}</Notice>}
      <Button type="submit" disabled={busy} className="self-start">
        {busy ? t("sending") : t("submit")}
      </Button>
    </form>
  );
}

export function PasswordForm() {
  const t = useTranslations("settings.password");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    if (data.get("newPassword") !== data.get("confirm")) {
      setFeedback({ kind: "error", text: t("mismatch") });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/v1/me/password", { method: "POST", ...json({ currentPassword: data.get("currentPassword"), newPassword: data.get("newPassword") }) });
      if (response.ok) {
        form.reset();
        setFeedback({ kind: "ok", text: t("changed") });
        router.refresh();
      } else {
        const body = (await response.json().catch(() => ({}))) as { error?: string; reasons?: string[] };
        if (body.error === "weak_password") {
          const reasons = (body.reasons ?? []).map((reason) => t(`reasons.${reason}`)).join(" ");
          setFeedback({ kind: "error", text: `${t("weak")} ${reasons}`.trim() });
        } else {
          setFeedback({ kind: "error", text: t(body.error === "wrong_password" ? "wrongPassword" : response.status === 429 ? "tooMany" : "failed") });
        }
      }
    } catch {
      setFeedback({ kind: "error", text: t("failed") });
    }
    setBusy(false);
  };

  return (
    <form method="post" onSubmit={submit} className="flex flex-col gap-4">
      <h3 className="font-semibold">{t("title")}</h3>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t("current")}
        <Input name="currentPassword" type="password" dir="ltr" required maxLength={200} autoComplete="current-password" />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t("new")}
        <Input name="newPassword" type="password" dir="ltr" required minLength={10} maxLength={200} autoComplete="new-password" />
        <span className="text-xs font-normal text-muted">{t("hint")}</span>
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t("confirm")}
        <Input name="confirm" type="password" dir="ltr" required minLength={10} maxLength={200} autoComplete="new-password" />
      </label>
      <p className="text-sm text-muted">{t("signsOut")}</p>
      {feedback && <Notice kind={feedback.kind}>{feedback.text}</Notice>}
      <Button type="submit" disabled={busy} className="self-start">
        {busy ? t("saving") : t("submit")}
      </Button>
    </form>
  );
}
