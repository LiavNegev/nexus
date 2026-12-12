"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useMemo, useState, type FormEvent } from "react";
import { encode } from "uqr";
import { Button, Input } from "@/components/ui";
import { authClient } from "@/lib/auth-client";

type Step =
  | { kind: "idle" }
  | { kind: "password"; action: "enable" | "disable" | "codes" }
  | { kind: "setup"; totpURI: string; backupCodes: string[] }
  | { kind: "codes"; backupCodes: string[] };

/** better-auth error codes → message keys in account.twoFactor.errors. */
const ERRORS: Record<string, string> = {
  INVALID_PASSWORD: "wrongPassword",
  INVALID_CODE: "invalidCode",
  TOTP_ALREADY_ENABLED: "alreadyOn",
};

/** A QR code as plain SVG elements: no images, no inline scripts, so the CSP stays strict. */
function QrCode({ value, label }: { value: string; label: string }) {
  const path = useMemo(() => {
    const { data, size } = encode(value, { ecc: "M", border: 2 });
    let d = "";
    data.forEach((row, y) => row.forEach((dark, x) => { if (dark) d += `M${x} ${y}h1v1h-1z`; }));
    return { d, size };
  }, [value]);
  return (
    // Always dark on white, whatever the theme: phone cameras read that best.
    <svg role="img" aria-label={label} viewBox={`0 0 ${path.size} ${path.size}`} className="size-48 rounded-lg bg-white text-black" shapeRendering="crispEdges">
      <path d={path.d} fill="currentColor" />
    </svg>
  );
}

function BackupCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const t = useTranslations("account.twoFactor");
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <p className="font-medium">{t("codesTitle")}</p>
      <p className="text-sm text-muted">{t("codesHint")}</p>
      <ul dir="ltr" className="grid grid-cols-2 gap-2 rounded-lg border border-border p-3 font-mono text-sm">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            void navigator.clipboard.writeText(codes.join("\n")).then(() => setCopied(true));
          }}
        >
          {copied ? t("copied") : t("copy")}
        </Button>
        <Button type="button" onClick={onDone}>
          {t("saved")}
        </Button>
      </div>
    </div>
  );
}

export function TwoFactorSettings({ enabled, hasPassword }: { enabled: boolean; hasPassword: boolean }) {
  const t = useTranslations("account.twoFactor");
  const router = useRouter();
  const [step, setStep] = useState<Step>({ kind: "idle" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fail = (code: string | undefined) => {
    setError(ERRORS[code ?? ""] ?? "failed");
    setBusy(false);
  };
  const done = () => {
    setStep({ kind: "idle" });
    router.refresh();
  };

  async function onPassword(event: FormEvent<HTMLFormElement>, action: "enable" | "disable" | "codes") {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get("password"));
    setBusy(true);
    setError(null);
    if (action === "enable") {
      const { data, error: failure } = await authClient.twoFactor.enable({ password });
      if (failure || !data || !("totpURI" in data) || !data.totpURI) return fail(failure?.code);
      setStep({ kind: "setup", totpURI: data.totpURI, backupCodes: data.backupCodes ?? [] });
    } else if (action === "disable") {
      const { error: failure } = await authClient.twoFactor.disable({ password });
      if (failure) return fail(failure.code);
      done();
    } else {
      const { data, error: failure } = await authClient.twoFactor.generateBackupCodes({ password });
      if (failure || !data) return fail(failure?.code);
      setStep({ kind: "codes", backupCodes: data.backupCodes });
    }
    setBusy(false);
  }

  async function onConfirm(event: FormEvent<HTMLFormElement>, setup: Extract<Step, { kind: "setup" }>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("code")).replace(/\s+/g, "");
    setBusy(true);
    setError(null);
    const { error: failure } = await authClient.twoFactor.verifyTotp({ code });
    if (failure) return fail(failure.code);
    setBusy(false);
    // On now. The backup codes from the setup step are shown once, here.
    setStep({ kind: "codes", backupCodes: setup.backupCodes });
  }

  const errorBox = error && (
    <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
      {t(`errors.${error}`)}
    </p>
  );

  if (step.kind === "codes") return <BackupCodes codes={step.backupCodes} onDone={done} />;

  if (step.kind === "setup") {
    const secret = new URL(step.totpURI).searchParams.get("secret") ?? "";
    return (
      <form method="post" onSubmit={(event) => void onConfirm(event, step)} className="flex flex-col gap-4">
        <p className="font-medium">{t("setupTitle")}</p>
        <ol className="list-decimal space-y-1 ps-5 text-sm">
          <li>{t("setupStep1")}</li>
          <li>{t("setupStep2")}</li>
          <li>{t("setupStep3")}</li>
        </ol>
        <QrCode value={step.totpURI} label={t("qrLabel")} />
        <details className="text-sm">
          <summary className="cursor-pointer font-medium text-text underline underline-offset-4">{t("manual")}</summary>
          <p dir="ltr" className="mt-2 break-all font-mono">{secret.replace(/(.{4})/g, "$1 ").trim()}</p>
        </details>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("codeLabel")}
          <Input name="code" inputMode="numeric" autoComplete="one-time-code" dir="ltr" required pattern="[0-9 ]{6,7}" maxLength={7} />
        </label>
        {errorBox}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy}>
            {busy ? t("checking") : t("confirm")}
          </Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => setStep({ kind: "idle" })}>
            {t("cancel")}
          </Button>
        </div>
      </form>
    );
  }

  if (step.kind === "password") {
    const action = step.action;
    return (
      <form method="post" onSubmit={(event) => void onPassword(event, action)} className="flex flex-col gap-4">
        <p className="text-sm">{t(`confirm_${action}`)}</p>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("password")}
          <Input name="password" type="password" autoComplete="current-password" dir="ltr" required autoFocus />
        </label>
        {errorBox}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy} variant={action === "disable" ? "outline" : "primary"} className={action === "disable" ? "text-danger" : undefined}>
            {busy ? t("checking") : t(`do_${action}`)}
          </Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => { setStep({ kind: "idle" }); setError(null); }}>
            {t("cancel")}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <p>{enabled ? t("on") : t("off")}</p>
      <p className="text-sm text-muted">{t("explain")}</p>
      {!hasPassword && !enabled && <p className="text-sm text-muted">{t("needsPassword")}</p>}
      <div className="flex flex-wrap gap-2">
        {enabled ? (
          <>
            <Button type="button" variant="outline" onClick={() => setStep({ kind: "password", action: "codes" })}>
              {t("do_codes")}
            </Button>
            <Button type="button" variant="outline" className="text-danger" onClick={() => setStep({ kind: "password", action: "disable" })}>
              {t("do_disable")}
            </Button>
          </>
        ) : (
          <Button type="button" disabled={!hasPassword} onClick={() => setStep({ kind: "password", action: "enable" })}>
            {t("do_enable")}
          </Button>
        )}
      </div>
    </div>
  );
}
