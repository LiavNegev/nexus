"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Segmented } from "@/components/segmented";
import { Card } from "@/components/ui";
import { InvitesPanel } from "./invites-panel";

type Mode = "open" | "invite_only" | "closed";

/** Admins only: the page does not render this for members, and the endpoint answers 404 to them. */
export function RegistrationSection({ initialMode }: { initialMode: Mode }) {
  const t = useTranslations("settings.registration");
  const [mode, setMode] = useState<Mode>(initialMode);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<"idle" | "saved" | "error">("idle");

  const change = async (next: Mode) => {
    setBusy(true);
    setStatus("idle");
    try {
      const response = await fetch("/api/v1/admin/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ registration: { mode: next } }) });
      if (!response.ok) throw new Error(String(response.status));
      setMode(next);
      setStatus("saved");
    } catch {
      setStatus("error");
    }
    setBusy(false);
  };

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-4">
        <p className="text-sm text-muted">{t("intro")}</p>
        <Segmented
          label={t("mode")}
          value={mode}
          disabled={busy}
          options={[
            { value: "open", label: t("open") },
            { value: "invite_only", label: t("inviteOnly") },
            { value: "closed", label: t("closed") },
          ]}
          onChange={(value) => void change(value)}
        />
        <p className="text-sm">{t(mode === "open" ? "openDesc" : mode === "closed" ? "closedDesc" : "inviteOnlyDesc")}</p>
        {mode === "open" && <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">{t("openWarning")}</p>}
        {status === "saved" && (
          <p role="status" className="text-sm text-success">
            {t("saved")}
          </p>
        )}
        {status === "error" && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
            {t("failed")}
          </p>
        )}
      </Card>
      <InvitesPanel />
    </div>
  );
}
